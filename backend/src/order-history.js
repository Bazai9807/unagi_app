import {registerTracking,changed as notifyTracking,fulfillmentTime} from './tracking.js';
import {orderDetails,refreshDetails} from './order-details.js';
import {z} from 'zod';
import {one,rows,record} from './db.js';
import {need,unseal} from './security.js';
import {event} from './audit.js';
import {iikoRead,cancellationClient} from './providers.js';
import {states,kitchenStatus} from './order-status.js';

const terminal=['closed','cancelled','rejected'];
const liveOrder=(reply,row)=>reply?.orders?.find(x=>x.id===row.id&&x.organizationId===row.data.organizationId&&x.creationStatus==='Success')?.order;
const beforeConfirmation=o=>o?.status==='Unconfirmed'&&!o.whenConfirmed&&!o.whenPrinted&&!o.cancelInfo;
async function credentials(db,config,row){
  const link=await record(db,row.tenant_id,'integration','iiko_'+row.brand_id);
  need(link?.data.secret,409,'Нет связи с рестораном');
  return unseal(link.data.secret,config.key);
}

async function apply(db,row,order,patch={}){
  let status=kitchenStatus(order,row.data.fulfillment);
  if(!status||terminal.includes(row.status))return row;
  // The tracking / history workers must not bypass or clear the checkout
  // amount check while the initial iiko response is being reconciled.
  if(row.status==='review'&&status!=='cancelled')return row;
  if(row.status==='sending'&&status!=='cancelled'&&Math.round(order.sum*100)!==row.total)status='review';
  const confirmed=!!row.data.confirmed||!!order.whenConfirmed||!['unconfirmed','cancelled'].includes(status);
  const promisedAt=fulfillmentTime(order.completeBefore)||row.data.promisedAt||null;
  const next={...row.data,cancellationReason:status==='cancelled'?(order.cancelInfo?.cause?.name||null):null,promisedAt,...patch,confirmed,number:order.number??row.data.number};
  if(status!=='unconfirmed'){delete next.cancelPending;delete next.cancelCommand;}
  if(Date.now()-(next.checkedAt||0)>45000||status!==row.status)next.checkedAt=Date.now();
  if(status===row.status&&Object.keys(next).every(k=>next[k]===row.data[k])&&Object.keys(next).length===Object.keys(row.data).length)return row;
  const saved=await db.transaction(async tx=>{
    const changed=await one(tx,`UPDATE orders SET status=$2,data=$3::jsonb,revision=revision+1,updated_at=now()
      WHERE id=$1 AND revision=$4 AND mode='live' RETURNING *`,[row.id,status,JSON.stringify(next),row.revision]);
    if(changed&&row.status!==status)await event(tx,row.tenant_id,row.id,'iiko.'+status);
    return changed||await one(tx,'SELECT * FROM orders WHERE id=$1',[row.id]);
  });
  if(saved.status!==row.status||saved.data.promisedAt!==row.data.promisedAt)notifyTracking(saved);
  return saved;
}

function view(row,fresh){
  const d=row.data;
  return {id:row.id,number:d.number,created:row.created_at,status:row.status,branch:d.branchName,
    mode:d.fulfillment,method:d.methodName,total:row.total,fee:d.deliveryFeeMinor,discount:d.deliveryDiscountMinor,
    lines:d.lines.map(({name,quantity,sum})=>({name,quantity,sum})),
    stale:!fresh&&!terminal.includes(row.status),pending:!!d.cancelPending,
    canCancel:d.source!=='iiko-import'&&!!fresh&&beforeConfirmation(fresh)&&row.status==='unconfirmed'&&!d.confirmed&&!d.cancelPending&&
      row.payment_status==='unpaid'&&d.methodName==='Наличные'};
}

export async function history(db,config,customer,before){
  const list=await rows(db,`SELECT * FROM orders WHERE tenant_id=$1 AND customer_id=$2 AND mode='live'
    AND ($3::text IS NULL OR (created_at,id)<(SELECT created_at,id FROM orders WHERE id=$3 AND tenant_id=$1 AND customer_id=$2 AND mode='live'))
    ORDER BY created_at DESC,id DESC LIMIT 11`,[customer.tenant_id,customer.customer_id,before||null]);
  const page=list.slice(0,10),groups=new Map();
  for(const row of page){
    if(terminal.includes(row.status))continue;
    const k=row.brand_id+':'+row.data.organizationId;
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(row);
  }
  const output=new Map();
  for(const group of groups.values()){
    const organizationId=group[0].data.organizationId;
    try{
      const auth=await credentials(db,config,group[0]);
      const reply=await iikoRead('/api/1/deliveries/by_id',{organizationId,orderIds:group.map(r=>r.id)},auth);
      for(const row of group){
        const fresh=liveOrder(reply,row);
        if(!fresh)continue;
        const patch=refreshDetails(row.data,fresh,config.key);
        if(row.data.cancelPending&&row.data.cancelCommand&&beforeConfirmation(fresh)){
          const command=await iikoRead('/api/1/commands/status',{organizationId,correlationId:row.data.cancelCommand},auth);
          if(command.state==='Error'){patch.cancelPending=false;patch.cancelCommand=null;}
        }
        const updated=await apply(db,row,fresh,patch);
        row.data=updated.data;
        output.set(row.id,view(updated,fresh));
      }
    }catch{ /* Return the stored status with cancellation disabled. */ }
  }
  return {orders:page.map(row=>{
    const item=output.get(row.id)||view(row);
    return {...item,...orderDetails(row.data,config.key),due:row.data.promisedAt||row.data.estimatedAt};
  }),next:list.length>10?page.at(-1).id:null};
}

export async function cancelOrder(db,config,customer,id){
  const args=[customer.tenant_id,customer.customer_id,id];
  const row=await one(db,"SELECT * FROM orders WHERE tenant_id=$1 AND customer_id=$2 AND id=$3 AND mode='live'",args);
  need(row,404,'Заказ не найден');
  if(row.status==='cancelled'||row.data.cancelPending)return view(row);
  need(row.data.source!=='iiko-import',409,'Для отмены заказа обратитесь в ресторан');
  need(row.status==='unconfirmed'&&!row.data.confirmed&&row.payment_status==='unpaid'&&row.data.methodName==='Наличные',
    409,'Отменить можно только неподтверждённый заказ.');
  const api=await (config.cancelClient||cancellationClient)(await credentials(db,config,row),row.data.organizationId);
  const claimed=await one(db,`UPDATE orders SET data=data||'{"cancelPending":true}'::jsonb,revision=revision+1,updated_at=now()
    WHERE tenant_id=$1 AND customer_id=$2 AND id=$3 AND revision=$4 AND status='unconfirmed' RETURNING *`,[...args,row.revision]);
  need(claimed,409,'Статус изменился. Обновите историю.');
  let latest;
  try{latest=liveOrder(await api.read(id),claimed);}catch{}
  if(!beforeConfirmation(latest)){
    if(latest&&states[latest.status])await apply(db,claimed,latest,{cancelPending:false});
    else await db.query("UPDATE orders SET data=data-'cancelPending',revision=revision+1 WHERE id=$1 AND revision=$2",[id,claimed.revision]);
    need(false,409,latest?'Статус заказа изменился. Отмена недоступна.':'Не удалось проверить статус. Попробуйте позже.');
  }
  let command;
  try{command=await api.cancel(id);}catch(error){
    if(error.code==='provider_error'){
      await db.query("UPDATE orders SET data=data-'cancelPending',revision=revision+1 WHERE id=$1 AND revision=$2",[id,claimed.revision]);
      need(false,409,'iiko отклонила отмену. Позвоните в ресторан.');
    }
  }
  if(command?.correlationId)await db.query("UPDATE orders SET data=data||$2::jsonb,revision=revision+1 WHERE id=$1 AND data->>'cancelPending'='true'",[id,JSON.stringify({cancelCommand:command.correlationId})]);
  await event(db,row.tenant_id,id,'customer.cancel_requested');
  return view(claimed);
}

export function registerHistory(app,db,config){
  registerTracking(app,db,config,apply);
  const opts={preHandler:app.customer,config:{rateLimit:{max:30,timeWindow:'1 minute'}}};
  app.post('/api/public/:tenant/orders/history',opts,req=>history(db,config,req.customer,z.string().uuid().nullish().parse(req.body?.before)));
  app.post('/api/public/:tenant/orders/cancel',opts,req=>cancelOrder(db,config,req.customer,z.string().uuid().parse(req.body?.id)));
}
