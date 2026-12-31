import test from 'node:test';
import assert from 'node:assert/strict';
import {fulfillmentTime,summary,registerTracking,syncTracking} from '../src/tracking.js';
import {seal} from '../src/security.js';
import {refreshDetails} from '../src/order-details.js';
import Fastify from 'fastify';
const now=Date.parse('2026-12-22T13:40:00Z');
const row={id:'123456789',phone:'+78672289717',tenant_id:'tenant',customer_id:'customer',brand_id:'brand',status:'preparing',data:{organizationId:'org',fulfillment:'delivery',estimatedAt:now-1,checkedAt:now}};
test('deadline is Moscow local time, ready pickup and cancelled orders stop the clock',()=>{
  assert.equal(fulfillmentTime('2026-12-22 16:40:00.000'),now);
  assert.equal(fulfillmentTime('bad'),null);
  assert.equal(summary(row,now).late,true);
  assert.equal(summary(row,now+100000).stale,true);
  assert.equal(summary({...row,status:'cancelled'},now).active,false);
  assert.equal(summary({...row,status:'ready',data:{...row.data,fulfillment:'pickup'}},now).due,null);
  assert.equal(summary({...row,status:'ready'},now).late,true);
  assert.equal(summary({...row,data:{...row.data,promisedAt:now+1000}},now).late,false);
});
test('customer tracking scoped to session, admin only sees fresh delays',async t=>{
  const app=Fastify();t.after(()=>app.close());
  app.decorate('customer',async req=>{req.customer={tenant_id:'tenant',customer_id:'customer'};});
  app.decorate('scope',async()=> 'tenant');
  let fresh=true;
  const key='aa'.repeat(32),customer={name:'Guest',phone:'+70000000001',address:'Street 1'};
  const db={async query(sql,args){
    if(sql.includes('o.customer_id=$2'))assert.deepEqual(args,['tenant','customer']);
    assert(sql.includes("o.mode='live'"));
    return {rows:[{...row,data:{...row.data,guestDetails:seal(customer,key),estimatedAt:Date.now()-1,checkedAt:fresh?Date.now():0}}]};
  }};
  registerTracking(app,db,{key},null);
  const a=(await app.inject('/api/public/tenant/orders/active')).json();
  assert.equal(a.orders[0].phone,'');
  assert.equal(a.orders[0].courierPhone,'');
  const delays=(await app.inject('/api/admin/tenant/delays')).json();
  assert.equal(delays.length,1);
  assert.deepEqual(delays[0].customer,customer);
  assert.equal(delays[0].id,row.id);
  assert.equal(delays[0].mode,'delivery');
  assert.equal(delays[0].phone,undefined);
  fresh=false;
  assert.equal((await app.inject('/api/admin/tenant/delays')).json().length,0);
});
test('only the current OnWay courier is callable, never the branch or prior courier',async t=>{
  const key='aa'.repeat(32),app=Fastify();
  t.after(()=>app.close());
  app.decorate('customer',async req=>{req.customer={tenant_id:'tenant',customer_id:'customer'};});
  const current={...row,status:'delivering',data:{...row.data,checkedAt:Date.now()}};
  registerTracking(app,{query:async()=>({rows:[current]})},{key},null);
  const read=async()=> (await app.inject('/api/public/tenant/orders/active')).json().orders[0].courierPhone;
  function assign(id,phone){
    Object.assign(current.data,refreshDetails(current.data,{status:'OnWay',courierInfo:{courier:{id,phone}}},key));
  }
  assign('one','8 (900) 000-00-01');
  assert.equal(await read(),'+79000000001');
  assert(!JSON.stringify(current.data).includes('79000000001'));
  assign('two','+79000000002');
  assert.equal(await read(),'+79000000002');
  current.status='ready';assert.equal(await read(),'');
  current.status='delivering';current.data.fulfillment='pickup';assert.equal(await read(),'');
  current.data.fulfillment='delivery';current.data.checkedAt=0;assert.equal(await read(),'');
  current.data.checkedAt=Date.now();assign('three',null);assert.equal(await read(),'');
  assign(null,'+79000000003');assert.equal(await read(),'');
});
test('one iiko request per organization and no cross-organization updates',async t=>{
  const key='aa'.repeat(32),calls=[];
  const db={async query(sql){return {rows:sql.includes('FROM records')?[{data:{secret:seal({apiLogin:'example'},key)}}]:[row,{...row,id:'second'}]};}};
  const prev=global.fetch;t.after(()=>global.fetch=prev);
  global.fetch=async (url,opt)=>{
    if(url.endsWith('/access_token'))return Response.json({token:'test'});
    calls.push(JSON.parse(opt.body));
    return Response.json({orders:[row.id,'second'].map((id,i)=>({id,organizationId:i?'other':'org',creationStatus:'Success',order:{status:'ReadyForCooking'}}))});
  };
  const ids=[];await syncTracking(db,{key},async (_,r)=>ids.push(r.id));
  assert.deepEqual(ids,[row.id]);assert.equal(calls.length,1);
});
