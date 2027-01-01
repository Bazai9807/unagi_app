import { z } from 'zod';
import { rows, one } from '../db.js';
import { resourceId } from '../schemas.js';
import { need } from '../security.js';
import { audit } from '../audit.js';

export function registerPlatform(app, db) {
  app.get('/api/platform/tenants', { preHandler: app.platform }, async () =>
    rows(db, 'SELECT * FROM tenants ORDER BY created_at')
  );
  app.post('/api/platform/tenants', { preHandler: app.platform }, async (req) => {
    const b = z
      .object({ id: resourceId, name: z.string().trim().min(1).max(120), email: z.string().email().max(200) })
      .strict()
      .parse(req.body);
    return db.transaction(async (tx) => {
      const tenant = await one(tx, 'INSERT INTO tenants(id,name,email) VALUES($1,$2,$3) RETURNING *', [
        b.id,
        b.name,
        b.email,
      ]);
      await audit(tx, b.id, req.user.id, 'tenant.created', b.id);
      return tenant;
    });
  });
  app.patch('/api/platform/tenants/:tenant', { preHandler: app.platform }, async (req) => {
    const b = z
      .object({
        acceptingOrders: z.boolean(),
        disabledFeatures: z.array(z.enum(['promotions', 'theme'])).max(2),
        reason: z.string().trim().min(3).max(500),
      })
      .strict()
      .parse(req.body);
    return db.transaction(async (tx) => {
      const tenant = await one(
        tx,
        'UPDATE tenants SET accepting_orders=$2, disabled_features=$3::jsonb,restriction_reason=$4 WHERE id=$1 RETURNING *',
        [req.params.tenant, b.acceptingOrders, JSON.stringify(b.disabledFeatures), b.reason]
      );
      need(tenant, 404, 'Бизнес не найден');
      await audit(tx, req.params.tenant, req.user.id, 'tenant.restrictions', req.params.tenant, {
        acceptingOrders: b.acceptingOrders,
        disabledFeatures: b.disabledFeatures,
        reason: b.reason,
      });
      return tenant;
    });
  });
}
