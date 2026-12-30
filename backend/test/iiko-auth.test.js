import test from 'node:test';
import assert from 'node:assert/strict';
import { iikoRead, iikoOrderReader } from '../src/providers.js';

test('iiko v2 sends application credentials and maps restaurant key to apiKey',async()=>{
  const original=globalThis.fetch,calls=[];
  globalThis.fetch=async(url,options)=>{
    calls.push({url,body:JSON.parse(options.body),headers:options.headers});
    return new Response(JSON.stringify(calls.length===1?{token:'test-token'}:{organizations:[]}));
  };
  try{
    await iikoRead('/api/1/organizations',{}, {apiLogin:'restaurant-key',appId:'app',clientSecret:'secret'});
    assert.ok(calls[0].url.endsWith('/api/v2/access_token'));
    assert.deepEqual(calls[0].body,{apiKey:'restaurant-key',appId:'app',clientSecret:'secret'});
    assert.equal(calls[1].headers.Authorization,'Bearer test-token');
  }finally{globalThis.fetch=original;}
});
test('legacy key requiring v2 produces actionable error without provider body leakage',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async()=>new Response(JSON.stringify({errorDescription:'Use /api/v2/access_token private-data'}),{status:403});
  try{
    await assert.rejects(iikoRead('/api/1/organizations',{}, {apiLogin:'key'}),e=>e.code==='iiko_v2_required'&&!e.message.includes('private-data'));
  }finally{globalThis.fetch=original;}
});

test('one token per import, only an oversized response triggers interval splitting',async()=>{
  const original=globalThis.fetch;
  let logins=0,reason='Too many data requested';
  globalThis.fetch=async(url,options)=>{
    if(url.endsWith('/access_token')){logins++;return Response.json({token:'test'});}
    assert(url.endsWith('/deliveries/by_delivery_date_and_status'));
    assert.equal(options.headers.Authorization,'Bearer test');
    return Response.json({errorDescription:reason},{status:422});
  };
  try{
    const read=await iikoOrderReader({apiLogin:'test'});
    await assert.rejects(read({}),e=>e.code==='iiko_order_limit');
    reason='Other validation error';
    await assert.rejects(read({}),e=>e.code==='provider_error');
    assert.equal(logins,1);
  }finally{globalThis.fetch=original;}
});
