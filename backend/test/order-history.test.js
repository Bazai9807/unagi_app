import test from 'node:test';
import assert from 'node:assert/strict';
import {database,insert,one} from '../src/db.js';
import {seal,id} from '../src/security.js';
import {history,cancelOrder} from '../src/order-history.js';
import {quoteDeliveryDiscount} from '../src/delivery-discounts.js';

test('iikoCard: full and partial discounts target the same delivery line and retain program metadata',async()=>{
  for(const sum of [100,200]){
    const program=id();
    const d=await quoteDeliveryDiscount(20000,'service',{}, {data:{products:[]}},[],async ({order})=>{
      const service=order.items.at(-1);
      assert.equal(service.price,200);
      return {loyaltyProgramResults:[{marketingCampaignId:program,name:'Доставка',discounts:[
        {positionId:id(),amount:1,discountSum:999},{positionId:service.positionId,amount:1,discountSum:sum}]}]};
    },true);
    assert.equal(d.feeMinor,20000-sum*100);
    assert.ok(d.servicePosition);
    assert.deepEqual(d.discountsInfo,{fixedLoyaltyDiscounts:true,discounts:[{type:'iikoCard',programId:program,programName:'Доставка',discountItems:[{positionId:d.servicePosition,amount:1,sum}]}]});
  }
});

test('history scopes real orders; fresh confirmation blocks cancellation; duplicated cancellation is safe',async t=>{
  const db=await database({dataDir:'memory://'});t.after(()=>db.close());
  const key='aa'.repeat(32),who={customer_id:'c',tenant_id:'unagi'},other={...who,customer_id:'other'};
  await db.query("INSERT INTO tenants(id,name,email) VALUES('unagi','demo','demo@example.org')");
  await db.query("INSERT INTO customers(id,tenant_id,phone_hash,phone_encrypted) VALUES ('c','unagi','hash','x')");
  await insert(db,'unagi','integration','iiko_unagi-1',{secret:seal({apiLogin:'test'},key)});
  const make=async (mode='live')=>{
    const uuid=id();
    await db.query("INSERT INTO orders(id,tenant_id,brand_id,branch_id,customer_id,idempotency_key,request_hash,status,payment_status,mode,data,total) VALUES($1,'unagi','unagi-1','point-1','c',$1,'x','unconfirmed','unpaid',$2,$3,100)",[uuid,mode,JSON.stringify({organizationId:'org',lines:[],methodName:'Наличные'})]);
    return uuid;
  };
  const a=await make(),sandbox=await make('sandbox');
  let status='Unconfirmed',sent=0,down=false;
  const read=id=>({orders:[{id,creationStatus:'Success',organizationId:'org',order:{status,number:22}}]});
  const config={key,cancelClient:async()=>({read:uuid=>down?null:read(uuid),cancel:()=>{sent++;return {correlationId:id()};}})};
  const original=global.fetch;t.after(()=>global.fetch=original);
  global.fetch=async (url,opts)=>{
    if(down)throw Error('offline');
    return Response.json(url.endsWith('/access_token')?{token:'test'}:read(JSON.parse(opts.body).orderIds[0]));
  };
  assert.equal((await history(db,config,other)).orders.length,0);
  const list=await history(db,config,who);
  assert.equal(list.orders.length,1);assert(list.orders[0].canCancel);
  await assert.rejects(cancelOrder(db,config,other,a),e=>e.statusCode===404);
  await assert.rejects(cancelOrder(db,config,who,sandbox),e=>e.statusCode===404);
  down=true;
  assert.equal((await history(db,config,who)).orders[0].canCancel,false);
  await assert.rejects(cancelOrder(db,config,who,a));
  down=false;status='WaitCooking';
  await assert.rejects(cancelOrder(db,config,who,a));
  assert.equal(sent,0);
  status='Unconfirmed';
  await assert.rejects(cancelOrder(db,config,who,a));
  const b=await make();
  await Promise.allSettled([cancelOrder(db,config,who,b),cancelOrder(db,config,who,b)]);
  assert.equal(sent,1);
  assert.equal((await one(db,'select status from orders where id=$1',[b])).status,'unconfirmed');
  status='Cancelled';
  assert.equal((await history(db,config,who)).orders.find(x=>x.id===b).status,'cancelled');
});
