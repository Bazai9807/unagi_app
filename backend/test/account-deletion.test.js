import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { configuration } from '../src/config.js';
import { database } from '../src/db.js';
import { createApp } from '../src/server.js';
import { seed } from '../src/seed.js';

test('public deletion request is stored encrypted and limited to the business owner',async()=>{
  const origin='http://127.0.0.1:4300',password='test-password-never-for-production';
  const config=configuration({ENCRYPTION_KEY:randomBytes(32).toString('hex'),PUBLIC_ORIGIN:origin,DATA_DIR:'memory://'});
  const db=await database(config);let app;
  try{
    await seed(db,{adminPassword:password,ownerPassword:password});app=await createApp(config,db);await app.ready();
    const request=()=>app.inject({method:'POST',url:'/api/public/account-deletion',headers:{origin},payload:{phone:'+7 900 000 00 11',name:'Покупатель',comment:'Удалить профиль',website:''}});
    assert.equal((await app.inject({url:'/shop/account-deletion/'})).statusCode,200);
    assert.equal((await request()).statusCode,202);
    const stored=(await db.query("SELECT data FROM records WHERE kind='accountDeletionRequest'")).rows[0].data;
    assert.equal(JSON.stringify(stored).includes('Покупатель'),false);
    assert.equal(JSON.stringify(stored).includes('79000000011'),false);
    const login=await app.inject({method:'POST',url:'/api/auth/login',headers:{origin},payload:{email:'owner@unagi.local',password}});
    assert.equal(login.statusCode,200,login.body);
    const cookie=login.cookies[0].name+'='+login.cookies[0].value;
    const result=await app.inject({url:'/api/admin/unagi/account-deletion-requests',headers:{cookie}});
    assert.equal(result.statusCode,200,result.body);
    assert.equal(result.json()[0].phone,'+79000000011');
    assert.equal(result.json()[0].name,'Покупатель');
    assert.equal((await app.inject({url:'/api/admin/unagi/account-deletion-requests'})).statusCode,401);
    assert.equal((await app.inject({method:'POST',url:'/api/public/account-deletion',headers:{origin:'https://other.invalid'},payload:{phone:'+79000000011'}})).statusCode,403);
    await request();await request();assert.equal((await request()).statusCode,429);
  }finally{await app?.close();await db.close();}
});
