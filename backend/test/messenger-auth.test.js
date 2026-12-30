import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {configuration} from '../src/config.js';
import {syncGuest} from '../src/guest-profile.js';
import {seal} from '../src/security.js';
import {database,one,insert} from '../src/db.js';
import {createApp} from '../src/server.js';
import {seed} from '../src/seed.js';

const origin='https://admin.example',password='test-password-not-real',secret='b'.repeat(64);
const config=configuration({ENCRYPTION_KEY:randomBytes(32).toString('hex'),PUBLIC_ORIGIN:origin,DATA_DIR:'memory://'});
const admin='/api/admin/unagi/customer-auth',path='/api/public/unagi/auth/',hook='/api/hooks/login/telegram/unagi';
let db,app,owner,transport='whatsapp',sent;
const site={'x-unagi-client':'site'},android={'x-unagi-client':'android'};
const request=(url,payload,headers={},method=payload?'POST':'GET')=>app.inject({method,url,payload,headers});
const save=(name,payload)=>request(admin+'/'+name,payload,owner,'PUT');
const waKey='test-only-Wazzup-token',templateId='fa9d8382-1c35-4c62-9aed-09b650ee0cc2';
const actual=globalThis.fetch;
before(async()=>{
  db=await database(config);await seed(db,{adminPassword:password,ownerPassword:password});
  app=await createApp(config,db);await app.ready();
  const login=await request('/api/auth/login',{email:'owner@unagi.local',password},{origin});
  const cookie='unagi_session='+login.cookies[0].value;
  owner={cookie,origin,'x-csrf-token':(await request('/api/auth/me',null,{cookie})).json().csrf};
  globalThis.fetch=async (url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer '+waKey);
    if(url.endsWith('/channels'))return Response.json([{channelId:'a',transport,state:'active',plainId:'70000000000'},{transport:'telegram',state:'active'},{transport:'whatsapp',state:'disabled'}]);
    assert.equal(url,'https://api.wazzup24.com/v3/message');
    sent=JSON.parse(options.body);
    return Response.json({messageId:'sent'},{status:201});
  };
});
after(async()=>{globalThis.fetch=actual;await app.close();await db.close();});

test('settings are scoped, secrets redacted and disabled methods inaccessible',async()=>{
  assert.equal((await request(admin)).statusCode,401);
  assert.equal((await request(admin.replace('unagi','other'),null,owner)).statusCode,403);
  assert.deepEqual((await request(path+'methods')).json(),{telegram:false,whatsapp:false,direct:false,bot:false,call:false});
  assert.equal((await request(path+'start',{phone:'79000000011',provider:'telegram'})).statusCode,409);
  assert.equal((await save('telegram',{revision:0,enabled:true,username:'TestBot',secret})).statusCode,200);
  assert.equal((await request(admin+'/channels',{key:waKey},owner)).json().length,1);
  assert.equal((await save('whatsapp',{revision:0,enabled:true,channelId:'a',key:waKey})).statusCode,200);
  const info=await request(admin,null,owner);
  assert(!info.body.includes(secret)&&!info.body.includes(waKey));
  assert.deepEqual((await request(path+'methods')).json(),{telegram:true,whatsapp:true,direct:false,bot:true,call:false});
  assert(!JSON.stringify((await db.query("SELECT data FROM records WHERE kind='customerAuth'")).rows).includes(waKey));
});
const number='+79000000011';
const verify=(c,code,headers=site)=>request(path+'verify',{challengeId:c.challengeId,proof:c.proof,code},headers);
test('Telegram requires private own matching contact, proof, and single-use code, then sets a revocable cookie',async()=>{
  const c=(await request(path+'start',{phone:number,provider:'telegram'})).json();
  assert.equal(c.username,'TestBot');
  const message=(extra,token=secret)=>app.inject({method:'POST',url:hook,remoteAddress:'149.154.160.15',payload:{message:{chat:{id:99,type:'private'},from:{id:99},...extra}},headers:{'x-telegram-bot-api-secret-token':token}});
  const start={text:'/start '+c.challengeId};
  assert.equal((await request(hook,{message:start},{'x-telegram-bot-api-secret-token':secret})).statusCode,403);
  assert.equal((await message(start,'wrong')).statusCode,403);
  assert.deepEqual((await message({...start,chat:{id:99,type:'group'}})).json(),{});
  assert.equal((await message(start)).json().reply_markup.keyboard[0][0].request_contact,true);
  for(const contact of [{phone_number:number,user_id:100},{phone_number:'79000000010',user_id:99}])
    assert(!/\d{6}/.test((await message({contact})).json().text));
  const code=(await message({contact:{phone_number:number,user_id:99}})).json().text.match(/\d{6}/)[0];
  assert.equal((await verify({...c,proof:'a'.repeat(64)},code)).statusCode,401);
  const login=profile=>request(path+'verify',{challengeId:c.challengeId,proof:c.proof,code,profile},site);
  assert.equal((await login({firstName:'Анна',lastName:' '})).statusCode,400);
  assert.equal((await login({firstName:'Анна',lastName:'Иванова',phone:number})).statusCode,400);
  const r=await login({firstName:' Анна ',lastName:'Иванова'});
  assert.equal(r.json().fullName,'Анна Иванова');
  assert.equal(r.statusCode,200,r.body);assert(!r.json().token);assert.equal(r.cookies[0].httpOnly,true);
  assert.equal((await verify(c,code)).statusCode,401);
  const cookie='unagi_guest='+r.cookies[0].value;
  assert.equal((await request(path+'me',null,{cookie})).json().phone,number);
  assert.equal((await request(path.replace('unagi','other')+'me',null,{cookie})).statusCode,401);
  assert.equal((await request(path+'logout',{},{cookie})).statusCode,403);
  assert.equal((await request(path+'logout',{},{cookie,...site})).statusCode,200);
  assert.equal((await request(path+'me',null,{cookie})).statusCode,401);
});
test('WhatsApp confirms same customer, authenticates Android and limits resends',async()=>{
  const start=()=>request(path+'start',{provider:'whatsapp',phone:'+79000000011'});
  await db.query("DELETE FROM rate_buckets WHERE key LIKE 'messenger:cooldown:%'");
  const reply=await start(),code=sent.text.match(/\d{6}/)[0];
  assert.equal(sent.chatId,number.slice(1));assert.equal(sent.crmMessageId,reply.json().challengeId);
  assert.equal((await start()).statusCode,429);
  const {challengeId,proof}=reply.json();
  const r=await request(path+'verify',{challengeId,proof,code,profile:{firstName:'Анна-Мария',lastName:'Петрова',branchId:'point-2'}},android);
  assert.equal(r.statusCode,200,r.body);assert.equal(r.json().token.length,64);
  const headers={authorization:'Bearer '+r.json().token};
  assert.equal((await request(path+'me',null,headers)).json().phone,number);
  assert.equal((await one(db,'SELECT count(*)::int AS n FROM customers')).n,1);
  assert.equal((await request(path+'me',null,headers)).json().fullName,'Анна-Мария Петрова');
  await db.query("UPDATE records SET data=data||$1::jsonb WHERE kind='branch' AND id='point-2'",[JSON.stringify({active:true,brandId:'unagi-1',organizationId:'second'})]);
  await insert(db,'unagi','integration','iiko_unagi-1',{secret:seal({apiLogin:'example'},config.key)});
  await syncGuest(db,config,async()=>{throw Error('timeout');});
  assert.equal((await one(db,'SELECT profile_attempts FROM customers')).profile_attempts,1);
  await db.query('UPDATE customers SET profile_due=now()');
  let payload;
  await syncGuest(db,config,async body=>{payload=body;return {id:'de44f314-a742-4123-a094-ec7ec0710092'};});
  assert.deepEqual(payload,{phone:number,name:'Анна-Мария',surName:'Петрова',organizationId:'second'});
  assert.equal(await syncGuest(db,config),false);
  assert.equal((await request(path+'logout',{},headers)).statusCode,200);
});
test('WABA templates, guess limits, expiry and deactivation',async()=>{
  transport='wapi';
  assert.equal((await save('whatsapp',{revision:1,enabled:true,channelId:'a',templateId})).statusCode,200);
  const start=async phone=>(await request(path+'start',{provider:'whatsapp',phone})).json();
  const c=await start('79000000022');
  assert.equal(sent.templateId,templateId);assert(!sent.text);
  const code=sent.templateValues[0];
  for(let i=0;i<5;i++)assert.equal((await verify(c,'000000')).statusCode,401);
  assert.equal((await verify(c,code)).statusCode,401);
  const expired=await start('79000000033');
  await db.query("UPDATE messenger_challenges SET expires_at=now()-interval '1 second'");
  assert.equal((await verify(expired,sent.templateValues[0])).statusCode,401);
  const next=await start('79000000044');
  assert.equal((await save('whatsapp',{revision:2,enabled:false})).statusCode,200);
  assert.equal((await verify(next,sent.templateValues[0])).statusCode,401);
});
test('automatic Telegram, explicit rejection, manual retries and unknown delivery status',async()=>{
  await db.query("DELETE FROM rate_buckets WHERE key LIKE 'messenger:ip:%'");
  const requests=[];
  let refusal=false,timeout=false;
  const previous=globalThis.fetch;
  globalThis.fetch=async (url,options)=>{
    if(url.endsWith('/channels'))return Response.json([
      {channelId:'a',transport:'whatsapp',state:'active'},{channelId:'b',transport:'tgapi',state:'active'},
      {channelId:'c',transport:'telegram',state:'active'}]);
    const body=JSON.parse(options.body);
    requests.push(body);
    if(body.chatType==='telegram'){
      if(timeout)throw new Error('test timeout');
      if(refusal)return Response.json({ok:false,error:'unavailable'},{status:400});
    }
    return Response.json({messageId:'ok'},{status:201});
  };
  const again=async()=>db.query("UPDATE rate_buckets SET expires_at=now()-interval '1 second' WHERE key LIKE 'messenger:cooldown:%'");
  const start=(provider='auto',phone='79000000051')=>request(path+'start',{phone,provider});
  try{
    assert.equal((await save('whatsapp',{revision:3,enabled:true,key:waKey,channelId:'a'})).statusCode,200);
    assert.equal((await start('auto','79000000058')).json().provider,'whatsapp');
    const channels=await request(admin+'/channels',{key:waKey,provider:'telegramDirect'},owner);
    assert.deepEqual(channels.json().map(x=>x.id),['b']);
    assert.equal((await save('telegramDirect',{revision:0,enabled:true,key:waKey,channelId:'b'})).statusCode,200);
    requests.length=0;
    const c=(await start()).json();
    assert.equal(c.provider,'telegram');assert(!c.username);
    assert.equal(requests.length,1);assert.equal(requests[0].phone,'79000000051');assert(!requests[0].chatId);
    assert.equal((await start('whatsapp')).statusCode,429);
    const cooldown=await one(db,"SELECT extract(epoch from (expires_at-now()))::float AS remaining FROM rate_buckets WHERE key LIKE 'messenger:cooldown:%' ORDER BY expires_at DESC LIMIT 1");
    assert(cooldown.remaining>8&&cooldown.remaining<=10);
    await again();
    const c2=(await start('whatsapp')).json();
    assert.equal(requests.at(-1).chatType,'whatsapp');
    assert.equal((await verify(c,requests[0].text.match(/\d{6}/)[0])).statusCode,401);
    assert.equal((await verify(c2,requests.at(-1).text.match(/\d{6}/)[0])).statusCode,200);
    refusal=true;
    const fallback=(await start('auto','79000000052')).json();
    assert.equal(fallback.provider,'whatsapp');
    assert.deepEqual(requests.slice(-2).map(x=>x.chatType),['telegram','whatsapp']);
    assert.equal((await verify(fallback,requests.at(-1).text.match(/\d{6}/)[0])).statusCode,200);
    const count=requests.length;
    assert.equal((await start('telegram','79000000053')).statusCode,502);
    assert.equal(requests.length,count+1);
    timeout=true;
    const uncertain=(await start('auto','79000000054')).json();
    assert.equal(uncertain.unconfirmed,true);assert.equal(requests.length,count+2);
    assert.equal((await verify(uncertain,requests.at(-1).text.match(/\d{6}/)[0])).statusCode,200);
    assert.equal((await save('telegramDirect',{revision:1,enabled:true,transport:'gateway',key:'gateway-test-key-only'})).statusCode,200);
    assert(!(await request(admin,null,owner)).body.includes('gateway-test-key-only'));
    timeout=false;refusal=false;
    config.sendTelegramGateway=async (key,phone_number,code)=>{
      assert.equal(key,'gateway-test-key-only');
      requests.push({phone_number,code});
      return refusal?{ok:false,error:'unavailable'}:{ok:true,result:{request_id:'demo'}};
    };
    const gateway=(await start('auto','79000000055')).json();
    assert.equal(requests.at(-1).phone_number,'+79000000055');
    assert.equal((await verify(gateway,requests.at(-1).code)).statusCode,200);
    refusal=true;
    assert.equal((await start('auto','79000000056')).json().provider,'whatsapp');
    config.sendTelegramGateway=async()=>{throw Object.assign(new Error('no connection'),{code:'send_rejected'});};
    assert.equal((await start('auto','79000000057')).json().provider,'whatsapp');
  }finally{globalThis.fetch=previous;delete config.sendTelegramGateway;}
});
test('VPN bot polling checks the bot, removes only our webhook and issues a working code',async()=>{
  const {startBotWorker}=await import('../src/messenger-auth.js');
  const botToken='123456:'+'x'.repeat(35);
  const calls=[],answers=[];
  let challenge;
  const phone='79000000888';
  config.botApi=async(bot,method,body)=>{
    assert.equal(bot,botToken);calls.push(method);
    if(method==='getMe')return {is_bot:true,username:'TestBot'};
    if(method==='getWebhookInfo')return {url:origin+hook};
    if(method==='deleteWebhook')return true;
    if(method==='getUpdates')return [{text:'/start '+challenge.challengeId},{contact:{phone_number:phone,user_id:91}}].map((data,i)=>({update_id:i+1,message:{date:Date.now()/1000,from:{id:91},chat:{id:91,type:'private'},...data}}));
    if(method==='sendMessage')answers.push(body);
  };
  await db.query("DELETE FROM rate_buckets WHERE key LIKE 'messenger:ip:%'");
  const result=await save('telegram',{revision:1,enabled:true,botToken});
  assert.equal(result.statusCode,200,result.body);
  assert(!JSON.stringify((await db.query("SELECT data FROM records WHERE kind='customerAuth'")).rows).includes(botToken));
  challenge=(await request(path+'start',{provider:'bot',phone})).json();
  const stop=startBotWorker(db,config);
  try{
    for(let i=0;i<50&&answers.length<2;i++)await new Promise(r=>setTimeout(r,20));
    assert.deepEqual(calls,['getMe','getWebhookInfo','deleteWebhook','getUpdates','sendMessage','sendMessage']);
    assert.equal((await verify(challenge,answers[1].text.match(/\d{6}/)[0])).statusCode,200);
  }finally{stop();delete config.botApi;}
});
