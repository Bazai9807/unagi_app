import test from 'node:test';
import assert from 'node:assert/strict';
import {destination,orderDetails,refreshDetails} from '../src/order-details.js';
import {seal} from '../src/security.js';
const key='cc'.repeat(32);
test('delivery address and apartment stay encrypted and follow iiko changes',()=>{
  const data={fulfillment:'delivery',guestDetails:seal({address:'Улица, 1',comment:'Без звонка',cutlery:0},key)};
  const remote={deliveryPoint:{address:{line1:'Улица, 2',flat:'3',entrance:'1',floor:'4'}}};
  const patch=refreshDetails(data,remote,key);
  assert(!JSON.stringify(patch).includes('Улица'));
  assert.deepEqual(orderDetails(patch,key),{address:'Улица, 2, кв. 3, подъезд 1, этаж 4',comment:'Без звонка',cutlery:0});
  assert.deepEqual(refreshDetails({...data,...patch},remote,key),{});
  assert.deepEqual(refreshDetails(data,{},key),{});
  assert.equal(destination({street:{city:'Город',name:'Улица'},house:'2'}),'Город, Улица, 2');
});
test('previous delivery restores address and cutlery but not staff comments; pickup preserves branch',()=>{
  const order={deliveryPoint:{address:{line1:'Улица, 7'}},comment:'Приборы: 2. Заметка оператора'};
  assert.deepEqual(orderDetails(refreshDetails({fulfillment:'delivery'},order,key),key),{address:'Улица, 7',cutlery:2});
  const pickup={fulfillment:'pickup',guestDetails:seal({address:'Ресторан',cutlery:1},key)};
  assert.deepEqual(refreshDetails(pickup,order,key),{});
});
