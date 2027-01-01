import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { database } from '../src/db.js';
import { seal } from '../src/security.js';
import { ZodError } from 'zod';
import { registerPush } from '../src/push.js';

test('one last marketing tap per live order across jobs and devices, separate receipt-only sales', async (t) => {
  const db = await database({ dataDir: 'memory://' }),
    app = Fastify(),
    key = 'ef'.repeat(32);
  t.after(async () => {
    await app.close();
    await db.close();
  });
  app.setErrorHandler((e, req, reply) => {
    if (e instanceof ZodError) return reply.code(400).send({ error: 'validation' });
    throw e;
  });
  app.decorate('scope', async (req) => req.params.tenant);
  app.decorate('customer', async () => {});
  registerPush(app, db, { key });
  const get = async (url, code = 200) => {
    const res = await app.inject({ url: '/api/admin/' + url });
    assert.equal(res.statusCode, code, res.body);
    return res.json();
  };
  await db.exec("INSERT INTO tenants(id,name,email) VALUES('t','One','one'),('u','Two','two')");
  for (const id of ['a', 'b', 'c'])
    await db.query("INSERT INTO customers VALUES($1,'t',$1,$2)", [id, seal('+79000000001', key)]);
  await db.exec(`
    INSERT INTO push_jobs(id,tenant_id,kind,title,body,audience,due)
      VALUES ('old','t','marketing','Old','Body','all',now()),('new','t','marketing','New','Body','all',now()),
      ('later','t','marketing','Later','Body','all',now()),('service','t','orders','Status','ready','all',now()),
      ('other','u','marketing','Other','Body','all',now());
    INSERT INTO push_delivery(job,recipient,device,session_id,state,received_at,opened_at) VALUES
      ('old','a','1','s','sent','2026-10-10 08:00Z','2026-10-10 08:05Z'),
      ('new','a','1','s','sent','2026-10-10 08:30Z','2026-10-10 09:00Z'),
      ('new','a','2','s','sent','2026-10-10 08:40Z','2026-10-10 09:10Z'),
      ('new','b','3','s','sent','2026-10-10 08:30Z',null),
      ('later','a','1','s','sent','2026-10-10 09:50Z','2026-10-11 21:00Z'),
      ('service','a','1','s','sent','2026-10-10 09:55Z','2026-10-10 09:56Z'),
      ('other','a','1','s','sent','2026-10-10 09:57Z','2026-10-10 09:58Z');`);
  async function add(id, client, status, when, extra = {}, mode = 'live', payment = 'paid') {
    const data = {
      number: 43,
      branchName: 'Центр',
      lines: [{ name: 'Ролл', quantity: 2 }],
      guestDetails: seal({ name: 'Anna', address: 'hidden' }, key),
      ...extra,
    };
    await db.query(
      `INSERT INTO orders(id,tenant_id,brand_id,branch_id,customer_id,idempotency_key,request_hash,status,payment_status,mode,data,total,created_at)
    VALUES($1,'t','b','point',$2,$1,'d',$3,$4,$5,$6,12000,$7)`,
      [id, client, status, payment, mode, data, '2026-10-' + when + 'Z']
    );
  }
  await add('before', 'a', 'closed', '10 07:59');
  await add('previous', 'a', 'closed', '10 08:59');
  await add('partial', 'a', 'closed', '10 10:00', { refunded: 2000, source: 'iiko-import' });
  await add('boundary', 'a', 'completed', '11 09:10');
  await add('late', 'a', 'closed', '11 09:11');
  await add('refund', 'a', 'closed', '10 10:02', {}, 'live', 'refunded');
  await add('cancel', 'a', 'cancelled', '10 10:05');
  await add('progress', 'a', 'preparing', '10 10:10');
  await add('reject', 'a', 'rejected', '10 10:20');
  await add('transfer', 'a', 'cancelled', '10 10:00', { cancellationReason: 'Перенос на другую точку' });
  await add('test', 'a', 'closed', '10 10:00', {}, 'sandbox');
  await add('indirect', 'b', 'closed', '10 10:00');
  await add('unrelated', 'c', 'closed', '10 10:00');
  const report = await get('t/push');
  const campaign = (id) => report.jobs.find((j) => j.id === id);
  assert.equal(campaign('old').purchases.created, 1);
  assert.equal(campaign('later').purchases, undefined);
  assert.equal(campaign('new').clicked, 1);
  assert.deepEqual(campaign('new').purchases, {
    created: 5,
    completed: 3,
    cancelled: 1,
    buyers: 1,
    revenue: 22000,
    average: 7333,
  });
  assert.equal(report.summary.purchases.created, 6);
  // The late purchase misses the click window but follows the later receipt.
  assert.equal(campaign('later').indirect.created, 1);
  assert.equal(report.summary.indirect.created, 2);
  assert.equal(report.summary.purchases.revenue, 34000);
  const detail = await get('t/push/new/orders?hours=1');
  assert.equal(detail.created, 4);
  const order = detail.orders.find((o) => o.id === 'partial');
  assert.equal(order.phone, '+79000000001');
  assert.equal(order.name, 'Anna');
  assert.equal(order.net, 10000);
  assert.equal(order.items[0].quantity, 2);
  assert.equal(Date.parse(order.created) - Date.parse(order.at), 50 * 60000);
  assert.ok(!JSON.stringify(detail).includes('hidden'));
  assert.equal((await get('t/push/new/orders?via=receipt')).orders[0].id, 'indirect');
  assert.equal((await get('t/push/new/orders?hours=48')).created, 6);
  assert.equal((await get('t/push/new/orders?page=2')).orders.length, 0);
  assert.equal(
    (await get('t/push?hours=1')).jobs.find((j) => j.id === 'new').purchases.created,
    detail.created
  );
  await get('u/push/new/orders', 404);
  await get('t/push/service/orders', 404);
  await get('t/push?hours=4', 400);
});
