import { one, list, record, insert, update } from '../db.js';
import { schemas, theme, revisionBody } from '../schemas.js';
import { id, need } from '../security.js';
import { audit } from '../audit.js';

const technicalFields = {
  brand: ['menuId', 'organizationId', 'priceCategoryId'],
  branch: ['organizationId', 'terminalGroupId', 'priceCategoryId'],
  paymentMethod: ['iikoPaymentTypeId'],
  promo: ['iikoActionId'],
};
const canConfigureIiko = (req) => ['platform', 'owner'].includes(req.user.role);
const visibleRecord = (req, kind, r) =>
  canConfigureIiko(req)
    ? r
    : {
        ...r,
        data: Object.fromEntries(
          Object.entries(r.data).filter(([key]) => !(technicalFields[kind] || []).includes(key))
        ),
      };
function guardFields(req, kind, data) {
  if (!canConfigureIiko(req))
    for (const key of technicalFields[kind] || [])
      need(!Object.hasOwn(data, key), 403, 'Технические настройки изменяет владелец или оператор платформы');
}
const readers = {
  brand: ['owner', 'manager'],
  branch: ['owner', 'manager'],
  paymentMethod: ['owner', 'manager'],
  promo: ['owner', 'manager'],
  tariff: ['owner'],
  legalEntity: ['owner', 'manager'],
};

export function registerResources(app, db, config, writeRoles) {
  app.get('/api/admin/:tenant/overview', async (req) => {
    const tenant = await app.scope(req);
    const tenantData = await one(db, 'SELECT * FROM tenants WHERE id=$1', [tenant]);
    const [brands, branches, methods, integrations] = await Promise.all([
      list(db, tenant, 'brand'),
      list(db, tenant, 'branch'),
      list(db, tenant, 'paymentMethod'),
      list(db, tenant, 'integration'),
    ]);
    return {
      tenant:
        req.user.role === 'platform'
          ? tenantData
          : { id: tenantData.id, name: tenantData.name, accepting_orders: tenantData.accepting_orders },
      brands: brands.map((r) => visibleRecord(req, 'brand', r)),
      branches: branches.map((r) => visibleRecord(req, 'branch', r)),
      methods: methods.map((r) => visibleRecord(req, 'paymentMethod', r)),
      integrations: integrations
        .filter(
          (r) =>
            req.user.role === 'platform' ||
            (req.user.role === 'owner' && ['iiko', 'tbank'].includes(r.data.provider))
        )
        .map((r) => ({
          id: r.id,
          revision: r.revision,
          provider: r.data.provider,
          brandId: r.data.brandId,
          configured: true,
          verified: false,
        })),
      capabilities: {
        orders: config.liveOrders && tenant === 'unagi' && tenantData.accepting_orders ? 'live' : 'disabled',
        payments: 'not_verified',
        loyalty: 'not_connected',
        call: config.smsruKey ? 'configured_not_verified' : 'not_configured',
        email: config.sendEmail && config.smtpHost ? 'configured' : 'preview',
      },
      release: '0.2.0-local',
      production: config.production,
    };
  });

  for (const [kind, schema] of Object.entries(schemas)) {
    app.get('/api/admin/:tenant/' + kind, async (req) => {
      const tenant = await app.scope(req, readers[kind]);
      return (await list(db, tenant, kind)).map((r) => visibleRecord(req, kind, r));
    });
    app.post('/api/admin/:tenant/' + kind, async (req) => {
      const tenant = await app.scope(req, writeRoles);
      if (kind === 'tariff') need(req.user.role === 'platform', 403, 'Тариф назначает оператор платформы');
      guardFields(req, kind, req.body || {});
      const data = schema.parse(req.body);
      const recordId = id();
      return db.transaction(async (tx) => {
        if (data.brandId) need(await record(tx, tenant, 'brand', data.brandId), 400, 'Бренд не найден');
        if (data.legalEntityId)
          need(
            await record(tx, tenant, 'legalEntity', data.legalEntityId),
            400,
            'Продавец не найден в этом бизнесе'
          );
        if (kind === 'tariff') {
          await one(tx, 'SELECT id FROM tenants WHERE id=$1 FOR UPDATE', [tenant]);
          const plans = await list(tx, tenant, 'tariff');
          need(
            !plans.some((p) => p.data.effectiveFrom === data.effectiveFrom),
            409,
            'На эту дату уже назначен тариф'
          );
        }
        const tenantRow = await one(tx, 'SELECT disabled_features FROM tenants WHERE id=$1', [tenant]);
        if (kind === 'promo')
          need(
            !tenantRow.disabled_features.includes('promotions'),
            403,
            'Управление акциями ограничено оператором'
          );
        const created = await insert(tx, tenant, kind, recordId, data);
        await audit(tx, tenant, req.user.id, kind + '.created', recordId);
        if (kind === 'brand') {
          await insert(tx, tenant, 'theme', recordId, {
            draft: theme.parse({}),
            published: null,
            history: [],
          });
        }
        return visibleRecord(req, kind, created);
      });
    });
    app.put('/api/admin/:tenant/' + kind + '/:id', async (req) => {
      const tenant = await app.scope(req, writeRoles);
      need(kind !== 'tariff', 409, 'Создайте новый тариф с датой вступления; история тарифов неизменяема');
      guardFields(req, kind, req.body?.data || {});
      const b = revisionBody(schema).parse(req.body);
      return db.transaction(async (tx) => {
        const existing = await record(tx, tenant, kind, req.params.id);
        need(existing, 404, 'Запись не найдена');
        if (b.data.brandId)
          need(
            existing.data.brandId === b.data.brandId,
            400,
            'Перенос между брендами запрещён; создайте новую запись'
          );
        if (b.data.legalEntityId)
          need(
            await record(tx, tenant, 'legalEntity', b.data.legalEntityId),
            400,
            'Продавец не найден в этом бизнесе'
          );
        if (kind === 'branch' && !Object.hasOwn(req.body.data, 'organizationId'))
          b.data.organizationId = existing.data.organizationId || '';
        // Older clients omit this field; preserve existing seller rather than clear it.
        if (kind === 'branch' && !Object.hasOwn(req.body.data, 'legalEntityId'))
          b.data.legalEntityId = existing.data.legalEntityId || '';
        const tenantRow = await one(tx, 'SELECT disabled_features FROM tenants WHERE id=$1', [tenant]);
        if (kind === 'promo')
          need(!tenantRow.disabled_features.includes('promotions'), 403, 'Управление акциями ограничено');
        if (!canConfigureIiko(req))
          for (const key of technicalFields[kind] || []) b.data[key] = existing.data[key];
        const result = await update(tx, tenant, kind, req.params.id, b.data, b.revision);
        need(result, 409, 'Данные изменились. Обновите страницу.');
        const changes = Object.fromEntries(
          [
            'name',
            'active',
            'acceptingOrders',
            'opening',
            'closing',
            'bonusLimit',
            'bonusLimitType',
            'pickupMinutes',
            'enabled',
          ]
            .filter((key) => existing.data[key] !== b.data[key])
            .map((key) => [key, [existing.data[key] ?? null, b.data[key] ?? null]])
        );
        await audit(tx, tenant, req.user.id, kind + '.updated', req.params.id, {
          revision: result.revision,
          changes,
        });
        return visibleRecord(req, kind, result);
      });
    });
  }
}
