import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { configuration } from '../src/config.js';
import { database,one,insert,record } from '../src/db.js';
import { createApp } from '../src/server.js';
import { seed } from '../src/seed.js';
import { id,passwordHash,seal,unseal,totp,verifyTotp } from '../src/security.js';
import { maxBonus,csvCell } from '../src/domain.js';
import { tbankToken,verifyTbank } from '../src/providers.js';
import { iikoCardNumber,iikoBonusWallets } from '../src/auth.js';
test('iiko bonus card uses Sellkit only, distinguishing zero and missing balance',()=>{
  assert.deepEqual(iikoBonusWallets({customer:{walletBalances:[
    {type:0,name:'Sellkit',balance:500},{type:4,balance:1000},{type:1,name:' SellKit ',balance:0,id:'secret'},
    {type:1,name:'B',balance:54.5},{type:1,balance:null}
  ]}}),[{name:'Sellkit',balance:0}]);
  assert.deepEqual(iikoBonusWallets({walletBalances:[{type:1,name:'Other',balance:150}]}),[]);
  assert.deepEqual(iikoBonusWallets({}),[]);
});
import { generateInvoice,queueReminders } from '../src/billing.js';

let db,app,platform,owner,operator,other;
const origin='http://127.0.0.1:4300',password='test-password-never-for-production';
const config=configuration({ENCRYPTION_KEY:randomBytes(32).toString('hex'),PUBLIC_ORIGIN:origin,DATA_DIR:'memory://'});
async function login(email){const r=await app.inject({method:'POST',url:'/api/auth/login',headers:{origin},payload:{email,password}});assert.equal(r.statusCode,200,r.body);const cookie=r.cookies[0].name+'='+r.cookies[0].value;const me=await app.inject({url:'/api/auth/me',headers:{cookie}});return {cookie,origin,'x-csrf-token':me.json().csrf};}
const req=(headers,method,url,body,extra={})=>app.inject({method,url,headers:{...headers,...extra},...(body?{payload:body}:{})});
const input=()=>({brandId:'unagi-1',branchId:'point-1',methodId:'unagi-1-cash',mode:'pickup',items:[{productId:'point-1-philadelphia',quantity:2}]});
before(async()=>{
  db=await database(config);await seed(db,{adminPassword:password,ownerPassword:password});
  await db.query("INSERT INTO tenants(id,name,email) VALUES('other','Other business','other@example.invalid')");
  for(const [email,role,tenant]of[['operator@unagi.local','operator','unagi'],['other@local.invalid','owner','other']])await db.query('INSERT INTO users(id,email,name,role,password,tenant_id) VALUES($1,$2,$3,$4,$5,$6)',[id(),email,email,role,await passwordHash(password),tenant]);
  app=await createApp(config,db);await app.ready();platform=await login('admin@platform.local');owner=await login('owner@unagi.local');operator=await login('operator@unagi.local');other=await login('other@local.invalid');
});
after(async()=>{await app?.close();await db?.close();});

test('tenant isolation is enforced server-side for reads and writes',async()=>{
  for(const url of ['/api/admin/unagi/orders','/api/admin/unagi/catalog','/api/admin/unagi/reports','/api/admin/unagi/audit','/api/admin/unagi/overview'])assert.equal((await req(other,'GET',url)).statusCode,403,url);
  assert.equal((await req(other,'POST','/api/admin/unagi/brand',{name:'Intrusion'})).statusCode,403);
  assert.equal((await req(owner,'GET','/api/platform/tenants')).statusCode,403);
});
test('role restrictions and CSRF are independent of the UI',async()=>{
  assert.equal((await req(operator,'POST','/api/admin/unagi/brand',{name:'No'})).statusCode,403);
  assert.equal((await req(operator,'GET','/api/admin/unagi/users')).statusCode,403);
  assert.equal((await req({...owner,'x-csrf-token':'bad'},'POST','/api/admin/unagi/brand',{name:'No'})).statusCode,403);
  assert.equal((await req({...owner,origin:'https://attacker.invalid'},'POST','/api/admin/unagi/brand',{name:'No'})).statusCode,403);
});
test('order totals use catalog prices and reject unknown fields',async()=>{
  const result=await req(owner,'POST','/api/admin/unagi/orders/sandbox',input(),{'idempotency-key':'test-create-01'});assert.equal(result.statusCode,200,result.body);assert.equal(result.json().total,118000);assert.equal(result.json().mode,'sandbox');assert.equal(result.json().payment_status,'unpaid');
  const tampered={...input(),total:1};assert.equal((await req(owner,'POST','/api/admin/unagi/orders/sandbox',tampered,{'idempotency-key':'test-tamper-01'})).statusCode,400);
});
test('concurrent retry creates one order; a changed payload cannot reuse its key',async()=>{
  const responses=await Promise.all([1,2].map(()=>req(owner,'POST','/api/admin/unagi/orders/sandbox',input(),{'idempotency-key':'test-repeat-01'})));responses.forEach(r=>assert.equal(r.statusCode,200,r.body));assert.equal(responses[0].json().id,responses[1].json().id);
  const different=input();different.items[0].quantity=3;assert.equal((await req(owner,'POST','/api/admin/unagi/orders/sandbox',different,{'idempotency-key':'test-repeat-01'})).statusCode,409);
});
test('cross-brand items and bonus calculation without iikoCard fail closed',async()=>{
  const b=input();b.items[0].productId='point-2-philadelphia';assert.equal((await req(owner,'POST','/api/admin/unagi/orders/sandbox',b,{'idempotency-key':'test-brand-01'})).statusCode,409);
  assert.equal((await req(owner,'POST','/api/admin/unagi/orders/sandbox',{...input(),requestedBonus:10},{'idempotency-key':'test-bonus-01'})).statusCode,409);
});
test('status transitions require revision and valid sequence',async()=>{
  let o=(await req(owner,'POST','/api/admin/unagi/orders/sandbox',input(),{'idempotency-key':'test-state-01'})).json();
  const act=(action,revision)=>req(owner,'POST','/api/admin/unagi/orders/'+o.id+'/action',{action,revision,reason:'Test scenario'});
  assert.equal((await act('completed',o.revision)).statusCode,409);
  let r=await act('accepted',o.revision);assert.equal(r.statusCode,200,r.body);o=r.json();
  assert.equal((await act('preparing',o.revision-1)).statusCode,409);
  for(const action of ['mark_paid','preparing','ready','completed','refund']){r=await act(action,o.revision);assert.equal(r.statusCode,200,r.body);o=r.json();}
  assert.equal(o.payment_status,'refunded');assert.equal(o.data.refunded,o.total);
});
test('manual pause blocks new orders without hiding past orders',async()=>{
  await req(platform,'PATCH','/api/platform/tenants/unagi',{acceptingOrders:false,disabledFeatures:[],reason:'Manual maintenance'});
  assert.equal((await req(owner,'POST','/api/admin/unagi/orders/sandbox',input(),{'idempotency-key':'test-paused-01'})).statusCode,409);
  assert.equal((await req(owner,'GET','/api/admin/unagi/orders')).statusCode,200);
  await req(platform,'PATCH','/api/platform/tenants/unagi',{acceptingOrders:true,disabledFeatures:[],reason:'Resume orders'});
});
test('theme draft is not public until published; revision conflicts cannot overwrite changes',async()=>{
  const old=await record(db,'unagi','theme','unagi-1');const draft={...old.data.draft,primary:'#112233'};
  const saved=await req(owner,'PUT','/api/admin/unagi/themes/unagi-1',{revision:old.revision,data:draft});assert.equal(saved.statusCode,200,saved.body);
  assert.equal((await req(owner,'PUT','/api/admin/unagi/themes/unagi-1',{revision:old.revision,data:draft})).statusCode,409);
  let pub=(await app.inject('/api/public/unagi/config')).json();assert.equal(pub.brands[0].theme,null);
  const published=await req(owner,'POST','/api/admin/unagi/themes/unagi-1/publish',{revision:saved.json().revision});assert.equal(published.statusCode,200,published.body);
  pub=(await app.inject('/api/public/unagi/config')).json();assert.equal(pub.brands[0].theme.primary,'#112233');
});
test('secrets stay encrypted and never appear in overview or audit',async()=>{
  const secret='test-provider-secret';const r=await req(platform,'POST','/api/admin/unagi/integrations',{provider:'iiko',brandId:'unagi-1',apiLogin:secret});assert.equal(r.statusCode,200,r.body);
  const row=await record(db,'unagi','integration','iiko_unagi-1');assert.ok(!JSON.stringify(row).includes(secret));
  assert.equal(unseal(row.data.secret,config.key).apiLogin,secret);
  assert.ok(!(await req(owner,'GET','/api/admin/unagi/overview')).body.includes(secret));
  assert.ok(!(await req(owner,'GET','/api/admin/unagi/audit')).body.includes(secret));
});
test('subscription invoice and reminders deduplicate; no automatic restriction',async()=>{
  await insert(db,'unagi','tariff',id(),{type:'subscription',monthly:500000,implementation:2000000,effectiveFrom:'2025-01-01',commissionBps:0,includeDelivery:false});
  const first=await generateInvoice(db,'unagi','2025-02'),second=await generateInvoice(db,'unagi','2025-02');assert.equal(first.id,second.id);assert.equal(first.amount,500000);
  assert.equal(await queueReminders(db,new Date('2025-03-01T12:00:00Z')),1);assert.equal(await queueReminders(db,new Date('2025-03-01T12:00:00Z')),0);
  assert.equal((await one(db,"SELECT accepting_orders FROM tenants WHERE id='unagi'")).accepting_orders,true);
});
test('reports separate sandbox/live and escape spreadsheet formulas',async()=>{
  const live=(await req(owner,'GET','/api/admin/unagi/reports?mode=live')).json();assert.equal(live.summary.orders,0);
  const demo=(await req(owner,'GET','/api/admin/unagi/reports?mode=sandbox')).json();assert.ok(demo.summary.orders>0);assert.ok(demo.summary.refunds>0);
  assert.equal(csvCell('=HYPERLINK("bad")'),'"\'=HYPERLINK(""bad"")"');
});
test('live ordering and phone login never silently fall back to test authorization',async()=>{
  assert.equal((await app.inject({method:'POST',url:'/api/public/unagi/orders',payload:input()})).statusCode,401);
  const call=await app.inject({method:'POST',url:'/api/public/unagi/auth/call',payload:{phone:'+79000000000'}});assert.equal(call.statusCode,503);
});
test('bonus cap is the minimum of balance, iiko permission and business limit',()=>{
  assert.equal(maxBonus({balance:500,allowedByIiko:400,subtotal:100000,limitType:'percent',limit:30}),300);
  assert.equal(maxBonus({balance:100,allowedByIiko:90,subtotal:100000,limitType:'amount',limit:200}),90);
});
test('T-Bank token matches official example; tampered amount fails',()=>{
  const b={TerminalKey:'MerchantTerminalKey',Amount:19200,OrderId:'00000',Description:'Подарочная карта на 1000 рублей',DATA:{Phone:'do-not-sign'}};
  assert.equal(tbankToken(b,'11111111111111'),'72dd466f8ace0a37a1f740ce5fb78101712bc0665d91a8108c7c8a0ccd426db2');
  b.Token=tbankToken(b,'password');assert.equal(verifyTbank(b,'password'),true);b.Amount=1;assert.equal(verifyTbank(b,'password'),false);
});
test('AES-GCM rejects modified ciphertext and TOTP prevents replay',()=>{
  const encrypted=seal({key:'value'},config.key);assert.deepEqual(unseal(encrypted,config.key),{key:'value'});const parts=encrypted.split('.');parts[2]=(parts[2][0]==='a'?'b':'a')+parts[2].slice(1);assert.throws(()=>unseal(parts.join('.'),config.key));
  const secret='JBSWY3DPEHPK3PXP',step=Math.floor(Date.now()/30000),code=totp(secret,step);assert.equal(verifyTotp(secret,code),step);assert.equal(verifyTotp(secret,code,step),null);
});
test('call verification is bound to tenant and proof, and is consumed exactly once',async()=>{
  const realFetch=globalThis.fetch;config.smsruKey='test-key-only';let status='400';
  globalThis.fetch=async url=>new Response(JSON.stringify(String(url).endsWith('/add')?{status:'OK',status_code:100,check_id:123456,call_phone:'+78000000000'}:{status:'OK',status_code:100,check_status:status}),{status:200,headers:{'content-type':'application/json'}});
  try{
    const start=await app.inject({method:'POST',url:'/api/public/unagi/auth/call',payload:{phone:'+79000000001'}});assert.equal(start.statusCode,200,start.body);assert.equal(start.json().callTo,'+78000000000');const {challengeId,proof}=start.json();
    const check=(tenant,p=proof)=>app.inject({method:'POST',url:'/api/public/'+tenant+'/auth/call/status',payload:{challengeId,proof:p}});
    assert.equal((await check('other')).statusCode,401);assert.equal((await check('unagi','0'.repeat(64))).statusCode,401);assert.equal((await check('unagi')).json().status,'waiting');
    status='401';const result=await check('unagi');assert.equal(result.json().status,'authenticated');assert.equal((await check('unagi')).statusCode,401);
    const bearer={authorization:'Bearer '+result.json().token};
    assert.equal((await app.inject({url:'/api/public/other/orders',headers:bearer})).statusCode,401);
    assert.equal((await app.inject({method:'POST',url:'/api/public/unagi/orders',headers:bearer,payload:input()})).statusCode,503);
    const customer=await one(db,"SELECT * FROM customers WHERE tenant_id='unagi'");assert.ok(!JSON.stringify(customer).includes('+79000000001'));
    const siteStart=await app.inject({method:'POST',url:'/api/public/unagi/auth/call',payload:{phone:'+79000000002'},headers:{'x-unagi-client':'site'}});
    assert.equal(siteStart.statusCode,200,siteStart.body);
    const site=await app.inject({method:'POST',url:'/api/public/unagi/auth/call/status',headers:{'x-unagi-client':'site'},payload:{challengeId:siteStart.json().challengeId,proof:siteStart.json().proof,profile:{firstName:'Анна',lastName:'Иванова'}}});
    assert.equal(site.statusCode,200,site.body);assert.equal(site.json().fullName,'Анна Иванова');assert.equal(site.json().token,undefined);
    assert.match(site.headers['set-cookie'],/unagi_guest=/);
  }finally{globalThis.fetch=realFetch;config.smsruKey='';}
});
test('loyalty card uses only an actual iiko card number and requires a customer session',async()=>{
  assert.equal(iikoCardNumber({cards:[{number:'1234567890123456'}]}),'1234567890123456');
  assert.equal(iikoCardNumber({cards:[{number:'<script>'}]}),null);
  assert.equal(iikoCardNumber({cards:[]}),null);
  assert.equal((await app.inject({url:'/api/public/unagi/auth/card'})).statusCode,401);
});
test('logout revokes server session immediately',async()=>{
  const headers=await login('operator@unagi.local');assert.equal((await req(headers,'POST','/api/auth/logout')).statusCode,200);assert.equal((await req(headers,'GET','/api/auth/me')).statusCode,401);
});

test('guest directory merges contacts, syncs only new ones and protects settings',async()=>{
  const base='/api/admin/unagi/guest-segments';
  const send=(headers,path='',method='GET',payload)=>app.inject({headers,url:base+path,method,payload,remoteAddress:'192.0.2.18'});
  const search=async body=>{
    const r=await send(owner,'/search','POST',body);
    assert.equal(r.statusCode,200,r.body);return r.json();
  };
  const {syncGuests}=await import('../src/guest-segments.js');
  const {keyedHash}=await import('../src/security.js');
  const uid=id(),phone='+70000001234',p2='+70000001235',hash=p=>keyedHash(p,config.key);
  const a=id(),b=id();
  await db.query("INSERT INTO customers(id,tenant_id,phone_hash,phone_encrypted) VALUES($1,'unagi',$2,$3)",[uid,hash(phone),seal(phone,config.key)]);
  try{
    await db.query("DELETE FROM guest_sync WHERE tenant_id='unagi'");
    for(const [oid,p] of [[a,phone],[b,p2]]){
      const data={source:'iiko-import',phoneHash:hash(p),guestDetails:seal({phone:p,name:'Guest'},config.key),fulfillment:'pickup',lines:[{name:'Pizza'}]};
      await db.query(`INSERT INTO orders(id,tenant_id,brand_id,branch_id,idempotency_key,request_hash,status,payment_status,mode,data,total)
        VALUES($1,'unagi','unagi-1','branch',$1,'hash','closed','paid','live',$2,12300)`,[oid,JSON.stringify(data)]);
    }
    assert.equal((await search({number:p2})).count,0);
    await syncGuests(db);
    const result=await search({number:phone});
    assert.equal(result.count,1);assert.ok(result.guests[0].registered&&result.guests[0].iiko);
    const definition={match:'all',rules:[{field:'registered',value:false},{field:'product',value:'pizz'},{field:'total',op:'gte',value:123},{field:'days',op:'lte',value:1}]};
    const guests=await search({definition,number:p2});
    assert.equal(guests.count,1);assert.equal(guests.guests[0].phone,p2);
    const history=()=>send(owner,'/history','POST',{token:guests.guests[0].token,page:1});
    const old=id();
    await db.query(`INSERT INTO guest_order_archive(tenant_id,id,phone_hash,created_at,brand_id,branch_id,status,total,data)
      SELECT 'unagi',oid,$1,now()-interval '1 year','unagi-1','branch','closed',1000,'{"lines":[{"name":"Soup"}]}' FROM unnest($2::text[]) oid`,[hash(p2),[old,b]]);
    const info={address:'Main street 12',line1:'City, Main street, 12',line2:'Flat 5',phone:p2,
      courier:'Courier',deliveryComment:'At the gate',expected:1750000000000,gross:1200,net:1000};
    await db.query("UPDATE guest_order_archive SET data=data||'{\"fulfillment\":\"delivery\"}'::jsonb WHERE id=$1",[old]);
    await db.query("INSERT INTO guest_order_details VALUES ('unagi',$1,$2,$3),('unagi',$4,$5,$6)",
      [old,hash(p2),seal(info,config.key),b,hash(phone),seal({comment:'Wrong guest'},config.key)]);
    const past=await history();
    assert.equal(past.statusCode,200,past.body);
    assert.equal(past.json().count,2);
    const [live,archived]=past.json().orders;
    assert.equal(live.name,'Guest');
    assert.equal(live.phone,p2);
    assert.equal(live.comment,undefined);
    assert.equal(archived.address,'City, Main street, 12, Flat 5');
    assert.equal(archived.deliveryComment,info.deliveryComment);
    assert.equal(archived.courier,info.courier);
    assert.equal(archived.expected,info.expected);
    assert.equal(archived.discount,200);
    assert.ok(!past.body.includes('encrypted')&&!past.body.includes('guestDetails'));
    await db.query("DELETE FROM guest_order_details WHERE tenant_id='unagi' AND order_id IN ($1,$2)",[old,b]);
    assert.equal(past.json().orders[1].lines[0].name,'Soup');
    assert.equal((await search({number:p2})).guests[0].total,13300);
    assert.equal((await send(other,'/history','POST',{token:guests.guests[0].token,page:1})).statusCode,403);
    await db.query("DELETE FROM guest_order_archive WHERE tenant_id='unagi' AND phone_hash=$1",[hash(p2)]);
    const settings='/sync/settings';
    assert.equal((await send(owner,settings)).statusCode,403);
    assert.equal((await send(owner,settings,'PUT',{minutes:5})).statusCode,403);
    assert.equal((await send(platform,settings)).json().minutes,15);
    assert.equal((await send(platform,settings,'PUT',{minutes:5})).statusCode,200);
    await syncGuests(db);assert.equal((await send(platform,settings)).json().added,2);
    for(const h of [other,operator])assert.equal((await send(h,'/search','POST',{})).statusCode,403);
    const imported=await send(owner,'/import','POST',[{name:'A',phone:p2},{name:'B',phone:'+70000001236'}]);
    assert.deepEqual(imported.json(),{added:1,existing:1,invalid:0});
    const placeholder='+70000000000';
    await send(owner,'/import','POST',[{name:'Shared',phone:placeholder}]);
    assert.equal((await search({number:placeholder})).guests[0].anonymous,true);
    assert.equal((await search({number:placeholder,segmentView:true})).count,0);
    await db.query("DELETE FROM iiko_guests WHERE tenant_id='unagi' AND phone_hash=$1",[hash(placeholder)]);
    const saved=await send(owner,'','POST',{name:'Test',definition});
    assert.equal(saved.statusCode,200,saved.body);
    const path='/'+saved.json().id;
    const listed=async()=> {
      const result=await app.inject({headers:owner,url:'/api/admin/unagi/push',remoteAddress:'192.0.2.18'});
      assert.equal(result.statusCode,200,result.body);
      return result.json().segments.find(s=>s.id===saved.json().id);
    };
    assert.deepEqual(await listed(),{id:saved.json().id,name:'Test',definition,revision:1});
    assert.equal((await send(platform,path,'PUT',{name:'Test2',definition,revision:1})).statusCode,200);
    assert.equal((await listed()).name,'Test2');
    assert.equal((await send(owner,path+'?revision=1','DELETE')).statusCode,409);
    assert.equal((await send(owner,path+'?revision=2','DELETE')).statusCode,200);
    assert.equal(await listed(),undefined);
  }finally{
    await db.query('DELETE FROM orders WHERE id IN ($1,$2)',[a,b]);
    await db.query("DELETE FROM iiko_guests WHERE tenant_id='unagi' AND phone_hash IN ($1,$2,$3)",[hash(phone),hash(p2),hash('+70000001236')]);
    await db.query('DELETE FROM customers WHERE id=$1',[uid]);
    await db.query("DELETE FROM guest_sync WHERE tenant_id='unagi'");
  }
});

test('business owner can filter preorders only within their business',async()=>{
  const url='/api/admin/unagi/orders?page=1&preorders=yes&dateBy=delivery&from=2026-12-31&to=2026-12-31&fulfillment=pickup&statuses=accepted';
  const response=await req(owner,'GET',url);
  assert.equal(response.statusCode,200,response.body);
  assert.ok(Array.isArray(response.json().orders));
  assert.equal((await req(other,'GET',url)).statusCode,403);
});

test('business cannot use developer functions and technical settings stay intact',async()=>{
  for(const [method,url,body] of [
    ['GET','/api/platform/tenants'],['GET','/api/platform/audit'],['GET','/api/platform/mail'],
    ['POST','/api/admin/unagi/tariff',{}],['POST','/api/admin/unagi/invoices',{}],
    ['POST','/api/admin/unagi/invoices/unknown/paid',{}],
    ['POST','/api/admin/unagi/users',{name:'Forbidden owner',email:'forbidden@example.invalid',role:'owner',password}],
  ])assert.equal((await req(owner,method,url,body)).statusCode,403,url);
  const original=await record(db,'unagi','brand','unagi-1');
  let changed=await req(platform,'PUT','/api/admin/unagi/brand/unagi-1',{revision:original.revision,data:{...original.data,menuId:'private-menu',organizationId:'private-org'}});assert.equal(changed.statusCode,200);
  const publicBrand=(await req(owner,'GET','/api/admin/unagi/brand')).json().find(r=>r.id==='unagi-1');
  assert.equal(publicBrand.data.menuId,'private-menu');
  changed=await req(owner,'PUT','/api/admin/unagi/brand/unagi-1',{revision:publicBrand.revision,data:{...publicBrand.data,name:'Owner edited name'}});assert.equal(changed.statusCode,200,changed.body);
  assert.equal((await record(db,'unagi','brand','unagi-1')).data.menuId,'private-menu');
  assert.equal((await req(platform,'POST','/api/admin/unagi/integrations',{provider:'tbank',brandId:'unagi-1',terminalKey:'own-bank',password:'own-bank-password'})).statusCode,200);
  const overview=(await req(owner,'GET','/api/admin/unagi/overview')).json();
  const terminal=overview.integrations.find(i=>i.provider==='tbank'&&i.brandId==='unagi-1');
  assert.ok(terminal.configured&&!terminal.verified);
  assert.ok(!JSON.stringify(overview).includes('own-bank'));
  const bank={provider:'tbank',brandId:'unagi-1',terminalKey:'fake-terminal',password:'fake-password',revision:terminal.revision};
  for(const headers of [other,operator])assert.equal((await req(headers,'POST','/api/admin/unagi/integrations',bank)).statusCode,403);
  const saved=await req(owner,'POST','/api/admin/unagi/integrations',bank);
  assert.equal(saved.statusCode,200);
  assert.equal((await req(owner,'POST','/api/admin/unagi/integrations',bank)).statusCode,409);
  const encrypted=(await record(db,'unagi','integration','tbank_unagi-1')).data.secret;
  assert.equal(unseal(encrypted,config.key).terminalKey,bank.terminalKey);
  for(const secret of [bank.terminalKey,bank.password]){
    assert(!encrypted.includes(secret));
    assert(!saved.body.includes(secret));
    assert(!(await req(owner,'GET','/api/admin/unagi/overview')).body.includes(secret));
  }
  const icons='/api/admin/unagi/app-icons';
  const policy={revision:0,manual:[{segment:'all',icon:'sun'}],rules:[]};
  for(const headers of [other,operator])assert.equal((await req(headers,'POST',icons,policy)).statusCode,403);
  const updated=await req(owner,'POST',icons,policy);
  assert.equal(updated.statusCode,200,updated.body);
  const log=await req(owner,'GET','/api/admin/unagi/audit');
  assert.equal(log.statusCode,200,log.body);
  const events=log.json();
  for(const action of ['brand.updated','icons.changed'])assert.ok(events.some(a=>a.action===action));
  assert.equal(events.filter(a=>a.action==='integration.credentials'&&a.target==='tbank_unagi-1').length,1);
  assert.ok(events.every(a=>!('details' in a)));
  for(const secret of [bank.terminalKey,bank.password])assert.ok(!log.body.includes(secret));
  assert.equal((await req(other,'GET','/api/admin/unagi/audit')).statusCode,403);
  assert.equal((await req(operator,'GET','/api/admin/unagi/tariff')).statusCode,403);
  for(const [email,portal] of [['owner@unagi.local','platform'],['admin@platform.local','business']]){
    const response=await app.inject({method:'POST',url:'/api/auth/login',headers:{origin},payload:{email,password,portal}});assert.equal(response.statusCode,200);assert.equal(response.cookies.length,1);
  }
});

test('owner configures iiko but cannot cross tenant boundary',async()=>{
  const payload={provider:'iiko',brandId:'unagi-1',apiLogin:'test-owner-iiko-secret'};
  assert.equal((await req(owner,'POST','/api/admin/unagi/integrations',payload)).statusCode,200);
  assert.equal((await req(other,'POST','/api/admin/unagi/integrations',payload)).statusCode,403);
  assert.equal((await req(operator,'POST','/api/admin/unagi/integrations',payload)).statusCode,403);
  for(const action of ['check-iiko','menu-preview']){
    assert.equal((await req(other,'POST','/api/admin/unagi/integrations/unagi-1/'+action,{})).statusCode,403);
    assert.equal((await req(operator,'POST','/api/admin/unagi/integrations/unagi-1/'+action,{})).statusCode,403);
  }
  const brand=await record(db,'unagi','brand','unagi-1');
  assert.equal((await req(owner,'PUT','/api/admin/unagi/brand/unagi-1',{revision:brand.revision,data:{...brand.data,menuId:'owner-menu'}})).statusCode,200);
  const actualFetch=globalThis.fetch;
  globalThis.fetch=async (url,options)=>{if(String(url).includes('/menu/')){assert.ok(String(url).endsWith('/api/menu/v3/by_id'));assert.equal(JSON.parse(options.body).organizationId,'private-org');assert.equal(JSON.parse(options.body).organizationIds,undefined);}return new Response(JSON.stringify(String(url).endsWith('/access_token')?{token:'mock-token'}:String(url).endsWith('/organizations')?{organizations:[{id:'private-org',name:'Test'}]}:{itemsGroups:[{id:'group',name:'Menu',items:[{productId:'dish'}]}]}),{status:200});};
  try{
    for(const action of ['check-iiko','menu-preview'])assert.equal((await req(owner,'POST','/api/admin/unagi/integrations/unagi-1/'+action,{})).statusCode,200);
    const snapshot=(await req(owner,'POST','/api/admin/unagi/integrations/unagi-1/menu-preview',{})).json();assert.equal(snapshot.categories[0].items,1);
    globalThis.fetch=async url=>new Response(JSON.stringify(String(url).endsWith('/access_token')?{token:'mock-token'}:{organizations:[]}),{status:200});
    const denied=await req(owner,'POST','/api/admin/unagi/integrations/unagi-1/menu-preview',{});assert.equal(denied.statusCode,409);assert.ok(denied.json().message.includes('организация недоступна'));
  }finally{globalThis.fetch=actualFetch;}
  const overview=(await req(owner,'GET','/api/admin/unagi/overview')).json();
  assert.ok(overview.integrations.some(i=>i.provider==='iiko'));
  assert.ok(!JSON.stringify(overview).includes(payload.apiLogin));
  assert.ok(!(await record(db,'unagi','integration','iiko_unagi-1')).data.secret.includes(payload.apiLogin));
});

test('legal entities and branch seller links cannot cross tenant boundaries',async()=>{
  const data={name:'Test seller',inn:'1234567890',address:'Test address'};
  const result=await req(owner,'POST','/api/admin/unagi/legalEntity',data);
  assert.equal(result.statusCode,200,result.body);
  const seller=result.json().id;
  assert.equal((await req(other,'GET','/api/admin/unagi/legalEntity')).statusCode,403);
  assert.equal((await req(operator,'GET','/api/admin/unagi/legalEntity')).statusCode,403);
  const branch=await record(db,'unagi','branch','point-1');
  assert.equal((await req(owner,'PUT','/api/admin/unagi/branch/point-1',{revision:branch.revision,data:{...branch.data,legalEntityId:'foreign-seller'}})).statusCode,400);
  const saved=await req(owner,'PUT','/api/admin/unagi/branch/point-1',{revision:branch.revision,data:{...branch.data,legalEntityId:seller,organizationId:'branch-org'}});
  assert.equal(saved.statusCode,200,saved.body);
  // Old clients must not silently clear a seller association.
  delete branch.data.legalEntityId;delete branch.data.organizationId;
  assert.equal((await req(owner,'PUT','/api/admin/unagi/branch/point-1',{revision:saved.json().revision,data:branch.data})).statusCode,200);
  assert.equal((await record(db,'unagi','branch','point-1')).data.legalEntityId,seller);
  assert.equal((await record(db,'unagi','branch','point-1')).data.organizationId,'branch-org');
  assert.equal((await req(owner,'POST','/api/admin/unagi/legalEntity',{...data,inn:'invalid'})).statusCode,400);
});

test('invitation creates isolated disabled business once and never exposes token in list',async()=>{
  assert.equal((await req(owner,'POST','/api/platform/invitations',{email:'invite@example.invalid'})).statusCode,403);
  const created=await req(platform,'POST','/api/platform/invitations',{email:'invite@example.invalid'});
  assert.equal(created.statusCode,200,created.body);
  const secret=new URL(created.json().url).hash.split('=')[1];
  const list=await req(platform,'GET','/api/platform/invitations');
  assert.ok(!list.body.includes(secret));assert.ok(!list.body.includes('token_hash'));
  const payload={token:secret,name:'Invited owner',businessName:'Invited business',password};
  const accept=()=>app.inject({method:'POST',url:'/api/auth/invitations/accept',headers:{origin},payload});
  assert.equal((await app.inject({method:'POST',url:'/api/auth/invitations/accept',headers:{origin:'https://other.invalid'},payload})).statusCode,403);
  const results=await Promise.all([accept(),accept()]);
  assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,400]);
  const tenantId=results.find(r=>r.statusCode===200).json().tenantId;
  assert.equal((await one(db,'SELECT accepting_orders FROM tenants WHERE id=$1',[tenantId])).accepting_orders,false);
  const invited=await login('invite@example.invalid');
  assert.equal((await req(invited,'GET','/api/admin/'+tenantId+'/overview')).statusCode,200);
  assert.equal((await req(invited,'GET','/api/admin/unagi/overview')).statusCode,403);
});

test('revoked and expired invitations cannot register a business',async()=>{
  for(const expired of [false,true]){
    const r=(await req(platform,'POST','/api/platform/invitations',{email:`closed-${expired}@example.invalid`})).json();
    if(expired)await db.query("UPDATE business_invitations SET expires_at=now()-interval '1 second' WHERE id=$1",[r.id]);
    else assert.equal((await req(platform,'POST','/api/platform/invitations/'+r.id+'/revoke',{})).statusCode,200);
    const result=await app.inject({method:'POST',url:'/api/auth/invitations/accept',headers:{origin},payload:{token:new URL(r.url).hash.split('=')[1],name:'Owner',businessName:'Business',password}});
    assert.equal(result.statusCode,400);
  }
});

test('production login works without 2FA even for previously enrolled accounts',async()=>{
  const secureOrigin='https://example.invalid';
  await db.query('UPDATE users SET totp_secret=$1 WHERE email=$2',[seal('JBSWY3DPEHPK3PXP',config.key),'owner@unagi.local']);
  const secure=await createApp({...config,production:true,origin:secureOrigin},db);
  try{
    const signed=await secure.inject({method:'POST',url:'/api/auth/login',headers:{origin:secureOrigin},payload:{email:'owner@unagi.local',password}});
    assert.equal(signed.statusCode,200);assert.equal(signed.cookies[0].secure,true);
    const cookie=signed.cookies[0].name+'='+signed.cookies[0].value;
    const me=await secure.inject({url:'/api/auth/me',headers:{cookie}});
    assert.equal(me.json().totpRequired,false);assert.equal(me.json().totpEnabled,false);
    const headers={cookie,origin:secureOrigin,'x-csrf-token':me.json().csrf};
    assert.equal((await secure.inject({url:'/api/admin/unagi/overview',headers})).statusCode,200);
    for(const action of ['start','confirm'])assert.equal((await secure.inject({method:'POST',url:'/api/auth/totp/'+action,headers,payload:{}})).statusCode,404);
  }finally{await secure.close();}
});


test('one business portal serves all accounts and legacy portal redirects',async()=>{
  const legacy=await app.inject({url:'/platform'});assert.equal(legacy.statusCode,302);assert.equal(legacy.headers.location,'/business');
  assert.equal((await app.inject({url:'/business'})).statusCode,200);
  for(const email of ['admin@platform.local','owner@unagi.local']){
    const result=await app.inject({method:'POST',url:'/api/auth/login',headers:{origin},payload:{email,password,portal:'business'}});
    assert.equal(result.statusCode,200);
  }
  assert.equal((await req(owner,'GET','/api/platform/tenants')).statusCode,403);
  assert.equal((await req(platform,'GET','/api/platform/tenants')).statusCode,200);
});

test('preview is private, publication is atomic and tenant/snapshot scoped',async()=>{
  const snapshotId=id();
  await insert(db,'unagi','menuSnapshot',snapshotId,{brandId:'unagi-1',payload:{itemsGroups:[{id:'cat',name:'Category',items:[{productId:'product',name:'Dish',sizePrices:[{price:123}]}]}]}});
  const preview=await req(owner,'GET','/api/admin/unagi/menu-preview/unagi-1');assert.equal(preview.statusCode,200);
  assert.equal((await app.inject({url:'/api/public/unagi/published-menu/unagi-1'})).statusCode,404);
  const body={snapshotId,revision:0};
  assert.equal((await req(other,'POST','/api/admin/unagi/menu-publish/unagi-1',body)).statusCode,403);
  assert.equal((await req(operator,'POST','/api/admin/unagi/menu-publish/unagi-1',body)).statusCode,403);
  assert.equal((await req(owner,'POST','/api/admin/unagi/menu-publish/unagi-2',body)).statusCode,404);
  assert.equal((await req(owner,'POST','/api/admin/unagi/menu-publish/unagi-1',body)).statusCode,200);
  assert.equal((await req(owner,'POST','/api/admin/unagi/menu-publish/unagi-1',body)).json().revision,1);
  const publicMenu=(await app.inject({url:'/api/public/unagi/published-menu/unagi-1'})).json();
  assert.equal(publicMenu.products[0].price,123);assert.equal(publicMenu.liveOrdersAvailable,false);
  assert.equal(publicMenu.snapshotId,undefined);
  const bad=id();await insert(db,'unagi','menuSnapshot',bad,{brandId:'unagi-1',payload:{itemsGroups:[]}});
  assert.equal((await req(owner,'POST','/api/admin/unagi/menu-publish/unagi-1',{snapshotId:bad,revision:0})).statusCode,409);
  assert.equal((await req(owner,'POST','/api/admin/unagi/menu-publish/unagi-1',{snapshotId:bad,revision:1})).statusCode,422);
  assert.equal((await app.inject({url:'/api/public/unagi/published-menu/unagi-1'})).json().revision,1);
});


test('parent categories are brand scoped, validated, versioned separately and removable',async()=>{
  const path='/api/admin/unagi/menu-parents/unagi-1';
  const pub='/api/public/unagi/published-menu/unagi-1';
  const settings=(await req(owner,'GET',path)).json();
  const cat=settings.categories[0][0];
  const parent={id:id(),name:'Роллы',categoryIds:[cat]};
  const body={revision:0,menuRevision:1,parents:[parent]};
  assert.equal((await req(other,'GET',path)).statusCode,403);
  assert.equal((await req(operator,'PUT',path,body)).statusCode,403);
  for(const parents of [[{...parent,categoryIds:['unknown']}],[parent,{...parent,id:id(),name:'Другие'}],[{...parent,name:'Все'}]]){
    assert.equal((await req(owner,'PUT',path,{...body,parents})).statusCode,422);
  }
  assert.equal((await req(owner,'PUT',path,{...body,menuRevision:2})).statusCode,409);
  assert.equal((await req(owner,'PUT',path,body)).statusCode,200);
  assert.equal((await req(owner,'PUT',path,body)).statusCode,409);
  const menu=(await app.inject({url:pub})).json();
  assert.equal(menu.revision,1);
  assert.deepEqual(menu.parents,[parent]);
  assert.equal((await req(owner,'PUT',path,{...body,revision:1,parents:[]})).statusCode,200);
  assert.deepEqual((await app.inject({url:pub})).json().parents,[]);
});

test('video upload validates media, scopes writes, supports ranges and removal',async()=>{
  const {execFileSync}=await import('node:child_process');
  const {mkdtemp,readFile,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');const path=await import('node:path');
  const dir=await mkdtemp(path.join(tmpdir(),'unagi-video-'));const input=path.join(dir,'sample.mp4');
  const product=(await app.inject({url:'/api/public/unagi/published-menu/unagi-1'})).json().products[0].id;
  const cover='/api/admin/unagi/menu-videos/unagi-1';
  const url=cover+'/'+product;
  let coverFile,extraFile;
  const headers={'content-type':'application/octet-stream'};
  let file;
  try {
    assert.equal((await req(other,'PUT',url,Buffer.from('bad'),headers)).statusCode,403);
    assert.equal((await req(operator,'PUT',url,Buffer.from('bad'),headers)).statusCode,403);
    assert.equal((await req({...owner,'x-csrf-token':'bad'},'PUT',url,Buffer.from('bad'),headers)).statusCode,403);
    assert.equal((await req(owner,'PUT',url,Buffer.from('bad'),headers)).statusCode,422);
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=red:s=160x120:d=1','-f','lavfi','-i','sine=frequency=440:duration=1','-c:a','aac','-shortest','-c:v','libx264','-pix_fmt','yuv420p',input]);
    const result=await req(owner,'PUT',url,await readFile(input),headers);assert.equal(result.statusCode,200,result.body);
    const video=result.json().video;file=video.split('/').pop();
    const {videoDirectory}=await import('../src/menu-videos.js');
    const media=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path.join(videoDirectory,file)],{encoding:'utf8'}));
    assert.ok(media.streams.some(s=>s.codec_type==='audio'&&s.codec_name==='aac')); 
    assert.equal((await app.inject({url:'/api/public/unagi/published-menu/unagi-1'})).json().products[0].video,video);
    assert.equal((await req(other,'PUT',cover,Buffer.from('bad'),headers)).statusCode,403);
    const uploaded=await req(owner,'PUT',cover,await readFile(input),headers);
    assert.equal(uploaded.statusCode,200,uploaded.body);
    coverFile=uploaded.json().video.split('/').pop();
    const streams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path.join(videoDirectory,coverFile)],{encoding:'utf8'})).streams;
    assert.deepEqual(streams.map(s=>s.codec_type),['video']);
    const published=async()=>(await app.inject({url:'/api/public/unagi/published-menu/unagi-1'})).json();
    assert.equal((await published()).coverVideo,uploaded.json().video);
    const extra=await req(owner,'PUT',cover+'?append=1&title='+encodeURIComponent('Новинки'),await readFile(input),headers);
    assert.equal(extra.statusCode,200,extra.body);
    extraFile=extra.json().video.split('/').pop();
    const linkedProduct=(await published()).products[0].id;
    assert.equal((await req(owner,'PATCH',cover,{file:coverFile,title:'Сеты',productId:linkedProduct})).statusCode,200);
    assert.deepEqual((await published()).coverVideos.map(v=>v.title),['Сеты','Новинки']);
    assert.equal((await published()).coverVideos[0].productId,linkedProduct);
    assert.equal((await req(owner,'PATCH',cover,{file:coverFile,title:'Сеты',productId:'missing'})).statusCode,400);
    assert.equal((await req(other,'PATCH',cover,{file:coverFile,title:'x'})).statusCode,403);
    assert.equal((await req(owner,'DELETE',cover+'?file='+extraFile)).statusCode,200);
    assert.equal((await published()).coverVideo,uploaded.json().video);
    assert.equal((await published()).products[0].video,video);
    assert.equal((await req(owner,'DELETE',cover)).statusCode,200);
    assert.equal((await published()).coverVideo,null);
    assert.equal((await published()).coverConfigured,true);
    assert.equal((await published()).products[0].video,video);
    const partial=await app.inject({url:new URL(video).pathname,headers:{range:'bytes=0-31'}});assert.equal(partial.statusCode,206);assert.equal(partial.rawPayload.length,32);
    assert.equal((await req(other,'DELETE',url)).statusCode,403);
    assert.equal((await req(owner,'DELETE',url)).statusCode,200);
    assert.equal((await app.inject({url:'/api/public/unagi/published-menu/unagi-1'})).json().products[0].video,null);
  } finally {await rm(dir,{recursive:true,force:true});if(file){const {videoDirectory}=await import('../src/menu-videos.js');for(const name of [file,coverFile,extraFile].filter(Boolean))for(const item of [name,name.replace(".mp4",".jpg")])await rm(path.join(videoDirectory,item),{force:true});}}
});


test('explicit legacy origin supports authenticated writes without accepting arbitrary origins',async()=>{
  const legacy='https://45.154.185.115';
  const instance=await createApp({...config,adminOrigins:[origin,legacy]},db);
  try {
    const result=await instance.inject({method:'POST',url:'/api/auth/login',headers:{origin:legacy},payload:{email:'owner@unagi.local',password}});assert.equal(result.statusCode,200);
    const cookie=result.cookies[0].name+'='+result.cookies[0].value;
    const me=(await instance.inject({url:'/api/auth/me',headers:{cookie}})).json();
    const request={method:'DELETE',url:'/api/admin/unagi/menu-videos/unagi-1/missing',headers:{cookie,origin:legacy,'x-csrf-token':me.csrf}};
    assert.equal((await instance.inject(request)).statusCode,200);
    assert.equal((await instance.inject({...request,headers:{...request.headers,origin:'https://attacker.invalid'}})).statusCode,403);
    assert.equal((await instance.inject({...request,headers:{...request.headers,'x-csrf-token':'bad'}})).statusCode,403);
  }finally{await instance.close();}
});


test('published catalog cart HTTP API validates quantities, scope and revision',async()=>{
  const menu=(await app.inject({url:'/api/public/unagi/published-menu/unagi-1'})).json();const p=menu.products[0];assert.equal(p.canAddToCart,true);assert.equal(p.available,false);
  const url='/api/public/unagi/catalog-quote/unagi-1?';
  const query=(items,revision=menu.revision)=>new URLSearchParams({items:JSON.stringify(items),revision:String(revision)});
  let r=await app.inject({url:url+query([[p.id,2]])});assert.equal(r.statusCode,200);assert.equal(r.json().subtotalMinor,p.priceMinor*2);
  assert.equal((await app.inject({url:url+query([[p.id,31]])})).statusCode,400);
  assert.equal((await app.inject({url:url+query([[p.id,1,1]])})).statusCode,400);
  assert.equal((await app.inject({url:url+query([[p.id,1]],999)})).statusCode,409);
  assert.equal((await app.inject({url:url+query([['other-brand-dish',1]])})).statusCode,409);
  assert.equal((await app.inject({url:'/api/public/other/catalog-quote/unagi-1?'+query([[p.id,1]])})).statusCode,404);
  assert.equal((await app.inject({url:url+'revision=1&items=broken'})).statusCode,400);
});

test('paid restaurant cancellation requires manual review, isolated to its business until refunded',async t=>{
  // The other portal tests exhaust the shared instance's per-minute request window.
  const instance=await createApp(config,db);
  t.after(()=>instance.close());
  const readOrder=async (headers,url,status=200)=>{
    const response=await instance.inject({headers,url});
    assert.equal(response.statusCode,status,url);
    return response.json();
  };
  const uid=id(),oid=id(),phone='+70000000021';
  await db.query("INSERT INTO customers(id,tenant_id,phone_hash,phone_encrypted) VALUES($1,'unagi',$2,$3)",
    [uid,uid,seal(phone,config.key)]);
  await db.query(`INSERT INTO orders(id,tenant_id,brand_id,branch_id,customer_id,idempotency_key,request_hash,
    status,payment_status,mode,data,total)
    VALUES($1,'unagi','unagi-1','branch',$2,$1,'hash','cancelled','paid','live',
    '{"number":17,"lines":[],"cancellationReason":"По просьбе клиента"}',12300)`,[oid,uid]);
  await db.query(`INSERT INTO bank_checkout(id,customer_id,idem,digest,amount,status,provider_id)
    VALUES($1,$2,$1,'hash',12300,'submitted',$1)`,[oid,uid]);
  const details='/api/admin/unagi/orders/'+oid;
  const list='/api/admin/unagi/delays';
  for(const headers of [owner,platform]){
    const warning=(await readOrder(headers,list)).find(o=>o.id===oid);
    assert.equal(warning.attention,'Проверить возврат оплаты');
    const order=await readOrder(headers,details);
    assert.equal(order.paymentReview.kind,'manual');
    assert.equal(order.total,12300);
    assert.equal(order.data.cancellationReason,'По просьбе клиента');
    assert.equal(order.customer.phone,phone);
    assert.equal(order.provider_id,undefined);
    assert.equal(order.bank_status,undefined);
  }
  for(const path of [details,list])await readOrder(other,path,403);
  const action=await instance.inject({headers:owner,method:'POST',url:details+'/action',payload:{action:'refund',reason:'Test',revision:1}});
  assert.equal(action.statusCode,409);
  await db.query(`UPDATE orders SET data=data||'{"cancellationReason":"Перенос на другую точку"}' WHERE id=$1`,[oid]);
  assert.equal((await readOrder(owner,details)).paymentReview.kind,'transfer');
  await db.query("UPDATE orders SET payment_status='refunded' WHERE id=$1",[oid]);
  await db.query("UPDATE bank_checkout SET status='refunded' WHERE id=$1",[oid]);
  assert.equal((await readOrder(owner,list)).some(o=>o.id===oid),false);
  assert.equal((await readOrder(owner,details)).paymentReview,null);
});
