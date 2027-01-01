import test from 'node:test';
import assert from 'node:assert/strict';
import {database,insert,rows} from '../src/db.js';
import {seal,keyedHash,id,unseal} from '../src/security.js';
import {cancelledItems,syncIikoOrders,importedOrder,registerOrderImport} from '../src/order-import.js';

test('iiko imports are scoped, idempotent and linked only to verified customers; later login attaches history',async t=>{
 const db=await database({dataDir:'memory://'});t.after(()=>db.close());const key='aa'.repeat(32);
 await db.query("INSERT INTO tenants(id,name,email) VALUES('unagi','UNAGI','a@b.c'),('other','Other','b@b.c')");
 await insert(db,'unagi','brand','brand',{active:true,name:'UNAGI'});
 await insert(db,'unagi','branch','point',{active:true,brandId:'brand',organizationId:'org',terminalGroupId:'terminal',name:'Point'});
 await insert(db,'unagi','integration','iiko_brand',{secret:seal({apiLogin:'x'},key)});
 const number='+79990000001';await db.query("INSERT INTO customers(id,tenant_id,phone_hash,phone_encrypted) VALUES('other-c','other',$1,$2)",[keyedHash(number,key),seal(number,key)]);
 const today=new Date(Date.now()+10800000).toISOString().slice(0,10);
 const info={id:id(),organizationId:'org',creationStatus:'Success',order:{phone:'89990000001',terminalGroupId:'terminal',whenCreated:today+' 01:00:00.000',status:'Closed',sum:25,processedPaymentsSum:25,items:[{product:{id:'p',name:'Dish'},amount:1,resultSum:25}],payments:[]}};
 const read=async()=>({ordersByOrganizations:[{organizationId:'org',orders:[info,{...info,id:id(),organizationId:'wrong'}]}]});
 await syncIikoOrders(db,{key},read);await syncIikoOrders(db,{key},read);
 let result=await rows(db,'select * from orders');assert.equal(result.length,1);assert.equal(result[0].customer_id,null);assert.equal(result[0].total,2500);assert.equal(result[0].payment_status,'paid');assert(!JSON.stringify(result).includes(number));
 await db.query("INSERT INTO customers(id,tenant_id,phone_hash,phone_encrypted) VALUES('c','unagi',$1,$2)",[keyedHash(number,key),seal(number,key)]);
 await syncIikoOrders(db,{key},read);result=await rows(db,'select * from orders');assert.equal(result[0].customer_id,'c');
 info.order.phone='';await syncIikoOrders(db,{key},read);result=await rows(db,'select * from orders');assert.equal(result[0].customer_id,null);
 info.order.status='Cancelled';info.order.sum=0;info.order.processedPaymentsSum=0;
 info.order.items=[];
 await syncIikoOrders(db,{key},read);
 info.order.number=42;
 await syncIikoOrders(db,{key},read);
 const [cancelled]=await rows(db,'select * from orders');
 assert.equal(cancelled.total,0);
 assert.equal(cancelled.payment_status,'unpaid');
 assert.equal(cancelled.data.originalTotalMinor,2500);
 assert.equal(cancelled.data.originalTotalSource,'snapshot');
});

test('cancelled items only provide a labelled fallback when all amounts are known',()=>{
 const o={status:'Cancelled',sum:0,items:[{deleted:true,resultSum:12.34},{cost:10}]};
 assert.deepEqual(cancelledItems(o),{originalTotalMinor:2234,originalTotalSource:'items'});
 assert.deepEqual(cancelledItems({...o,items:[...o.items,{}]}),{});
 assert.deepEqual(cancelledItems({...o,status:'Closed'}),{});
 assert.deepEqual(cancelledItems({...o,sum:20}),{});
});

test('iiko status is authoritative: deleted closed orders are not cancelled',()=>{
 const key='aa'.repeat(32),branch={data:{terminalGroupId:'t',organizationId:'o',name:'Point'}},brand={data:{name:'Brand'}};
 for(const [status,expected] of [['Closed','closed'],['OnWay','delivering'],['CookingStarted','preparing'],['Cancelled','cancelled']]){
  const result=importedOrder({id:'id',organizationId:'o',creationStatus:'Success',order:{terminalGroupId:'t',whenCreated:'2026-12-23 12:00:00.000',status,isDeleted:true,cancelInfo:null,sum:100}},branch,brand,key,0);
  assert.equal(result.status,expected);
 }
});


test('daily import recovers preorders, continues after failure and clears the alert only on success',async t=>{
  const db=await database({dataDir:'memory://'});t.after(()=>db.close());
  const key='aa'.repeat(32);
  await db.query("INSERT INTO tenants(id,name,email) VALUES('a','A','a@b.c')");
  await insert(db,'a','brand','b',{name:'B',active:true});
  await insert(db,'a','integration','iiko_b',{secret:seal({apiLogin:'x'},key)});
  for(const org of ['x','y'])await insert(db,'a','branch',org,{active:true,brandId:'b',organizationId:org,terminalGroupId:'same',name:org});
  const day=n=>new Date(Date.now()+10800000+n*86400000).toISOString().slice(0,10);
  await insert(db,'a','orderImport','b:x',{start:day(-12),lastSuccess:day(-9)+'T00:00:00Z'});
  const info={id:id(),organizationId:'y',creationStatus:'Success',order:{terminalGroupId:'same',whenCreated:day(-15)+' 12:00:00',completeBefore:day(30)+' 18:00:00',isAsap:false,status:'Unconfirmed',sum:45}};
  const calls=[];let error=true;
  const read=async(path,body)=>{
    calls.push(body);
    const date=body.deliveryDateFrom.slice(0,10);
    if(date===day(1)&&error)throw new Error('test outage');
    if(date===day(30)&&body.deliveryDateFrom.endsWith('00:00:00.000')&&body.deliveryDateTo.endsWith('23:59:59.999'))throw Object.assign(new Error('limit'),{code:'iiko_order_limit'});
    if(date===day(30)&&body.deliveryDateFrom.endsWith('12:00:00.000'))return {ordersByOrganizations:[{organizationId:'y',orders:[info]}]};
    return {ordersByOrganizations:[]};
  };
  let check;
  registerOrderImport({get:(url,fn)=>{check=fn;},scope:async()=> 'a'},db,{production:false});
  await syncIikoOrders(db,{key},read);
  assert.equal((await check())[0].failed,day(1));
  assert(calls.every(c=>c.deliveryDateFrom.slice(0,10)===c.deliveryDateTo.slice(0,10)));
  assert.equal(calls[0].organizationIds.length,2);
  assert(calls.some(c=>c.deliveryDateFrom.startsWith(day(-9))&&c.organizationIds.join()==='x'));
  assert(!calls.some(c=>c.deliveryDateFrom.startsWith(day(31))));
  let result=await rows(db,'select * from orders');
  assert.equal(result.length,1);assert.equal(result[0].branch_id,'y');assert.equal(result[0].data.preorder,true);
  error=false;info.order.status='Cancelled';
  await syncIikoOrders(db,{key},read);
  assert.deepEqual(await check(),[]);
  const status=await check({query:{all:'yes'}});
  assert.ok(status.length&&status.every(r=>r.synced&&!r.warning));
  result=await rows(db,'select * from orders');assert.equal(result.length,1);assert.equal(result[0].status,'cancelled');
  await syncIikoOrders(db,{key},read);
  assert.equal((await rows(db,'select revision from orders'))[0].revision,result[0].revision);
  await db.query("UPDATE records SET data=data||jsonb_build_object('lastSuccess',now()-interval '16 minutes') WHERE kind='orderImport' AND id='b:x'");
  assert.deepEqual((await check()).map(r=>r.branch),['x']);
  await db.query("UPDATE orders SET data=data||'{\"source\":\"app\"}'::jsonb WHERE id=$1",[info.id]);
  info.order.status='Closed';
  await syncIikoOrders(db,{key},read);
  assert.equal((await rows(db,'select status from orders'))[0].status,'cancelled');
  assert.deepEqual(await check(),[]);
});

test('staff-only delivery details remain separate from customer history',()=>{
 const key='aa'.repeat(32);
 const info={id:'order',organizationId:'org',creationStatus:'Success',order:{
   terminalGroupId:'point',whenCreated:'2026-12-23 12:00:00.000',status:'Closed',sum:123,
   comment:'Private note',deliveryPoint:{address:{line1:'Road 1'},comment:'Gate 2'},
   courierInfo:{courier:{name:'Courier'}},whenDelivered:'2026-12-23 13:00:00.000'
 }};
 const {data}=importedOrder(info,{data:{terminalGroupId:'point',organizationId:'org'}},{data:{}},key,0);
 const staff=unseal(data.staffDetails,key);
 assert.equal(staff.deliveryComment,'Gate 2');
 assert.equal(staff.actual,Date.parse('2026-12-23T13:00:00+03:00'));
 assert.equal(staff.courier,'Courier');
 assert.equal(unseal(data.guestDetails,key).comment,undefined);
 assert.ok(!JSON.stringify(data).includes('Private note'));
});
