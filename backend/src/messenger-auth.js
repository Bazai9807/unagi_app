import { guestProfile, saveProfile, startGuestSync } from './guest-profile.js';
import { z } from 'zod';
import { record, one } from './db.js';
import { customerSession, throttle } from './auth.js';
import { id, token, hash, keyedHash, seal, unseal, need, phone, equal } from './security.js';
import { kind, otp, codeHash } from './messenger/common.js';
import { gatewayRequest, sendDirect } from './messenger/transports.js';
import { registerTelegram } from './messenger/telegram.js';
import { registerSettings } from './messenger/settings.js';
export { startBotWorker } from './messenger/telegram.js';

async function startLogin(db, config, req) {
  const { tenant } = req.params;
  const input = z
    .object({ provider: z.enum(['auto', 'telegram', 'whatsapp', 'bot']), phone: z.string().max(30) })
    .strict()
    .parse(req.body);
  const number = phone(input.phone),
    phoneHash = keyedHash(number, config.key);
  const [direct, wa, bot] = await Promise.all(
    ['telegramDirect', 'whatsapp', 'telegram'].map(async (name) => {
      const row = await record(db, tenant, kind, name);
      return row?.data.enabled ? row : null;
    })
  );
  const auto = input.provider === 'auto';
  const first = auto
    ? direct || wa || bot
    : input.provider === 'whatsapp'
      ? wa
      : input.provider === 'bot'
        ? bot
        : direct || bot;
  need(first, 409, 'Способ входа сейчас недоступен');
  await throttle(db, 'messenger:ip:' + hash(req.ip), 15);
  await throttle(db, 'messenger:cooldown:' + tenant + ':' + phoneHash, 1, 10);
  await throttle(db, 'messenger:phone:' + phoneHash, 6);
  const business = await one(db, 'SELECT name FROM tenants WHERE id=$1', [tenant]);
  async function attempt(settings) {
    const ref = id(),
      proof = token(),
      isBot = settings.id === 'telegram',
      code = isBot ? null : otp();
    const result = {
      challengeId: ref,
      proof,
      expiresIn: 300,
      provider: settings.id === 'whatsapp' ? 'whatsapp' : 'telegram',
    };
    if (!isBot) {
      try {
        await sendDirect(
          settings.data,
          config.key,
          number,
          ref,
          code,
          business.name,
          config.sendTelegramGateway ?? gatewayRequest
        );
      } catch (error) {
        // A timeout can follow a successful send. Preserve the code and avoid a duplicate message.
        if (error.code !== 'send_unknown') throw error;
        result.unconfirmed = true;
      }
    } else result.username = settings.data.username;
    await db.transaction(async (tx) => {
      const current = await one(
        tx,
        'SELECT revision FROM records WHERE tenant_id=$1 AND kind=$2 AND id=$3 FOR SHARE',
        [tenant, kind, settings.id]
      );
      need(current?.revision === settings.revision, 409, 'Настройки входа изменились. Запросите новый код.');
      await tx.query('DELETE FROM messenger_challenges WHERE tenant_id=$1 AND phone_hash=$2', [
        tenant,
        phoneHash,
      ]);
      await tx.query(
        `INSERT INTO messenger_challenges(id,tenant_id,provider,revision,proof_hash,phone_hash,phone_encrypted,code_hash,expires_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '5 minutes')`,
        [
          ref,
          tenant,
          settings.id,
          settings.revision,
          hash(proof),
          phoneHash,
          seal(number, config.key),
          code ? codeHash(config.key, ref, code) : null,
        ]
      );
    });
    return result;
  }
  try {
    return await attempt(first);
  } catch (error) {
    if (auto && first === direct && wa && error.code === 'send_rejected') return attempt(wa);
    throw error;
  }
}

export function registerMessengerAuth(app, db, config) {
  registerSettings(app, db, config);
  registerTelegram(app, db, config);
  startGuestSync(app, db, config);
  const route = '/api/public/:tenant/auth/';
  app.get(route + 'methods', async (req) => {
    const enabled = async (name) => !!(await record(db, req.params.tenant, kind, name))?.data.enabled;
    const bot = await enabled('telegram'),
      direct = await enabled('telegramDirect');
    return {
      telegram: direct || bot,
      whatsapp: await enabled('whatsapp'),
      direct,
      bot,
      call: !!config.smsruKey,
    };
  });
  app.get(route + 'me', { preHandler: app.customer }, async (req) => {
    const customer = await one(
      db,
      'SELECT phone_encrypted,profile_encrypted FROM customers WHERE tenant_id=$1 AND id=$2',
      [req.customer.tenant_id, req.customer.customer_id]
    );
    const profile = customer.profile_encrypted && unseal(customer.profile_encrypted, config.key);
    return {
      phone: unseal(customer.phone_encrypted, config.key),
      fullName: profile ? profile.firstName + ' ' + profile.lastName : undefined,
    };
  });
  app.post(route + 'permanent/start', async (req) => {
    const { tenant } = req.params;
    const number = phone(
      z
        .object({ phone: z.string().max(30) })
        .strict()
        .parse(req.body).phone
    );
    need(
      tenant === 'unagi' &&
        config.permanentLoginPhone &&
        config.permanentLoginCode &&
        equal(keyedHash(number, config.key), keyedHash(config.permanentLoginPhone, config.key)),
      404,
      'Способ входа недоступен'
    );
    need(
      req.headers['x-unagi-client'] === 'site' || req.headers['x-unagi-client'] === 'android',
      403,
      'Неизвестный клиент'
    );
    await throttle(db, 'permanent:ip:' + hash(req.ip), 15);
    await throttle(db, 'permanent:phone:' + keyedHash(number, config.key), 6);
    await db.query('DELETE FROM messenger_challenges WHERE tenant_id=$1 AND phone_hash=$2', [
      tenant,
      keyedHash(number, config.key),
    ]);
    const challengeId = id(),
      proof = token();
    await db.query(
      `INSERT INTO messenger_challenges(id,tenant_id,provider,revision,proof_hash,phone_hash,phone_encrypted,code_hash,expires_at)
      VALUES($1,$2,'permanent',0,$3,$4,$5,NULL,now()+interval '5 minutes')`,
      [challengeId, tenant, hash(proof), keyedHash(number, config.key), seal(number, config.key)]
    );
    return { challengeId, proof, expiresIn: 300, provider: 'permanent' };
  });
  app.post(route + 'permanent/verify', async (req, reply) => {
    const { tenant } = req.params;
    const { challengeId, proof, code, profile } = z
      .object({
        profile: guestProfile.optional(),
        challengeId: z.string().uuid(),
        proof: z.string().length(64),
        code: z.string().regex(/^\d{4}$/),
      })
      .strict()
      .parse(req.body);
    const site = req.headers['x-unagi-client'] === 'site';
    need(site || req.headers['x-unagi-client'] === 'android', 403, 'Неизвестный клиент');
    await throttle(db, 'permanent:verify:ip:' + hash(req.ip), 20);
    await throttle(db, 'permanent:verify:challenge:' + challengeId, 5, 300);
    const session = await db.transaction(async (tx) => {
      const row = await one(
        tx,
        `SELECT * FROM messenger_challenges WHERE tenant_id=$1 AND id=$2 AND provider='permanent'
        AND proof_hash=$3 AND expires_at>now() AND attempts<5 FOR UPDATE`,
        [tenant, challengeId, hash(proof)]
      );
      need(row, 401, 'Запрос истёк или код уже использован. Запросите новый код.');
      const number = unseal(row.phone_encrypted, config.key);
      if (
        !config.permanentLoginCode ||
        !equal(keyedHash(code, config.key), keyedHash(config.permanentLoginCode, config.key)) ||
        !equal(keyedHash(number, config.key), keyedHash(config.permanentLoginPhone, config.key))
      ) {
        await tx.query('UPDATE messenger_challenges SET attempts=attempts+1 WHERE id=$1', [row.id]);
        return null;
      }
      await tx.query('DELETE FROM messenger_challenges WHERE id=$1', [row.id]);
      const login = await customerSession(tx, row);
      const fullName = profile ? await saveProfile(tx, row, profile, config.key) : undefined;
      return { ...login, fullName, phone: number };
    });
    need(session, 401, 'Код не подошёл. Проверьте цифры или запросите новый код.');
    if (site) {
      reply.setCookie('unagi_guest', session.token, {
        path: '/api/public/' + tenant + '/',
        secure: config.production,
        httpOnly: true,
        sameSite: 'strict',
        maxAge: session.expiresIn,
      });
      delete session.token;
    }
    return session;
  });
  app.post(route + 'start', (req) => startLogin(db, config, req));
  app.post(route + 'verify', async (req, reply) => {
    const { tenant } = req.params;
    const { challengeId, proof, code, profile } = z
      .object({
        profile: guestProfile.optional(),
        challengeId: z.string().uuid(),
        proof: z.string().length(64),
        code: z.string().regex(/^\d{6}$/),
      })
      .strict()
      .parse(req.body);
    const site = req.headers['x-unagi-client'] === 'site';
    need(site || req.headers['x-unagi-client'] === 'android', 403, 'Неизвестный клиент');
    await throttle(db, 'verify:ip:' + hash(req.ip), 40);
    const session = await db.transaction(async (tx) => {
      const row = await one(
        tx,
        `SELECT c.* FROM messenger_challenges c JOIN records r ON r.tenant_id=c.tenant_id AND r.kind='customerAuth'
        AND r.id=c.provider AND r.revision=c.revision WHERE c.tenant_id=$1 AND c.id=$2 AND c.proof_hash=$3
        AND c.expires_at>now() AND c.attempts<5 FOR UPDATE OF c`,
        [tenant, challengeId, hash(proof)]
      );
      need(row, 401, 'Запрос истёк или код уже использован. Запросите новый код.');
      if (!row.code_hash || !equal(row.code_hash, codeHash(config.key, row.id, code))) {
        await tx.query('UPDATE messenger_challenges SET attempts=attempts+1 WHERE id=$1', [row.id]);
        return null;
      }
      await tx.query('DELETE FROM messenger_challenges WHERE id=$1', [row.id]);
      const login = await customerSession(tx, row);
      // Older clients can still sign in, but cannot overwrite names with blank fields.
      const fullName = profile ? await saveProfile(tx, row, profile, config.key) : undefined;
      return { ...login, fullName, phone: unseal(row.phone_encrypted, config.key) };
    });
    need(session, 401, 'Код не подошёл. Проверьте цифры или запросите новый код.');
    if (site) {
      reply.setCookie('unagi_guest', session.token, {
        path: '/api/public/' + tenant + '/',
        secure: config.production,
        httpOnly: true,
        sameSite: 'strict',
        maxAge: session.expiresIn,
      });
      delete session.token;
    }
    return session;
  });
}
