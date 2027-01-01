import test from 'node:test';
import assert from 'node:assert/strict';
import {database,one} from '../src/db.js';
import {hash,id,seal} from '../src/security.js';
import {begin,reconcile} from '../src/courier-sbp.js';
import {operations} from '../src/courier-operations.js';

test('courier SBP reserves once, verifies terminal, amount and id, never resubmits unknown payments',async t=>{
  const db=await database({dataDir:'memory://'});
  t.after(()=>db.close());
  const config={key:'ab'.repeat(32),courierSbp:true,sbp:true,livePayments:true};
  const bearer='c'.repeat(64),order=id(),other=id(),amount=25000;
  await db.exec(`INSERT INTO tenants(id,name,email) VALUES('unagi','demo','x');
    INSERT INTO records(tenant_id,kind,id,data) VALUES('unagi','branch','point-1','{"active":true}')`);
  await db.query("INSERT INTO records(tenant_id,kind,id,data) VALUES('unagi','integration','tbank_unagi-1',$1)",[JSON.stringify({secret:seal({terminalKey:'test',password:'fake'},config.key)})]);
  await db.query(`INSERT INTO courier_accounts(id,tenant_id,branch_id,name,iiko_id,session_hash,session_until,started_at)
    VALUES('courier','unagi','point-1','test','one',$1,now()+interval '1 hour',now())`,[hash(bearer)]);
  for(const key of [order,other])await db.query(`INSERT INTO orders(id,tenant_id,branch_id,brand_id,idempotency_key,request_hash,status,payment_status,mode,total,data)
    VALUES($1,'unagi','point-1','unagi-1',$1,'x','delivering','unpaid','live',$2,$3)`,[key,amount,JSON.stringify({assignedCourierId:'one',checkedAt:Date.now(),cashOnly:true,fulfillment:'delivery'})]);
  let init=0,reference;
  const bank=async(method,request)=>{
    if(method==='Init'){
      init++;reference=request.OrderId;
      return {...request,PaymentId:'test-id',TerminalKey:'test',Status:'NEW'};
    }
    assert.equal(method,'GetQr');
    return {PaymentId:'test-id',Data:'https://qr.nspk.ru/example'};
  };
  await assert.rejects(begin(db,{...config,courierSbp:false},bearer,{order,amount},bank));
  await assert.rejects(begin(db,config,bearer,{order,amount:10},bank));
  await Promise.all([1,2].map(()=>begin(db,config,bearer,{order,amount},bank)));
  assert.equal(init,1);
  const state=async key=>(await one(db,'SELECT state FROM courier_sbp WHERE order_id=$1',[key])).state;
  assert.equal(await state(order),'pending');
  const current=await one(db,'SELECT * FROM orders WHERE id=$1',[order]);
  await assert.rejects(db.transaction(tx=>operations(tx,{id:'courier'},{action:'cash',operation:id(),order,amount},[current],config.key)),/СБП/);
  const paid={OrderId:reference,TerminalKey:'test',PaymentId:'test-id',Amount:amount,Status:'CONFIRMED'};
  for(const patch of [{Amount:1},{PaymentId:'wrong'},{TerminalKey:'wrong'},{OrderId:'wrong'}]){
    await reconcile(db,config,async()=>({...paid,...patch}));
    assert.equal(await state(order),'pending');
  }
  await reconcile(db,config,async()=>paid);
  assert.equal(await state(order),'confirmed');
  await begin(db,config,bearer,{order:other,amount},async()=>{throw Error('timeout');});
  await begin(db,config,bearer,{order:other,amount},bank);
  assert.equal(await state(other),'review');
  assert.equal(init,1);
});
