import { z } from 'zod';
import { record, insert, update } from '../db.js';
import { audit } from '../audit.js';
import { hash, seal, unseal, need } from '../security.js';
import { kind, hookPath } from './common.js';
import { channels } from './transports.js';
import { botApi } from './telegram.js';

const provider = z.enum(['telegram', 'telegramDirect', 'whatsapp']);
const keySchema = z
  .string()
  .trim()
  .min(12)
  .max(512)
  .regex(/^[!-~]+$/);
const access = ['owner'];

export function registerSettings(app, db, config) {
  const settings = '/api/admin/:tenant/customer-auth';
  app.get(settings, async (req) => {
    const tenant = await app.scope(req, access);
    const tg = await record(db, tenant, kind, 'telegram'),
      wa = await record(db, tenant, kind, 'whatsapp');
    const direct = await record(db, tenant, kind, 'telegramDirect');
    return {
      telegram: {
        enabled: !!tg?.data.enabled,
        username: tg?.data.username,
        polling: !!tg?.data.botKey,
        revision: tg?.revision || 0,
        webhook: config.origin + hookPath + encodeURIComponent(tenant),
      },
      telegramDirect: {
        enabled: !!direct?.data.enabled,
        revision: direct?.revision || 0,
        channel: direct?.data.channel,
        transport: direct?.data.transport,
      },
      whatsapp: {
        enabled: !!wa?.data.enabled,
        channel: wa?.data.channel,
        templateId: wa?.data.templateId,
        revision: wa?.revision || 0,
      },
    };
  });
  async function getKey(tenant, key, direct) {
    if (key) return keySchema.parse(key);
    const current = await record(db, tenant, kind, direct ? 'telegramDirect' : 'whatsapp');
    need(current?.data.secret && current.data.transport !== 'gateway', 400, 'Введите API-ключ Wazzup');
    return unseal(current.data.secret, config.key);
  }
  app.post(settings + '/channels', async (req) => {
    const tenant = await app.scope(req, access);
    const direct = req.body?.provider === 'telegramDirect';
    return channels(await getKey(tenant, req.body?.key, direct), direct);
  });
  app.put(settings + '/:provider', async (req) => {
    const tenant = await app.scope(req, access),
      method = provider.parse(req.params.provider);
    const old = await record(db, tenant, kind, method);
    const revision = z.number().int().min(0).parse(req.body?.revision);
    need(revision === (old?.revision || 0), 409, 'Настройки изменились. Откройте раздел заново.');
    const enabled = z.boolean().parse(req.body.enabled);
    let data;
    if (!enabled) {
      need(old, 404, 'Способ ещё не подключён');
      data = { ...old.data, enabled: false };
    } else if (method === 'telegram' && req.body.botToken) {
      const bot = z
        .string()
        .regex(/^\d{5,16}:[\w-]{25,100}$/)
        .parse(req.body.botToken);
      const call = config.botApi || botApi;
      const me = await call(bot, 'getMe'),
        info = await call(bot, 'getWebhookInfo');
      need(me.is_bot && me.username, 400, 'Telegram не подтвердил бота');
      need(
        !info.url || info.url === config.origin + hookPath + encodeURIComponent(tenant),
        409,
        'Бот подключён к другому сервису.'
      );
      if (info.url) await call(bot, 'deleteWebhook', { drop_pending_updates: false });
      data = { enabled, username: me.username, botKey: seal(bot, config.key) };
    } else if (method === 'telegram') {
      const username = z
        .string()
        .regex(/^[a-zA-Z0-9_]{5,32}$/)
        .parse(req.body.username);
      const secret = z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .parse(req.body.secret);
      data = { enabled, username, hookHash: hash(secret) };
    } else if (method === 'telegramDirect' && req.body.transport === 'gateway') {
      const secret = req.body.key
        ? seal(keySchema.parse(req.body.key), config.key)
        : old?.data.transport === 'gateway'
          ? old.data.secret
          : null;
      need(secret, 400, 'Введите токен Telegram Gateway');
      data = { enabled, transport: 'gateway', secret };
    } else {
      const direct = method === 'telegramDirect';
      const key = await getKey(tenant, req.body.key, direct);
      const channel = (await channels(key, direct)).find((x) => x.id === req.body.channelId);
      need(channel, 400, 'Выберите активный канал Wazzup');
      const templateId = channel.type === 'wapi' ? z.string().uuid().parse(req.body.templateId) : null;
      data = { enabled, transport: 'wazzup', secret: seal(key, config.key), channel, templateId };
    }
    await db.transaction(async (tx) => {
      const saved = old
        ? await update(tx, tenant, kind, method, data, revision)
        : await insert(tx, tenant, kind, method, data);
      need(saved, 409, 'Настройки изменились. Откройте раздел заново.');
      await tx.query('DELETE FROM messenger_challenges WHERE tenant_id=$1 AND provider=$2', [tenant, method]);
      await audit(tx, tenant, req.user.id, 'customer-auth.update', method, { enabled });
    });
    return { ok: true };
  });
}
