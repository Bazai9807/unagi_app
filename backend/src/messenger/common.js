import { randomInt } from 'node:crypto';
import { keyedHash } from '../security.js';

export const kind = 'customerAuth';
export const hookPath = '/api/hooks/login/telegram/';
export const otp = () => String(randomInt(100000, 1000000));
export const codeHash = (key, ref, code) => keyedHash('login:' + ref + ':' + code, key);
