import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { database, one } from '../src/db.js';
import { registerPush, dispatch, pushPayload } from '../src/push.js';
import { keyedHash } from '../src/security.js';

test('push consent, targeting, live changes, scheduled cancellation and logout', async (t) => {
  const old = process.env.UNAGI_LOYALTY_EVENT_KEY;
  process.env.UNAGI_LOYALTY_EVENT_KEY = 'k'.repeat(40);
  t.after(() => {
    if (old) process.env.UNAGI_LOYALTY_EVENT_KEY = old;
    else delete process.env.UNAGI_LOYALTY_EVENT_KEY;
  });
  const db = await database({ dataDir: 'memory://' }),
    app = Fastify(),
    config = { origin: 'https://demo.test', key: 'ab'.repeat(32) };
  t.after(async () => {
    await app.close();
    await db.close();
  });
  app.decorate('customer', async (req) => {
    req.guestHash = 's';
  });
  app.decorate('scope', async () => 'unagi');
  registerPush(app, db, config);
  await db.exec("INSERT INTO tenants(id,name,email) VALUES('unagi','demo','demo')");
  const phone = '+79000000000';
  await db.query("INSERT INTO customers VALUES('c','unagi',$1,'hidden')", [keyedHash(phone, config.key)]);
  await db.exec("INSERT INTO customer_sessions VALUES('s','unagi','c',now()+interval '1 day')");
  const post = async (url, payload) => {
    const res = await app.inject({ method: 'POST', url, payload });
    assert.equal(res.statusCode, 200, res.body);
    return res.json();
  };
  const path = '/api/admin/unagi/push',
    token = 'x'.repeat(64),
    sent = [];
  const device = (marketing) =>
    post('/api/public/unagi/auth/push', { token, orders: true, loyalty: true, marketing });
  const tick = () =>
    dispatch(db, config, async (value, data) => {
      assert.equal(value, token);
      sent.push(data);
      return 'sent';
    });
  const msg = { title: 'Hello', body: 'Test', audience: 'personal', phone };
  await device(false);
  await post(path, msg);
  await tick();
  assert.equal(sent.length, 0);
  await device(true);
  await post(path, msg);
  await tick();
  await tick();
  assert.equal(sent.length, 1);
  const future = await post(path, { ...msg, due: new Date(Date.now() + 3600000).toISOString() });
  await tick();
  await post(path + '/' + future.id + '/cancel', {});
  await db.exec(
    "UPDATE push_jobs SET due=now(); INSERT INTO orders VALUES('o','unagi','b','br','c','i','r','created','pending','live','{}',10); UPDATE orders SET status='ready'"
  );
  await tick();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].kind, 'orders');
  assert.equal(sent[1].order, 'o');
  const event = {
    method: 'POST',
    url: '/api/public/unagi/loyalty-events',
    payload: { phone, id: 'unique', type: 'credit', value: '100' },
  };
  assert.equal((await app.inject(event)).statusCode, 403);
  event.headers = { authorization: 'Bearer ' + process.env.UNAGI_LOYALTY_EVENT_KEY };
  for (let i = 0; i < 2; i++) assert.equal((await app.inject(event)).statusCode, 200);
  await tick();
  await tick();
  assert.equal(sent.length, 3);
  assert.equal(sent[2].kind, 'loyalty');
  const history = await app.inject({ url: path });
  assert.equal(history.statusCode, 200, history.body);
  assert.equal(history.json().jobs.length, 3);
  const image =
    'data:image/png;base64,' +
    (
      await sharp({ create: { width: 24, height: 18, channels: 3, background: 'orange' } })
        .png()
        .toBuffer()
    ).toString('base64');
  const segmentId = randomUUID(),
    definition = {
      match: 'all',
      rules: [
        { field: 'registered', value: true },
        { field: 'orders', op: 'gte', value: 1 },
      ],
    };
  await db.query("INSERT INTO guest_segments(tenant_id,id,name,definition) VALUES('unagi',$1,'VIP',$2)", [
    segmentId,
    definition,
  ]);
  const custom = { title: 'Roll', body: 'Hello', audience: 'segment', segmentId, revision: 1 };
  assert.deepEqual(await post(path + '/preview', custom), { guests: 0, devices: 0, matched: 0 });
  await db.exec("UPDATE orders SET status='closed'");
  await tick();
  assert.deepEqual(await post(path + '/preview', custom), { guests: 1, devices: 1, matched: 1 });
  assert.equal(
    (await app.inject({ method: 'POST', url: path, payload: { ...custom, revision: 2 } })).statusCode,
    409
  );
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: path,
        payload: { ...custom, image: 'data:image/png;base64,AAAA' },
      })
    ).statusCode,
    400
  );
  const saved = await post(path, { ...custom, image });
  await db.exec('DELETE FROM guest_segments');
  await post('/api/public/unagi/auth/push', {
    token: 'y'.repeat(64),
    orders: true,
    loyalty: true,
    marketing: true,
  });
  await post('/api/public/unagi/auth/push', {
    token: 'z'.repeat(64),
    orders: true,
    loyalty: true,
    marketing: false,
  });
  const sentTo = [];
  await dispatch(db, config, async (value, data) => {
    assert.notEqual(value, 'z'.repeat(64));
    sentTo.push(data);
    return 'sent';
  });
  assert.equal(sentTo.length, 2);
  const stats = async () =>
    (await app.inject({ url: path + '?kind=all' })).json().jobs.find((j) => j.id === saved.id);
  const pic = await app.inject({ url: new URL(sentTo[0].image).pathname });
  assert.equal(pic.headers['content-type'], 'image/jpeg');
  assert.equal((await sharp(pic.rawPayload).metadata()).width, 24);
  const apns = pushPayload('token', sentTo[0]).message.apns.payload.aps;
  assert.equal(apns.alert.title, 'Roll');
  assert.equal(apns['mutable-content'], 1);
  assert.equal((await stats()).received, 0);
  const report = (i, event, tenant = 'unagi') =>
    post('/api/public/' + tenant + '/push-event', { receipt: sentTo[i].receipt, event });
  await report(0, 'opened', 'other');
  assert.equal((await stats()).opened, 0);
  await report(0, 'opened');
  await report(0, 'opened');
  await report(1, 'received');
  const info = await stats();
  assert.deepEqual(
    [info.sent, info.received, info.opened, info.guests, info.reached, info.clicked, info.segment],
    [2, 2, 1, 1, 1, 1, 'VIP']
  );
  // Three eligible devices in total. Only the second guest has no orders.
  await db.query("INSERT INTO customers VALUES('c2','unagi',$1,'hidden')", [
    keyedHash('+79100000000', config.key),
  ]);
  await db.exec("INSERT INTO customer_sessions VALUES('s2','unagi','c2',now()+interval '1 day')");
  await db.query(
    "UPDATE push_devices SET session_id='s2',marketing=true WHERE token_id=(SELECT token_id FROM push_devices WHERE marketing=false)"
  );
  const inline = {
    audience: 'segment',
    segmentName: 'Новые',
    definition: {
      match: 'all',
      rules: [
        { field: 'orders', op: 'eq', value: 0 },
        { field: 'registered', value: true },
      ],
    },
  };
  assert.deepEqual(await post(path + '/preview', inline), { guests: 1, devices: 1, matched: 1 });
  assert.deepEqual(
    await post(path + '/preview', { ...inline, definition: { ...inline.definition, match: 'any' } }),
    { guests: 2, devices: 3, matched: 2 }
  );
  for (const payload of [
    { ...inline, audience: 'all' },
    { ...inline, segmentId, revision: 1 },
    { ...inline, definition: { match: 'all', rules: [] } },
  ]) {
    assert.ok(
      (await app.inject({ method: 'POST', url: path, payload: { title: 'Only', body: 'Test', ...payload } }))
        .statusCode >= 400
    );
  }
  const picked = await post(path, { ...inline, title: 'Only', body: 'No orders' });
  const selected = [];
  await dispatch(db, config, async (value) => {
    selected.push(value);
    return 'sent';
  });
  assert.deepEqual(selected, ['z'.repeat(64)]);
  assert.equal(
    (await one(db, "SELECT segment->>'name' AS name FROM push_jobs WHERE id=$1", [picked.id])).name,
    'Новые'
  );
  await db.exec('DELETE FROM customer_sessions');
  assert.equal((await stats()).opened, 1);
  assert.equal((await one(db, 'SELECT count(*) n FROM push_devices')).n, 0);
});
