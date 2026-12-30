import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteDeliveryDiscount} from '../src/delivery-discounts.js';

const branch={organizationId:'org',terminalGroupId:'terminal'};
const menu={data:{products:[{id:'roll',productId:'dish',sizeId:'small',priceMinor:42000,
  modifierGroups:[{id:'group',items:[{id:'sauce',priceMinor:5000}]}]}]}};
const quote=(calculate,fee=20000,service='delivery')=>quoteDeliveryDiscount(fee,service,branch,menu,[['roll',2,[[0,0,1]]]],calculate);

test('anonymous delivery uses the selected service, size and modifiers and excludes dish discounts',async()=>{
  let request;
  const price=await quote(async body=>{
    request=body;
    const [food,service]=body.order.items;
    return {loyaltyProgramResults:[{discounts:[{positionId:food.positionId,discountSum:200},
      {positionId:service.positionId,discountSum:30}]},
      {discounts:[{orderItemId:service.positionId,discountSum:20.55}]}]};
  });
  assert.equal(request.organizationId,'org');
  assert.equal(request.terminalGroupId,'terminal');
  assert.equal(request.order.phone,'');
  assert.equal(request.order.orderServiceType,'DeliveryByCourier');
  const [food,service]=request.order.items;
  assert.equal(food.productSizeId,'small');
  assert.equal(food.price,420);
  assert.deepEqual(food.modifiers,[{productId:'sauce',productGroupId:'group',amount:2,price:50}]);
  assert.equal(service.productId,'delivery');
  assert.equal(service.price,200);
  assert.deepEqual(price,{baseFeeMinor:20000,feeMinor:14945,discountMinor:5055,discountStatus:'checked'});
});

test('only an explicit discount on the delivery line gives free delivery',async()=>{
  const price=await quote(({order})=>({loyaltyProgramResults:[{discounts:[{positionId:order.items[1].positionId,discountSum:200}]}]}));
  assert.equal(price.feeMinor,0);
  assert.equal(price.discountMinor,20000);
  const no=await quote(()=>({loyaltyProgramResults:[]}));
  assert.equal(no.feeMinor,20000);
  assert.equal(no.discountStatus,'checked');
  let calls=0;
  assert.equal((await quote(()=>calls++,0)).discountStatus,'not_needed');
  assert.equal(calls,0);
});

test('errors and inconsistent loyalty results leave an explicitly unverified base tariff',async()=>{
  for(const calculate of [()=>{throw new Error('timeout');},()=>({}),()=>({validationWarnings:['missing'],loyaltyProgramResults:[]}),
    ...[-1,201,'200'].map(discountSum=>({order})=>({loyaltyProgramResults:[{discounts:[{positionId:order.items[1].positionId,discountSum}]}]}))]){
    const result=await quote(calculate);
    assert.equal(result.feeMinor,20000);
    assert.equal(result.discountStatus,'unavailable');
  }
});
