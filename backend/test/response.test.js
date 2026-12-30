import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/response.js';
test('proxy HTML errors become readable messages without exposing HTML',async()=>{
  for(const code of [413,502,504])await assert.rejects(UnagiResponse(new Response('<html><h1>Error</h1>',{status:code})),e=>!e.message.includes('<')&&!e.message.includes('Unexpected token'));
  await assert.rejects(UnagiResponse(new Response('<html>',{status:413})),/30 МБ/);
  await assert.rejects(UnagiResponse(new Response(JSON.stringify({message:'Нет доступа'}),{status:403})),/Нет доступа/);
  assert.deepEqual(await UnagiResponse(new Response('{"video":"ok"}')),{video:'ok'});
});
