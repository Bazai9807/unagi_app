import {guestProfile,saveProfile,startGuestSync} from './guest-profile.js';
import {randomInt} from 'node:crypto';
import {BlockList} from 'node:net';
import {request as httpsRequest} from 'node:https';
import {z} from 'zod';
import {record,one,insert,update,rows} from './db.js';
import {customerSession,throttle} from './auth.js';
import {audit} from './audit.js';
import {id,token,hash,keyedHash,seal,unseal,need,phone,equal,Problem} from './security.js';

const kind='customerAuth';
const provider=z.enum(['telegram','telegramDirect','whatsapp']);
const keySchema=z.string().trim().min(12).max(512).regex(/^[!-~]+$/);
const access=['owner'];
const hookPath='/api/hooks/login/telegram/';
const networks=new BlockList();
networks.addSubnet('149.154.160.0',20);
networks.addSubnet('91.108.4.0',22);
const otp=()=>String(randomInt(100000,1000000));
const codeHash=(key,ref,code)=>keyedHash('login:'+ref+':'+code,key);

async function wazzup(key,path,body,timeout=7500){
  let res,data;
  try{
    res=await fetch('https://api.wazzup24.com/v3/'+path,{
      method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(timeout),redirect:'error'});
    data=await res.json();
  }catch{throw new Problem(502,'Wazzup не ответил. Попробуйте позже.','send_unknown');}
  if(body&&res.status>=500)throw new Problem(502,'Wazzup не подтвердил отправку.','send_unknown');
  need(res.ok&&!(body&&data?.error&&!data?.messageId),502,body?'Wazzup отклонил отправку. Выберите другой способ.':'Wazzup отклонил запрос. Проверьте API-ключ и права доступа.','send_rejected');
  return data;
}
async function channels(key,direct=false){
  const all=await wazzup(key,'channels');
  need(Array.isArray(all),502,'Не удалось получить каналы Wazzup');
  const items=all.filter(x=>(direct?x.transport==='tgapi':['whatsapp','wapi'].includes(x.transport))&&x.state==='active')
    .map(x=>({id:x.channelId,type:x.transport,number:x.plainId}));
  need(items.length,409,direct?'В Wazzup нужен активный канал Telegram по номеру телефона. Telegram Bot для этого не подходит.':'В Wazzup нет активного канала WhatsApp или WABA');
  return items;
}

function registerSettings(app,db,config){
  const settings='/api/admin/:tenant/customer-auth';
  app.get(settings,async req=>{
    const tenant=await app.scope(req,access);
    const tg=await record(db,tenant,kind,'telegram'),wa=await record(db,tenant,kind,'whatsapp');
    const direct=await record(db,tenant,kind,'telegramDirect');
    return {telegram:{enabled:!!tg?.data.enabled,username:tg?.data.username,polling:!!tg?.data.botKey,revision:tg?.revision||0,
        webhook:config.origin+hookPath+encodeURIComponent(tenant)},
      telegramDirect:{enabled:!!direct?.data.enabled,revision:direct?.revision||0,channel:direct?.data.channel,transport:direct?.data.transport},
      whatsapp:{enabled:!!wa?.data.enabled,channel:wa?.data.channel,templateId:wa?.data.templateId,revision:wa?.revision||0}};
  });
  async function getKey(tenant,key,direct){
    if(key)return keySchema.parse(key);
    const current=await record(db,tenant,kind,direct?'telegramDirect':'whatsapp');
    need(current?.data.secret&&current.data.transport!=='gateway',400,'Введите API-ключ Wazzup');
    return unseal(current.data.secret,config.key);
  }
  app.post(settings+'/channels',async req=>{
    const tenant=await app.scope(req,access);
    const direct=req.body?.provider==='telegramDirect';
    return channels(await getKey(tenant,req.body?.key,direct),direct);
  });
  app.put(settings+'/:provider',async req=>{
    const tenant=await app.scope(req,access),method=provider.parse(req.params.provider);
    const old=await record(db,tenant,kind,method);
    const revision=z.number().int().min(0).parse(req.body?.revision);
    need(revision===(old?.revision||0),409,'Настройки изменились. Откройте раздел заново.');
    const enabled=z.boolean().parse(req.body.enabled);
    let data;
    if(!enabled){
      need(old,404,'Способ ещё не подключён');
      data={...old.data,enabled:false};
    }else if(method==='telegram'&&req.body.botToken){
      const bot=z.string().regex(/^\d{5,16}:[\w-]{25,100}$/).parse(req.body.botToken);
      const call=config.botApi||botApi;
      const me=await call(bot,'getMe'),info=await call(bot,'getWebhookInfo');
      need(me.is_bot&&me.username,400,'Telegram не подтвердил бота');
      need(!info.url||info.url===config.origin+hookPath+encodeURIComponent(tenant),409,'Бот подключён к другому сервису.');
      if(info.url)await call(bot,'deleteWebhook',{drop_pending_updates:false});
      data={enabled,username:me.username,botKey:seal(bot,config.key)};
    }else if(method==='telegram'){
      const username=z.string().regex(/^[a-zA-Z0-9_]{5,32}$/).parse(req.body.username);
      const secret=z.string().regex(/^[a-f0-9]{64}$/).parse(req.body.secret);
      data={enabled,username,hookHash:hash(secret)};
    }else if(method==='telegramDirect'&&req.body.transport==='gateway'){
      const secret=req.body.key?seal(keySchema.parse(req.body.key),config.key):
        old?.data.transport==='gateway'?old.data.secret:null;
      need(secret,400,'Введите токен Telegram Gateway');
      data={enabled,transport:'gateway',secret};
    }else{
      const direct=method==='telegramDirect';
      const key=await getKey(tenant,req.body.key,direct);
      const channel=(await channels(key,direct)).find(x=>x.id===req.body.channelId);
      need(channel,400,'Выберите активный канал Wazzup');
      const templateId=channel.type==='wapi'?z.string().uuid().parse(req.body.templateId):null;
      data={enabled,transport:'wazzup',secret:seal(key,config.key),channel,templateId};
    }
    await db.transaction(async tx=>{
      const saved=old?await update(tx,tenant,kind,method,data,revision):await insert(tx,tenant,kind,method,data);
      need(saved,409,'Настройки изменились. Откройте раздел заново.');
      await tx.query('DELETE FROM messenger_challenges WHERE tenant_id=$1 AND provider=$2',[tenant,method]);
      await audit(tx,tenant,req.user.id,'customer-auth.update',method,{enabled});
    });
    return {ok:true};
  });
}

function registerTelegram(app,db,config){
  // Reply with a Bot API method in the webhook response, without retaining a bot token.
  app.post(hookPath+':tenant',async req=>{
    const tenant=req.params.tenant;
    const secret=req.headers['x-telegram-bot-api-secret-token'];
    const tg=await record(db,tenant,kind,'telegram');
    need(tg?.data.enabled&&tg.data.hookHash&&typeof secret==='string'&&equal(hash(secret),tg.data.hookHash)&&
      networks.check(req.ip.replace(/^::ffff:/,'')),403,'Запрос отклонён');
    return botAnswer(db,config,tg,tenant,req.body?.message);
  });
}

async function botAnswer(db,config,tg,tenant,m){
    if(!Number.isSafeInteger(m?.from?.id)||m.from.is_bot||m.chat?.type!=='private'||m.chat.id!==m.from.id)return {};
    const answer=(text,reply_markup={remove_keyboard:true})=>({method:'sendMessage',chat_id:m.chat.id,text,reply_markup});
    const chat=keyedHash('tg:'+tenant+':'+m.from.id,config.key);
    const start=/^\/start ([a-f0-9-]{36})$/.exec(m.text||'');
    if(start){
      const bound=await one(db,`UPDATE messenger_challenges SET chat_hash=$1 WHERE tenant_id=$2 AND provider='telegram'
        AND id=$3 AND revision=$4 AND expires_at>now() AND code_hash IS NULL AND (chat_hash IS NULL OR chat_hash=$1) RETURNING id`,
        [chat,tenant,start[1],tg.revision]);
      if(!bound)return answer('Ссылка устарела. Начните вход заново в приложении или на сайте.');
      return answer('Для входа подтвердите свой номер кнопкой ниже. Если вы не запрашивали вход, ничего не отправляйте.',
        {keyboard:[[{text:'Подтвердить мой номер',request_contact:true}]],resize_keyboard:true,one_time_keyboard:true});
    }
    if(!m.contact)return answer('Начните вход из профиля на сайте или в приложении.');
    if(m.contact.user_id!==m.from.id||m.forward_origin)return answer('Подтвердить можно только свой номер. Откройте ссылку из профиля ещё раз.');
    let number;
    try{number=phone(m.contact.phone_number);}catch{return answer('Нужен российский номер телефона.');}
    const code=otp();
    const sent=await db.transaction(async tx=>{
      const challenge=await one(tx,`SELECT id,phone_hash FROM messenger_challenges WHERE tenant_id=$1 AND chat_hash=$2 AND revision=$3
        AND provider='telegram' AND expires_at>now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,[tenant,chat,tg.revision]);
      if(!challenge||challenge.phone_hash!==keyedHash(number,config.key))return false;
      return !!await one(tx,'UPDATE messenger_challenges SET code_hash=$2 WHERE id=$1 AND code_hash IS NULL RETURNING id',
        [challenge.id,codeHash(config.key,challenge.id,code)]);
    });
    if(!sent)return answer('Проверьте номер в приложении и начните вход заново. Если код уже получен, используйте его.');
    return answer('Код для входа: '+code+'. Введите его на устройстве, с которого начали вход. Никому не сообщайте код.');
}

function botApi(bot,method,body={}){
  return new Promise((resolve,reject)=>{
    const host='api.telegram.org',local=process.env.TELEGRAM_LOCAL_TUNNEL==='true';
    const fail=()=>reject(new Problem(502,'Telegram не ответил. Проверьте подключение бота.'));
    const req=httpsRequest({hostname:local?'127.0.0.1':host,port:local?18444:443,servername:host,
      method:'POST',path:'/bot'+bot+'/'+method,headers:{Host:host,'Content-Type':'application/json'},
      signal:AbortSignal.timeout(9000)},res=>{
      let raw='';res.setEncoding('utf8');
      res.on('data',part=>{raw+=part;if(raw.length>2000000)res.destroy(new Error('size'));});
      res.on('error',fail);
      res.on('end',()=>{
        try{
          const data=JSON.parse(raw);
          if(data.ok)return resolve(data.result);
          reject(new Problem(502,res.statusCode===401?'Проверьте токен Telegram.':'Telegram отклонил запрос.'));
        }catch{fail();}
      });
    });
    req.on('error',fail);
    req.end(JSON.stringify(body));
  });
}

export function startBotWorker(db,config){
  const offsets=new Map();
  let active=false,stopped=false;
  async function poll(){
    if(active||stopped)return;
    active=true;
    try{
      const bots=await rows(db,"SELECT tenant_id,revision,data FROM records WHERE kind='customerAuth' AND id='telegram' AND data->>'enabled'='true' AND data ? 'botKey'");
      await Promise.allSettled(bots.map(async tg=>{
        const tenant=tg.tenant_id,bot=unseal(tg.data.botKey,config.key),key=tenant+':'+tg.revision;
        const call=config.botApi||botApi;
        try{
          const updates=await call(bot,'getUpdates',{offset:offsets.get(key)||0,allowed_updates:['message'],limit:20,timeout:3});
          for(const update of updates){
            if(stopped)return;
            offsets.set(key,update.update_id+1);
            if(!update.message||update.message.date<Date.now()/1000-300)continue;
            const answer=await botAnswer(db,config,tg,tenant,update.message);
            if(answer.method){
              const {method,...body}=answer;
              await call(bot,method,body);
            }
          }
        }catch{console.warn('Telegram bot polling failed',tenant);}
      }));
    }catch{console.warn('Telegram worker unavailable');}
    finally{active=false;}
  }
  const timer=setInterval(poll,1200);
  poll();
  return ()=>{stopped=true;clearInterval(timer);};
}

// A failure before TLS is established cannot have delivered an OTP. After sending
// the request a timeout is ambiguous, so let the buyer decide whether to retry.
function gatewayRequest(secret,number,code){
  return new Promise((resolve,reject)=>{
    let connected=false;
    const fail=()=>reject(new Problem(502,'Telegram не подтвердил отправку кода.',connected?'send_unknown':'send_rejected'));
    const host='gatewayapi.telegram.org';
    const tunnel=process.env.TELEGRAM_LOCAL_TUNNEL==='true';
    const req=httpsRequest({
      hostname:tunnel?'127.0.0.1':host,port:tunnel?18443:443,servername:host,
      path:'/sendVerificationMessage',
      agent:false,method:'POST',headers:{Host:host,Authorization:'Bearer '+secret,'Content-Type':'application/json'},
      signal:AbortSignal.timeout(4200)
    },res=>{
      let raw='';
      res.setEncoding('utf8');
      res.on('data',part=>{raw+=part;if(raw.length>65536)res.destroy(new Error('Invalid response'));});
      res.on('error',fail);
      res.on('end',()=>{
        try{resolve(JSON.parse(raw));}catch{fail();}
      });
    });
    req.on('error',fail);
    req.on('socket',socket=>socket.once('secureConnect',()=>{
      connected=true;
      req.end(JSON.stringify({phone_number:number,code,ttl:300}));
    }));
  });
}

async function sendDirect(data,key,number,ref,code,business,sendGateway){
  const secret=unseal(data.secret,key);
  const telegram=data.channel?.type==='tgapi';
  if(data.transport==='gateway'){
    const result=await sendGateway(secret,number,code);
    need(result?.ok!==false,502,'Telegram не принял запрос для этого номера.','send_rejected');
    need(result?.ok&&result?.result?.request_id,502,'Telegram не подтвердил отправку кода.','send_unknown');
    return;
  }
  const message=await wazzup(secret,'message',{
    channelId:data.channel.id,crmMessageId:ref,clearUnanswered:false,
    ...(telegram?{chatType:'telegram',phone:number.slice(1)}:{chatType:'whatsapp',chatId:number.slice(1)}),
    ...(data.templateId?{templateId:data.templateId,templateValues:[code]}:
      {text:business+' · Код для входа: '+code+'. Действует 5 минут. Никому не сообщайте код.'})
  },telegram?4200:5000);
  need(message?.messageId,502,'Wazzup не подтвердил отправку кода.','send_unknown');
}

async function startLogin(db,config,req){
  const {tenant}=req.params;
  const input=z.object({provider:z.enum(['auto','telegram','whatsapp','bot']),phone:z.string().max(30)}).strict().parse(req.body);
  const number=phone(input.phone),phoneHash=keyedHash(number,config.key);
  const [direct,wa,bot]=await Promise.all(['telegramDirect','whatsapp','telegram'].map(async name=>{
    const row=await record(db,tenant,kind,name);
    return row?.data.enabled?row:null;
  }));
  const auto=input.provider==='auto';
  const first=auto?(direct||wa||bot):input.provider==='whatsapp'?wa:input.provider==='bot'?bot:(direct||bot);
  need(first,409,'Способ входа сейчас недоступен');
  await throttle(db,'messenger:ip:'+hash(req.ip),15);
  await throttle(db,'messenger:cooldown:'+tenant+':'+phoneHash,1,10);
  await throttle(db,'messenger:phone:'+phoneHash,6);
  const business=await one(db,'SELECT name FROM tenants WHERE id=$1',[tenant]);
  async function attempt(settings){
    const ref=id(),proof=token(),isBot=settings.id==='telegram',code=isBot?null:otp();
    const result={challengeId:ref,proof,expiresIn:300,provider:settings.id==='whatsapp'?'whatsapp':'telegram'};
    if(!isBot){
      try{await sendDirect(settings.data,config.key,number,ref,code,business.name,config.sendTelegramGateway??gatewayRequest);}
      catch(error){
        // A timeout can follow a successful send. Preserve the code and avoid a duplicate message.
        if(error.code!=='send_unknown')throw error;
        result.unconfirmed=true;
      }
    }else result.username=settings.data.username;
    await db.transaction(async tx=>{
      const current=await one(tx,'SELECT revision FROM records WHERE tenant_id=$1 AND kind=$2 AND id=$3 FOR SHARE',[tenant,kind,settings.id]);
      need(current?.revision===settings.revision,409,'Настройки входа изменились. Запросите новый код.');
      await tx.query('DELETE FROM messenger_challenges WHERE tenant_id=$1 AND phone_hash=$2',[tenant,phoneHash]);
      await tx.query(`INSERT INTO messenger_challenges(id,tenant_id,provider,revision,proof_hash,phone_hash,phone_encrypted,code_hash,expires_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '5 minutes')`,
        [ref,tenant,settings.id,settings.revision,hash(proof),phoneHash,seal(number,config.key),code?codeHash(config.key,ref,code):null]);
    });
    return result;
  }
  try{return await attempt(first);}
  catch(error){
    if(auto&&first===direct&&wa&&error.code==='send_rejected')return attempt(wa);
    throw error;
  }
}

export function registerMessengerAuth(app,db,config){
  registerSettings(app,db,config);
  registerTelegram(app,db,config);
  startGuestSync(app,db,config);
  const route='/api/public/:tenant/auth/';
  app.get(route+'methods',async req=>{
    const enabled=async name=>!!(await record(db,req.params.tenant,kind,name))?.data.enabled;
    const bot=await enabled('telegram'),direct=await enabled('telegramDirect');
    return {telegram:direct||bot,whatsapp:await enabled('whatsapp'),direct,bot,call:!!config.smsruKey};
  });
  app.get(route+'me',{preHandler:app.customer},async req=>{
    const customer=await one(db,'SELECT phone_encrypted,profile_encrypted FROM customers WHERE tenant_id=$1 AND id=$2',
      [req.customer.tenant_id,req.customer.customer_id]);
    const profile=customer.profile_encrypted&&unseal(customer.profile_encrypted,config.key);
    return {phone:unseal(customer.phone_encrypted,config.key),fullName:profile?profile.firstName+' '+profile.lastName:undefined};
  });
  app.post(route+'permanent/start',async req=>{
    const {tenant}=req.params;
    const number=phone(z.object({phone:z.string().max(30)}).strict().parse(req.body).phone);
    need(tenant==='unagi' && config.permanentLoginPhone && config.permanentLoginCode &&
      equal(keyedHash(number,config.key),keyedHash(config.permanentLoginPhone,config.key)),
      404,'Способ входа недоступен');
    need(req.headers['x-unagi-client']==='site'||req.headers['x-unagi-client']==='android',403,'Неизвестный клиент');
    await throttle(db,'permanent:ip:'+hash(req.ip),15);
    await throttle(db,'permanent:phone:'+keyedHash(number,config.key),6);
    await db.query('DELETE FROM messenger_challenges WHERE tenant_id=$1 AND phone_hash=$2',[tenant,keyedHash(number,config.key)]);
    const challengeId=id(),proof=token();
    await db.query(`INSERT INTO messenger_challenges(id,tenant_id,provider,revision,proof_hash,phone_hash,phone_encrypted,code_hash,expires_at)
      VALUES($1,$2,'permanent',0,$3,$4,$5,NULL,now()+interval '5 minutes')`,
      [challengeId,tenant,hash(proof),keyedHash(number,config.key),seal(number,config.key)]);
    return {challengeId,proof,expiresIn:300,provider:'permanent'};
  });
  app.post(route+'permanent/verify',async(req,reply)=>{
    const {tenant}=req.params;
    const {challengeId,proof,code,profile}=z.object({profile:guestProfile.optional(),challengeId:z.string().uuid(),proof:z.string().length(64),code:z.string().regex(/^\d{4}$/)}).strict().parse(req.body);
    const site=req.headers['x-unagi-client']==='site';
    need(site||req.headers['x-unagi-client']==='android',403,'Неизвестный клиент');
    await throttle(db,'permanent:verify:ip:'+hash(req.ip),20);
    await throttle(db,'permanent:verify:challenge:'+challengeId,5,300);
    const session=await db.transaction(async tx=>{
      const row=await one(tx,`SELECT * FROM messenger_challenges WHERE tenant_id=$1 AND id=$2 AND provider='permanent'
        AND proof_hash=$3 AND expires_at>now() AND attempts<5 FOR UPDATE`,[tenant,challengeId,hash(proof)]);
      need(row,401,'Запрос истёк или код уже использован. Запросите новый код.');
      const number=unseal(row.phone_encrypted,config.key);
      if(!config.permanentLoginCode || !equal(keyedHash(code,config.key),keyedHash(config.permanentLoginCode,config.key)) ||
        !equal(keyedHash(number,config.key),keyedHash(config.permanentLoginPhone,config.key))){
        await tx.query('UPDATE messenger_challenges SET attempts=attempts+1 WHERE id=$1',[row.id]);
        return null;
      }
      await tx.query('DELETE FROM messenger_challenges WHERE id=$1',[row.id]);
      const login=await customerSession(tx,row);
      const fullName=profile?await saveProfile(tx,row,profile,config.key):undefined;
      return {...login,fullName,phone:number};
    });
    need(session,401,'Код не подошёл. Проверьте цифры или запросите новый код.');
    if(site){
      reply.setCookie('unagi_guest',session.token,{path:'/api/public/'+tenant+'/',secure:config.production,httpOnly:true,sameSite:'strict',maxAge:session.expiresIn});
      delete session.token;
    }
    return session;
  });
  app.post(route+'start',req=>startLogin(db,config,req));
  app.post(route+'verify',async(req,reply)=>{
    const {tenant}=req.params;
    const {challengeId,proof,code,profile}=z.object({profile:guestProfile.optional(),challengeId:z.string().uuid(),proof:z.string().length(64),code:z.string().regex(/^\d{6}$/)}).strict().parse(req.body);
    const site=req.headers['x-unagi-client']==='site';
    need(site||req.headers['x-unagi-client']==='android',403,'Неизвестный клиент');
    await throttle(db,'verify:ip:'+hash(req.ip),40);
    const session=await db.transaction(async tx=>{
      const row=await one(tx,`SELECT c.* FROM messenger_challenges c JOIN records r ON r.tenant_id=c.tenant_id AND r.kind='customerAuth'
        AND r.id=c.provider AND r.revision=c.revision WHERE c.tenant_id=$1 AND c.id=$2 AND c.proof_hash=$3
        AND c.expires_at>now() AND c.attempts<5 FOR UPDATE OF c`,[tenant,challengeId,hash(proof)]);
      need(row,401,'Запрос истёк или код уже использован. Запросите новый код.');
      if(!row.code_hash||!equal(row.code_hash,codeHash(config.key,row.id,code))){
        await tx.query('UPDATE messenger_challenges SET attempts=attempts+1 WHERE id=$1',[row.id]);
        return null;
      }
      await tx.query('DELETE FROM messenger_challenges WHERE id=$1',[row.id]);
      const login=await customerSession(tx,row);
      // Older clients can still sign in, but cannot overwrite names with blank fields.
      const fullName=profile?await saveProfile(tx,row,profile,config.key):undefined;
      return {...login,fullName,phone:unseal(row.phone_encrypted,config.key)};
    });
    need(session,401,'Код не подошёл. Проверьте цифры или запросите новый код.');
    if(site){
      reply.setCookie('unagi_guest',session.token,{path:'/api/public/'+tenant+'/',secure:config.production,httpOnly:true,sameSite:'strict',maxAge:session.expiresIn});
      delete session.token;
    }
    return session;
  });
}
