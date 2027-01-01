import { z } from 'zod';
import { one, record, update } from '../db.js';
import { theme, revisionBody } from '../schemas.js';
import { need } from '../security.js';
import { audit } from '../audit.js';

export function registerThemes(app, db, writeRoles) {
  app.get('/api/admin/:tenant/themes/:brand', async (req) => {
    const tenant = await app.scope(req);
    const result = await record(db, tenant, 'theme', req.params.brand);
    need(result, 404, 'Бренд не найден');
    return result;
  });
  app.put('/api/admin/:tenant/themes/:brand', async (req) => {
    const tenant = await app.scope(req, writeRoles),
      b = revisionBody(theme).parse(req.body);
    return db.transaction(async (tx) => {
      const t = await one(tx, 'SELECT disabled_features FROM tenants WHERE id=$1', [tenant]);
      need(!t.disabled_features.includes('theme'), 403, 'Оформление ограничено');
      const old = await record(tx, tenant, 'theme', req.params.brand);
      need(old, 404, 'Бренд не найден');
      const result = await update(tx, tenant, 'theme', old.id, { ...old.data, draft: b.data }, b.revision);
      need(result, 409, 'Данные изменились');
      await audit(tx, tenant, req.user.id, 'theme.draft', old.id);
      return result;
    });
  });
  app.post('/api/admin/:tenant/themes/:brand/publish', async (req) => {
    const tenant = await app.scope(req, writeRoles),
      b = z
        .object({
          revision: z.number().int().positive(),
          restoreVersion: z.number().int().positive().optional(),
        })
        .parse(req.body);
    return db.transaction(async (tx) => {
      const t = await one(tx, 'SELECT disabled_features FROM tenants WHERE id=$1', [tenant]);
      need(!t.disabled_features.includes('theme'), 403, 'Оформление ограничено');
      const old = await record(tx, tenant, 'theme', req.params.brand);
      need(old, 404, 'Бренд не найден');
      const selected = b.restoreVersion
        ? old.data.history.find((h) => h.version === b.restoreVersion)?.theme
        : old.data.draft;
      need(selected, 404, 'Версия не найдена');
      const version = (old.data.history.at(-1)?.version || 0) + 1;
      const history = [
        ...old.data.history,
        { version, theme: selected, at: new Date().toISOString(), actor: req.user.id },
      ].slice(-30);
      const result = await update(
        tx,
        tenant,
        'theme',
        old.id,
        { draft: selected, published: selected, version, history },
        b.revision
      );
      need(result, 409, 'Данные изменились');
      await audit(tx, tenant, req.user.id, b.restoreVersion ? 'theme.restored' : 'theme.published', old.id, {
        version,
      });
      return result;
    });
  });
}
