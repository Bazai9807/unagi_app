import { z } from 'zod';
import { one, rows } from './db.js';
import { id, token, hash, need, passwordHash } from './security.js';
import { throttle } from './auth.js';
import { audit } from './audit.js';

export function registerInvitations(app, db, config) {
  app.get('/api/platform/invitations', {preHandler:app.platform}, async()=>rows(db,
    'SELECT id,email,expires_at,consumed_at,revoked_at,tenant_id,created_at FROM business_invitations ORDER BY created_at DESC LIMIT 200'));
  app.post('/api/platform/invitations', {preHandler:app.platform}, async req=>{
    const b=z.object({email:z.string().trim().email().max(200),days:z.number().int().min(1).max(30).default(7)}).strict().parse(req.body);
    const invitationId=id(), secret=token(), email=b.email.toLowerCase();
    const invitation=await db.transaction(async tx=>{
      need(!await one(tx,'SELECT id FROM users WHERE email=$1',[email]),409,'Пользователь уже существует');
      const result=await one(tx,`INSERT INTO business_invitations(id,email,token_hash,created_by,expires_at)
        VALUES($1,$2,$3,$4,now()+($5*interval '1 day')) RETURNING id,email,expires_at`,[invitationId,email,hash(secret),req.user.id,b.days]);
      await audit(tx,null,req.user.id,'invitation.created',invitationId);
      return result;
    });
    return {...invitation,url:config.origin+'/business#invite='+secret};
  });
  app.post('/api/platform/invitations/:id/revoke',{preHandler:app.platform},async req=>db.transaction(async tx=>{
    const result=await one(tx,'UPDATE business_invitations SET revoked_at=now() WHERE id=$1 AND consumed_at IS NULL AND revoked_at IS NULL RETURNING id',[req.params.id]);
    need(result,409,'Приглашение недоступно для отзыва');
    await audit(tx,null,req.user.id,'invitation.revoked',result.id);return {ok:true};
  }));
  app.post('/api/auth/invitations/accept',async req=>{
    need(req.headers.origin===config.origin,403,'Неверный источник запроса');
    await throttle(db,'invite-ip:'+hash(req.ip),10);
    const b=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),name:z.string().trim().min(1).max(100),businessName:z.string().trim().min(1).max(120),password:z.string().min(14).max(200)}).strict().parse(req.body);
    const digest=hash(b.token);
    need(await one(db,'SELECT id FROM business_invitations WHERE token_hash=$1 AND expires_at>now() AND consumed_at IS NULL AND revoked_at IS NULL',[digest]),400,'Приглашение недействительно или истекло');
    const password=await passwordHash(b.password);
    return db.transaction(async tx=>{
      const invitation=await one(tx,'SELECT * FROM business_invitations WHERE token_hash=$1 AND expires_at>now() AND consumed_at IS NULL AND revoked_at IS NULL FOR UPDATE',[digest]);
      need(invitation,400,'Приглашение недействительно или истекло');
      const tenantId=id(),userId=id();
      await tx.query('INSERT INTO tenants(id,name,email,accepting_orders) VALUES($1,$2,$3,false)',[tenantId,b.businessName,invitation.email]);
      await tx.query("INSERT INTO users(id,email,password,name,role,tenant_id) VALUES($1,$2,$3,$4,'owner',$5)",[userId,invitation.email,password,b.name,tenantId]);
      await tx.query('UPDATE business_invitations SET consumed_at=now(),tenant_id=$2 WHERE id=$1',[invitation.id,tenantId]);
      await audit(tx,tenantId,userId,'invitation.accepted',invitation.id);
      // No implicit login: normal password authentication applies.
      return {ok:true,email:invitation.email,tenantId};
    });
  });
}
