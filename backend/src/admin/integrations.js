import { z } from 'zod';
import { list, record, insert, update } from '../db.js';
import { resourceId } from '../schemas.js';
import { id, need, seal, unseal } from '../security.js';
import { audit } from '../audit.js';
import { iikoRead } from '../providers.js';

export function registerIntegrations(app, db, config) {
  app.post('/api/admin/:tenant/integrations', async (req) => {
    const tenant = await app.scope(req, ['owner']),
      b = z
        .discriminatedUnion('provider', [
          z
            .object({
              provider: z.literal('iiko'),
              brandId: resourceId,
              apiLogin: z.string().trim().min(1).max(1000),
              appId: z.string().trim().max(200).default(''),
              clientSecret: z.string().trim().max(1000).default(''),
            })
            .strict(),
          z
            .object({
              provider: z.literal('tbank'),
              brandId: resourceId,
              terminalKey: z.string().trim().min(1).max(100),
              password: z.string().trim().min(1).max(1000),
              revision: z.number().int().nonnegative().optional(),
            })
            .strict(),
        ])
        .parse(req.body);
    need(await record(db, tenant, 'brand', b.brandId), 404, 'Бренд не найден');
    if (b.provider === 'iiko')
      need(!!b.appId === !!b.clientSecret, 400, 'Укажите appId и clientSecret вместе');
    const key = b.provider + '_' + b.brandId;
    const data = { provider: b.provider, brandId: b.brandId, secret: seal(b, config.key) };
    return db.transaction(async (tx) => {
      const old = await record(tx, tenant, 'integration', key);
      if (b.provider === 'tbank' && req.user.role === 'owner')
        need(
          (old?.revision || 0) === (b.revision ?? 0),
          409,
          'Настройки терминала изменились. Обновите страницу.'
        );
      if (old) {
        need(await update(tx, tenant, 'integration', key, data, old.revision), 409, 'Настройки изменились');
      } else await insert(tx, tenant, 'integration', key, data);
      await audit(tx, tenant, req.user.id, 'integration.credentials', key);
      return { configured: true, verified: false };
    });
  });
  app.post('/api/admin/:tenant/integrations/:brand/check-iiko', async (req) => {
    const tenant = await app.scope(req, ['owner']),
      r = await record(db, tenant, 'integration', 'iiko_' + req.params.brand);
    need(r, 409, 'Укажите API-ключ iiko');
    const response = await iikoRead('/api/1/organizations', {}, unseal(r.data.secret, config.key));
    await audit(db, tenant, req.user.id, 'integration.iiko.read-check', req.params.brand);
    return {
      organizations: (response.organizations || []).map((o) => ({ id: o.id, name: o.name })),
      orderIntegrationVerified: false,
    };
  });
  app.get('/api/admin/:tenant/catalog', async (req) => {
    const tenant = await app.scope(req);
    return list(db, tenant, 'product');
  });
  app.post('/api/admin/:tenant/integrations/:brand/menu-preview', async (req) => {
    const tenant = await app.scope(req, ['owner']),
      brand = await record(db, tenant, 'brand', req.params.brand),
      r = await record(db, tenant, 'integration', 'iiko_' + req.params.brand);
    need(
      brand && r && brand.data.menuId && brand.data.organizationId,
      409,
      'Заполните ключ, организацию и внешнее меню iiko'
    );
    const credentials = unseal(r.data.secret, config.key);
    const access = await iikoRead('/api/1/organizations', {}, credentials);
    need(
      (access.organizations || []).some((o) => o.id === brand.data.organizationId),
      409,
      'Указанная в бренде организация недоступна этому ключу iiko. Нажмите «Проверить iiko» и перенесите ID нужной организации в «Бренды и точки → Настроить → ID организации iiko».'
    );
    const result = await iikoRead(
      '/api/menu/v3/by_id',
      {
        externalMenuId: brand.data.menuId,
        organizationId: brand.data.organizationId,
        ...(brand.data.priceCategoryId ? { priceCategoryId: brand.data.priceCategoryId } : {}),
      },
      unseal(r.data.secret, config.key)
    );
    const snapshotId = id();
    await insert(db, tenant, 'menuSnapshot', snapshotId, {
      brandId: brand.id,
      receivedAt: new Date().toISOString(),
      source: 'iiko',
      payload: result,
    });
    await audit(db, tenant, req.user.id, 'menu.snapshot', snapshotId);
    return {
      id: snapshotId,
      message: 'Снимок получен. Публикация требует проверки размеров, модификаторов и привязки цен к точке.',
      categories: (result.itemsGroups || []).map((c) => ({
        id: c.id,
        name: c.name,
        items: (c.items || []).length,
      })),
    };
  });
}
