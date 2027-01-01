import {one, record} from './db.js';
import {seal, unseal} from './security.js';
import {event} from './audit.js';
import {deliverySender} from './providers.js';

// Persist the exact request with its order. Never store provider credentials.
export async function enqueueSubmission(tx, config, row, body) {
  await tx.query('INSERT INTO iiko_submission(order_id,payload) VALUES ($1,$2)',
    [row.id, seal(body, config.key)]);
  await event(tx, row.tenant_id, row.id, 'iiko.sending');
}

export async function sendSubmission(db, config, row) {
  if (!config.liveOrders || row.status !== 'sending' || row.mode !== 'live') return;
  const job = await one(db, `SELECT payload FROM iiko_submission
    WHERE order_id=$1 AND started_at IS NULL AND queued_at > now()-interval '5 minutes'`, [row.id]);
  if (!job) return;
  let send, body;
  try {
    body = unseal(job.payload, config.key);
    if (body.order.id !== row.id || body.organizationId !== row.data.organizationId ||
        body.terminalGroupId !== row.data.terminalGroupId) throw Error('Submission mismatch');
    const link = await record(db, row.tenant_id, 'integration', 'iiko_' + row.brand_id);
    send = await deliverySender(unseal(link.data.secret, config.key));
  } catch {
    // Login failed before the create operation. It is safe to retry this step.
    await db.query(`UPDATE iiko_submission SET retry_at=now()+interval '15 seconds'
      WHERE order_id=$1 AND started_at IS NULL`, [row.id]);
    console.warn('Order submission preparation deferred', row.id);
    return;
  }
  // Only the winner may call create. After this commit even a timeout must
  // produce a read by UUID, never a second create. Drop the encrypted payload.
  const claimed = await one(db, `UPDATE iiko_submission SET started_at=now(),payload=NULL
    WHERE order_id=$1 AND started_at IS NULL AND queued_at > now()-interval '5 minutes'
      AND EXISTS (SELECT 1 FROM orders WHERE id=$1 AND status='sending' AND mode='live')
    RETURNING order_id`, [row.id]);
  if (!claimed) return;
  try {
    await send(body);
  } catch (error) {
    if (error.code !== 'iiko_rejected') {
      console.warn('Check iiko delivery by ID', row.id);
      return;
    }
    return db.transaction(async tx => {
      const rejected = await one(tx, `UPDATE orders SET status='rejected',updated_at=now(),revision=revision+1
        WHERE id=$1 AND status='sending' RETURNING *`, [row.id]);
      if (rejected) await event(tx, row.tenant_id, row.id, 'iiko.rejected');
      return rejected;
    });
  }
}

export async function recoverSubmission(db, config) {
  if (!config.liveOrders) return;
  // Never send an old basket after an extended outage. Keep the order visible
  // for review and discard its additional copy of the delivery address.
  await db.transaction(async tx=>{
    const expired = await one(tx, `DELETE FROM iiko_submission WHERE order_id=(
      SELECT order_id FROM iiko_submission WHERE started_at IS NULL
        AND queued_at<=now()-interval '5 minutes' ORDER BY queued_at LIMIT 1
      ) AND started_at IS NULL RETURNING order_id`);
    if (!expired) return;
    const changed = await one(tx, `UPDATE orders SET status='review',revision=revision+1,updated_at=now(),
      data=data||'{"submissionExpired":true}'::jsonb WHERE id=$1 AND status='sending' RETURNING tenant_id`,
      [expired.order_id]);
    if (changed) await event(tx, changed.tenant_id, expired.order_id, 'iiko.submission_expired');
  });
  const row = await one(db, `SELECT o.* FROM iiko_submission s JOIN orders o ON o.id=s.order_id
    WHERE s.started_at IS NULL AND s.retry_at<=now() AND s.queued_at > now()-interval '5 minutes'
      AND o.mode='live' AND o.status='sending'
    ORDER BY s.retry_at LIMIT 1`);
  if (row) await sendSubmission(db, config, row);
}
