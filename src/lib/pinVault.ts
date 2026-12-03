import crypto from 'node:crypto';
import { getConsolePinKey, getJwtSecret, loadEnv } from './env';

function getVaultKey(): Buffer {
  loadEnv();
  const secret = getConsolePinKey() || getJwtSecret();
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export function encryptPin(plainPin: string | null | undefined): string | null {
  if (plainPin === undefined || plainPin === null) return null;
  const pin = String(plainPin).trim();
  if (!pin) return null;

  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(pin, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptPin(token: string | null | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;

  try {
    const key = getVaultKey();
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const data = Buffer.from(parts[3], 'base64url');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}
