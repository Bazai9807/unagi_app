import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from '../src/db.js';
import {createApp} from '../src/server.js';
import {hash,id,seal} from '../src/security.js';
import {refreshDetails} from '../src/order-details.js';

test('courier activation, assignment isolation, shifts and revocation',async t=>{
  const db=await database({dataDir:'memory://'}), key='ab'.repeat(32), origin='https://localhost';
  const app=await createApp({origin,key},db);
  t.after(async()=>{await app.close();await db.close();});
  await db.exec(`INSERT INTO tenants(id,name,email) VALUES('a','A','a'),('b','B','b');
    INSERT INTO records(tenant_id,kind,id,data) VALUES ('a','branch','p','{"active":true,"name":"Point"}'),('b','branch','q','{"active":true}');
    INSERT INTO users(id,email,password,name,role,tenant_id) VALUES ('owner','a','x','A','owner','a'),('platform','b','x','B','platform',NULL);`);
  for(const role of ['owner','platform'])await db.query("INSERT INTO sessions VALUES($1,$2,'test',now()+interval '1 hour',now())",[hash(role),role]);
  const admin=(role,tenant,body,tail='')=>app.inject({method:body?'POST':'GET',url:'/api/admin/'+tenant+'/couriers'+tail,headers:{origin,'x-csrf-token':'test',cookie:'unagi_session='+role},payload:body});
  const iiko=id(),body={name:'A',branch:'p',iiko};
  assert.equal((await admin('owner','b')).statusCode,403);
  assert.equal((await admin('owner','a',{...body,branch:'q'})).statusCode,400);
  const created=await admin('owner','a',body);
  assert.equal(created.statusCode,200,created.body);
  const account=created.json();
  assert.equal((await admin('platform','a',body)).statusCode,409);
  const activate=()=>app.inject({method:'POST',url:'/api/courier/activate',payload:{code:account.code}});
  const bearer=(await activate()).json().token;
  assert.equal((await activate()).statusCode,401);
  const shift=action=>app.inject({method:'POST',url:'/api/courier/shift',headers:{authorization:'Bearer '+bearer},payload:{action}});
  const data={fulfillment:'delivery',number:25,checkedAt:Date.now(),guestDetails:seal({address:'Street'},key)};
  Object.assign(data,refreshDetails(data,{courierInfo:{courier:{id:iiko}}},key));
  for(const [tenant,branch,courier,status] of [['a','p',iiko,'ready'],['a','p',id(),'ready'],['a','q',iiko,'ready'],['b','p',iiko,'ready'],['a','p',iiko,'closed']]){
    await db.query(`INSERT INTO orders(id,tenant_id,branch_id,brand_id,idempotency_key,request_hash,status,payment_status,mode,total,data)
    VALUES($1,$2,$3,'x',$1,'x',$4,'paid','live',100,$5)`,[id(),tenant,branch,status,JSON.stringify({...data,assignedCourierId:courier})]);
  }
  assert.deepEqual((await shift('read')).json().jobs,[]);
  const jobs=(await shift('start')).json().jobs;
  assert.equal(jobs.length,1);assert.equal(jobs[0].address,'Street');
  assert.equal((await shift('close')).statusCode,409);
  const list=await admin('platform','a');
  assert.equal(list.json()[0].jobs,1);
  assert.ok(!list.body.includes(account.code)&&!list.body.includes(hash(bearer)));
  await db.exec("INSERT INTO customers(id,tenant_id,phone_hash,phone_encrypted) VALUES('buyer','a','test','x')");
  await db.query("INSERT INTO customer_sessions VALUES($1,'a','buyer',now()+interval '1 hour')",[hash('guest')]);
  await db.query("UPDATE orders SET customer_id='buyer',status='delivering' WHERE id=$1",[jobs[0].id]);
  const second=id();
  await db.query(`INSERT INTO orders(id,tenant_id,branch_id,brand_id,idempotency_key,request_hash,status,payment_status,mode,total,data)
    VALUES($1,'a','p','x',$1,'x','delivering','paid','live',100,$2)`,[second,JSON.stringify({...data,number:73})]);
  const reorder=route=>app.inject({method:'POST',url:'/api/courier/shift',headers:{authorization:'Bearer '+bearer},payload:{action:'route',route}});
  assert.equal((await reorder([second,second])).statusCode,409);
  assert.equal((await reorder([second,jobs[0].id])).statusCode,200);
  const track=()=>app.inject({url:'/api/public/a/orders/active',headers:{authorization:'Bearer guest'}});
  const visible=await track();
  assert.equal(visible.json().orders[0].stopsAhead,1);
  assert.ok(!visible.body.includes(second));
  await db.query("UPDATE orders SET status='delivered' WHERE id=$1",[second]);
  assert.equal((await track()).json().orders[0].stopsAhead,0);
  await db.exec("UPDATE orders SET data=data-'checkedAt'");
  assert.equal((await shift('read')).json().jobs[0].address,'');
  await db.exec("UPDATE orders SET status='delivered'");
  assert.equal((await shift('close')).statusCode,200);
  assert.equal((await admin('platform','a',{action:'disable'},'/'+account.id)).statusCode,200);
  assert.equal((await shift('read')).statusCode,401);
});
