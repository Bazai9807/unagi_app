import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { randomBytes } from 'node:crypto';
import { configuration } from '../src/config.js';
import { database, insert, record } from '../src/db.js';
import { seed } from '../src/seed.js';
import { seal, need } from '../src/security.js';
import { registerPaymentMappings } from '../src/payment-mappings.js';

test('payment mapping is point-scoped, checked against iiko and protected against concurrent edits',async()=>{
  const config=configuration({ENCRYPTION_KEY:randomBytes(32).toString('hex'),PUBLIC_ORIGIN:'http://127.0.0.1:4300',DATA_DIR:'memory://'});
  const db=await database(config);await seed(db,{adminPassword:'test-password-for-development',ownerPassword:'test-password-for-development'});
  const branch=await record(db,'unagi','branch','point-1');
  await db.query("UPDATE records SET data=$3::jsonb WHERE tenant_id=$1 AND kind='branch' AND id=$2",['unagi','point-1',JSON.stringify({...branch.data,organizationId:'org'})]);
  await insert(db,'unagi','integration','iiko_unagi-1',{secret:seal({apiLogin:'test'},config.key)});
  const app=Fastify();app.decorate('scope',async(req,roles)=>{need(req.headers['x-role']==='owner'&&roles.includes('owner'),403,'Forbidden');req.user={id:'owner'};return 'unagi';});registerPaymentMappings(app,db,config);
  const cashId='09322f46-578a-d210-add7-eec222a08871',cardId='bdfe2c29-1595-4402-b9d7-78564d66fa87';
  const original=globalThis.fetch;globalThis.fetch=async (url,options)=>new Response(JSON.stringify(String(url).endsWith('/access_token')?{token:'test'}:{paymentTypes:[
    {id:cashId,name:'Наличные',paymentTypeKind:'Cash',paymentProcessingType:'Both',isDeleted:false},
    {id:cardId,name:'Онлайн',paymentTypeKind:'Card',paymentProcessingType:'Both',isDeleted:false},
    {id:'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',name:'Удалён',isDeleted:true}]}),{status:200});
  try{
    const url='/api/admin/unagi/payment-mappings/point-1/unagi-1-cash',headers={'x-role':'owner'};
    assert.equal((await app.inject({url})).statusCode,403);
    const get=await app.inject({url,headers});assert.equal(get.statusCode,200);assert.equal(get.json().types.length,2);
    const base={revision:0,iikoPaymentTypeId:cashId,enabled:true,delivery:true,pickup:true,app:true,site:true,isDefault:true};
    assert.equal((await app.inject({method:'PUT',url,headers,payload:{...base,iikoPaymentTypeId:cardId}})).statusCode,409);
    const ok=await app.inject({method:'PUT',url,headers,payload:base});assert.equal(ok.statusCode,200,ok.body);assert.equal(ok.json().data.branchId,'point-1');
    assert.equal((await app.inject({method:'PUT',url,headers,payload:base})).statusCode,409);
    const conflict=await app.inject({method:'PUT',url:'/api/admin/unagi/payment-mappings/point-1/unagi-1-card',headers,payload:{...base,iikoPaymentTypeId:cardId}});assert.equal(conflict.statusCode,409);
    const wrong=await app.inject({url:'/api/admin/unagi/payment-mappings/point-2/unagi-1-cash',headers});assert.equal(wrong.statusCode,404);
  }finally{globalThis.fetch=original;await app.close();await db.close();}
});
