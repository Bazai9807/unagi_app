import {z} from 'zod';
import {one,rows} from './db.js';
import {place} from './checkout.js';
import {input,method} from './checkout-rules.js';
import {seal,id,unseal,hash,keyedHash,equal,need,phone} from './security.js';
import {audit} from './audit.js';
import {orderDetails} from './order-details.js';

const root='/api/admin/:tenant/mango';
const roles=['owner','manager','operator'];
const signature=(c,json)=>hash(c.key+json+c.salt);
const extension=z.string().regex(/^\d{1,12}$/);
async function staff(c){
  const json='{}';
  const response=await fetch('https://app.mango-office.ru/vpbx/config/users/request',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    body:new URLSearchParams({vpbx_api_key:c.key,json,sign:signature(c,json)})
  });
  need(response.ok,502,'Проверьте доступ к API MANGO');
  const data=await response.json();
  need(Array.isArray(data.users),502,'MANGO не вернула список сотрудников');
  return data.users.map(u=>({extension:String(u.telephony?.extension??u.extension??''),name:u.general?.name||''})).filter(u=>extension.safeParse(u.extension).success);
}
async function account(db,tenant){
  return one(db,'SELECT * FROM mango_settings WHERE tenant_id=$1',[tenant]);
}
async function operator(db,req,tenant){
  const setting=await account(db,tenant);
  return setting?.extensions[req.user.id];
}
async function caller(db,key,tenant,row){
  const number=unseal(row.caller,key);
  const digest=keyedHash(number,key);
  const user=await one(db,'SELECT id,profile_encrypted FROM customers WHERE tenant_id=$1 AND phone_hash=$2',[tenant,digest]);
  const profile=user?.profile_encrypted?unseal(user.profile_encrypted,key):{};
  const matches=await rows(db,`SELECT id,status,data FROM orders WHERE tenant_id=$1 AND mode='live'
    AND (customer_id=$2 OR data->>'phoneHash'=$3) AND status NOT IN ('closed','completed','cancelled','delivered','rejected')
    ORDER BY created_at DESC LIMIT 10`,[tenant,user?.id||null,digest]);
  const prior=await one(db,`SELECT data FROM orders WHERE tenant_id=$1 AND mode='live' AND data->>'phoneHash'=$2 ORDER BY created_at DESC LIMIT 1`,[tenant,digest]);
  const name=[profile.firstName,profile.lastName].filter(Boolean).join(' ')||(prior&&orderDetails(prior.data,key).name)||'';
  return {id:row.id,entry:row.entry,state:row.state,number,name,known:!!(user||prior),
    orders:matches.map(o=>({id:o.id,number:o.data.number??o.id.slice(0,8),status:o.status}))};
}
export function registerMango(app,db,config){
  app.register(async hook=>{
    hook.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_,raw,done)=>done(null,Object.fromEntries(new URLSearchParams(raw))));
    hook.post('/api/mango/:tenant/events/call',async(req,reply)=>{
      const tenant=req.params.tenant,setting=await account(db,tenant);
      need(setting,403,'MANGO');
      const c=unseal(setting.secret,config.key),{json,sign,vpbx_api_key}=req.body||{};
      need(typeof json==='string'&&vpbx_api_key===c.key&&typeof sign==='string'&&/^[a-f0-9]{64}$/i.test(sign)&&equal(signature(c,json),sign.toLowerCase()),403,'MANGO');
      let event;try{event=JSON.parse(json);}catch{need(false,400,'MANGO');}
      const ext=String(event.to?.extension??'');
      if(!extension.safeParse(ext).success||event.from?.extension||!Object.values(setting.extensions).includes(ext))return reply.send('');
      const {seq,timestamp,call_id,entry_id,call_state}=event;
      if(!Number.isSafeInteger(timestamp)||Math.abs(Date.now()/1000-timestamp)>300||!Number.isSafeInteger(seq)||!call_id||!entry_id||
        !['Appeared','Connected','OnHold','Disconnected'].includes(call_state))return reply.send('');
      let number;try{number=phone(event.from?.number);}catch{return reply.send('');}
      await db.query(`INSERT INTO mango_calls(tenant_id,id,entry,extension,seq,state,caller,occurred_at,answered)
        VALUES($1,$2,$3,$4,$5,$6,$7,to_timestamp($8),$9)
        ON CONFLICT(tenant_id,id) DO UPDATE SET seq=EXCLUDED.seq,state=EXCLUDED.state,occurred_at=EXCLUDED.occurred_at,answered=mango_calls.answered OR EXCLUDED.answered
        WHERE mango_calls.seq<EXCLUDED.seq AND mango_calls.state<>'Disconnected'`,
        [tenant,hash(call_id),hash(entry_id),ext,seq,call_state,seal(number,config.key),timestamp,call_state==='Connected']);
      await db.query("DELETE FROM mango_calls WHERE occurred_at<now()-interval '1 day'");
      return reply.send('');
    });
  });
  app.get(root+'/settings',async req=>{
    const tenant=await app.scope(req,['owner']);
    const s=await account(db,tenant);
    const users=await rows(db,"SELECT id,name FROM users WHERE tenant_id=$1 AND active AND role IN ('owner','operator','manager') ORDER BY name",[tenant]);
    if(req.user.role==='platform')users.push({id:req.user.id,name:req.user.name});
    return {users,configured:!!s,extensions:s?.extensions||{},url:config.origin+'/api/mango/'+encodeURIComponent(tenant)};
  });
  app.post(root+'/settings',async req=>{
    const tenant=await app.scope(req,['owner']);
    const b=z.object({key:z.string().trim().max(200),salt:z.string().trim().max(200),actor:z.string().min(1),extension:z.union([extension,z.literal('')])}).parse(req.body);
    const old=await account(db,tenant);
    need((b.key&&b.salt)||(!b.key&&!b.salt&&old),400,'Укажите оба ключа MANGO');
    const secret=b.key?{key:b.key,salt:b.salt}:unseal(old.secret,config.key);
    const list=await (config.mangoStaff||staff)(secret);
    need(!b.extension||list.some(u=>u.extension===b.extension),400,'Внутренний номер не найден в MANGO');
    need(req.user.id===b.actor||await one(db,"SELECT id FROM users WHERE tenant_id=$1 AND id=$2 AND active AND role IN ('owner','operator','manager')",[tenant,b.actor]),403,'Нет доступа');
    await db.transaction(async tx=>{
      const s=await one(tx,'SELECT extensions FROM mango_settings WHERE tenant_id=$1 FOR UPDATE',[tenant]);
      const map=s?.extensions||{};
      delete map[b.actor];
      need(!b.extension||!Object.values(map).includes(b.extension),409,'Номер уже назначен');
      if(b.extension)map[b.actor]=b.extension;
      await tx.query(`INSERT INTO mango_settings VALUES($1,$2,$3) ON CONFLICT(tenant_id) DO UPDATE SET secret=EXCLUDED.secret,extensions=EXCLUDED.extensions`,[tenant,seal(secret,config.key),JSON.stringify(map)]);
      await audit(tx,tenant,req.user.id,'mango.configure',b.actor);
    });
    return {count:list.length};
  });
  // Only dedicated, inbound-only gateway credentials. Never return PBX credentials.
  const gateway=(tenant,actor,ext)=>{
    const g=config.voiceAccounts?.[tenant]?.[actor];
    return ext&&g?.extension===ext&&/^[a-zA-Z0-9_-]+$/.test(g.login)&&g.password?.length>=20?g:null;
  };
  app.post(root+'/voice',async req=>{
    const tenant=await app.scope(req,roles);
    const g=gateway(tenant,req.user.id,await operator(db,req,tenant));
    need(g,403,'Шлюз не настроен');
    return {login:g.login,password:g.password};
  });
  app.get(root+'/calls',async req=>{
    const tenant=await app.scope(req,roles),ext=await operator(db,req,tenant);
    if(!ext)return {enabled:false,calls:[]};
    const active=await rows(db,`SELECT * FROM mango_calls WHERE tenant_id=$1 AND extension=$2 AND state<>'Disconnected'
      AND occurred_at>now()-CASE WHEN state='Appeared' THEN interval '90 seconds' ELSE interval '1 hour' END ORDER BY occurred_at DESC LIMIT 3`,[tenant,ext]);
    return {enabled:true,voice:!!gateway(tenant,req.user.id,ext),calls:await Promise.all(active.map(r=>caller(db,config.key,tenant,r)))};
  });
  app.post(root+'/order',async req=>{
    const tenant=await app.scope(req,roles),ext=await operator(db,req,tenant);
    need(tenant==='unagi'&&ext&&config.liveOrders,403,'Приём заказов для этой линии недоступен');
    const b=z.object({call:z.string().length(64),name:z.string().trim().min(1).max(100),confirm:z.literal(true),basket:input.omit({key:true,methodId:true})}).strict().parse(req.body);
    need(b.basket.branchId==='point-1',409,'Выберите первую точку');
    const row=await one(db,`SELECT entry,caller FROM mango_calls WHERE tenant_id=$1 AND extension=$2 AND id=$3
      AND answered AND state IN ('Connected','OnHold','Disconnected') AND occurred_at>now()-interval '1 hour'`,[tenant,ext,b.call]);
    need(row,409,'Не удалось подтвердить звонок');
    const number=unseal(row.caller,config.key),digest=keyedHash(number,config.key);
    const customer=await one(db,`INSERT INTO customers(id,tenant_id,phone_hash,phone_encrypted) VALUES($1,$2,$3,$4)
      ON CONFLICT(tenant_id,phone_hash) DO UPDATE SET phone_hash=EXCLUDED.phone_hash RETURNING id`,[id(),tenant,digest,seal(number,config.key)]);
    const key=row.entry.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/,'$1-$2-4$3-8$4-$5');
    const result=await place(db,config,customer.id,'site',{...b.basket,key,methodId:method},{entry:row.entry,name:b.name,actor:req.user.id});
    await audit(db,tenant,req.user.id,'order.mango',result.id);
    return result;
  });
  app.post(root+'/draft',async req=>{
    const tenant=await app.scope(req,roles),ext=await operator(db,req,tenant);
    const b=z.object({id:z.string(),name:z.string().trim().min(1).max(100),address:z.string().max(400),items:z.string().trim().min(1).max(2000)}).parse(req.body);
    const call=await one(db,"SELECT * FROM mango_calls WHERE tenant_id=$1 AND extension=$2 AND id=$3 AND state<>'Appeared'",[tenant,ext,b.id]);
    need(call,409,'Не удалось связать звонок с оператором');
    await db.query(`INSERT INTO mango_drafts(tenant_id,entry,actor,details) VALUES($1,$2,$3,$4)
      ON CONFLICT(tenant_id,entry,actor) DO UPDATE SET details=EXCLUDED.details,updated_at=now()`,
      [tenant,call.entry,req.user.id,seal({...b,number:unseal(call.caller,config.key)},config.key)]);
    return {ok:true};
  });
  app.get(root+'/drafts',async req=>{
    const tenant=await app.scope(req,roles);
    const result=await rows(db,'SELECT details,updated_at FROM mango_drafts WHERE tenant_id=$1 AND actor=$2 ORDER BY updated_at DESC LIMIT 30',[tenant,req.user.id]);
    return result.map(r=>({...unseal(r.details,config.key),updated:r.updated_at}));
  });
}
