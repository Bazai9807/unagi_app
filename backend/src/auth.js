import { z } from 'zod';
import { one,list,record } from './db.js';
import { id,token,hash,keyedHash,seal,unseal,checkPassword,need,phone } from './security.js';
import { callcheck,iikoRead } from './providers.js';
import { guestProfile,saveProfile } from './guest-profile.js';
import { audit } from './audit.js';

export async function throttle(db,key,maximum=10,seconds=900){
  const bucket=await one(db,`INSERT INTO rate_buckets(key,count,expires_at) VALUES($1,1,now()+($2*interval '1 second'))
    ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_buckets.expires_at<now() THEN 1 ELSE rate_buckets.count+1 END,
    expires_at=CASE WHEN rate_buckets.expires_at<now() THEN now()+($2*interval '1 second') ELSE rate_buckets.expires_at END RETURNING count`,[key,seconds]);
  need(bucket.count<=maximum,429,'Слишком много попыток. Попробуйте позже.');
}
export async function customerSession(tx,challenge){
  const customer=await one(tx,`INSERT INTO customers(id,tenant_id,phone_hash,phone_encrypted) VALUES($1,$2,$3,$4)
    ON CONFLICT(tenant_id,phone_hash) DO UPDATE SET phone_encrypted=EXCLUDED.phone_encrypted RETURNING id`,[id(),challenge.tenant_id,challenge.phone_hash,challenge.phone_encrypted]);
  const bearer=token();
  await tx.query(`INSERT INTO customer_sessions(token_hash,tenant_id,customer_id,expires_at) VALUES($1,$2,$3,now()+interval '30 days')`,[hash(bearer),challenge.tenant_id,customer.id]);
  return {status:'authenticated',token:bearer,expiresIn:2592000};
}
export function iikoCardNumber(info){
  const cards=info?.cards??info?.customer?.cards;
  if(!Array.isArray(cards))return null;
  const card=cards.find(item=>typeof item?.number==='string'&&/^[A-Za-z0-9-]{5,64}$/.test(item.number));
  return card?.number??null;
}
export function iikoBonusWallets(info){
  const wallets=info?.walletBalances??info?.customer?.walletBalances;
  if(!Array.isArray(wallets))return [];
  const sellkit=wallets.find(w=>w?.type===1&&typeof w.name==='string'&&
    w.name.trim().toLowerCase()==='sellkit'&&Number.isFinite(w.balance));
  return sellkit?[{name:'Sellkit',balance:sellkit.balance}]:[];
}
export function registerAuth(app,db,config){
  app.decorate('admin',async request=>{
    const raw=request.cookies.unagi_session;need(raw,401,'Войдите в кабинет');
    const user=await one(db,`SELECT u.id,u.email,u.name,u.role,u.tenant_id,s.csrf FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active=true`,[hash(raw)]);
    need(user,401,'Сессия истекла');
    if(!['GET','HEAD'].includes(request.method))need([config.origin,...(config.adminOrigins||[])].includes(request.headers.origin)&&request.headers['x-csrf-token']===user.csrf,403,'Проверка запроса не пройдена');
    request.user=user;
  });
  app.decorate('scope',async(request,roles=['owner','manager','operator','analyst'])=>{
    await app.admin(request);const tenant=request.params.tenant;
    need(request.user.role==='platform'||(roles.includes(request.user.role)&&request.user.tenant_id===tenant),403,'Нет доступа к этому бизнесу');
    need(await one(db,'SELECT id FROM tenants WHERE id=$1',[tenant]),404,'Бизнес не найден');
    return tenant;
  });
  app.decorate('platform',async request=>{await app.admin(request);need(request.user.role==='platform',403,'Доступ только оператору платформы');});
  app.decorate('customer',async request=>{
    const raw=(request.headers.authorization||'').replace(/^Bearer /,'')||request.cookies.unagi_guest;
    need(raw,401,'Войдите по номеру телефона');
    if(!request.headers.authorization&&request.method!=='GET')need(request.headers['x-unagi-client']==='site',403,'Проверьте источник запроса');
    request.guestHash=hash(raw);
    const session=await one(db,'SELECT tenant_id,customer_id FROM customer_sessions WHERE token_hash=$1 AND expires_at>now()',[hash(raw)]);
    need(session&&session.tenant_id===request.params.tenant,401,'Сессия покупателя недействительна');request.customer=session;
  });
  app.post('/api/auth/login',async(req,reply)=>{
    need([config.origin,...(config.adminOrigins||[])].includes(req.headers.origin),403,'Неверный источник входа');
    const body=z.object({email:z.string().email().max(200),password:z.string().min(1).max(200),code:z.string().regex(/^\d{6}$/).optional(),portal:z.enum(['platform','business']).optional()}).parse(req.body);
    await throttle(db,'login-ip:'+hash(req.ip),30);await throttle(db,'login-email:'+hash(body.email.toLowerCase()),10);
    const user=await one(db,'SELECT * FROM users WHERE email=$1',[body.email.toLowerCase()]);
    const valid=await checkPassword(body.password,user?.password);need(valid&&user?.active,401,'Неверные данные входа');
    const raw=token(),csrf=token();await db.query('INSERT INTO sessions(token_hash,user_id,csrf,expires_at) VALUES($1,$2,$3,now()+interval \'8 hours\')',[hash(raw),user.id,csrf]);
    const ua=req.headers['user-agent']||'';
    const device=/Android|iPhone|iPad|Windows|Macintosh|Linux/i.exec(ua)?.[0]||'Другое устройство';
    const browser=/YaBrowser/.test(ua)?'Яндекс Браузер':/Edg/.test(ua)?'Edge':/Firefox|Chrome|Safari/i.exec(ua)?.[0]||'Браузер';
    await audit(db,user.tenant_id,user.id,'auth.login',user.id,{device,browser});
    reply.setCookie('unagi_session',raw,{httpOnly:true,sameSite:'strict',secure:config.production,path:'/',maxAge:28800});return {ok:true};
  });
  app.get('/api/auth/logins',{preHandler:app.admin},async req=>(await db.query(
    "SELECT created_at,details->>'device' AS device,details->>'browser' AS browser FROM audit WHERE actor=$1 AND action='auth.login' ORDER BY id DESC LIMIT 10",[req.user.id])).rows);
  app.get('/api/auth/me',{preHandler:app.admin},async req=>({id:req.user.id,name:req.user.name,email:req.user.email,role:req.user.role,tenantId:req.user.tenant_id,csrf:req.user.csrf,totpEnabled:false,totpRequired:false}));
  app.post('/api/auth/logout',{preHandler:app.admin},async(req,reply)=>{await db.query('DELETE FROM sessions WHERE token_hash=$1',[hash(req.cookies.unagi_session)]);reply.clearCookie('unagi_session',{path:'/'});return {ok:true};});
  app.post('/api/public/:tenant/auth/call',async req=>{
    const tenant=req.params.tenant;need(await one(db,'SELECT id FROM tenants WHERE id=$1',[tenant]),404,'Бизнес не найден');
    const p=phone(z.object({phone:z.string().max(30)}).parse(req.body).phone);
    await throttle(db,'call-ip:'+hash(req.ip),10);await throttle(db,'call-phone:'+keyedHash(p,config.key),4);
    return db.transaction(async tx=>{
      // Serialize challenges for this phone across businesses to avoid ambiguous simultaneous verifications.
      await tx.query('SELECT key FROM rate_buckets WHERE key=$1 FOR UPDATE',['call-phone:'+keyedHash(p,config.key)]);
      const active=await one(tx,'SELECT id FROM call_challenges WHERE phone_hash=$1 AND expires_at>now() AND consumed=false',[keyedHash(p,config.key)]);
      need(!active,409,'Для номера уже ожидается звонок. Завершите текущую проверку или дождитесь её окончания.');
      const result=await callcheck('add',{phone:p.slice(1),ip:req.ip},config.smsruKey);
      const providerId=String(result.check_id??'');
      const callPhone=String(result.call_phone??'').replace(/^\+/,'');
      need(/^[a-zA-Z0-9_-]{1,100}$/.test(providerId)&&/^7\d{10}$/.test(callPhone),502,'Некорректный ответ сервиса звонков');
      const challenge=id(),proof=token();await tx.query(`INSERT INTO call_challenges(id,tenant_id,proof_hash,phone_hash,phone_encrypted,provider_id,expires_at)
        VALUES($1,$2,$3,$4,$5,$6,now()+interval '5 minutes')`,[challenge,tenant,hash(proof),keyedHash(p,config.key),seal(p,config.key),providerId]);
      return {challengeId:challenge,proof,callTo:'+'+callPhone,expiresIn:300};
    });
  });
  app.post('/api/public/:tenant/auth/call/status',async(req,reply)=>{
    const body=z.object({challengeId:z.string().uuid(),proof:z.string().length(64),profile:guestProfile.optional()}).strict().parse(req.body);
    await throttle(db,'call-poll:'+hash(req.ip),120,300);
    const challenge=await one(db,'SELECT * FROM call_challenges WHERE id=$1 AND tenant_id=$2 AND proof_hash=$3 AND expires_at>now() AND consumed=false',[body.challengeId,req.params.tenant,hash(body.proof)]);
    need(challenge,401,'Проверка истекла или уже использована');
    const result=await callcheck('status',{check_id:challenge.provider_id},config.smsruKey);
    if(Number(result.check_status)!==401)return {status:'waiting'};
    const session=await db.transaction(async tx=>{
      const consumed=await one(tx,'UPDATE call_challenges SET consumed=true WHERE id=$1 AND consumed=false AND expires_at>now() RETURNING id',[challenge.id]);need(consumed,401,'Проверка уже использована');
      const login=await customerSession(tx,challenge);
      const fullName=body.profile?await saveProfile(tx,challenge,body.profile,config.key):undefined;
      return {...login,phone:unseal(challenge.phone_encrypted,config.key),fullName};
    });
    if(req.headers['x-unagi-client']==='site'){
      reply.setCookie('unagi_guest',session.token,{path:'/api/public/'+req.params.tenant+'/',secure:config.production,httpOnly:true,sameSite:'strict',maxAge:session.expiresIn});
      delete session.token;
    }
    return session;
  });
  app.get('/api/public/:tenant/auth/card',{preHandler:app.customer},async(req,reply)=>{
    await throttle(db,'card:'+req.customer.customer_id,30,3600);
    const guest=await one(db,'SELECT phone_encrypted FROM customers WHERE tenant_id=$1 AND id=$2',[req.params.tenant,req.customer.customer_id]);
    need(guest,404,'Профиль не найден');
    const brands=(await list(db,req.params.tenant,'brand')).filter(b=>b.data.active);
    const brand=req.params.tenant==='unagi'?'unagi-1':brands.length===1?brands[0].id:null;
    const points=(await list(db,req.params.tenant,'branch')).filter(b=>b.data.active&&b.data.brandId===brand&&b.data.organizationId);
    const integration=brand&&await record(db,req.params.tenant,'integration','iiko_'+brand);
    if(!points.length||!integration?.data?.secret)return {available:false,reason:'integration'};
    try{
      const info=await iikoRead('/api/1/loyalty/iiko/customer/info',{
        organizationId:points[0].data.organizationId,type:'phone',phone:unseal(guest.phone_encrypted,config.key),
      },unseal(integration.data.secret,config.key));
      const number=iikoCardNumber(info);
      reply.header('Cache-Control','private, no-store');
      return number?{available:true,number,wallets:iikoBonusWallets(info)}:{available:false,reason:'no_card'};
    }catch(error){
      console.warn('iiko loyalty card lookup unavailable',req.params.tenant,error?.code||'provider');
      return {available:false,reason:'unavailable'};
    }
  });
  app.post('/api/public/:tenant/auth/logout',{preHandler:app.customer},async(req,reply)=>{
    await db.query('DELETE FROM customer_sessions WHERE token_hash=$1',[req.guestHash]);
    reply.clearCookie('unagi_guest',{path:'/api/public/'+req.params.tenant+'/'});
    return {ok:true};
  });
}
