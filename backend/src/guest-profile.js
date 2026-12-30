import {z} from 'zod';
import {list,record,one} from './db.js';
import {seal,unseal,need} from './security.js';
import {iikoGuest} from './providers.js';

const part=z.string().trim().min(1).max(50).regex(/^[\p{L}][\p{L}\p{M}]*(?:[ ’'‐‑-][\p{L}][\p{L}\p{M}]*)*$/u);
export const guestProfile=z.object({firstName:part,lastName:part,branchId:z.string().max(100).optional()}).strict();

export async function saveProfile(tx,row,profile,key){
  const encrypted=seal(profile,key);
  await tx.query(`UPDATE customers SET profile_encrypted=$3,profile_due=now(),profile_attempts=0
    WHERE tenant_id=$1 AND phone_hash=$2`,[row.tenant_id,row.phone_hash,encrypted]);
  return profile.firstName+' '+profile.lastName;
}

// A fresh login replaces any unsent version. Never clear a newer job after a slow response.
export async function syncGuest(db,config,send=iikoGuest){
  const job=await one(db,`UPDATE customers SET profile_due=now()+interval '1 minute'
    WHERE id=(SELECT id FROM customers WHERE profile_due<=now() ORDER BY profile_due LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id,tenant_id,profile_encrypted,phone_encrypted,profile_attempts`);
  if(!job)return false;
  const args=[job.id,job.profile_encrypted];
  try{
    const tenant=job.tenant_id;
    const {firstName,lastName,branchId}=unseal(job.profile_encrypted,config.key);
    const brands=(await list(db,tenant,'brand')).filter(b=>b.data.active);
    const brand=tenant==='unagi'?'unagi-1':brands.length===1?brands[0].id:null;
    need(brands.some(b=>b.id===brand),409,'Бренд недоступен');
    const points=(await list(db,tenant,'branch')).filter(b=>b.data.active&&b.data.brandId===brand&&b.data.organizationId);
    const point=points.find(p=>p.id===branchId)||points[0];
    const link=await record(db,tenant,'integration','iiko_'+brand);
    need(point&&link?.data.secret,409,'Не настроена организация iiko');
    const result=await send({organizationId:point.data.organizationId,phone:unseal(job.phone_encrypted,config.key),
      name:firstName,surName:lastName},unseal(link.data.secret,config.key));
    z.string().guid().parse(result.id);
    await db.query('UPDATE customers SET profile_due=NULL,profile_attempts=0 WHERE id=$1 AND profile_encrypted=$2',args);
  }catch{
    await db.query(`UPDATE customers SET profile_due=now()+($3*interval '1 second'),profile_attempts=profile_attempts+1
      WHERE id=$1 AND profile_encrypted=$2`,[...args,Math.min(3600,30*2**Math.min(job.profile_attempts,7))]);
    console.warn('iiko guest sync deferred',job.tenant_id);
  }
  return true;
}

export function startGuestSync(app,db,config){
  if(!config.production)return;
  let running;
  const timer=setInterval(()=>{
    if(!running)running=syncGuest(db,config).catch(()=>console.warn('Guest queue unavailable')).finally(()=>{running=null;});
  },2000);
  timer.unref();
  app.addHook('onClose',async()=>{clearInterval(timer);await running;});
}
