import { BlockList } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { record, one, rows } from '../db.js';
import { hash, keyedHash, unseal, need, phone, equal, Problem } from '../security.js';
import { kind, hookPath, otp, codeHash } from './common.js';

const networks = new BlockList();
networks.addSubnet('149.154.160.0', 20);
networks.addSubnet('91.108.4.0', 22);

export function registerTelegram(app, db, config) {
  // Reply with a Bot API method in the webhook response, without retaining a bot token.
  app.post(hookPath + ':tenant', async (req) => {
    const tenant = req.params.tenant;
    const secret = req.headers['x-telegram-bot-api-secret-token'];
    const tg = await record(db, tenant, kind, 'telegram');
    need(
      tg?.data.enabled &&
        tg.data.hookHash &&
        typeof secret === 'string' &&
        equal(hash(secret), tg.data.hookHash) &&
        networks.check(req.ip.replace(/^::ffff:/, '')),
      403,
      'Запрос отклонён'
    );
    return botAnswer(db, config, tg, tenant, req.body?.message);
  });
}

async function botAnswer(db, config, tg, tenant, m) {
  if (
    !Number.isSafeInteger(m?.from?.id) ||
    m.from.is_bot ||
    m.chat?.type !== 'private' ||
    m.chat.id !== m.from.id
  )
    return {};
  const answer = (text, reply_markup = { remove_keyboard: true }) => ({
    method: 'sendMessage',
    chat_id: m.chat.id,
    text,
    reply_markup,
  });
  const chat = keyedHash('tg:' + tenant + ':' + m.from.id, config.key);
  const start = /^\/start ([a-f0-9-]{36})$/.exec(m.text || '');
  if (start) {
    const bound = await one(
      db,
      `UPDATE messenger_challenges SET chat_hash=$1 WHERE tenant_id=$2 AND provider='telegram'
        AND id=$3 AND revision=$4 AND expires_at>now() AND code_hash IS NULL AND (chat_hash IS NULL OR chat_hash=$1) RETURNING id`,
      [chat, tenant, start[1], tg.revision]
    );
    if (!bound) return answer('Ссылка устарела. Начните вход заново в приложении или на сайте.');
    return answer(
      'Для входа подтвердите свой номер кнопкой ниже. Если вы не запрашивали вход, ничего не отправляйте.',
      {
        keyboard: [[{ text: 'Подтвердить мой номер', request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      }
    );
  }
  if (!m.contact) return answer('Начните вход из профиля на сайте или в приложении.');
  if (m.contact.user_id !== m.from.id || m.forward_origin)
    return answer('Подтвердить можно только свой номер. Откройте ссылку из профиля ещё раз.');
  let number;
  try {
    number = phone(m.contact.phone_number);
  } catch {
    return answer('Нужен российский номер телефона.');
  }
  const code = otp();
  const sent = await db.transaction(async (tx) => {
    const challenge = await one(
      tx,
      `SELECT id,phone_hash FROM messenger_challenges WHERE tenant_id=$1 AND chat_hash=$2 AND revision=$3
        AND provider='telegram' AND expires_at>now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [tenant, chat, tg.revision]
    );
    if (!challenge || challenge.phone_hash !== keyedHash(number, config.key)) return false;
    return !!(await one(
      tx,
      'UPDATE messenger_challenges SET code_hash=$2 WHERE id=$1 AND code_hash IS NULL RETURNING id',
      [challenge.id, codeHash(config.key, challenge.id, code)]
    ));
  });
  if (!sent)
    return answer(
      'Проверьте номер в приложении и начните вход заново. Если код уже получен, используйте его.'
    );
  return answer(
    'Код для входа: ' + code + '. Введите его на устройстве, с которого начали вход. Никому не сообщайте код.'
  );
}

export function botApi(bot, method, body = {}) {
  return new Promise((resolve, reject) => {
    const host = 'api.telegram.org',
      local = process.env.TELEGRAM_LOCAL_TUNNEL === 'true';
    const fail = () => reject(new Problem(502, 'Telegram не ответил. Проверьте подключение бота.'));
    const req = httpsRequest(
      {
        hostname: local ? '127.0.0.1' : host,
        port: local ? 18444 : 443,
        servername: host,
        method: 'POST',
        path: '/bot' + bot + '/' + method,
        headers: { Host: host, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(9000),
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (part) => {
          raw += part;
          if (raw.length > 2000000) res.destroy(new Error('size'));
        });
        res.on('error', fail);
        res.on('end', () => {
          try {
            const data = JSON.parse(raw);
            if (data.ok) return resolve(data.result);
            reject(
              new Problem(
                502,
                res.statusCode === 401 ? 'Проверьте токен Telegram.' : 'Telegram отклонил запрос.'
              )
            );
          } catch {
            fail();
          }
        });
      }
    );
    req.on('error', fail);
    req.end(JSON.stringify(body));
  });
}

export function startBotWorker(db, config) {
  const offsets = new Map();
  let active = false,
    stopped = false;
  async function poll() {
    if (active || stopped) return;
    active = true;
    try {
      const bots = await rows(
        db,
        "SELECT tenant_id,revision,data FROM records WHERE kind='customerAuth' AND id='telegram' AND data->>'enabled'='true' AND data ? 'botKey'"
      );
      await Promise.allSettled(
        bots.map(async (tg) => {
          const tenant = tg.tenant_id,
            bot = unseal(tg.data.botKey, config.key),
            key = tenant + ':' + tg.revision;
          const call = config.botApi || botApi;
          try {
            const updates = await call(bot, 'getUpdates', {
              offset: offsets.get(key) || 0,
              allowed_updates: ['message'],
              limit: 20,
              timeout: 3,
            });
            for (const update of updates) {
              if (stopped) return;
              offsets.set(key, update.update_id + 1);
              if (!update.message || update.message.date < Date.now() / 1000 - 300) continue;
              const answer = await botAnswer(db, config, tg, tenant, update.message);
              if (answer.method) {
                const { method, ...body } = answer;
                await call(bot, method, body);
              }
            }
          } catch {
            console.warn('Telegram bot polling failed', tenant);
          }
        })
      );
    } catch {
      console.warn('Telegram worker unavailable');
    } finally {
      active = false;
    }
  }
  const timer = setInterval(poll, 1200);
  poll();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
