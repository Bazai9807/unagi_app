import sharp from 'sharp';
import {z} from 'zod';
import {one} from './db.js';
import {need,hash,keyedHash,seal} from './security.js';
import {notifyIcons} from './icon-fcm.js';
import {audit} from './audit.js';

const icon=z.enum(['default','sun','night','rose','roll01','roll02','roll03','roll04','roll05','roll06','roll07','roll08','roll09','roll10','roll11','roll12']);
const policy=z.object({
 revision:z.number().int().nonnegative(),
 rules:z.array(z.object({days:z.number().int().min(1).max(365),icon}).strict()).max(12),
 manual:z.array(z.object({segment:z.enum(['new','regular','inactive','all']),icon}).strict()).max(4)
}).strict();

export function registerIcons(app,db,config){
 const path='/api/admin/:tenant/app-icons';
 const scope=req=>app.scope(req,['owner','manager']);
 const read=(t)=>one(db,'SELECT policy, revision, artwork IS NOT NULL AS draft FROM app_icons WHERE tenant_id=$1',[t]);
 app.get(path,async req=>{
   const row=await read(await scope(req));
   return row?{...row.policy,revision:row.revision,draft:row.draft}:{revision:0,rules:[],manual:[],draft:false};
 });
 app.post(path,async req=>{
   const t=await scope(req),{revision,rules,manual}=policy.parse(req.body);
   need(new Set(rules.map(r=>r.days)).size===rules.length,400,'Сроки должны различаться');
   need(new Set(manual.map(r=>r.segment)).size===manual.length,400,'Повтор сегмента');
   rules.sort((a,b)=>a.days-b.days);
   await db.transaction(async tx=>{
     await tx.query('INSERT INTO app_icons(tenant_id) VALUES($1) ON CONFLICT DO NOTHING',[t]);
     const saved=await one(tx,'UPDATE app_icons SET policy=$2::jsonb,revision=revision+1 WHERE tenant_id=$1 AND revision=$3 RETURNING revision',[t,JSON.stringify({rules,manual}),revision]);
     need(saved,409,'Настройки изменились. Обновите страницу');
     await audit(tx,t,req.user.id,'icons.changed',t,{rules,manual});
   });
   void notifyIcons(db,t,config.key).catch(()=>console.warn('Icon refresh dispatch failed'));
   return {revision:revision+1};
 });
 app.post(path+'/artwork',{bodyLimit:3000000},async req=>{
   const t=await scope(req);
   const {image}=z.object({image:z.string().max(2796204).nullable()}).strict().parse(req.body);
   let bytes=null;
   if(image!==null){
     const raw=Buffer.from(image,'base64');
     need(raw.length<=2097152 && (raw.subarray(0,8).toString('hex')==='89504e470d0a1a0a'||raw.subarray(0,3).toString('hex')==='ffd8ff'),400,'Нужен PNG или JPEG до 2 МБ');
     const pic=sharp(raw,{limitInputPixels:1024*1024});
     const m=await pic.metadata().catch(()=>null);
     need(m?.width===1024&&m.height===1024,400,'Размер иконки должен быть 1024 × 1024');
     bytes=await pic.flatten({background:'#ffffff'}).png().toBuffer().catch(()=>null);
     need(bytes,400,'Изображение повреждено');
   }
   await db.transaction(async tx=>{
     await tx.query('INSERT INTO app_icons(tenant_id,artwork) VALUES($1,$2) ON CONFLICT(tenant_id) DO UPDATE SET artwork=excluded.artwork',[t,bytes]);
     await audit(tx,t,req.user.id,'icons.artwork',t,{uploaded:!!bytes});
   });
   return {draft:!!bytes};
 });
 app.get(path+'/artwork',async(req,reply)=>{
   const row=await one(db,'SELECT artwork FROM app_icons WHERE tenant_id=$1',[await scope(req)]);
   need(row?.artwork,404,'Изображение не загружено');
   return reply.type('image/png').send(Buffer.from(row.artwork));
 });
 async function resolve(t,id){
   const {rules=[],manual=[]}=(await read(t))?.policy??{};
   if(!manual.length)return {rules,override:null};
   const row=await one(db,`SELECT count(*)::int AS n,max(created_at)<now()-interval '30 days' AS inactive
   FROM orders WHERE tenant_id=$1 AND customer_id=$2 AND mode='live' AND status IN ('closed','delivered')`,[t,id]);
   const match={all:true,new:row.n===0,regular:row.n>=3,inactive:row.inactive};
   return {rules,override:manual.find(r=>match[r.segment])?.icon??null};
 }
 const base='/api/public/:tenant/auth/icons';
 app.post(base,{preHandler:app.customer},async req=>{
   const {tenant_id:t,customer_id:id}=req.customer;
   const key=keyedHash('icon-only:'+req.guestHash,config.key);
   await db.query('INSERT INTO icon_devices(session_id,digest) VALUES($1,$2) ON CONFLICT(session_id) DO UPDATE SET digest=excluded.digest',[req.guestHash,hash(key)]);
   return {...await resolve(t,id),key};
 });
 async function device(req){
   const key=req.headers['x-icon-key']||'';
   need(/^[a-f0-9]{64}$/.test(key),401,'Нет доступа');
   const row=await one(db,`SELECT tenant_id,customer_id FROM icon_devices d JOIN customer_sessions s ON s.token_hash=d.session_id
    WHERE d.digest=$1 AND s.tenant_id=$2 AND s.expires_at>now()`,[hash(key),req.params.tenant]);
   need(row,401,'Сессия истекла');
   return {...row,digest:hash(key)};
 }
 app.post(base+'/device',async req=>{
   const {digest}=await device(req);
   const {token}=z.object({token:z.string().min(32).max(4096)}).strict().parse(req.body);
   const id=keyedHash(token,config.key);
   await db.transaction(async tx=>{
     await tx.query('UPDATE icon_devices SET fcm_id=NULL,fcm_secret=NULL WHERE fcm_id=$1 AND digest<>$2',[id,digest]);
     await tx.query('UPDATE icon_devices SET fcm_id=$1,fcm_secret=$2 WHERE digest=$3',[id,seal(token,config.key),digest]);
   });
   return {ok:true};
 });
 app.get(base+'/refresh',async req=>{
   const row=await device(req);
   return resolve(row.tenant_id,row.customer_id);
 });
}
