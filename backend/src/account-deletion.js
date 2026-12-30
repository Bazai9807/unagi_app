import { z } from 'zod';
import { one, rows } from './db.js';
import { throttle } from './auth.js';
import { hash, id, keyedHash, need, phone, seal, unseal } from './security.js';

const requestBody=z.object({
  phone:z.string().min(10).max(30),
  name:z.string().trim().max(100).default(''),
  comment:z.string().trim().max(500).default(''),
  website:z.string().max(200).default(''),
}).strict();

export function registerAccountDeletion(app,db,config){
  app.post('/api/public/account-deletion',async(req,reply)=>{
    need([config.origin,...(config.adminOrigins||[])].includes(req.headers.origin),403,'Откройте форму на сайте UNAGI');
    const body=requestBody.parse(req.body);
    if(body.website)return reply.code(202).send({received:true});
    const normalized=phone(body.phone);
    await throttle(db,'deletion-ip:'+hash(req.ip),8,86400);
    await throttle(db,'deletion-phone:'+keyedHash(normalized,config.key),3,86400);
    need(await one(db,"SELECT id FROM tenants WHERE id='unagi'"),503,'Сервис временно недоступен');
    await db.query(`INSERT INTO records(tenant_id,kind,id,data) VALUES('unagi','accountDeletionRequest',$1,$2::jsonb)`,[
      id(),JSON.stringify({phoneEncrypted:seal(normalized,config.key),phoneHash:keyedHash(normalized,config.key),nameEncrypted:seal(body.name,config.key),commentEncrypted:seal(body.comment,config.key),status:'new',source:'public-form'})
    ]);
    return reply.code(202).send({received:true});
  });
  app.get('/api/admin/:tenant/account-deletion-requests',async req=>{
    const tenant=await app.scope(req,['owner','manager']);
    const result=await rows(db,"SELECT id,data,created_at FROM records WHERE tenant_id=$1 AND kind='accountDeletionRequest' ORDER BY created_at DESC LIMIT 200",[tenant]);
    return result.map(r=>({id:r.id,createdAt:r.created_at,status:r.data.status,phone:unseal(r.data.phoneEncrypted,config.key),name:unseal(r.data.nameEncrypted,config.key),comment:unseal(r.data.commentEncrypted,config.key)}));
  });
}
