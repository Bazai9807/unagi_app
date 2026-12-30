import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeZones,contains,chooseDelivery} from '../src/delivery-zones.js';

const ring=[[0,0],[1,0],[1,1],[0,1]];
const org={organizationId:'a',deliveryZones:[{name:'150р',coordinates:ring.map(([longitude,latitude])=>({longitude,latitude}))}],
  restrictions:[{minSum:0,priority:2,deliveryServiceProductId:'normal'},{minSum:2000,priority:1,deliveryServiceProductId:'other'}]
    .map(r=>({...r,terminalGroupId:'t',organizationId:'a',zone:'150р',weekMap:127})),
  defaultDeliveryDurationInMinutes:120,useSameDeliveryDuration:true,addDeliveryServiceCost:true};
const menu={itemsGroups:[{items:[{productId:'normal',sizePrices:[{price:250}]},{productId:'other',sizePrices:[{price:200}]}]}]};
const points=[{id:'one',name:'A',zones:normalizeZones(org,'t',menu)}];
test('polygon boundaries, outside, price tiers and terminal checks',()=>{
  assert(contains(ring,[0,.2]));
  assert(!contains(ring,[-.01,.2]));
  assert.equal(chooseDelivery(points,[.2,.5],199999).feeMinor,25000);
  assert.equal(chooseDelivery(points,[.2,.5],200000).feeMinor,20000);
  assert.equal(chooseDelivery(points,[.2,.5],199999).service,'normal');
  assert.equal(chooseDelivery(points,[.2,.5],200000).service,'other');
  assert.equal(chooseDelivery(points,[.2,.5],200000).minutes,120);
  assert.throws(()=>chooseDelivery(points,[2,3],500000),/вне зон/);
  assert.throws(()=>normalizeZones(org,'other',menu),/терминал/);
});
test('minimum, missing price and unsupported schedules cannot create a free quote',()=>{
  const quote=(o,m)=>chooseDelivery([{zones:normalizeZones(o,'t',m)}],[.2,.5],11000);
  assert.throws(()=>quote({...org,useSameMinSum:true,defaultMinSum:500},menu),/Минимальная/);
  assert.throws(()=>quote(org,{itemsGroups:[]}),/цену/);
  assert.throws(()=>quote({...org,useSameWorkTimeInterval:true,defaultFrom:540},menu),/график/);
  assert.equal(chooseDelivery([...points,{...points[0],id:'two'}],[.3,.4],50000,'two').branchId,'two');
});
