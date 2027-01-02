import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function configuration(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const key = env.ENCRYPTION_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('Run npm run setup: ENCRYPTION_KEY must be 32 random bytes in hex');
  const origin = env.PUBLIC_ORIGIN || 'http://127.0.0.1:4300';
  if (production && (!origin.startsWith('https://') || !env.DATABASE_URL)) throw new Error('Production requires HTTPS PUBLIC_ORIGIN and DATABASE_URL');
  const adminOrigins=[origin,...(env.ADMIN_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean)];
  for(const value of adminOrigins){const url=new URL(value);if(url.origin!==value||!(production?['https:']:['http:','https:']).includes(url.protocol))throw new Error('Invalid admin origin');}
  const permanentLoginPhone=env.UNAGI_PERMANENT_LOGIN_PHONE||'';
  const permanentLoginCode=env.UNAGI_PERMANENT_LOGIN_CODE||'';
  if(Boolean(permanentLoginPhone)!==Boolean(permanentLoginCode) ||
    permanentLoginPhone && !/^\+7\d{10}$/.test(permanentLoginPhone) ||
    permanentLoginCode && !/^\d{4}$/.test(permanentLoginCode)) throw new Error('Invalid permanent login configuration');
  return {
    production, key, origin, adminOrigins, permanentLoginPhone, permanentLoginCode, trustProxy: env.TRUST_LOOPBACK_PROXY === 'true' ? ['127.0.0.1','::1'] : false, port: Number(env.PORT || 4300), host: env.HOST || '127.0.0.1',
    databaseUrl: env.DATABASE_URL, dataDir: env.DATA_DIR || path.join(root, '.data', 'postgres'),
    smsruKey: env.SMSRU_API_KEY || '', smtpHost: env.SMTP_HOST || '', smtpPort: Number(env.SMTP_PORT || 465),
    smtpUser: env.SMTP_USER || '', smtpPassword: env.SMTP_PASSWORD || '', mailFrom: env.MAIL_FROM || '',
    voiceAccounts:env.UNAGI_WEBRTC_ACCOUNTS?JSON.parse(env.UNAGI_WEBRTC_ACCOUNTS):{},
    courierSbp:env.ENABLE_COURIER_SBP==='true',
    sendEmail: env.ENABLE_EMAIL === 'true', sbp: env.UNAGI_SBP === 'enabled', livePayments: env.ENABLE_LIVE_PAYMENTS === 'true',
    // Only the UNAGI point-1 cash flow may use this switch.
    liveOrders:production&&env.UNAGI_POINT1_CASH==='enabled',
  };
}
