import {adminOrderView,paymentReview} from './admin-orders.js';
import {lastFix,etaMinutes} from './courier-operations.js';
import {orderDetails,refreshDetails} from './order-details.js';
import {one,rows,record} from './db.js';
import {unseal} from './security.js';
import {iikoRead} from './providers.js';
import {EventEmitter} from 'node:events';

const changes=new EventEmitter();
export function changed(row){changes.emit(row.tenant_id+'/'+row.customer_id);}
export function fulfillmentTime(value){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(\.\d+)?$/.test(value))return null;
  // All supported branches currently use Europe/Moscow.
  const millis=Date.parse(value.replace(' ','T')+'+03:00');
  return Number.isFinite(millis)?millis:null;
}
export function summary(row,now=Date.now()){
  const d=row.data,ready=row.status==='ready'&&d.fulfillment==='pickup';
  const active=!['closed','cancelled','delivered','rejected'].includes(row.status);
  const due=active&&!ready?(d.promisedAt||d.estimatedAt||null):null;
  return {id:row.id,status:row.status,number:d.number||row.id.slice(0,8),branch:d.branchName,mode:d.fulfillment,
    phone:row.phone||'',due,estimate:!d.promisedAt,active,late:!!due&&due<now,
    stale:active&&(!d.checkedAt||now-d.checkedAt>90000)};
}
const selection=`SELECT o.*,b.data->>'contactPhone' AS phone FROM orders o LEFT JOIN records b
  ON b.tenant_id=o.tenant_id AND b.kind='branch' AND b.id=o.branch_id WHERE o.mode='live'`;
const active="o.status NOT IN ('cancelled','rejected','delivered','closed')";
async function snapshot(db,c,key){
  const found=await rows(db,selection+` AND o.tenant_id=$1 AND o.customer_id=$2 AND
    (${active} OR o.updated_at>now()-interval '6 hours') ORDER BY (${active}) DESC,o.created_at DESC LIMIT 10`,[c.tenant_id,c.customer_id]);
  const ahead=new Map(),positions=new Map();
  for(const r of found){
    if(r.status!=='delivering'||!r.data.assignedCourierId||summary(r).stale)continue;
    const stops=await rows(db,`SELECT o.id,c.route,c.position_encrypted,o.data->>'checkedAt' AS checked
      FROM courier_accounts c JOIN orders o ON o.tenant_id=c.tenant_id AND o.branch_id=c.branch_id
      AND o.data->>'assignedCourierId'=c.iiko_id AND o.data->>'fulfillment'='delivery'
      WHERE c.tenant_id=$1 AND c.branch_id=$2 AND c.iiko_id=$3 AND c.active AND c.started_at IS NOT NULL
      AND c.session_until>now() AND c.last_seen>now()-interval '2 minutes' AND o.mode='live' AND o.status='delivering'`,[r.tenant_id,r.branch_id,r.data.assignedCourierId]);
    const route=stops[0]?.route||[];
    if(stops.length===1&&stops[0].id===r.id){
      const fix=lastFix(stops[0].position_encrypted,key,r.id);
      if(fix)positions.set(r.id,fix);
    }
    if(stops.some(x=>x.id===r.id)&&route.includes(r.id)&&stops.every(x=>route.includes(x.id)&&Math.abs(Date.now()-Number(x.checked))<90000)){
      ahead.set(r.id,stops.filter(x=>route.indexOf(x.id)<route.indexOf(r.id)).length);
    }
  }
  const orders=found.map(r=>{
    const item=summary(r);
    if(!item.active)return {...item,phone:''};
    const courierPhone=item.mode==='delivery'&&item.status==='delivering'&&!item.stale&&r.data.courierContact
      ?unseal(r.data.courierContact,key).number:'';
    const position=positions.get(r.id);
    return {...item,position,etaMinutes:etaMinutes(position,orderDetails(r.data,key).coordinates),stopsAhead:ahead.get(r.id),phone:'',courierPhone,address:orderDetails(r.data,key).address,total:r.total,method:r.data.methodName};
  });
  return {orders,version:found.map(r=>r.id+':'+r.revision+(positions.has(r.id)?':gps'+positions.get(r.id).at:'')+(ahead.has(r.id)?':'+ahead.get(r.id):'')).join(',')};
}
export function registerTracking(app,db,config,apply){
  app.get('/api/public/:tenant/orders/active',{preHandler:app.customer},async(req,reply)=>{
    const customer=req.customer;
    const data=await snapshot(db,customer,config.key);
    if(!data.orders.some(o=>o.active)||!req.headers.authorization||req.headers['x-order-version']!==data.version)return data;
    const key=customer.tenant_id+'/'+customer.customer_id;
    await new Promise(resolve=>{
      const timer=setTimeout(done,18000);
      function done(){clearTimeout(timer);changes.off(key,done);reply.raw.off('close',done);resolve();}
      changes.once(key,done);reply.raw.once('close',done);
    });
    await app.customer(req);
    return snapshot(db,customer,config.key);
  });
  app.get('/api/admin/:tenant/delays',async req=>{
    const tenant=await app.scope(req,['owner','manager','operator']);
    const orders=await rows(db,`SELECT o.*,c.profile_encrypted,c.phone_encrypted,
        CASE WHEN o.status='sending' AND o.created_at<now()-interval '2 minutes' THEN 'Проверить отправку в iiko'
          WHEN o.status='review' AND o.data->>'submissionExpired'='true' THEN 'Заказ не отправлен в iiko'
          WHEN o.status='review' THEN 'Проверить сумму в iiko' END AS attention, b.status AS bank_status
      FROM orders o
      LEFT JOIN customers c ON c.tenant_id=o.tenant_id AND c.id=o.customer_id
      LEFT JOIN bank_checkout b ON b.id=o.id
      WHERE o.mode='live' AND o.tenant_id=$1 AND (${active} OR
        (b.status='submitted' AND o.status IN ('cancelled','rejected') AND o.payment_status='paid'))`,[tenant]);
    return orders.flatMap(row=>{
      const {id,number,branch,due,mode,late,stale}=summary(row);
      const attention=row.attention||paymentReview(row)?.title;
      if(attention)return [{id,number,branch,mode,attention,due:0,customer:adminOrderView(row,config.key).customer}];
      if(!late||stale)return [];
      return [{id,number,branch,due,mode,customer:adminOrderView(row,config.key).customer}];
    }).sort((a,b)=>a.due-b.due);
  });
  if(!config.production)return;
  let running;
  const tick=()=>{if(!running)running=syncTracking(db,config,apply).catch(()=>console.warn('Tracking unavailable')).finally(()=>{running=null;});};
  const timer=setInterval(tick,15000);timer.unref();tick();
  app.addHook('onClose',async()=>{clearInterval(timer);await running;});
}

export async function syncTracking(db,config,apply){
  const all=await rows(db,selection+` AND ${active} AND (o.created_at>now()-interval '48 hours'
    OR (o.data->>'promisedAt')::bigint BETWEEN $1 AND $2) ORDER BY o.created_at DESC`,[Date.now()-86400000,Date.now()+86400000]);
  const batches=new Map();
  for(const row of all){
    const key=JSON.stringify([row.tenant_id,row.brand_id,row.data.organizationId]);
    if(!batches.has(key))batches.set(key,[]);
    batches.get(key).push(row);
  }
  for(const group of batches.values()){
    const first=group[0],organizationId=first.data.organizationId;
    try{
      const integration=await record(db,first.tenant_id,'integration','iiko_'+first.brand_id);
      const auth=unseal(integration.data.secret,config.key);
      for(let i=0;i<group.length;i+=40){
        const batch=group.slice(i,i+40);
        const reply=await iikoRead('/api/1/deliveries/by_id',{organizationId,orderIds:batch.map(r=>r.id)},auth);
        for(const row of batch){
          const remote=reply.orders?.find(r=>r.organizationId===organizationId&&r.id===row.id&&r.creationStatus==='Success');
          if(remote?.order)await apply(db,row,remote.order,refreshDetails(row.data,remote.order,config.key));
        }
      }
    }catch{console.warn('Order tracking deferred',first.tenant_id,first.branch_id);}
  }
}
