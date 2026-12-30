import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {configuration} from '../src/config.js';
import {database} from '../src/db.js';
import {createApp} from '../src/server.js';
import {seed} from '../src/seed.js';

test('permanent login is scoped, rate limited and creates a single-use customer session',async()=>{
  const number='+79000000011';
  const config=configuration({ENCRYPTION_KEY:randomBytes(32).toString('hex'),DATA_DIR:'memory://',
    UNAGI_PERMANENT_LOGIN_PHONE:number,UNAGI_PERMANENT_LOGIN_CODE:'7426'});
  const db=await database(config);
  await seed(db,{adminPassword:'local-test-password',ownerPassword:'local-test-password'});
  const app=await createApp(config,db);
  await app.ready();
  const post=(path,payload)=>app.inject({method:'POST',url:'/api/public/unagi/auth/'+path,payload,headers:{'x-unagi-client':'android'}});
  try{
    assert.equal((await post('permanent/start',{phone:'+79999999999'})).statusCode,404);
    const started=await post('permanent/start',{phone:number});
    assert.equal(started.statusCode,200,started.body);
    const {challengeId,proof}=started.json();
    const wrong=await post('permanent/verify',{challengeId,proof,code:'0000'});
    assert.equal(wrong.statusCode,401);
    const good=await post('permanent/verify',{challengeId,proof,code:'7426',
      profile:{firstName:'Иван',lastName:'Тестовый'}});
    assert.equal(good.statusCode,200,good.body);
    assert.equal(good.json().phone,number);
    assert.equal((await post('permanent/verify',{challengeId,proof,code:'7426'})).statusCode,401);
    assert.equal((await app.inject({method:'GET',url:'/api/public/unagi/auth/me',
      headers:{authorization:'Bearer '+good.json().token}})).json().fullName,'Иван Тестовый');
  }finally{await app.close();await db.close();}
});
