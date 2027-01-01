import { request as httpsRequest } from 'node:https';
import { unseal, need, Problem } from '../security.js';

export async function wazzup(key, path, body, timeout = 7500) {
  let res, data;
  try {
    res = await fetch('https://api.wazzup24.com/v3/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
      redirect: 'error',
    });
    data = await res.json();
  } catch {
    throw new Problem(502, 'Wazzup не ответил. Попробуйте позже.', 'send_unknown');
  }
  if (body && res.status >= 500) throw new Problem(502, 'Wazzup не подтвердил отправку.', 'send_unknown');
  need(
    res.ok && !(body && data?.error && !data?.messageId),
    502,
    body
      ? 'Wazzup отклонил отправку. Выберите другой способ.'
      : 'Wazzup отклонил запрос. Проверьте API-ключ и права доступа.',
    'send_rejected'
  );
  return data;
}
export async function channels(key, direct = false) {
  const all = await wazzup(key, 'channels');
  need(Array.isArray(all), 502, 'Не удалось получить каналы Wazzup');
  const items = all
    .filter(
      (x) =>
        (direct ? x.transport === 'tgapi' : ['whatsapp', 'wapi'].includes(x.transport)) &&
        x.state === 'active'
    )
    .map((x) => ({ id: x.channelId, type: x.transport, number: x.plainId }));
  need(
    items.length,
    409,
    direct
      ? 'В Wazzup нужен активный канал Telegram по номеру телефона. Telegram Bot для этого не подходит.'
      : 'В Wazzup нет активного канала WhatsApp или WABA'
  );
  return items;
}

// A failure before TLS is established cannot have delivered an OTP. After sending
// the request a timeout is ambiguous, so let the buyer decide whether to retry.
export function gatewayRequest(secret, number, code) {
  return new Promise((resolve, reject) => {
    let connected = false;
    const fail = () =>
      reject(
        new Problem(
          502,
          'Telegram не подтвердил отправку кода.',
          connected ? 'send_unknown' : 'send_rejected'
        )
      );
    const host = 'gatewayapi.telegram.org';
    const tunnel = process.env.TELEGRAM_LOCAL_TUNNEL === 'true';
    const req = httpsRequest(
      {
        hostname: tunnel ? '127.0.0.1' : host,
        port: tunnel ? 18443 : 443,
        servername: host,
        path: '/sendVerificationMessage',
        agent: false,
        method: 'POST',
        headers: { Host: host, Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(4200),
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (part) => {
          raw += part;
          if (raw.length > 65536) res.destroy(new Error('Invalid response'));
        });
        res.on('error', fail);
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch {
            fail();
          }
        });
      }
    );
    req.on('error', fail);
    req.on('socket', (socket) =>
      socket.once('secureConnect', () => {
        connected = true;
        req.end(JSON.stringify({ phone_number: number, code, ttl: 300 }));
      })
    );
  });
}

export async function sendDirect(data, key, number, ref, code, business, sendGateway) {
  const secret = unseal(data.secret, key);
  const telegram = data.channel?.type === 'tgapi';
  if (data.transport === 'gateway') {
    const result = await sendGateway(secret, number, code);
    need(result?.ok !== false, 502, 'Telegram не принял запрос для этого номера.', 'send_rejected');
    need(
      result?.ok && result?.result?.request_id,
      502,
      'Telegram не подтвердил отправку кода.',
      'send_unknown'
    );
    return;
  }
  const message = await wazzup(
    secret,
    'message',
    {
      channelId: data.channel.id,
      crmMessageId: ref,
      clearUnanswered: false,
      ...(telegram
        ? { chatType: 'telegram', phone: number.slice(1) }
        : { chatType: 'whatsapp', chatId: number.slice(1) }),
      ...(data.templateId
        ? { templateId: data.templateId, templateValues: [code] }
        : { text: business + ' · Код для входа: ' + code + '. Действует 5 минут. Никому не сообщайте код.' }),
    },
    telegram ? 4200 : 5000
  );
  need(message?.messageId, 502, 'Wazzup не подтвердил отправку кода.', 'send_unknown');
}
