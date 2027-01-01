import {rows,one,record} from './db.js';
import {phone,keyedHash,unseal,seal} from './security.js';
import {iikoOrderReader} from './providers.js';
import {states,kitchenStatus} from './order-status.js';
import {destination,courierContact} from './order-details.js';
import {fulfillmentTime,changed} from './tracking.js';

const day=ms=>new Date(ms+10800000).toISOString().slice(0,10);
const minor=value=>Number.isFinite(value)&&value>=0?Math.round(value*100):null;
export function cancelledItems(order){
  if(order.status!=='Cancelled'||order.sum!==0||!order.items?.length)return {};
  const amounts=order.items.map(i=>minor(i.resultSum??i.cost));
  const sum=amounts.reduce((a,b)=>a+b,0);
  return !amounts.includes(null)&&sum>0?{originalTotalMinor:sum,originalTotalSource:'items'}:{};
}

export function importedOrder(info,branch,brand,key,start){
  const o=info.order,created=fulfillmentTime(o?.whenCreated),promisedAt=fulfillmentTime(o?.completeBefore);
  if(info.creationStatus!=='Success'||!o||!created||(created<start&&(!promisedAt||promisedAt<start))||!states[o.status]||o.terminalGroupId!==branch.data.terminalGroupId||info.organizationId!==branch.data.organizationId)return null;
  const total=minor(o.sum);if(total===null||total>2147483647)return null;
  let phoneHash=null;try{phoneHash=keyedHash(phone(o.phone),key);}catch{}
  const mode=o.orderType?.orderServiceType==='DeliveryByClient'?'pickup':'delivery';
  const lines=(o.items||[]).filter(i=>!i.deleted).map(i=>({productId:i.product?.id||i.positionId,name:i.product?.name||'Блюдо',quantity:i.amount,sum:minor(i.resultSum??i.cost)??0}));
  const methods=[...new Set((o.payments||[]).map(p=>p.paymentType?.name).filter(Boolean))];
  return {id:info.id,created:new Date(created).toISOString(),status:kitchenStatus(o,mode),total,
    paymentStatus:minor(o.processedPaymentsSum)>=total&&total>0?'paid':'unpaid',
    data:{source:'iiko-import',...cancelledItems(o),phoneHash,organizationId:info.organizationId,terminalGroupId:o.terminalGroupId,
      cashTotalMinor:total,cashOnly:o.payments?.length===1&&o.payments[0].paymentType?.kind==='Cash'&&minor(o.payments[0].sum)===total&&o.processedPaymentsSum===0,
      assignedCourierId:o.courierInfo?.courier?.id?.toLowerCase()||null,courierContact:courierContact(o,mode,key),
      cancellationReason:o.status==='Cancelled'?(o.cancelInfo?.cause?.name||null):null,
      brandName:brand.data.name,branchName:branch.data.name,number:o.number,fulfillment:mode,methodName:methods.join(', ')||'Не указан',
      lines,delivery:0,refunded:0,confirmed:!!o.whenConfirmed||!!o.whenPrinted,promisedAt,
      preorder:!!promisedAt&&(o.isAsap===false||(o.isAsap==null&&day(promisedAt)>day(created))),checkedAt:Date.now(),
      staffDetails:seal({
        comment:o.comment||undefined,deliveryComment:o.deliveryPoint?.comment||undefined,
        cancelComment:o.cancelInfo?.comment||undefined,courier:o.courierInfo?.courier?.name||undefined,
        zone:typeof o.deliveryZone==='string'?o.deliveryZone:o.deliveryZone?.name,
        guests:o.guestsInfo?.count,asap:o.isAsap,source:o.sourceKey||undefined,marketing:o.marketingSource?.name,
        confirmed:fulfillmentTime(o.whenConfirmed),ready:fulfillmentTime(o.whenCookingCompleted),
        sent:fulfillmentTime(o.whenSended),actual:fulfillmentTime(o.whenDelivered),closed:fulfillmentTime(o.whenClosed),
        discount:Array.isArray(o.discounts)?o.discounts.reduce((sum,x)=>sum+(minor(x.sum)||0),0):undefined
      },key),
      guestDetails:seal({coordinates:o.deliveryPoint?.coordinates,name:[o.customer?.name,o.customer?.surname].filter(Boolean).join(' '),phone:typeof o.phone==='string'?o.phone:'',address:mode==='pickup'?branch.data.address:destination(o.deliveryPoint?.address)},key)}};
}
const DAY=86400000;
const midnight=value=>Date.parse(value+'T00:00:00+03:00');
const clock=ms=>new Date(ms+10800000).toISOString().slice(0,23).replace('T',' ');

// Split only oversized responses. Adjacent ranges include each millisecond exactly once.
async function readWindow(send,organizationIds,from,end){
  try{
    const reply=await send({organizationIds,deliveryDateFrom:clock(from),deliveryDateTo:clock(end-1)});
    if(!Array.isArray(reply.ordersByOrganizations))throw new Error('Invalid order response');
    return reply.ordersByOrganizations;
  }catch(error){
    if(error.code!=='iiko_order_limit'||end-from<=3600000)throw error;
    const middle=Math.floor((from+end)/2);
    return [...await readWindow(send,organizationIds,from,middle),...await readWindow(send,organizationIds,middle,end)];
  }
}

async function saveImport(db,tenant,brandId,branch,order,key){
  const {checkedAt,guestDetails,staffDetails,...values}=order.data;
  order.data.importHash=keyedHash(JSON.stringify([values,unseal(guestDetails,key),unseal(staffDetails,key)]),key);
  const customer=order.data.phoneHash?await one(db,'SELECT id FROM customers WHERE tenant_id=$1 AND phone_hash=$2',[tenant,order.data.phoneHash]):null;
  const saved=await one(db,`INSERT INTO orders(id,tenant_id,brand_id,branch_id,customer_id,idempotency_key,request_hash,status,payment_status,mode,data,total,created_at)
    VALUES($1,$2,$3,$4,$5,$6,$6,$7,$8,'live',$9::jsonb,$10,$11)
    ON CONFLICT(id) DO UPDATE SET branch_id=EXCLUDED.branch_id,customer_id=EXCLUDED.customer_id,status=EXCLUDED.status,payment_status=EXCLUDED.payment_status,data=EXCLUDED.data ||
      CASE WHEN EXCLUDED.status='cancelled' AND EXCLUDED.total=0 THEN
        CASE WHEN orders.total>0 THEN jsonb_build_object('originalTotalMinor',orders.total,'originalTotalSource','snapshot')
             WHEN orders.data->>'originalTotalMinor' IS NOT NULL THEN jsonb_build_object(
               'originalTotalMinor',orders.data->'originalTotalMinor','originalTotalSource',orders.data->'originalTotalSource')
             ELSE '{}'::jsonb END
      ELSE '{}'::jsonb END,total=EXCLUDED.total,revision=orders.revision+1,updated_at=now()
    WHERE orders.tenant_id=EXCLUDED.tenant_id AND orders.brand_id=EXCLUDED.brand_id AND orders.data->>'source'='iiko-import'
      AND (orders.data->>'importHash' IS DISTINCT FROM EXCLUDED.data->>'importHash'
        OR orders.customer_id IS DISTINCT FROM EXCLUDED.customer_id OR orders.status<>EXCLUDED.status
        OR orders.total<>EXCLUDED.total OR orders.payment_status<>EXCLUDED.payment_status OR orders.branch_id<>EXCLUDED.branch_id
        OR orders.status NOT IN ('closed','delivered','cancelled','rejected','completed')) RETURNING *`,
    [order.id,tenant,brandId,branch.id,customer?.id||null,'iiko-import:'+order.id,order.status,order.paymentStatus,JSON.stringify(order.data),order.total,order.created]);
  if(saved)changed(saved);
}

export async function syncIikoOrders(db,config,read){
  const branches=await rows(db,"SELECT * FROM records WHERE kind='branch' AND data->>'active'='true'");
  const groups=new Map(),startedAt=Date.now(),today=midnight(day(startedAt));
  for(const b of branches){
    if(!b.data.organizationId||!b.data.terminalGroupId)continue;
    const k=JSON.stringify([b.tenant_id,b.data.brandId]);
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(b);
  }
  for(const group of groups.values()){
    const tenant=group[0].tenant_id,brandId=group[0].data.brandId;
    const integration=await record(db,tenant,'integration','iiko_'+brandId),brand=await record(db,tenant,'brand',brandId);
    if(!integration?.data.secret||!brand?.data.active)continue;
    const orgs=new Map();
    for(const organization of new Set(group.map(b=>b.data.organizationId))){
      const stateId=brandId+':'+organization;
      await db.query(`INSERT INTO records(tenant_id,kind,id,data) VALUES($1,'orderImport',$2,$3::jsonb) ON CONFLICT DO NOTHING`,[tenant,stateId,JSON.stringify({start:day(today)})]);
      const {data}=await record(db,tenant,'orderImport',stateId);
      const start=midnight(data.start),since=data.lastSuccess?midnight(day(Date.parse(data.lastSuccess))):start;
      orgs.set(organization,{stateId,start,from:Math.max(start,Math.min(today-6*DAY,since))});
    }
    const ids=[...orgs.keys()],earliest=Math.min(...[...orgs.values()].map(s=>s.from));
    const days=[today];
    for(let i=1;i<=30;i++)days.push(today+i*DAY);
    for(let t=today-DAY;t>=earliest;t-=DAY)days.push(t);
    let failed=null,consecutive=0;
    try{
      const credentials=unseal(integration.data.secret,config.key);
      const send=read?body=>read('/api/1/deliveries/by_delivery_date_and_status',body,credentials):await iikoOrderReader(credentials);
      for(const date of days){
        const requested=ids.filter(id=>date>=orgs.get(id).from);
        try{
          for(const org of await readWindow(send,requested,date,date+DAY)){
            if(!requested.includes(org.organizationId))continue;
            if(!Array.isArray(org.orders))throw new Error('Invalid organization orders');
            for(const info of org.orders){
              if(info.organizationId!==org.organizationId)continue;
              const branch=group.find(x=>x.data.organizationId===org.organizationId&&x.data.terminalGroupId===info.order?.terminalGroupId);
              if(!branch)continue;
              const order=importedOrder(info,branch,brand,config.key,orgs.get(org.organizationId).start);
              if(order)await saveImport(db,tenant,brandId,branch,order,config.key);
            }
          }
          consecutive=0;
        }catch(error){
          failed??=day(date);
          console.warn('iiko order import failed',tenant,brandId,day(date),error.code||error.name);
          if(++consecutive>=3)break;
        }
      }
    }catch{failed='iiko';}
    const result=failed?{error:'Не удалось синхронизировать iiko',failedDay:failed==='iiko'?null:failed}:{lastSuccess:new Date(startedAt).toISOString(),error:null,failedDay:null};
    for(const {stateId} of orgs.values()){
      await db.query(`UPDATE records SET data=data||$3::jsonb WHERE tenant_id=$1 AND kind='orderImport' AND id=$2`,[tenant,stateId,JSON.stringify(result)]);
    }
  }
  await db.query(`UPDATE orders o SET customer_id=c.id,revision=o.revision+1,updated_at=now() FROM customers c WHERE o.tenant_id=c.tenant_id AND o.data->>'source'='iiko-import' AND o.data->>'phoneHash'=c.phone_hash AND o.customer_id IS DISTINCT FROM c.id`);
}
export function registerOrderImport(app,db,config){
  app.get('/api/admin/:tenant/order-import-status',async req=>{
    const tenant=await app.scope(req,['owner','manager','operator','analyst']);
    const includeAll=req?.query?.all==='yes';
    const result=await rows(db,`SELECT b.data->>'name' AS branch,s.data->>'lastSuccess' AS synced,s.data->>'failedDay' AS failed,
        (s.data->>'error' IS NOT NULL OR COALESCE((s.data->>'lastSuccess')::timestamptz,s.created_at)<now()-interval '15 minutes') AS warning
      FROM records b JOIN records s ON s.tenant_id=b.tenant_id AND s.kind='orderImport'
        AND s.id=(b.data->>'brandId')||':'||(b.data->>'organizationId')
      WHERE b.tenant_id=$1 AND b.kind='branch' AND b.data->>'active'='true'
    `,[tenant]);
    return includeAll?result:result.filter(r=>r.warning).map(({warning,...rest})=>rest);
  });
  if(!config.production)return;
  let running;
  const tick=()=>{if(!running)running=syncIikoOrders(db,config).catch(()=>console.warn('Order import failed')).finally(()=>{running=null;});};
  const timer=setInterval(tick,300000);timer.unref();tick();
  app.addHook('onClose',async()=>{clearInterval(timer);await running;});
}
