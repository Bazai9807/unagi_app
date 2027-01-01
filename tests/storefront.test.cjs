const test = require('node:test');
const assert = require('node:assert/strict');
const checkout = require('../shared/www/checkout.js');

const state = {
  mode:'pickup', pickupId:'point', revision:42, cart:{roll:2, tea:1}, selections:{roll:[['sauce',1]]},
  subtotal:519.45, cutlery:2, draft:{comment:'',flat:'6',time:'Как можно скорее',payment:'Наличными при получении'},
  addressId:'address', quote:{delivery:{branchId:'delivery-point'},totalMinor:61945},
};
const {cart,selections} = state;
const pending = {key:'saved',cart:JSON.stringify([cart,selections])};

test('Cart preserves modifier IDs, quantities and exact pickup amount without an address', () => {
  assert.deepEqual(checkout.payload(state), {
    branchId:'point',mode:'pickup',revision:42,items:[['roll',2,[['sauce',1]]],['tea',1]],
    totalMinor:51945,cutlery:2,comment:'',
  });
  assert.equal(checkout.isCash(state.draft),true);
  assert.equal(checkout.isCash({...state.draft,time:'16:00'}),false);
  assert.equal(checkout.isCash({...state.draft,payment:'СБП'}),false);
});

test('Delivery uses the server quote and delivery branch', () => {
  const request = checkout.payload({...state,mode:'delivery'});
  assert.equal(request.totalMinor,61945);
  assert.equal(request.branchId,'delivery-point');
  assert.equal(request.addressId,'address');
  assert.equal(request.flat,'6');
  assert.equal(checkout.payload({...state,mode:'delivery',quote:null}).totalMinor,undefined);
});

test('Only a confirmed response for the unchanged cart clears its items', () => {
  const response = {id:'123456789',number:25,status:'accepted'};
  const confirmed = checkout.outcome(response,JSON.parse(JSON.stringify(pending)),cart,selections);
  assert.equal(confirmed.receipt.number,25);
  assert.equal(confirmed.clearCart,true);
  assert.equal(checkout.outcome(response,pending,{...cart,tea:2},selections).clearCart,false);
  assert.equal(checkout.outcome(response,pending,cart,{}).clearCart,false);
  for(const status of ['rejected','cancelled']){
    const result = checkout.outcome({status,id:response.id},pending,cart,selections);
    assert.equal(result.clearCart,false);
    assert.equal(result.receipt.number,'12345678');
  }
});

test('Uncertain results remain pending and cannot trigger a second order', () => {
  for(const status of [undefined,'sending','review','unknown','constructor']){
    const result = checkout.outcome({id:'123',status},pending,cart,selections);
    assert.ok(result.message);
    assert.ok(!result.receipt && !result.clearCart);
  }
  assert.ok(!checkout.outcome({status:'accepted'},pending,cart,selections).receipt);
});
