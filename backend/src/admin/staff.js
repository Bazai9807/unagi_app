import { z } from 'zod';
import { rows, one } from '../db.js';
import { id, need, passwordHash } from '../security.js';
import { audit } from '../audit.js';

export function registerStaff(app, db) {
  app.get('/api/admin/:tenant/audit', async (req) => {
    const tenant = await app.scope(req, ['owner', 'manager']);
    if (req.user.role === 'platform')
      return rows(db, 'SELECT * FROM audit WHERE tenant_id=$1 ORDER BY id DESC LIMIT 200', [tenant]);
    return rows(
      db,
      `SELECT a.id,a.actor,a.action,a.target,a.created_at,u.name AS actor_name,a.details->'changes' AS changes
      FROM audit a JOIN users u ON u.id=a.actor
      WHERE a.tenant_id=$1 AND u.tenant_id=$1 AND (
        a.action ~ '^(accountDeletion|courier|order|theme|brand|branch|paymentMethod|promo|user|auth)[.]'
        OR a.action IN ('icons.changed','icons.artwork','menu.snapshot','menu.parents.updated','menu.published',
          'menu.cover.renamed','menu.cover.uploaded','menu.cover.removed','menu.video.uploaded','menu.video.removed','customer-auth.update')
        OR ($2::boolean AND a.action IN ('integration.credentials','integration.iiko.read-check'))
      ) ORDER BY a.id DESC LIMIT 200`,
      [tenant, req.user.role === 'owner']
    );
  });
  app.get('/api/platform/audit', { preHandler: app.platform }, async () =>
    rows(
      db,
      'SELECT a.*,u.name AS actor_name FROM audit a LEFT JOIN users u ON u.id=a.actor ORDER BY a.id DESC LIMIT 200'
    )
  );
  app.get('/api/admin/:tenant/users', async (req) => {
    const tenant = await app.scope(req, ['owner']);
    return rows(
      db,
      'SELECT id,name,email,role,active,created_at FROM users WHERE tenant_id=$1 ORDER BY created_at',
      [tenant]
    );
  });
  app.post('/api/admin/:tenant/users', async (req) => {
    const tenant = await app.scope(req, ['owner']);
    const b = z
      .object({
        name: z.string().min(1).max(100),
        email: z.string().email().max(200),
        role: z.enum(['owner', 'manager', 'operator', 'analyst']),
        password: z.string().min(14).max(200),
      })
      .strict()
      .parse(req.body);
    need(b.role !== 'owner' || req.user.role === 'platform', 403, 'Владельца назначает разработчик');
    const password = await passwordHash(b.password),
      userId = id();
    return db.transaction(async (tx) => {
      await tx.query('INSERT INTO users(id,name,email,role,password,tenant_id) VALUES($1,$2,$3,$4,$5,$6)', [
        userId,
        b.name,
        b.email.toLowerCase(),
        b.role,
        password,
        tenant,
      ]);
      await audit(tx, tenant, req.user.id, 'user.created', userId, { role: b.role });
      return { id: userId };
    });
  });
  app.patch('/api/admin/:tenant/users/:id', async (req) => {
    const tenant = await app.scope(req, ['owner']),
      b = z
        .union([
          z.object({ active: z.boolean() }).strict(),
          z.object({ role: z.enum(['operator', 'manager', 'analyst']) }).strict(),
        ])
        .parse(req.body);
    need(req.params.id !== req.user.id, 400, 'Нельзя отключить свою учётную запись');
    return db.transaction(async (tx) => {
      const target = await one(tx, 'SELECT role FROM users WHERE id=$1 AND tenant_id=$2 FOR UPDATE', [
        req.params.id,
        tenant,
      ]);
      need(target, 404, 'Пользователь не найден');
      need(
        target.role !== 'owner' || req.user.role === 'platform',
        403,
        'Учётную запись владельца меняет оператор платформы'
      );
      if ('role' in b) {
        need(target.role !== 'owner', 403, 'Нельзя сменить роль владельца');
        await tx.query('UPDATE users SET role=$3 WHERE id=$1 AND tenant_id=$2', [
          req.params.id,
          tenant,
          b.role,
        ]);
        await tx.query('DELETE FROM sessions WHERE user_id=$1', [req.params.id]);
        await audit(tx, tenant, req.user.id, 'user.role', req.params.id, {
          changes: { role: [target.role, b.role] },
        });
        return { ok: true };
      }
      await tx.query('UPDATE users SET active=$3 WHERE id=$1 AND tenant_id=$2', [
        req.params.id,
        tenant,
        b.active,
      ]);
      await tx.query('DELETE FROM sessions WHERE user_id=$1', [req.params.id]);
      await audit(tx, tenant, req.user.id, 'user.active', req.params.id, { active: b.active });
      return { ok: true };
    });
  });
}
