import {record,rows} from './db.js';
import {keyedHash,need} from './security.js';

const live = `SELECT o.id,o.data FROM orders o WHERE o.tenant_id=$1 AND o.brand_id='unagi-1'
  AND o.mode='live' AND o.status IN ('closed','delivered','completed')`;
const personal = `WITH guest AS (SELECT phone_hash FROM customers WHERE tenant_id=$1 AND id=$2 AND phone_hash<>$3)
  ${live} AND (o.customer_id=$2 OR (o.customer_id IS NULL AND o.data->>'phoneHash' IN (SELECT phone_hash FROM guest)))
  UNION ALL
  SELECT a.id,a.data FROM guest_order_archive a WHERE a.tenant_id=$1 AND a.brand_id='unagi-1'
    AND a.status='closed' AND a.phone_hash IN (SELECT phone_hash FROM guest)
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.tenant_id=$1 AND o.mode='live' AND o.id=a.id)`;

export function rank(menu,lines) {
  const normalize=s=>String(s||'').trim().toLowerCase().replace(/^[-\s]+/,'').replace(/\s+/g,' ');
  const ids=new Map(),names=new Map(),hits=new Map();
  for(const p of menu.products){
    ids.set(p.id,p.id);
    if(p.productId) ids.set(p.productId,p.id);
    names.set(normalize(p.name),p.id);
  }
  for(const {id,product,name} of lines){
    const dish=names.get(normalize(name))||ids.get(product);
    if(!dish) continue;
    if(!hits.has(dish)) hits.set(dish,new Set());
    hits.get(dish).add(id);
  }
  return [...hits].sort((a,b)=>b[1].size-a[1].size||a[0].localeCompare(b[0])).map(([id])=>id);
}

async function ranked(db,menu,sql,args){
  const lines=await rows(db,`SELECT h.id,l->>'productId' AS product,l->>'name' AS name
    FROM (${sql}) h CROSS JOIN LATERAL jsonb_array_elements(h.data->'lines') l
    WHERE coalesce(l->>'quantity','1') NOT IN ('0','0.0')`,args);
  return rank(menu,lines);
}

export function registerForYou(app,db,config){
  const cache=new Map();
  async function catalog(t){
    const menu=await record(db,t,'publishedMenu','unagi-1');
    need(menu,404,'Меню не найдено');
    return menu.data;
  }
  app.get('/api/public/:tenant/for-you',async req=>{
    const t=req.params.tenant;
    const cached=cache.get(t);
    if(cached?.until>Date.now()) return cached.value;
    const menu=await catalog(t);
    const points=(await record(db,t,'deliveryZones','unagi-1'))?.data.points||[];
    const minutes={};
    for(const point of points){
      const times=point.zones.flatMap(z=>z.tiers.filter(x=>x.supported&&x.minutes>0).map(x=>x.minutes));
      if(times.length) minutes[point.id]=Math.max(...times);
    }
    const popular=await ranked(db,menu,live+" AND o.created_at>=now()-interval '30 days'",[t]);
    const value={popular,minutes};
    cache.set(t,{value,until:Date.now()+300000});
    return value;
  });
  app.get('/api/public/:tenant/for-you/mine',{preHandler:app.customer},async(req,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {tenant_id:t,customer_id:id}=req.customer;
    need(t===req.params.tenant,403,'Нет доступа');
    return {favorites:await ranked(db,await catalog(t),personal,[t,id,keyedHash('+70000000000',config.key)])};
  });
}
