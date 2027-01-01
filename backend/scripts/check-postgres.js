// Only an empty or explicitly disposable test database is accepted. No .env
// loading, no provider configuration, no production connectivity is required.
import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import pg from 'pg';
import {migrate} from '../src/migrations.js';
import {enqueueSubmission,recoverSubmission} from '../src/order-submission.js';
import {operationalCounts} from '../src/monitoring.js';
import {adminOrders} from '../src/admin-orders.js';
import {aggregateReports} from '../src/reports.js';
import {keyedHash,seal} from '../src/security.js';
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
  await db.query("INSERT INTO customers(id, tenant_id,phone_hash,phone_encrypted) VALUES ('guest','probe','key',$1)",[seal('+70000000000',config.key)]);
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
  assert.deepEqual(await operationalCounts(db),{
    submission_review:0,bank_waiting:0,refund_review:0,delayed_push:0,import_review:0,
  });
  await checkConcurrentReads();
  await db.query("UPDATE orders SET status='review' WHERE id='test'");
  assert.equal((await operationalCounts(db)).submission_review,1);
  console.log('PostgreSQL OK. Migrations:',files.length,'Concurrent workers: 8. Submissions:',created);
}finally{
  global.fetch=original;
  await app?.close();
  await pool.end();
}

// Run only after the disposable database and isolated provider checks above.
// Fixed data and a separate branch keep assertions independent of the clock.
async function checkConcurrentReads(){
  const phone='+70000000000';
  const data={
    number:'123',brandName:'Test',branchName:'Test',methodName:'Test',fulfillment:'pickup',
    lines:[{productId:'test-roll',name:'Roll',quantity:2,sum:51000}],
    phoneHash:keyedHash(phone,config.key),
  };
  await db.query(`INSERT INTO orders(id,tenant_id,brand_id,branch_id,customer_id,idempotency_key,
    request_hash,status,payment_status,mode,data,total,created_at)
    SELECT 'load-'||i,'probe','load','load','guest','load-'||i,'test',
      CASE WHEN i%10=0 THEN 'cancelled' ELSE 'closed' END,'unpaid','live',
      $1::jsonb,51000,'2026-01-01T04:00:00Z'::timestamptz + i*interval '1 minute'
    FROM generate_series(1,1500) AS g(i)`,[JSON.stringify(data)]);
  const samples=[];
  const jobs=[
    async i=>{
      const res=await adminOrders(db,'probe',{branch:'load',statuses:'closed',page:i+1},config.key);
      assert.equal(res.total,1350);
      assert.equal(res.orders.length,20);
      assert.equal(res.orders[0].customer.phone,phone);
    },
    async ()=>{
      const res=await adminOrders(db,'probe',{branch:'load',statuses:'cancelled',phone},config.key);
      assert.equal(res.total,150);
      assert.equal(res.totalMinor,150*51000);
    },
    async ()=>{
      const report=await aggregateReports(db,['probe','live','2026-01-01','2026-01-02','load']);
      assert.equal(report.summary.orders,1500);
      assert.equal(report.summary.completed,1350);
      assert.equal(report.products[0].quantity,2700);
    },
    async ()=>{
      const other=await adminOrders(db,'unrelated',{branch:'load',phone},config.key);
      assert.equal(other.total,0);
      assert.deepEqual(other.orders,[]);
    },
    async ()=>{
      const response=await app.inject('/health');
      assert.equal(response.statusCode,200);
      assert.equal(response.json().status,'ok');
    },
  ];
  await Promise.all(jobs.map(async run=>{
    for(let i=0;i<10;i++){
      const start=performance.now();
      await run(i);
      samples.push(performance.now()-start);
    }
  }));
  samples.sort((a,b)=>a-b);
  const ms=p=>Math.round(samples[Math.ceil(samples.length*p)-1]);
  console.log('PostgreSQL: 1500 test orders, 5 clients,',samples.length,'operations, p50',ms(.5),'ms, p95',ms(.95),'ms');
}
