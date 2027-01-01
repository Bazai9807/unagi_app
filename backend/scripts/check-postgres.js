// Only an empty or explicitly disposable test database is accepted. No .env
// loading, no provider configuration, no production connectivity is required.
import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import pg from 'pg';
import {migrate} from '../src/migrations.js';
import {enqueueSubmission,recoverSubmission} from '../src/order-submission.js';
import {seal} from '../src/security.js';
import {createApp} from '../src/server.js';
import {configuration} from '../src/config.js';

const name=process.env.PGDATABASE;
assert.match(name||'', /^unagi_check_[a-z0-9_]+$/, 'Use a disposable unagi_check_* database');
assert.ok(!process.env.DATABASE_URL && !process.env.ENCRYPTION_KEY, 'Do not load a live environment');
const pool=new pg.Pool({database:name,max:5});
const db={
  query:(sql,args)=>pool.query(sql,args),
  async transaction(fn){
    const tx=await pool.connect();
    try {
      await tx.query('BEGIN');
      const result=await fn(tx);
      await tx.query('COMMIT');
      return result;
    }catch(error){await tx.query('ROLLBACK');throw error;}
    finally{tx.release();}
  },
};
const config=configuration({ENCRYPTION_KEY:'ab'.repeat(32)});
const original=global.fetch;
let created=0,app;
try{
  const {rows:[info]}=await db.query("SELECT current_database() AS name,to_regclass('public.orders') AS existing");
  assert.equal(info.name,name);
  assert.equal(info.existing,null,'Expected an empty database');
  await migrate(db);
  await migrate(db);
  const files=(await readdir(new URL('../sql/',import.meta.url))).filter(f=>f.endsWith('.sql')).sort();
  assert.deepEqual((await db.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map(r=>r.name),files);
  global.fetch=async url=>{
    if(url.endsWith('/access_token'))return Response.json({token:'test'});
    assert.ok(url.endsWith('/deliveries/create'));
    created++;
    return Response.json({});
  };
  await db.query("INSERT INTO tenants(id,name,email) VALUES('probe','Test','test@example.invalid')");
  await db.query("INSERT INTO customers(id, tenant_id,phone_hash,phone_encrypted) VALUES ('guest','probe','key','none')");
  await db.query("INSERT INTO records(tenant_id,kind,id,data) VALUES ('probe','integration','iiko_brand',$1)",[
    JSON.stringify({secret:seal({apiLogin:'test'},config.key)})]);
  await db.transaction(async tx=>{
    const {rows:[order]}=await tx.query(`INSERT INTO orders(id,tenant_id,brand_id,branch_id,customer_id,idempotency_key,request_hash,status,payment_status,mode,data,total)
      VALUES('test','probe','brand','branch','guest','probe','hash','sending','paid','live',
      '{"organizationId":"org","terminalGroupId":"tg","lines":[]}',100) RETURNING *`);
    await enqueueSubmission(tx,config,order,{organizationId:'org',terminalGroupId:'tg',order:{id:'test'}});
  });
  await Promise.all(Array.from({length:8},()=>recoverSubmission(db,{...config,liveOrders:true})));
  assert.equal(created,1);
  await db.query("UPDATE orders SET status='ready' WHERE id='test'");
  await db.query("UPDATE orders SET status='ready' WHERE id='test'");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM push_jobs WHERE kind='orders' AND target='guest' AND body='ready'")).rows[0].n,1);
  app=await createApp(config,db);
  for(const [url,status] of [['/health',200],['/business',200],['/assets/ui/orders.js',200],['/shop/',200],['/shop/checkout.js',200],['/api/admin/probe/push',401]]){
    assert.equal((await app.inject({url})).statusCode,status,url);
  }
  console.log('PostgreSQL OK. Migrations:',files.length,'Concurrent workers: 8. Submissions:',created);
}finally{
  global.fetch=original;
  await app?.close();
  await pool.end();
}
