import {GoogleAuth} from 'google-auth-library';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {one,rows} from './db.js';
import {need,hash,seal,unseal,keyedHash,phone} from './security.js';

const project=process.env.FCM_PROJECT_ID;
const auth=new GoogleAuth({scopes:['https://www.googleapis.com/auth/firebase.messaging']});
const consent=z.object({token:z.string().min(32).max(4096),orders:z.boolean(),marketing:z.boolean(),loyalty:z.boolean()}).strict();
const campaign=z.object({title:z.string().trim().min(1).max(80),body:z.string().trim().min(1).max(250),
 audience:z.enum(['all','new','regular','inactive','personal']),phone:z.string().max(30).optional(),due:z.string().datetime().optional()}).strict();
const labels={preparing:'Заказ готовится',review:'Сумма уточняется',unconfirmed:'Ожидает подтверждения',created:'Заказ создан',accepted:'Заказ принят',cooking:'Готовим',ready:'Заказ готов',delivering:'Заказ в пути',delivered:'Заказ доставлен',closed:'Заказ завершён',cancelled:'Заказ отменён',rejected:'Заказ отклонён'};
async function customer(db,tenant,value,key){
 const row=await one(db,'SELECT id FROM customers WHERE tenant_id=$1 AND phone_hash=$2',[tenant,keyedHash(phone(value),key)]);
 need(row,404,'Покупатель не найден');return row.id;
}
export function registerPush(app,db,config){
 const path='/api/admin/:tenant/push';
 const scope=req=>app.scope(req,['owner','manager']);
 app.post('/api/public/:tenant/auth/push',{preHandler:app.customer},async req=>{
  const p=consent.parse(req.body);
  await db.query(`INSERT INTO push_devices(token_id,secret,session_id,orders,marketing,loyalty)
   VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(token_id) DO UPDATE SET session_id=excluded.session_id,
   orders=excluded.orders,marketing=excluded.marketing,loyalty=excluded.loyalty,updated_at=now()`,
   [hash(p.token),seal(p.token,config.key),req.guestHash,p.orders,p.marketing,p.loyalty]);
  return {enabled:!!project};
 });
 app.get(path,async req=>({enabled:!!project,jobs:await rows(db,`SELECT j.id,j.title,j.due,j.audience,j.cancelled,j.expanded,
 count(d.device) AS total,count(*) FILTER(WHERE d.state='sent') AS sent,count(*) FILTER(WHERE d.state='failed') AS failed
 FROM push_jobs j LEFT JOIN push_delivery d ON d.job=j.id WHERE j.tenant_id=$1 AND j.kind='marketing'
 GROUP BY j.id ORDER BY j.created_at DESC LIMIT 100`,[await scope(req)])}));
 app.post(path+'/preview',async req=>{
  const t=await scope(req),p=campaign.parse(req.body);
  const target=p.audience==='personal'?await customer(db,t,p.phone,config.key):null;
  return one(db,`SELECT count(*)::int AS devices,count(DISTINCT s.customer_id)::int AS guests
   FROM (SELECT $1::text AS tenant_id,$2::text AS audience,$3::text AS target,'marketing' AS kind) j
   CROSS JOIN push_devices v JOIN customer_sessions s ON s.token_hash=v.session_id
   WHERE ${allowed} AND ${audienceFilter}`,[t,p.audience,target]);
 });
 app.post(path,async req=>{
  const t=await scope(req),p=campaign.parse(req.body);
  const target=p.audience==='personal'?await customer(db,t,p.phone,config.key):null;
  need(!p.due||Date.parse(p.due)>Date.now()-60000,400,'Укажите будущее время');
  const id=randomUUID();
  await db.query(`INSERT INTO push_jobs VALUES($1,$2,'marketing',$3,$4,$5,$6,$7)`,[id,t,p.title,p.body,p.audience,target,p.due||new Date()]);
  return {id};
 });
 app.post(path+'/:id/cancel',async req=>{
  const t=await scope(req);
  await db.query("UPDATE push_jobs SET cancelled=true WHERE tenant_id=$1 AND id=$2 AND kind='marketing'",[t,req.params.id]);
  return {ok:true};
 });
 // Trusted adapter forwards confirmed loyalty events, never client-supplied balances.
 app.post('/api/public/:tenant/loyalty-events',async req=>{
  const key=process.env.UNAGI_LOYALTY_EVENT_KEY;
  need(key?.length>=32 && req.params.tenant==='unagi' && hash(req.headers.authorization)===hash('Bearer '+key),403,'Нет доступа');
  const p=z.object({id:z.string().min(1).max(128),phone:z.string().max(30),type:z.enum(['credit','debit','expiry','expired','tier']),value:z.string().trim().min(1).max(80)}).strict().parse(req.body);
  const title={credit:'Начислены бонусы',debit:'Списаны бонусы',expiry:'Скоро сгорят бонусы',expired:'Бонусы сгорели',tier:'Новый уровень лояльности'}[p.type];
  const target=await customer(db,'unagi',p.phone,config.key);
  await db.query(`INSERT INTO push_jobs VALUES($1,'unagi','loyalty',$2,$3,'personal',$4,now()) ON CONFLICT DO NOTHING`,['loyalty:'+hash(p.id),title,p.value,target]);
  return {ok:true};
 });
}
const audienceFilter=`(j.audience IN ('personal','all') OR
    (SELECT CASE j.audience WHEN 'new' THEN count(*)=0 WHEN 'regular' THEN count(*)>=3
     WHEN 'inactive' THEN max(created_at)<now()-interval '30 days' END FROM orders
     WHERE tenant_id=j.tenant_id AND customer_id=s.customer_id AND mode='live' AND status IN ('closed','delivered')))`;
const allowed=`s.expires_at>now() AND s.tenant_id=j.tenant_id AND (j.target IS NULL OR j.target=s.customer_id)
 AND CASE j.kind WHEN 'orders' THEN v.orders WHEN 'marketing' THEN v.marketing WHEN 'loyalty' THEN v.loyalty ELSE false END`;
async function fcm(token,data){
 const client=await auth.getClient();
 try{
  await client.request({url:'https://fcm.googleapis.com/v1/projects/'+encodeURIComponent(project)+'/messages:send',method:'POST',
   timeout:10000,retry:false,data:{message:{token,data,android:{priority:'HIGH',ttl:'3600s'}}}});
  return 'sent';
 }catch(e){if(e.response?.data?.error?.details?.some(x=>x.errorCode==='UNREGISTERED'))return 'invalid';throw e;}
}
export async function dispatch(db,config,send=fcm){
 if(!project&&send===fcm)return;
 await db.transaction(async tx=>{
  const j=await one(tx,`SELECT id FROM push_jobs WHERE NOT expanded AND NOT cancelled AND due<=now() ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED`);
  if(!j)return;
  await tx.query(`INSERT INTO push_delivery(job,device,session_id)
   SELECT j.id,v.token_id,v.session_id FROM push_jobs j CROSS JOIN push_devices v JOIN customer_sessions s ON s.token_hash=v.session_id
   WHERE j.id=$1 AND ${allowed} AND ${audienceFilter}`,[j.id]);
  await tx.query('UPDATE push_jobs SET expanded=true WHERE id=$1',[j.id]);
 });
 const batch=await rows(db,`WITH picked AS (SELECT job,device FROM push_delivery WHERE state='pending' AND retry<=now()
 ORDER BY retry LIMIT 20 FOR UPDATE SKIP LOCKED)
 UPDATE push_delivery d SET retry=now()+interval '2 minutes',tries=tries+1 FROM picked p
 WHERE p.job=d.job AND p.device=d.device RETURNING d.*`);
 await Promise.all(batch.map(async d=>{
  const args=[d.job,d.device];
  const r=await one(db,`SELECT j.*,v.secret FROM push_jobs j CROSS JOIN push_devices v JOIN customer_sessions s ON s.token_hash=v.session_id
   WHERE j.id=$1 AND v.token_id=$2 AND s.token_hash=$3 AND NOT j.cancelled AND j.due>now()-interval '24 hours' AND ${allowed}`,[...args,d.session_id]);
  let state='skipped';
  if(r)try{
   state=await send(unseal(r.secret,config.key),{id:r.id,kind:r.kind,title:r.title,session:d.session_id,
    ...(r.kind==='orders'?{order:r.id.slice(6,-37),status:r.body}:{}),
    body:r.kind==='orders'?(labels[r.body]||'Изменился статус заказа'):r.body});
   if(state==='invalid'){await db.query('DELETE FROM push_devices WHERE token_id=$1 AND session_id=$2',[d.device,d.session_id]);return;}
  }catch{state=d.tries>=5?'failed':'pending';}
  await db.query("UPDATE push_delivery SET state=$3,retry=now()+interval '30 seconds'*tries WHERE job=$1 AND device=$2",[...args,state]);
 }));
}
