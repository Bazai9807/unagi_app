import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStopList, stopListItems } from '../src/checkout-check.js';
import { registerCheckoutCheck, checkCurrentMenu } from '../src/checkout-check.js';
import { normalizeMenu } from '../src/menu-publication.js';
import Fastify from 'fastify';
import { seal } from '../src/security.js';

const menu={data:{products:[
  {id:'a',productId:'dish',sizeId:'small'},
  {id:'b',productId:'dish',sizeId:'large'},
  {id:'c',productId:'other',sizeId:null},
]}};
const response={terminalGroupStopLists:[{organizationId:'org',items:[{terminalGroupId:'point',items:[
  {productId:'dish',balance:2},{productId:'other',balance:-1},
]}]}]};

test('requires a complete stop list for the correct organization and terminal',()=>{
  assert.equal(stopListItems(response,'org','point').length,2);
  for(const payload of [{},{terminalGroupStopLists:[]},{terminalGroupStopLists:[{organizationId:'org',items:[]}]}])
    assert.throws(()=>stopListItems(payload,'org','point'),e=>e.code==='stop_list_unavailable');
  assert.throws(()=>stopListItems(response,'org','wrong'),e=>e.code==='stop_list_unavailable');
  assert.throws(()=>stopListItems({terminalGroupStopLists:[{organizationId:'org',items:[{terminalGroupId:'point',items:[{productId:'x',balance:'0'}]}]}]},'org','point'),e=>e.code==='stop_list_unavailable');
});

test('counts product quantities across sizes and treats negative balances as unavailable',()=>{
  const stops=stopListItems(response,'org','point');
  assert.deepEqual(checkStopList(menu,[['a',1],['b',1]],stops),[]);
  assert.deepEqual(checkStopList(menu,[['a',2],['b',1],['c',1]],stops),['a','b','c']);
  assert.throws(()=>checkStopList(menu,[['a',1,[[0,0,1]]]],stops),e=>e.code==='modifier_availability_unverified');
  assert.deepEqual(checkStopList(menu,[['a',1],['b',1]],[{productId:'dish',sizeId:'small',balance:0}]),['a']);
});

test('checkout check asks iiko for the mapped point and never creates an order',async()=>{
  const key='aa'.repeat(32),calls=[];
  const source={itemsGroups:[{id:'group',name:'Menu',items:[{menuItemId:'item',productId:'dish',name:'Dish',sizePrices:[{price:10}]}]}]};
  const catalog=normalizeMenu(source),productId=catalog.products[0].id;
  const docs={
    brand:{active:true,organizationId:'org',menuId:'external'},
    branch:{active:true,acceptingOrders:true,brandId:'brand',organizationId:'org',terminalGroupId:'point'},
    publishedMenu:catalog,
    integration:{secret:seal({apiLogin:'test'},key)},
  };
  const db={async query(sql,args){
    if(sql.includes('SELECT accepting_orders'))return {rows:[{accepting_orders:true}]};
    if(sql.includes('FROM records')){const data=docs[args[1]];return {rows:data?[{id:args[2],data,revision:1}]:[]};}
    throw Error('Unexpected database query');
  }};
  const app=Fastify();app.decorate('scope',async()=> 'tenant');registerCheckoutCheck(app,db,{key});
  const original=globalThis.fetch;
  globalThis.fetch=async (url,options)=>{
    calls.push([String(url),JSON.parse(options.body)]);
    return new Response(JSON.stringify(String(url).endsWith('/access_token')?{token:'test'}:String(url).endsWith('/by_id')?source:response),{status:200});
  };
  try{
    const body={brandId:'brand',branchId:'point',revision:1,items:[[productId,3]]};
    const r=await app.inject({method:'POST',url:'/api/admin/tenant/checkout-check',payload:body});
    assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().unavailable,[productId]);
    assert.equal(r.json().liveOrdersAvailable,false);assert.equal(r.json().availabilityChecked,true);
    assert.equal(calls.length,4);assert.ok(calls[3][0].endsWith('/api/1/stop_lists'));
    assert.deepEqual(calls[3][1],{organizationIds:['org'],terminalGroupsIds:['point'],returnSize:true});
    source.itemsGroups[0].items[0].sizePrices[0].price=11;
    const changed=await app.inject({method:'POST',url:'/api/admin/tenant/checkout-check',payload:body});
    assert.equal(changed.statusCode,409);assert.equal(calls.length,6);
    docs.branch.organizationId='other';
    const invalid=await app.inject({method:'POST',url:'/api/admin/tenant/checkout-check',payload:body});
    assert.equal(invalid.statusCode,409);assert.equal(calls.length,6);
  }finally{globalThis.fetch=original;await app.close();}
});
