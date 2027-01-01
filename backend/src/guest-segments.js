import {z} from 'zod';
import {one,rows} from './db.js';
import {id,keyedHash,phone,need,seal,unseal} from './security.js';
import {audit} from './audit.js';

const metrics={orders:'orders',total:'total/100.0',average:'average/100.0',days:'days',delivery:'delivery',pickup:'pickup',cancelled:'cancelled',recent:'recent'};
const operators={gte:'>=',lte:'<=',eq:'='};
const rule=z.union([
  z.object({field:z.enum(Object.keys(metrics)),op:z.enum(Object.keys(operators)),value:z.number().min(0).max(1e10)}),
  z.object({field:z.enum(['registered','iiko']),value:z.boolean()}),
  z.object({field:z.enum(['branch','product','payment','brand']),value:z.string().trim().min(1).max(180)}),
  z.object({field:z.enum(['first','last']),op:z.enum(['gte','lte','eq']),value:z.string().date()})
]);
export const definition=z.object({match:z.enum(['all','any']),rules:z.array(rule).min(1).max(20)});
const segment=z.object({name:z.string().trim().min(1).max(80),definition,revision:z.number().int().positive().optional()});
const options=z.object({
  page:z.coerce.number().int().positive().max(1000000).default(1),
  registered:z.enum(['yes','no','']).default(''),number:z.string().max(30).default(''),
  sort:z.enum(['last','orders','total','average','first']).default('last'),
  segmentView:z.boolean().default(false),definition:definition.optional()
});

export async function syncGuests(db){
  await db.transaction(async tx=>{
    await tx.query('INSERT INTO guest_sync(tenant_id) SELECT id FROM tenants ON CONFLICT DO NOTHING');
    const due=await rows(tx,`SELECT tenant_id FROM guest_sync WHERE last_run IS NULL OR
      last_run+minutes*interval '1 minute'<=now() FOR UPDATE SKIP LOCKED`);
    for(const {tenant_id:t} of due){
      const stats=await one(tx,`WITH fresh AS (UPDATE iiko_guests SET visible=true WHERE tenant_id=$1 AND NOT visible RETURNING 1)
        UPDATE guest_sync SET last_run=now(),added=(SELECT count(*) FROM fresh) WHERE tenant_id=$1 RETURNING added`,[t]);
      await tx.query(`INSERT INTO records(tenant_id,kind,id,data) VALUES($1,'guestSyncHistory','recent',jsonb_build_object('log',jsonb_build_array(jsonb_build_object('created_at',now(),'added',$2::int))))
        ON CONFLICT(tenant_id,kind,id) DO UPDATE SET data=jsonb_build_object('log',((excluded.data->'log')||(records.data->'log'))-10),updated_at=now()`,[t,stats.added]);
    }
  });
}

const historySql=`
    SELECT coalesce(c.phone_hash,o.data->>'phoneHash') AS h,o.created_at,o.total,o.branch_id,o.brand_id,o.data,
      o.status IN ('closed','delivered','completed') AS done,o.status,o.id,false AS archived
    FROM orders o LEFT JOIN customers c ON c.tenant_id=o.tenant_id AND c.id=o.customer_id
    WHERE o.tenant_id=$1 AND o.mode='live'
    UNION ALL
    SELECT a.phone_hash,a.created_at,a.total,a.branch_id,a.brand_id,a.data,a.status='closed',a.status,a.id,true
    FROM guest_order_archive a WHERE a.tenant_id=$1
      AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.tenant_id=a.tenant_id AND o.id=a.id AND o.mode='live')`;

function guestPhone(raw){
  const value=raw.trim();
  return /^\+\d{10,15}$/.test(value)?value:phone(value);
}

async function guestOrders(db,t,body,key){
  const {token,page}=z.object({token:z.string().max(800),page:z.number().int().positive().max(100000)}).parse(body);
  let ref;
  try{ref=unseal(token,key);}catch{need(false,400,'Некорректная ссылка на гостя');}
  need(ref?.guestTenant===t&&typeof ref.hash==='string',403,'Нет доступа к гостю');
  const orders=await rows(db,`WITH history AS NOT MATERIALIZED (${historySql}), selected AS (
    SELECT id,created_at,status,total::float8 AS total,archived,branch_id,brand_id,data,
      count(*) OVER()::int AS count
    FROM history WHERE h=$2 ORDER BY created_at DESC,id LIMIT 10 OFFSET $3
  )
  SELECT s.*,d.encrypted,b.data->>'address' AS point_address,br.data->>'name' AS brand,
    live.payment_status,c.phone_encrypted,c.profile_encrypted
  FROM selected s
  LEFT JOIN guest_order_details d ON d.tenant_id=$1 AND d.order_id=s.id AND d.phone_hash=$2
  LEFT JOIN records b ON b.tenant_id=$1 AND b.kind='branch' AND b.id=s.branch_id
  LEFT JOIN records br ON br.tenant_id=$1 AND br.kind='brand' AND br.id=s.brand_id
  LEFT JOIN orders live ON NOT s.archived AND live.tenant_id=$1 AND live.id=s.id
  LEFT JOIN customers c ON c.tenant_id=$1 AND c.id=live.customer_id AND c.phone_hash=$2
  ORDER BY s.created_at DESC,s.id`,[t,ref.hash,(page-1)*10]);
  return {count:orders[0]?.count||0,orders:orders.map(row=>guestOrderView(row,key))};
}

function guestOrderView(row,key){
  const read=v=>v?unseal(v,key):{};
  const d=row.data,contact=read(d.guestDetails),staff=read(d.staffDetails),report=read(row.encrypted);
  const profile=read(row.profile_encrypted);
  const delivery=d.fulfillment==='delivery',pickup=d.fulfillment==='pickup';
  const address=report.line1?[report.line1,report.line2].filter(Boolean).join(', '):
    report.address?[report.city,report.address].filter(Boolean).join(', '):'';
  const guestName=contact.name||report.name||[profile.firstName,profile.lastName].filter(Boolean).join(' ');
  return {
    id:row.id,created_at:row.created_at,status:row.status,total:row.total,archived:row.archived,
    number:d.number,branch:d.branchName,brand:d.brandName||row.brand,mode:d.fulfillment,
    payment:d.methodName,paymentStatus:row.payment_status,lines:d.lines||[],
    name:guestName,phone:contact.phone||report.phone||(row.phone_encrypted?read(row.phone_encrypted):''),
    address:delivery?(contact.address||address):pickup?(contact.address||row.point_address):row.point_address,
    zone:delivery?(staff.zone||report.zone):undefined,courier:delivery?(staff.courier||report.courier):undefined,
    guests:staff.guests,cutlery:contact.cutlery,comment:contact.comment||staff.comment||report.comment,
    deliveryComment:staff.deliveryComment||report.deliveryComment,
    reason:d.cancellationReason||report.reason,cancelComment:staff.cancelComment||report.cancelComment,
    source:staff.source||report.source,marketing:staff.marketing||report.marketing,
    asap:staff.asap??(report.asap==='TRUE'?true:report.asap==='FALSE'?false:undefined),
    expected:d.promisedAt||report.expected||d.estimatedAt,confirmed:staff.confirmed||report.confirmed,
    ready:staff.ready||report.ready,sent:staff.sent||report.sent,actual:staff.actual||report.actual,closed:staff.closed||report.closed,
    fee:d.deliveryFeeMinor,refund:d.refunded,discount:staff.discount??(report.net===row.total&&report.gross>report.net?report.gross-report.net:undefined)
  };
}

function matchingGuests(t,input,key){
  const q=options.parse(input),args=[t];
  const bind=v=>{args.push(v);return '$'+args.length;};
  const filters=[];
  // The anonymous pickup number is shared by unrelated customers.
  const anonymous=keyedHash('+70000000000',key);
  if(q.definition||q.segmentView)filters.push('g.phone_hash<>'+bind(anonymous));
  if(q.registered)filters.push(q.registered==='yes'?'registered':'NOT registered');
  if(q.number)filters.push('g.phone_hash='+bind(keyedHash(guestPhone(q.number),key)));
  if(q.definition){
    const checks=q.definition.rules.map(r=>{
      const v=bind(r.value);
      if(Object.hasOwn(metrics,r.field))return metrics[r.field]+operators[r.op]+v+'::numeric';
      if(['registered','iiko'].includes(r.field))return r.field+'='+v+'::boolean';
      if(['first','last'].includes(r.field))return '('+r.field+"_order AT TIME ZONE 'Europe/Moscow')::date"+operators[r.op]+v+'::date';
      const condition={
        branch:'o.branch_id='+v,brand:'o.brand_id='+v,
        payment:"o.data->>'methodName'="+v,
        product:`EXISTS(SELECT 1 FROM jsonb_array_elements(o.data->'lines') l WHERE strpos(lower(l->>'name'),lower(${v}::text))>0)`
      }[r.field];
      return `EXISTS(SELECT 1 FROM history o WHERE o.h=g.phone_hash AND o.done AND ${condition})`;
    });
    filters.push('('+checks.join(q.definition.match==='all'?' AND ':' OR ')+')');
  }
  const sort={last:'last_order',first:'first_order',orders:'orders',total:'total',average:'average'}[q.sort];
  const sql=`WITH history AS NOT MATERIALIZED (${historySql}), stats AS (
    SELECT h,count(*) FILTER(WHERE done)::int AS orders,
      coalesce(sum(total) FILTER(WHERE done),0) AS total,coalesce(avg(total) FILTER(WHERE done),0) AS average,
      max(created_at) FILTER(WHERE done) AS last_order,min(created_at) FILTER(WHERE done) AS first_order,
      floor(extract(epoch FROM now()-max(created_at) FILTER(WHERE done))/86400) AS days,
      count(*) FILTER(WHERE status='cancelled') AS cancelled,
      count(*) FILTER(WHERE done AND created_at>=now()-interval '30 days') AS recent,
      count(*) FILTER(WHERE done AND data->>'fulfillment'='delivery') AS delivery,
      count(*) FILTER(WHERE done AND data->>'fulfillment'='pickup') AS pickup
    FROM history WHERE h IS NOT NULL GROUP BY h
  ), directory AS (
    SELECT coalesce(c.phone_hash,i.phone_hash) AS phone_hash,c.id IS NOT NULL AS registered,i.phone_hash IS NOT NULL AS iiko,
      c.profile_encrypted,c.phone_encrypted,i.imported_contact
    FROM (SELECT * FROM customers WHERE tenant_id=$1) c FULL JOIN
      (SELECT * FROM iiko_guests WHERE tenant_id=$1 AND visible) i ON c.phone_hash=i.phone_hash
  ), combined AS (
    SELECT d.*,coalesce(s.orders,0) orders,coalesce(total,0) total,coalesce(average,0) average,
      first_order,last_order,days,coalesce(delivery,0) delivery,coalesce(pickup,0) pickup,
      coalesce(cancelled,0) cancelled,coalesce(recent,0) recent
    FROM directory d LEFT JOIN stats s ON s.h=d.phone_hash
  ), filtered AS (
    SELECT * FROM combined g WHERE ${filters.join(' AND ')||'true'}
  )`;
  return {sql,args,sort,q,bind,anonymous};
}

// The push worker and preview reuse all rules, including archived orders, without decrypting contacts.
export function segmentAudience(t,definition,key){
  const {sql,args}=matchingGuests(t,{definition},key);
  return {sql:sql+', members AS (SELECT c.id FROM filtered f JOIN customers c ON c.tenant_id=$1 AND c.phone_hash=f.phone_hash)',args};
}

async function directory(db,t,input,key){
  const {sql,args,sort,q,bind,anonymous}=matchingGuests(t,input,key);
  const result=await one(db,sql+`, selected AS (
    SELECT * FROM filtered ORDER BY ${sort} DESC NULLS LAST,phone_hash LIMIT 20 OFFSET ${bind((q.page-1)*20)}
  )
  SELECT (SELECT count(*)::int FROM filtered) AS count,(SELECT count(*)::int FROM combined) AS overall,
    (SELECT count(*)::int FROM combined WHERE registered) AS registered,
    (SELECT json_agg(x ORDER BY ${sort} DESC NULLS LAST,phone_hash) FROM (
      SELECT s.*,(SELECT o.data->>'guestDetails' FROM orders o WHERE o.tenant_id=$1 AND o.mode='live'
        AND o.data->>'phoneHash'=s.phone_hash AND o.data->>'guestDetails' IS NOT NULL
        ORDER BY o.created_at DESC LIMIT 1) AS contact FROM selected s
    ) x) AS guests`,args);
  result.guests=(result.guests||[]).map(g=>{
    const read=v=>v?unseal(v,key):{};
    const profile=read(g.profile_encrypted),order=read(g.contact),csv=read(g.imported_contact);
    return {anonymous:g.phone_hash===anonymous,token:seal({guestTenant:t,hash:g.phone_hash},key),name:[profile.firstName,profile.lastName].filter(Boolean).join(' ')||csv.name||order.name||'',
      phone:g.phone_encrypted?read(g.phone_encrypted):order.phone||csv.phone||'',
      registered:g.registered,iiko:g.iiko,orders:g.orders,total:g.total,average:Math.round(g.average),last:g.last_order,first:g.first_order};
  });
  return result;
}

export function registerGuestSegments(app,db,config){
  const base='/api/admin/:tenant/guest-segments';
  const scope=req=>app.scope(req,['owner']);
  app.post(base+'/history',async req=>guestOrders(db,await scope(req),req.body,config.key));
  app.post(base+'/search',async req=>directory(db,await scope(req),req.body,config.key));
  app.get(base,async req=>{
    const t=await scope(req);
    return {segments:await rows(db,'SELECT id,name,revision,definition FROM guest_segments WHERE tenant_id=$1 ORDER BY name',[t]),
      sync:await one(db,'SELECT last_run,added FROM guest_sync WHERE tenant_id=$1',[t])};
  });
  app.post(base,async req=>{
    const t=await scope(req),b=segment.parse(req.body);
    const saved=await one(db,`INSERT INTO guest_segments(tenant_id,id,name,definition) VALUES($1,$2,$3,$4)
      ON CONFLICT DO NOTHING RETURNING id`,[t,id(),b.name,JSON.stringify(b.definition)]);
    need(saved,409,'Сегмент с таким названием уже есть');
    return saved;
  });
  app.put(base+'/:id',async req=>{
    const t=await scope(req),b=segment.parse(req.body);
    try{
      const saved=await one(db,`UPDATE guest_segments SET name=$3,definition=$4,revision=revision+1
        WHERE tenant_id=$1 AND id=$2 AND revision=$5 RETURNING id`,[t,z.string().uuid().parse(req.params.id),b.name,JSON.stringify(b.definition),b.revision]);
      need(saved,409,'Сегмент изменён. Обновите список');return saved;
    }catch(e){if(e.code==='23505')need(false,409,'Название уже занято');throw e;}
  });
  app.delete(base+'/:id',async req=>{
    const t=await scope(req);
    const deleted=await one(db,'DELETE FROM guest_segments WHERE tenant_id=$1 AND id=$2 AND revision=$3 RETURNING id',
      [t,z.string().uuid().parse(req.params.id),z.coerce.number().int().positive().parse(req.query.revision)]);
    need(deleted,409,'Сегмент изменён. Обновите список');return deleted;
  });
  app.post(base+'/import',async req=>{
    const t=await scope(req);
    const batch=z.array(z.object({name:z.string().max(200),phone:z.string().max(40)})).min(1).max(500).parse(req.body);
    const contacts=new Map();
    let invalid=0;
    for(const entry of batch){
      let p;
      try{p=guestPhone(entry.phone);}catch{invalid++;continue;}
      contacts.set(keyedHash(p,config.key),seal({phone:p,name:entry.name.trim()},config.key));
    }
    const added=await rows(db,`INSERT INTO iiko_guests(tenant_id,phone_hash,imported_contact,visible)
      SELECT $1,k,v,true FROM unnest($2::text[],$3::text[]) AS data(k,v)
      ON CONFLICT DO NOTHING RETURNING 1`,[t,[...contacts.keys()],[...contacts.values()]]);
    return {added:added.length,invalid,existing:batch.length-invalid-added.length};
  });
  const settings=base+'/sync/settings';
  app.get(settings,async req=>{
    const t=await app.scope(req,[]);
    const state=await one(db,'SELECT minutes,last_run,added FROM guest_sync WHERE tenant_id=$1',[t])||{minutes:15};
    const log=await one(db,"SELECT data FROM records WHERE tenant_id=$1 AND kind='guestSyncHistory' AND id='recent'",[t]);
    return {...state,history:log?.data.log||[]};
  });
  app.put(settings,async req=>{
    const t=await app.scope(req,[]),minutes=z.number().int().min(1).max(1440).parse(req.body.minutes);
    return db.transaction(async tx=>{
      await tx.query(`INSERT INTO guest_sync(tenant_id,minutes) VALUES($1,$2)
        ON CONFLICT(tenant_id) DO UPDATE SET minutes=excluded.minutes`,[t,minutes]);
      await audit(tx,t,req.user.id,'guest-sync.interval',t,{minutes});
      return {minutes};
    });
  });
  if(config.production){
    let task;
    const run=()=>{task??=syncGuests(db).catch(()=>app.log.error('Guest directory sync failed')).finally(()=>{task=null;});};
    const timer=setInterval(run,30000);timer.unref();run();
    app.addHook('onClose',async()=>{clearInterval(timer);await task;});
  }
}
