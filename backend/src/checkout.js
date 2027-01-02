import {z} from 'zod';
import {one,record} from './db.js';
import {need,unseal,hash} from './security.js';
import {event} from './audit.js';
import {iikoRead} from './providers.js';
import {reserveBank,startBank,checkBank,pollBank} from './bank-checkout.js';
import {enqueueSubmission,sendSubmission,recoverSubmission} from './order-submission.js';
import {tenant,brandId,method,input,eligible,openNow,schedule} from './checkout-rules.js';
import {kitchenStatus} from './order-status.js';
import {prepare} from './checkout-quote.js';

const result=row=>({id:row.id,status:row.status,totalMinor:row.total,number:row.data.number});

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

export async function place(db,config,customer,channel,raw,call){
  need(eligible(config,customer,raw?.branchId),503,'Приём заказов ещё не включён.','live_orders_not_ready');
  const x=input.parse(raw),key=call?'mango:'+call.entry:'pilot:'+customer+':'+x.key,digest=hash(JSON.stringify(call?[x,call.name,customer]:x));
  const lookup=()=>one(db,'SELECT * FROM orders WHERE tenant_id=$1 AND idempotency_key=$2',[tenant,key]);
  const replay=async row=>{
    need(row.request_hash===digest,409,'Состав заказа изменён. Сначала проверьте предыдущий заказ.');
    return reconcile(db,config,row);
  };
  const existing=await lookup();
  if(existing)return replay(existing);
  const pending=await checkBank(db,config,key,dispatch,false,digest);
  if(pending)return pending;
  const {total,data,body,minutes}=await prepare(db,config,customer,channel,x,call?.name);
  if(call)Object.assign(data,{source:'mango',operatorId:call.actor});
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

export function registerCheckout(app,db,config){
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
      .then(row=>row&&reconcile(db,config,row)).catch(()=>console.warn('Order reconciliation unavailable')).finally(()=>{running=null;});
  },15000);
  timer.unref();
  app.addHook('onClose',async()=>{clearInterval(timer);await running;});
}
