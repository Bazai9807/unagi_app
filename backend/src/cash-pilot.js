import {bankModes,reserveBank,startBank,checkBank,pollBank} from './bank-checkout.js';
import {z} from 'zod';
import {one,record} from './db.js';
import {destination} from './order-details.js';
import {hash,id,need,unseal,seal,keyedHash,phone} from './security.js';
import {event} from './audit.js';
import {paymentMappingId} from './payment-mappings.js';
import {catalogItems} from './catalog-cart.js';
import {verifyBasket} from './checkout-check.js';
import {deliveryEstimate} from './delivery-zones.js';
import {loyaltyItems} from './delivery-discounts.js';
import {iikoRead} from './providers.js';
import {enqueueSubmission,sendSubmission,recoverSubmission} from './order-submission.js';

const tenant='unagi',brandId='unagi-1',method='unagi-1-cash';
const liftProduct='2362c534-dc2a-49e4-a2a5-841caeff426a';
export const liftPriceMinor=5000;
export function liftService(mode,requested,stops){
  if(!requested)return null;
  need(mode==='delivery',400,'Подъём доступен только при доставке');
  need(!stops.some(s=>s.productId===liftProduct&&s.balance<1),409,'Подъём временно недоступен');
  return {
    item:{type:'Product',productId:liftProduct,positionId:id(),amount:1,price:liftPriceMinor/100},
    line:{id:liftProduct,productId:liftProduct,name:'Подъем',quantity:1,unitPriceMinor:liftPriceMinor,totalMinor:liftPriceMinor,sum:liftPriceMinor}
  };
}
const input=z.object({
  branchId:z.enum(['point-1','point-2','point-3']),revision:z.number().int().positive(),
  items:catalogItems,mode:z.enum(['pickup','delivery']),totalMinor:z.number().int().positive().max(100000000),
  addressId:z.string().regex(/^[a-f0-9]{16}$/).optional(),flat:z.string().trim().max(20).optional(),
  cutlery:z.number().int().min(0).max(10),comment:z.string().trim().max(250).optional(),
  methodId:z.enum([method,'unagi-1-card','unagi-1-sbp']).optional(),lift:z.boolean().optional(),
  scheduledAt:z.string().datetime({offset:true}).optional(),key:z.string().uuid()
}).strict();
const eligible=(config,customer,branch)=>branch==='point-1'&&!!customer&&config.liveOrders===true;
export function appPayments(branch,methods,mappings,live,online=[]){
  const result=[];
  for(const {id,data:m} of methods){
    if(!m.enabled||m.brandId!==branch.data.brandId)continue;
    const map=mappings.find(r=>r.id===paymentMappingId(branch.id,id))?.data;
    if(!map?.enabled||!map.app||!map.iikoPaymentTypeId||map.organizationId!==branch.data.organizationId)continue;
    const modes=['pickup','delivery'].filter(mode=>map[mode]&&branch.data.modes?.[mode]);
    if(!modes.length)continue;
    const ready=!!(live&&branch.id==='point-1'&&branch.data.acceptingOrders);
    const cash=id===method&&m.type==='cash'&&map.iikoKind==='Cash';
    const bank=online.includes(m.type)&&id===brandId+'-'+m.type&&map.iikoKind==='Card';
    const reason=!ready?'Заказы через приложение на этой точке недоступны':cash||bank?null:
      ['card','sbp'].includes(m.type)?'Онлайн-оплата пока не подключена':'Этот способ пока недоступен';
    result.push({id,name:m.name,type:m.type,modes,available:!reason,reason});
  }
  return result.sort((a,b)=>Number(b.available)-Number(a.available)||a.name.localeCompare(b.name,'ru'));
}
const result=row=>({id:row.id,status:row.status,totalMinor:row.total,number:row.data.number});
export const states={Unconfirmed:'unconfirmed',WaitCooking:'accepted',ReadyForCooking:'accepted',
  CookingStarted:'preparing',CookingCompleted:'ready',Waiting:'ready',OnWay:'delivering',
  Delivered:'delivered',Closed:'closed',Cancelled:'cancelled'};

export function openNow(point,now=new Date()){
  const time=new Intl.DateTimeFormat('en-GB',{timeZone:point.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  const {opening:a,closing:b}=point;
  return !!a&&!!b&&(a<b?time>=a&&time<b:time>=a||time<b);
}

export function schedule(point,scheduledAt,minutes,now=Date.now()){
  if(!scheduledAt)return null;
  need(point.modes.scheduled,409,'Предзаказ для этой точки отключён');
  const at=Date.parse(scheduledAt);
  need(Number.isFinite(at)&&at%600000===0,400,'Выберите время с шагом 10 минут');
  need(at>=now+minutes*60000&&at>now,409,'Выберите более позднее время. Нужно минимум '+minutes+' мин.');
  need(openNow(point,new Date(at)),409,'Выберите время в пределах работы точки '+point.opening+'–'+point.closing);
  // All supported branches use Europe/Moscow. iiko expects local wall time.
  return {at,completeBefore:new Date(at+10800000).toISOString().slice(0,23).replace('T',' ')};
}

export async function prepare(db,config,customer,channel,raw){
  const x=input.parse(raw);
  const guest=await one(db,'SELECT profile_encrypted,phone_encrypted FROM customers WHERE tenant_id=$1 AND id=$2',[tenant,customer]);
  need(guest?.profile_encrypted,409,'Войдите заново и укажите имя и фамилию.');
  const profile=unseal(guest.profile_encrypted,config.key);
  const {estimate,unavailable,menu,branch,brand,credentials,stops}=await verifyBasket(db,config,tenant,{...x,brandId});
  const p=branch.data,{organizationId,terminalGroupId}=p;
  need(p.modes[x.mode],409,'Способ получения недоступен');
  need(openNow(p),409,'Точка сейчас закрыта. Время работы '+p.opening+'–'+p.closing);
  need(!unavailable.length,409,'Сейчас недоступны позиции или добавки: '+estimate.lines.filter(l=>unavailable.includes(l.id)).map(l=>l.name).join(', '));
  const chosen=x.methodId??method,online=chosen!==method,kind=online?'Card':'Cash';
  const map=(await record(db,tenant,'paymentMapping',paymentMappingId(x.branchId,chosen)))?.data;
  const payment=(await record(db,tenant,'paymentMethod',chosen))?.data;
  need(payment?.enabled&&chosen===brandId+'-'+payment.type&&
    (!online||(channel==='app'&&(await bankModes(db,config)).includes(payment.type)))&&payment.brandId===brandId&&map?.enabled&&map[channel]&&map[x.mode]&&
    map.organizationId===organizationId&&map.iikoKind===kind,409,'Платежи для этой точки недоступны');
  const [settings,types]=await Promise.all([
    iikoRead('/api/1/organizations/settings',{organizationIds:[organizationId],parameters:['IsConfirmationEnabled','AddressFormatType','MarketingSourceRequiredInDelivery']},credentials),
    iikoRead('/api/1/payment_types',{organizationIds:[organizationId]},credentials)
  ]);
  const org=settings.organizations?.find(o=>o.id===organizationId);
  need(org?.isConfirmationEnabled===true&&!org.marketingSourceRequiredInDelivery,409,'Проверьте подтверждение заказов в iiko.');
  need(types.paymentTypes?.some(t=>t.id===map.iikoPaymentTypeId&&t.paymentTypeKind===kind&&t.isDeleted===false),409,'Сопоставление оплаты в iiko изменилось');
  const items=loyaltyItems(menu,x.items);
  let minutes=p.pickupMinutes||30;
  let fee=0,deliveryPoint,discountsInfo,discountMinor=0;
  if(x.mode==='delivery'){
    need(x.addressId&&org.addressFormatType==='City',409,'Уточните адрес доставки');
    const d=await deliveryEstimate(db,tenant,brandId,x.addressId,estimate.subtotalMinor,x.branchId,{config,menu,items:x.items,forOrder:true});
    need(d.branchId===x.branchId&&d.discountStatus!=='unavailable',409,'Обновите точку и условия доставки');
    need(estimate.subtotalMinor>=p.minimum,409,'Минимальная сумма доставки '+p.minimum/100+' ₽');
    minutes=d.minutes;fee=d.feeMinor;discountMinor=d.discountMinor;discountsInfo=d.discountsInfo;
    deliveryPoint=d.deliveryPoint;
    if(x.flat)deliveryPoint.address.flat=x.flat;
    if(d.service){
      need(!stops.some(s=>s.productId===d.service&&s.balance<1),409,'Услуга доставки временно недоступна');
      items.push({type:'Product',productId:d.service,positionId:d.servicePosition||id(),amount:1,price:d.baseFeeMinor/100});
    }else need(!fee,409,'Отсутствует услуга доставки');
  }
  const lift=liftService(x.mode,x.lift,stops);
  if(lift){
    need(!items.some(i=>i.productId===liftProduct),400,'Подъём уже добавлен');
    items.push(lift.item);
  }
  const total=estimate.subtotalMinor+fee+(lift?.line.sum??0);
  need(total===x.totalMinor,409,'Сумма изменилась. Проверьте корзину ещё раз.');
  const sum=items.reduce((s,i)=>s+i.price*i.amount+(i.modifiers||[]).reduce((a,m)=>a+m.price*m.amount,0),0);
  need(Math.abs(sum*100-discountMinor-total)<0.001&&items.every(i=>(i.modifiers||[]).every(m=>Math.abs(m.price*100-Math.round(m.price*100))<0.001)),409,'Не удалось сверить сумму заказа');
  const order={id:id(),phone:unseal(guest.phone_encrypted,config.key),menuId:String(brand.data.menuId),
    orderServiceType:x.mode==='pickup'?'DeliveryByClient':'DeliveryByCourier',
    customer:{type:'one-time',name:profile.firstName+' '+profile.lastName},
    comment:['Приборы: '+x.cutlery,x.comment].filter(Boolean).join('. '),items,
    payments:[{paymentTypeKind:kind,paymentTypeId:map.iikoPaymentTypeId,sum:total/100,isProcessedExternally:online}]};
  const planned=schedule(p,x.scheduledAt,minutes);
  if(planned)order.completeBefore=planned.completeBefore;
  if(discountsInfo)order.discountsInfo=discountsInfo;
  if(deliveryPoint)order.deliveryPoint=deliveryPoint;
  if(p.priceCategoryId||brand.data.priceCategoryId)order.priceCategoryId=p.priceCategoryId||brand.data.priceCategoryId;
  const guestDetails=seal({address:deliveryPoint?destination(deliveryPoint.address):p.address||p.name,
    comment:x.comment||'',cutlery:x.cutlery},config.key);
  const data={guestDetails,phoneHash:keyedHash(phone(order.phone),config.key),estimatedAt:minutes?Date.now()+minutes*60000:null,brandName:brand.data.name,branchName:p.name,organizationId,terminalGroupId,fulfillment:x.mode,
    methodName:payment.name||'Наличные',deliveryFeeMinor:fee,deliveryDiscountMinor:discountMinor,lines:estimate.lines.map(l=>({...l,productId:l.id,sum:l.totalMinor}))};
  if(lift)data.lines.push(lift.line);
  if(planned)Object.assign(data,{preorder:true,promisedAt:planned.at,estimatedAt:planned.at,scheduledAt:x.scheduledAt});
  return {total,data,minutes,credentials,body:{organizationId,terminalGroupId,createOrderSettings:{checkStopList:true},order}};
}

export function kitchenStatus(order,mode){
  const status=states[order?.status];
  if(mode!=='pickup'||status!=='preparing')return status;
  const items=(order.items||[]).filter(i=>!i.deleted);
  const completed=order.whenCookingCompleted;
  if(completed&&Number.isFinite(Date.parse(completed))&&Date.parse(completed)>0)return 'ready';
  if(items.length&&items.every(i=>['CookingCompleted','Served'].includes(i.status)))return 'ready';
  return status;
}

export async function reconcile(db,config,row){
  if(row.status!=='sending')return result(row);
  const {organizationId}=row.data;
  const integration=await record(db,tenant,'integration','iiko_'+brandId);
  let found;
  try{
    const reply=await iikoRead('/api/1/deliveries/by_id',{organizationId,orderIds:[row.id]},unseal(integration.data.secret,config.key));
    found=reply.orders?.find(r=>r.id===row.id&&r.organizationId===organizationId);
  }catch{ /* Keep the same ID for the next read. */ }
  if(!found){
    await db.query("UPDATE orders SET updated_at=now() WHERE id=$1 AND status='sending'",[row.id]);
    return result(row);
  }
  const status=found.creationStatus==='Error'?'rejected':found.creationStatus==='Success'&&kitchenStatus(found.order,row.data.fulfillment);
  if(!status){
    await db.query("UPDATE orders SET updated_at=now() WHERE id=$1 AND status='sending'",[row.id]);
    return result(row);
  }
  const final=!['rejected','cancelled'].includes(status)&&found.order&&Math.round(found.order.sum*100)!==row.total?'review':status;
  return db.transaction(async tx=>{
    const updated=await one(tx,`UPDATE orders SET status=$2,data=data||$3::jsonb,revision=revision+1,updated_at=now()
      WHERE id=$1 AND status='sending' RETURNING *`,[row.id,final,JSON.stringify({number:found.order?.number,cancellationReason:status==='cancelled'?(found.order?.cancelInfo?.cause?.name||null):null})]);
    if(updated)await event(tx,tenant,row.id,'iiko.'+final);
    return result(updated||await one(tx,'SELECT * FROM orders WHERE id=$1',[row.id]));
  });
}

export async function place(db,config,customer,channel,raw){
  need(eligible(config,customer,raw?.branchId),503,'Приём заказов ещё не включён.','live_orders_not_ready');
  const x=input.parse(raw),key='pilot:'+customer+':'+x.key,digest=hash(JSON.stringify(x));
  const lookup=()=>one(db,'SELECT * FROM orders WHERE tenant_id=$1 AND idempotency_key=$2',[tenant,key]);
  const replay=async row=>{
    need(row.request_hash===digest,409,'Состав заказа изменён. Сначала проверьте предыдущий заказ.');
    return reconcile(db,config,row);
  };
  const existing=await lookup();
  if(existing)return replay(existing);
  const pending=await checkBank(db,config,key,dispatch,false,digest);
  if(pending)return pending;
  const {total,data,body,minutes}=await prepare(db,config,customer,channel,x);
  // Commit before network I/O. After an ambiguous response only read by the original UUID.
  const row=await db.transaction(async tx=>{
    await one(tx,'SELECT id FROM customers WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[tenant,customer]);
    if(await one(tx,'SELECT id FROM orders WHERE tenant_id=$1 AND idempotency_key=$2',[tenant,key]))return null;
    need(!await one(tx,'SELECT idem FROM missing_checkout WHERE idem=$1 AND abandoned',[key]),409,
      'Срок отправки истёк. Проверьте корзину ещё раз.');
    need(!await one(tx,"SELECT id FROM orders WHERE tenant_id=$1 AND customer_id=$2 AND mode='live' AND status IN ('sending','review')",[tenant,customer]),409,'Предыдущий заказ ещё проверяется. Свяжитесь с рестораном.');
    const active=await one(tx,"SELECT idem FROM bank_checkout WHERE customer_id=$1 AND status IN ('initializing','pending')",[customer]);
    if(active?.idem===key)return {retry:true};
    need(!active,409,'Завершите или отмените предыдущую оплату.');
    const current=await one(tx,"SELECT accepting_orders FROM tenants WHERE id=$1",[tenant]);
    const now=await record(tx,tenant,'branch',x.branchId);
    need(current?.accepting_orders&&now?.data.active&&now.data.acceptingOrders&&now.data.modes[x.mode]&&
      now.data.organizationId===data.organizationId&&now.data.terminalGroupId===data.terminalGroupId&&openNow(now.data),
      409,'Точка приостановила приём заказов.');
    schedule(now.data,x.scheduledAt,x.mode==='pickup'?now.data.pickupMinutes||30:minutes);
    if(x.methodId&&x.methodId!==method)return reserveBank(tx,config,{customer,key,digest,total,data,body,sbp:x.methodId==='unagi-1-sbp'});
    const saved=await one(tx,`INSERT INTO orders(id,tenant_id,brand_id,branch_id,customer_id,idempotency_key,request_hash,status,payment_status,mode,data,total)
      VALUES($1,$2,$3,$4,$5,$6,$7,'sending','unpaid','live',$8::jsonb,$9) RETURNING *`,
      [body.order.id,tenant,brandId,x.branchId,customer,key,digest,JSON.stringify(data),total]);
    await enqueueSubmission(tx,config,saved,body);
    return saved;
  });
  if(!row)return replay(await lookup());
  if(row.retry)return checkBank(db,config,key,dispatch,false,digest);
  if(row.initialize)return startBank(db,config,row);
  return dispatch(db,config,row);
}

async function dispatch(db,config,row){
  const rejected=await sendSubmission(db,config,row);
  return reconcile(db,config,rejected||row);
}

// A 404 alone cannot release the app's key: the original POST may still be
// preparing the basket. Use the same customer lock as place() and permanently
// fence that exact key before offering to start a fresh checkout.
export async function resolveMissing(db,customer,key){
  const idem='pilot:'+customer+':'+key;
  return db.transaction(async tx=>{
    await one(tx,'SELECT id FROM customers WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[tenant,customer]);
    const saved=await one(tx,'SELECT * FROM orders WHERE tenant_id=$1 AND idempotency_key=$2',[tenant,idem]);
    if(saved)return result(saved);
    if(await one(tx,'SELECT id FROM bank_checkout WHERE idem=$1',[idem]))return {status:'sending'};
    const marker=await one(tx,`INSERT INTO missing_checkout(idem) VALUES($1)
      ON CONFLICT(idem) DO UPDATE SET abandoned=missing_checkout.abandoned OR
        missing_checkout.first_seen<=now()-interval '2 minutes' RETURNING abandoned`,[idem]);
    if(marker.abandoned)return {status:'rejected',id:key,reason:'not_submitted'};
    return null;
  });
}

export function registerCashPilot(app,db,config){
  const options={preHandler:app.customer,config:{rateLimit:{max:20,timeWindow:'1 minute'}}};
  const base='/api/public/:tenant/';
  function scope(req){
    need(req.params.tenant===tenant,503,'Приём заказов ещё не включён.','live_orders_not_ready');
    return [db,config,req.customer.customer_id,req.headers.authorization?'app':'site',req.body];
  }
  app.post(base+'orders',options,req=>place(...scope(req)));
  app.post(base+'orders/check',options,async req=>{
    const {total}=await prepare(...scope(req));
    return {totalMinor:total,enabled:eligible(config,req.customer.customer_id,req.body.branchId)};
  });
  app.post(base+'orders/status',options,async req=>{
    scope(req);
    const key=z.string().uuid().parse(req.body?.key);
    const row=await one(db,"SELECT * FROM orders WHERE tenant_id=$1 AND customer_id=$2 AND idempotency_key=$3 AND mode='live'",
      [tenant,req.customer.customer_id,'pilot:'+req.customer.customer_id+':'+key]);
    if(!row){
      const payment=await checkBank(db,config,'pilot:'+req.customer.customer_id+':'+key,dispatch,req.body.cancel===true);
      if(payment)return payment;
      const missing=await resolveMissing(db,req.customer.customer_id,key);
      if(missing)return missing;
    }
    need(row,404,'Заказ пока не найден. Проверьте статус ещё раз.');
    return reconcile(db,config,row);
  });
  if(!config.production)return;
  let checking;
  const bankTimer=setInterval(()=>{
    if(!checking)checking=pollBank(db,config,dispatch).catch(()=>console.warn('Bank polling failed')).finally(()=>{checking=null;});
  },10000);
  bankTimer.unref();
  app.addHook('onClose',async()=>{clearInterval(bankTimer);await checking;});
  let submitting;
  const recover=()=>{
    if(!submitting)submitting=recoverSubmission(db,config)
      .catch(()=>console.warn('Submission recovery deferred')).finally(()=>{submitting=null;});
  };
  const submissionTimer=setInterval(recover,5000);
  submissionTimer.unref();
  recover();
  app.addHook('onClose',async()=>{clearInterval(submissionTimer);await submitting;});
  let running;
  const timer=setInterval(()=>{
    if(!running)running=one(db,"SELECT * FROM orders WHERE tenant_id=$1 AND mode='live' AND status='sending' AND (created_at>now()-interval '30 minutes' OR updated_at<now()-interval '5 minutes') ORDER BY updated_at LIMIT 1",[tenant])
      .then(row=>row&&reconcile(db,config,row)).catch(()=>console.warn('Cash reconciliation unavailable')).finally(()=>{running=null;});
  },15000);
  timer.unref();
  app.addHook('onClose',async()=>{clearInterval(timer);await running;});
}
