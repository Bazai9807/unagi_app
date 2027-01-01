import { z } from 'zod';
import { one, rows } from './db.js';
import { adminOrderView } from './admin-orders.js';
import { need } from './security.js';

export const attributionHours = z.coerce
  .number()
  .refine((n) => [1, 3, 6, 12, 24, 48, 72].includes(n))
  .default(24);

// Rank across ALL marketing jobs before filtering by campaign, page or segment.
// A receipt without a prior tap is only a possible influence, never click revenue.
const attributed = `WITH touches AS (
  SELECT d.job,d.recipient,e.tapped,e.at
  FROM push_jobs j JOIN push_delivery d ON d.job=j.id
  CROSS JOIN LATERAL (VALUES (true,d.opened_at),(false,d.received_at)) e(tapped,at)
  WHERE j.tenant_id=$1 AND j.kind='marketing' AND d.recipient IS NOT NULL AND e.at IS NOT NULL
), winners AS (
  SELECT DISTINCT ON(o.id) o.id,o.customer_id,o.created_at,o.status,t.job,t.tapped,t.at,
    o.status IN ('closed','completed') AS done,
    CASE WHEN o.payment_status='refunded' THEN 0
      ELSE greatest(0,o.total-coalesce((o.data->>'refunded')::bigint,0)) END AS net
  FROM touches t JOIN orders o ON o.tenant_id=$1 AND o.customer_id=t.recipient
    AND o.mode='live' AND o.created_at>=t.at AND o.created_at<=t.at+$2::int*interval '1 hour'
  WHERE o.status NOT IN ('rejected','transferred')
    AND NOT (o.status='cancelled' AND coalesce(o.data->>'cancellationReason','')='Перенос на другую точку')
  ORDER BY o.id,t.tapped DESC,t.at DESC,t.job DESC
)`;

const totals = `count(*)::int AS created,count(distinct customer_id)::int AS buyers,
  count(*) FILTER(WHERE done)::int AS completed,
  count(*) FILTER(WHERE status='cancelled')::int AS cancelled,
  coalesce(sum(net) FILTER(WHERE done),0)::float8 AS revenue,
  coalesce(round(avg(net) FILTER(WHERE done)),0)::float8 AS average`;

export async function orderStats(db, tenant, hours, jobs, summary) {
  const values = await rows(
    db,
    attributed +
      `
    SELECT job,tapped,${totals} FROM winners GROUP BY GROUPING SETS ((job,tapped),(tapped))`,
    [tenant, hours]
  );
  const byId = new Map(jobs.filter((j) => j.kind === 'marketing').map((j) => [j.id, j]));
  for (const { job, tapped, ...metrics } of values) {
    const row = job === null ? summary : byId.get(job);
    if (row) row[tapped ? 'purchases' : 'indirect'] = metrics;
  }
}

export async function campaignOrders(db, tenant, job, query, key) {
  const { hours, page, via } = z
    .object({
      hours: attributionHours,
      page: z.coerce.number().int().min(1).max(1000000).default(1),
      via: z.enum(['tap', 'receipt']).default('tap'),
    })
    .parse(query);
  need(
    await one(db, "SELECT id FROM push_jobs WHERE tenant_id=$1 AND id=$2 AND kind='marketing'", [
      tenant,
      job,
    ]),
    404,
    'Рассылка не найдена'
  );
  const result = await one(
    db,
    attributed +
      `, selected AS (
    SELECT * FROM winners WHERE job=$3 AND tapped=$4
  ), batch AS (
    SELECT * FROM selected ORDER BY created_at DESC,id DESC LIMIT 20 OFFSET $5
  )
  SELECT ${totals}, (SELECT json_agg(x ORDER BY x.created_at DESC,x.id DESC) FROM (
    SELECT o.id,o.created_at,o.total,o.status,o.payment_status,o.data,b.at,b.net,b.done,
      c.profile_encrypted,c.phone_encrypted
    FROM batch b JOIN orders o ON o.id=b.id AND o.tenant_id=$1
    JOIN customers c ON c.tenant_id=$1 AND c.id=b.customer_id AND c.id=o.customer_id
  ) x) AS orders FROM selected`,
    [tenant, hours, job, via === 'tap', (page - 1) * 20]
  );
  const { orders, ...metrics } = result;
  return {
    hours,
    page,
    via,
    ...metrics,
    orders: (orders || []).map((row) => {
      const { customer, data, status } = adminOrderView(row, key);
      const original = status === 'cancelled' && !row.total && data.source === 'iiko-import';
      return {
        id: row.id,
        number: data.number,
        branch: data.branchName,
        status,
        created: row.created_at,
        at: row.at,
        total: original ? (data.originalTotalMinor ?? null) : row.total,
        net: row.done ? row.net : 0,
        name: customer.name,
        phone: customer.phone,
        items: (data.lines || []).map(({ name, quantity }) => ({ name, quantity })),
      };
    }),
  };
}
