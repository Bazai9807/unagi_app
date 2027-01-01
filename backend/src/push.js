import { attributionHours, orderStats, campaignOrders } from './push-orders.js';
import sharp from 'sharp';
import { segmentAudience, definition as segmentDefinition } from './guest-segments.js';
import { GoogleAuth } from 'google-auth-library';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { one, rows } from './db.js';
import { need, hash, seal, unseal, keyedHash, phone } from './security.js';

const project = process.env.FCM_PROJECT_ID;
const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/firebase.messaging'] });
const consent = z
  .object({
    token: z.string().min(32).max(4096),
    orders: z.boolean(),
    marketing: z.boolean(),
    loyalty: z.boolean(),
  })
  .strict();
const campaign = z
  .object({
    title: z.string().trim().min(1).max(80),
    body: z.string().trim().min(1).max(250),
    audience: z.enum(['all', 'new', 'regular', 'inactive', 'personal', 'segment']),
    definition: segmentDefinition.optional(),
    segmentName: z.string().trim().min(1).max(80).optional(),
    segmentId: z.string().uuid().optional(),
    revision: z.number().int().positive().optional(),
    image: z
      .string()
      .max(900000)
      .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/)
      .optional(),
    phone: z.string().max(30).optional(),
    due: z.string().datetime().optional(),
  })
  .strict();
const preview = campaign.partial({ title: true, body: true });
const labels = {
  preparing: 'Заказ готовится',
  review: 'Сумма уточняется',
  unconfirmed: 'Ожидает подтверждения',
  created: 'Заказ создан',
  accepted: 'Заказ принят',
  cooking: 'Готовим',
  ready: 'Заказ готов',
  delivering: 'Заказ в пути',
  delivered: 'Заказ доставлен',
  closed: 'Заказ завершён',
  cancelled: 'Заказ отменён',
  rejected: 'Заказ отклонён',
};
async function customer(db, tenant, value, key) {
  const row = await one(db, 'SELECT id FROM customers WHERE tenant_id=$1 AND phone_hash=$2', [
    tenant,
    keyedHash(phone(value), key),
  ]);
  need(row, 404, 'Покупатель не найден');
  return row.id;
}
async function resolveCampaign(db, req, t, config, schema = campaign) {
  const p = schema.parse(req.body);
  const inline = !!p.definition;
  if (p.audience !== 'segment') {
    need(!inline && !p.segmentId && !p.revision && !p.segmentName, 400, 'Уточните аудиторию рассылки');
  } else if (inline) {
    need(!p.segmentId && !p.revision, 400, 'Выберите один источник условий');
  } else {
    need(!p.segmentName, 400, 'Укажите условия сегмента');
  }
  need(!p.phone || p.audience === 'personal', 400, 'Проверьте получателя');
  if (p.audience === 'personal') need(p.phone, 400, 'Укажите номер телефона');
  const target = p.audience === 'personal' ? await customer(db, t, p.phone, config.key) : null;
  let segment = null;
  if (inline) {
    segment = { name: p.segmentName || 'По условиям', definition: p.definition };
  } else if (p.audience === 'segment') {
    need(p.segmentId && p.revision, 400, 'Выберите сегмент');
    segment = await one(
      db,
      'SELECT id,name,revision,definition FROM guest_segments WHERE tenant_id=$1 AND id=$2 AND revision=$3',
      [t, p.segmentId, p.revision]
    );
    need(segment, 409, 'Сегмент изменён или удалён. Обновите список.');
  }
  return { ...p, target, segment, kind: 'marketing', tenant_id: t };
}
function recipients(j, key) {
  const custom = j.audience === 'segment';
  if (custom && !j.segment?.definition) throw Error('Missing segment definition');
  const { sql, args } = custom
    ? segmentAudience(j.tenant_id, j.segment.definition, key)
    : { sql: '', args: [] };
  const bind = (v) => {
    args.push(v);
    return '$' + args.length + '::text';
  };
  const query = `FROM (SELECT ${bind(j.tenant_id)} AS tenant_id,${bind(j.audience)} AS audience,${bind(j.target)} AS target,${bind(j.kind)} AS kind) j
 CROSS JOIN push_devices v JOIN customer_sessions s ON s.token_hash=v.session_id
 WHERE ${allowed} AND ${custom ? 's.customer_id IN (SELECT id FROM members)' : audienceFilter}`;
  return { sql, query, args };
}
async function picture(value) {
  if (!value) return null;
  try {
    const img = sharp(Buffer.from(value.split(',')[1], 'base64'), {
      limitInputPixels: 18000000,
      failOn: 'error',
    });
    const meta = await img.metadata();
    need(['jpeg', 'webp', 'png'].includes(meta.format) && !(meta.pages > 1), 400, 'Формат');
    return await img
      .rotate()
      .resize(1080, 720, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: 'white' })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    need(false, 400, 'Загрузите изображение JPG, PNG или WebP до 18 мегапикселей');
  }
}

const measures = `count(d.device)::int AS total,
 count(distinct d.recipient)::int AS guests,
 count(*) filter(where d.state='sent')::int AS sent,
 count(*) filter(where d.state='failed')::int AS failed,
 count(*) filter(where d.state='pending')::int AS pending,
 count(*) filter(where d.state='skipped')::int AS skipped,
 count(d.received_at)::int AS received, count(d.opened_at)::int AS opened,
 count(distinct d.recipient) filter(where d.received_at is not null)::int AS reached,
 count(distinct d.recipient) filter(where d.opened_at is not null)::int AS clicked`;
async function history(db, t, q) {
  const { kind, page, hours } = z
    .object({
      hours: attributionHours,
      kind: z.enum(['all', 'marketing', 'orders', 'loyalty']).default('marketing'),
      page: z.coerce.number().int().min(1).max(1000000).default(1),
    })
    .parse(q);
  const args = [t, kind];
  const filter = "j.tenant_id=$1 AND ($2='all' OR j.kind=$2)";
  const [jobs, summary, segments] = await Promise.all([
    rows(
      db,
      `WITH batch AS (SELECT id,kind,title,due,audience,cancelled,expanded,created_at,CASE WHEN kind='orders' THEN body END AS order_status,
 segment->>'name' AS segment,picture IS NOT NULL AS illustrated FROM push_jobs j WHERE ${filter}
 ORDER BY created_at DESC,id DESC LIMIT 20 OFFSET $3)
 SELECT j.*,${measures} FROM batch j LEFT JOIN push_delivery d ON d.job=j.id
 GROUP BY j.id,j.kind,j.title,j.due,j.audience,j.cancelled,j.expanded,j.created_at,j.segment,j.illustrated,j.order_status
 ORDER BY j.created_at DESC,j.id DESC`,
      [...args, (page - 1) * 20]
    ),
    one(
      db,
      `SELECT count(distinct j.id)::int AS jobs,${measures} FROM push_jobs j LEFT JOIN push_delivery d ON d.job=j.id WHERE ${filter}`,
      args
    ),
    rows(db, 'SELECT id,name,revision,definition FROM guest_segments WHERE tenant_id=$1 ORDER BY name', [t]),
  ]);
  for (const job of jobs) if (job.kind === 'orders') job.title = labels[job.order_status] || job.title;
  if (kind === 'marketing' || kind === 'all') await orderStats(db, t, hours, jobs, summary);
  return { enabled: !!project, jobs, summary, segments, page, kind, hours };
}
export function registerPush(app, db, config) {
  const path = '/api/admin/:tenant/push';
  const scope = (req) => app.scope(req, ['owner', 'manager']);
  app.post('/api/public/:tenant/auth/push', { preHandler: app.customer }, async (req) => {
    const p = consent.parse(req.body);
    await db.query(
      `INSERT INTO push_devices(token_id,secret,session_id,orders,marketing,loyalty)
   VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(token_id) DO UPDATE SET session_id=excluded.session_id,
   orders=excluded.orders,marketing=excluded.marketing,loyalty=excluded.loyalty,updated_at=now()`,
      [hash(p.token), seal(p.token, config.key), req.guestHash, p.orders, p.marketing, p.loyalty]
    );
    return { enabled: !!project, session: req.guestHash };
  });
  app.get(path, async (req) => history(db, await scope(req), req.query));
  app.get(path + '/:id/orders', async (req) =>
    campaignOrders(db, await scope(req), req.params.id, req.query, config.key)
  );
  app.post(path + '/preview', async (req) => {
    const j = await resolveCampaign(db, req, await scope(req), config, preview);
    const { sql, query, args } = recipients(j, config.key);
    return one(
      db,
      sql +
        ' SELECT count(*)::int AS devices,count(DISTINCT s.customer_id)::int AS guests ' +
        (j.segment ? ',(SELECT count(*)::int FROM filtered) AS matched ' : '') +
        query,
      args
    );
  });
  app.post(path, { bodyLimit: 950000 }, async (req) => {
    const t = await scope(req),
      p = await resolveCampaign(db, req, t, config);
    need(!p.due || Date.parse(p.due) > Date.now() - 60000, 400, 'Укажите будущее время');
    const id = randomUUID(),
      image = await picture(p.image);
    await db.query(
      `INSERT INTO push_jobs(id,tenant_id,kind,title,body,audience,target,due,segment,picture)
   VALUES($1,$2,'marketing',$3,$4,$5,$6,$7,$8,$9)`,
      [id, t, p.title, p.body, p.audience, p.target, p.due || new Date(), p.segment, image]
    );
    return { id };
  });
  app.get('/api/public/:tenant/push-image/:id', async (req, reply) => {
    const id = z
      .string()
      .uuid()
      .parse(req.params.id.replace(/\.jpg$/, ''));
    const item = await one(
      db,
      'SELECT picture FROM push_jobs WHERE tenant_id=$1 AND id=$2 AND picture IS NOT NULL',
      [req.params.tenant, id]
    );
    need(item, 404, 'Изображение не найдено');
    return reply
      .type('image/jpeg')
      .header('cache-control', 'public, max-age=86400')
      .send(Buffer.from(item.picture));
  });
  // The only capability in a push is an unguessable per-delivery receipt, never a login token.
  app.post(
    '/api/public/:tenant/push-event',
    { bodyLimit: 512, config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
    async (req) => {
      const { receipt, event } = z
        .object({ receipt: z.string().uuid(), event: z.enum(['received', 'opened']) })
        .strict()
        .parse(req.body);
      await db.query(
        `UPDATE push_delivery d SET received_at=coalesce(received_at,now()),
    opened_at=CASE WHEN $3 THEN coalesce(opened_at,now()) ELSE opened_at END
    FROM push_jobs j WHERE j.id=d.job AND j.tenant_id=$1 AND d.receipt=$2 AND d.tries>0
    AND (d.received_at IS NULL OR ($3 AND d.opened_at IS NULL))`,
        [req.params.tenant, receipt, event === 'opened']
      );
      return { ok: true };
    }
  );
  app.post(path + '/:id/cancel', async (req) => {
    const t = await scope(req);
    await db.query("UPDATE push_jobs SET cancelled=true WHERE tenant_id=$1 AND id=$2 AND kind='marketing'", [
      t,
      req.params.id,
    ]);
    return { ok: true };
  });
  // Trusted adapter forwards confirmed loyalty events, never client-supplied balances.
  app.post('/api/public/:tenant/loyalty-events', async (req) => {
    const key = process.env.UNAGI_LOYALTY_EVENT_KEY;
    need(
      key?.length >= 32 &&
        req.params.tenant === 'unagi' &&
        hash(req.headers.authorization) === hash('Bearer ' + key),
      403,
      'Нет доступа'
    );
    const p = z
      .object({
        id: z.string().min(1).max(128),
        phone: z.string().max(30),
        type: z.enum(['credit', 'debit', 'expiry', 'expired', 'tier']),
        value: z.string().trim().min(1).max(80),
      })
      .strict()
      .parse(req.body);
    const title = {
      credit: 'Начислены бонусы',
      debit: 'Списаны бонусы',
      expiry: 'Скоро сгорят бонусы',
      expired: 'Бонусы сгорели',
      tier: 'Новый уровень лояльности',
    }[p.type];
    const target = await customer(db, 'unagi', p.phone, config.key);
    await db.query(
      `INSERT INTO push_jobs(id,tenant_id,kind,title,body,audience,target,due) VALUES($1,'unagi','loyalty',$2,$3,'personal',$4,now()) ON CONFLICT DO NOTHING`,
      ['loyalty:' + hash(p.id), title, p.value, target]
    );
    return { ok: true };
  });
}
const audienceFilter = `(j.audience IN ('personal','all') OR
    (SELECT CASE j.audience WHEN 'new' THEN count(*)=0 WHEN 'regular' THEN count(*)>=3
     WHEN 'inactive' THEN max(created_at)<now()-interval '30 days' END FROM orders
     WHERE tenant_id=j.tenant_id AND customer_id=s.customer_id AND mode='live' AND status IN ('closed','delivered')))`;
const allowed = `s.expires_at>now() AND s.tenant_id=j.tenant_id AND (j.target IS NULL OR j.target=s.customer_id)
 AND CASE j.kind WHEN 'orders' THEN v.orders WHEN 'marketing' THEN v.marketing WHEN 'loyalty' THEN v.loyalty ELSE false END`;
export function pushPayload(token, data) {
  return {
    message: {
      token,
      data,
      android: { priority: 'HIGH', ttl: '3600s' },
      apns: {
        headers: {
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'apns-expiration': String(Math.floor(Date.now() / 1000) + 3600),
        },
        payload: {
          aps: { alert: { title: data.title, body: data.body }, sound: 'default', 'mutable-content': 1 },
        },
      },
    },
  };
}
async function fcm(token, data) {
  const client = await auth.getClient();
  try {
    await client.request({
      url: 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(project) + '/messages:send',
      method: 'POST',
      timeout: 10000,
      retry: false,
      data: pushPayload(token, data),
    });
    return 'sent';
  } catch (e) {
    if (e.response?.data?.error?.details?.some((x) => x.errorCode === 'UNREGISTERED')) return 'invalid';
    throw e;
  }
}
export async function dispatch(db, config, send = fcm) {
  if (!project && send === fcm) return;
  await db.transaction(async (tx) => {
    const j = await one(
      tx,
      `SELECT id,tenant_id,kind,audience,target,segment FROM push_jobs WHERE NOT expanded AND NOT cancelled AND due<=now() ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED`
    );
    if (!j) return;
    const { sql, query, args } = recipients(j, config.key);
    await tx.query(
      sql +
        ` INSERT INTO push_delivery(job,device,session_id,recipient,receipt)
   SELECT $${args.length + 1},v.token_id,v.session_id,s.customer_id,gen_random_uuid() ${query}`,
      [...args, j.id]
    );
    await tx.query('UPDATE push_jobs SET expanded=true WHERE id=$1', [j.id]);
  });
  const batch = await rows(
    db,
    `WITH picked AS (SELECT job,device FROM push_delivery WHERE state='pending' AND retry<=now()
 ORDER BY retry LIMIT 20 FOR UPDATE SKIP LOCKED)
 UPDATE push_delivery d SET retry=now()+interval '2 minutes',tries=tries+1 FROM picked p
 WHERE p.job=d.job AND p.device=d.device RETURNING d.*`
  );
  await Promise.all(
    batch.map(async (d) => {
      const args = [d.job, d.device];
      const r = await one(
        db,
        `SELECT j.id,j.kind,j.title,j.body,j.tenant_id,j.picture IS NOT NULL AS illustrated,v.secret FROM push_jobs j CROSS JOIN push_devices v JOIN customer_sessions s ON s.token_hash=v.session_id
   WHERE j.id=$1 AND v.token_id=$2 AND s.token_hash=$3 AND NOT j.cancelled AND j.due>now()-interval '24 hours' AND ${allowed}`,
        [...args, d.session_id]
      );
      let state = 'skipped';
      if (r)
        try {
          state = await send(unseal(r.secret, config.key), {
            id: r.id,
            receipt: d.receipt,
            ...(r.illustrated
              ? {
                  image:
                    config.origin +
                    '/api/public/' +
                    encodeURIComponent(r.tenant_id) +
                    '/push-image/' +
                    r.id +
                    '.jpg',
                }
              : {}),
            kind: r.kind,
            title: r.title,
            session: d.session_id,
            ...(r.kind === 'orders' ? { order: r.id.slice(6, -37), status: r.body } : {}),
            body: r.kind === 'orders' ? labels[r.body] || 'Изменился статус заказа' : r.body,
          });
          if (state === 'invalid') {
            await db.query('DELETE FROM push_devices WHERE token_id=$1 AND session_id=$2', [
              d.device,
              d.session_id,
            ]);
            state = 'failed';
          }
        } catch {
          state = d.tries >= 5 ? 'failed' : 'pending';
        }
      await db.query(
        "UPDATE push_delivery SET state=$3,retry=now()+interval '30 seconds'*tries WHERE job=$1 AND device=$2",
        [...args, state]
      );
    })
  );
}
