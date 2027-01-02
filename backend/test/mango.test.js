import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from '../src/db.js';
import {createApp} from '../src/server.js';
import {hash,keyedHash,seal} from '../src/security.js';

test('MANGO signed inbound events, operator isolation, drafts and active orders',async t=>{
  const db=await database({dataDir:'memory://'}),key='cc'.repeat(32),origin='https://localhost';
  const app=await createApp({key,origin,mangoStaff:async()=>[{extension:'101'}]},db);
  t.after(async()=>{await app.close();await db.close();});
  await db.exec("INSERT INTO tenants(id,name,email) VALUES('a','A','a')");
  for(const role of ['owner','operator']){
    await db.query("INSERT INTO users(id,email,password,name,role,tenant_id) VALUES($1,$1,'x','A',$1,'a')",[role]);
    await db.query("INSERT INTO sessions VALUES($1,$2,'test',now()+interval '1 hour',now())",[hash(role),role]);
  }
  const api=(path,payload,role='owner')=>app.inject({method:payload?'POST':'GET',url:'/api/admin/a/mango/'+path,headers:{origin,'x-csrf-token':'test',cookie:'unagi_session='+role},payload});
  const settings={key:'demo',salt:'test-secret',actor:'operator',extension:'101'};
  assert.equal((await api('settings',settings,'operator')).statusCode,403);
  assert.equal((await api('settings',settings)).statusCode,200);
  assert.equal((await api('voice',{},'operator')).statusCode,403);
  assert.ok(!(await api('settings')).body.includes(settings.salt));
  const number='+79000000011';
  const send=(seq,state,bad=false)=>{
    const json=JSON.stringify({entry_id:'one',call_id:'leg',timestamp:Math.floor(Date.now()/1000),seq,call_state:state,from:{number},to:{extension:'101'}});
    return app.inject({method:'POST',url:'/api/mango/a/events/call',headers:{'content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams({json,vpbx_api_key:settings.key,sign:bad?'bad':hash(settings.key+json+settings.salt)}).toString()});
  };
  const calls=async()=> (await api('calls',undefined,'operator')).json().calls;
  assert.equal((await send(1,'Appeared',true)).statusCode,403);
  assert.equal((await send(1,'Appeared')).statusCode,200);
  assert.equal((await calls())[0].known,false);
  assert.deepEqual((await api('calls')).json().calls,[]);
  const draft={id:hash('leg'),name:'Иван',address:'Адрес',items:'Сет'};
  assert.equal((await api('draft',draft,'operator')).statusCode,409);
  await send(2,'Connected');await send(1,'Appeared');
  assert.equal((await calls())[0].state,'Connected');
  assert.equal((await api('draft',draft,'operator')).statusCode,200);
  assert.equal((await api('drafts',undefined,'operator')).json()[0].number,number);
  await db.query(`INSERT INTO orders(id,tenant_id,branch_id,brand_id,idempotency_key,request_hash,status,payment_status,mode,total,data)
    VALUES('id','a','p','x','id','x','ready','unpaid','live',100,$1)`,[JSON.stringify({phoneHash:keyedHash(number,key),guestDetails:seal({name:'Иван'},key)})]);
  const active=(await calls())[0];
  assert.equal((await api('order',{confirm:true},'operator')).statusCode,403);
  assert.equal(active.name,'Иван');assert.equal(active.orders[0].id,'id');
  await send(3,'Disconnected');await send(2,'Connected');
  assert.deepEqual(await calls(),[]);
});
