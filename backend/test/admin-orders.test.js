import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from '../src/db.js';
import {id,seal,keyedHash} from '../src/security.js';
import {aggregateReports} from '../src/reports.js';
import {adminOrders,paymentReview,adminOrderView} from '../src/admin-orders.js';

test('admin pagination isolates tenants and combines multiple statuses, dates and exact number',async t=>{
 const db=await database({dataDir:'memory://'});t.after(()=>db.close());const key='ab'.repeat(32);
 await db.query("INSERT INTO tenants(id,name,email) VALUES('a','A','a@a.a'),('b','B','b@b.b')");
 for(let n=0;n<45;n++){const uuid=id();await db.query(`INSERT INTO orders(id,tenant_id,brand_id,branch_id,idempotency_key,request_hash,status,payment_status,mode,data,total,created_at) VALUES($1,$2,'brand','point',$1,'x',$3,'paid','live',$4,100,'2026-12-23T12:00:00+03:00')`,[uuid,n===44?'b':'a',n%2?'ready':'closed',JSON.stringify({number:n,fulfillment:'delivery',brandName:'Brand',branchName:'Point',methodName:'Cash',refunded:n===3?25:0,lines:[{productId:n===3?'special':'regular',name:'Dish',sum:50,quantity:1}],guestDetails:seal({name:'Guest',phone:'+79990000001',address:'Address'},key)})]);}
 const first=await adminOrders(db,'a',{page:1},key);assert.equal(first.total,44);assert.equal(first.pages,3);assert.equal(first.orders.length,20);assert.equal(first.orders[0].customer.name,'Guest');assert.equal(first.orders[0].customer.phone,'+79990000001');
 await db.query(`UPDATE orders SET data=data||$1::jsonb WHERE (data->>'number')::integer>=5`,
   [JSON.stringify({phoneHash:keyedHash('+79990000001',key)})]);
 const combined=await adminOrders(db,'a',{search:'0001',statuses:'ready'},key);
 assert.equal(combined.total,22);
 assert.deepEqual(combined.counts,{all:44,active:22,preorders:0,byStatus:{ready:22,closed:22}});
 assert.equal((await adminOrders(db,'a',{search:'№ 11'},key)).total,1);
 assert.equal((await adminOrders(db,'a',{search:'8 (999) 000-00-01'},key)).total,44);
 const byPhone=await adminOrders(db,'a',{phone:'8 (999) 000-00-01',page:3},key);
 assert.equal(byPhone.total,44);assert.equal(byPhone.orders.length,4);assert.equal(byPhone.totalMinor,4400);
 assert.equal((await adminOrders(db,'a',{phone:'0001',statuses:'ready'},key)).total,22);
 assert.equal((await adminOrders(db,'a',{phone:'+79990000001',number:'3'},key)).total,1);
 assert.equal((await adminOrders(db,'a',{phone:'4567'},key)).total,0);
 await assert.rejects(adminOrders(db,'a',{phone:'abc'},key),/цифр/);
 const second=await adminOrders(db,'a',{page:2},key);assert(!second.orders.some(x=>first.orders.some(y=>x.id===y.id)));
 const last=await adminOrders(db,'a',{page:99},key);assert.equal(last.page,3);assert.equal(last.orders.length,4);
 const filtered=await adminOrders(db,'a',{page:1,statuses:'ready,closed',number:'3',from:'2026-12-23',to:'2026-12-23',payment:'paid',branch:'point',fulfillment:'delivery'},key);assert.equal(filtered.total,1);assert.equal(filtered.orders[0].data.number,3);
 assert.equal((await adminOrders(db,'a',{page:1,statuses:'ready'},key)).total,22);
 assert.equal((await adminOrders(db,'a',{page:1,number:'44'},key)).total,0);
 assert.equal((await adminOrders(db,'a',{page:1,to:'2026-12-22'},key)).total,0);
 const drill=await adminOrders(db,'a',{page:1,brandName:'Brand',branchName:'Point',methodName:'Cash',hour:'12',productId:'special',statuses:'ready',from:'2026-12-23',to:'2026-12-23'},key);assert.equal(drill.total,1);assert.equal(drill.totalMinor,100);assert.equal(drill.productTotalMinor,50);
 assert.equal((await adminOrders(db,'a',{page:1,hour:'11'},key)).total,0);
 const refund=await adminOrders(db,'a',{page:1,refunds:'yes'},key);assert.equal(refund.total,1);assert.equal(refund.refundMinor,25);
 await db.query("UPDATE orders SET status='cancelled',data=data||jsonb_build_object('cancellationReason',CASE WHEN data->>'number'='0' THEN 'Перенос на другую точку' ELSE 'Отказ клиента' END) WHERE tenant_id='a' AND data->>'number' IN ('0','1')");
 const transferred=await adminOrders(db,'a',{statuses:'transferred'},key);assert.equal(transferred.total,1);assert.equal(transferred.orders[0].status,'transferred');
 assert.equal((await adminOrders(db,'a',{statuses:'cancelled'},key)).total,1);
 const report=await aggregateReports(db,['a','live','2026-12-23','2026-12-23',null]);
 assert.equal(report.summary.cancelled,1);assert.equal(report.summary.transferred,1);
 assert.equal(report.summary.orders,44);
 assert.equal(report.summary.refunds,25);
 assert.equal(report.summary.orderValue,4400);
 assert.deepEqual(report.byDay,[{label:'2026-12-23',value:4400}]);
 assert.deepEqual(report.byHour,[{label:'12',value:44}]);
 assert.equal(report.products.reduce((sum,i)=>sum+i.quantity,0),report.summary.completed);
 assert.deepEqual(report.hourlyValue,[{label:'12',value:4400}]);
 assert.equal((await aggregateReports(db,['a','live','2026-12-23','2026-12-23',null,'another'])).summary.orders,0);
 const empty=await aggregateReports(db,['a','live','2026-12-23','2026-12-23','other']);
 assert.deepEqual(empty.products,[]);assert.deepEqual(empty.byDay,[]);assert.equal(empty.summary.average,0);
 await assert.rejects(()=>adminOrders(db,'a',{page:1,statuses:'bad'},key));
});

test('preorders use Moscow pickup or delivery time, active by default, independently of creation',async t=>{
  const db=await database({dataDir:'memory://'});t.after(()=>db.close());
  await db.query("INSERT INTO tenants(id,name,email) VALUES('a','A','a@b.c')");
  for(const [n,status,preorder,due] of [[1,'ready',true,'2026-12-30T21:00Z'],[2,'unconfirmed',true,'2026-12-31T20:59Z'],[3,'ready',true,'2026-12-31T21:00Z'],[4,'cancelled',true,'2026-12-31T12:00Z'],[5,'accepted',false,'2026-12-31T16:00Z']]){
    await db.query(`INSERT INTO orders(id,tenant_id,brand_id,branch_id,idempotency_key,request_hash,status,payment_status,mode,data,total,created_at)
      VALUES($1,'a','b','point',$1,'x',$2,'unpaid','live',$3,100,'2026-12-22T12:00:00+03:00')`,[id(),status,JSON.stringify({number:n,preorder,promisedAt:Date.parse(due),fulfillment:n===1?'pickup':'delivery'})]);
  }
  const filters={preorders:'yes',from:'2026-12-31',to:'2026-12-31'};
  const counts=(await adminOrders(db,'a',filters,'')).counts;
  assert.equal(counts.preorders,2);assert.equal(counts.byStatus.cancelled,1);assert.equal(counts.all,4);
  const list=async q=>(await adminOrders(db,'a',{...filters,...q},'')).orders.map(x=>x.data.number);
  assert.deepEqual(await list({}),[1,2]);
  assert.deepEqual(await list({statuses:'cancelled'}),[4]);
  assert.deepEqual(await list({fulfillment:'pickup'}),[1]);
  assert.deepEqual(await list({dateBy:'created'}),[]);
  assert.deepEqual(await list({dateBy:'delivery',preorders:undefined}),[1,4,5,2]);
  assert.deepEqual(await list({dateBy:'created',from:undefined,to:undefined,sort:'due',preorders:undefined}),[1,4,5,2,3]);
});

test('paid restaurant cancellations and transfers go to manual review only for a matching checkout',()=>{
  const row={mode:'live',status:'cancelled',payment_status:'paid',bank_status:'submitted',data:{}};
  const shown=adminOrderView(row);
  assert.equal(shown.paymentReview.kind,'manual');
  assert.equal(shown.bank_status,undefined);
  assert.equal(paymentReview({...row,data:{cancellationReason:'Перенос на другую точку'}}).kind,'transfer');
  assert.equal(paymentReview({...row,status:'rejected'}).kind,'automatic');
  for(const change of [{mode:'sandbox'},{status:'ready'},{payment_status:'refunded'},{bank_status:null},{bank_status:'refunded'}])
    assert.equal(paymentReview({...row,...change}),null);
});
