import crypto from 'node:crypto';
import { getConsolePinKey, getJwtSecret, loadEnv } from './env';

/**
 * Candidate secrets in priority order: dedicated CONSOLE_PIN_KEY first, then
 * the JWT_SECRET fallback (so PINs encrypted before the dedicated key was
 * configured remain readable during rotation).
 */
function getVaultSecrets(): string[] {
  loadEnv();
  const secrets: string[] = [];
  const dedicated = getConsolePinKey().trim();
  if (dedicated) secrets.push(dedicated);
  const jwt = getJwtSecret().trim();
  if (jwt && !secrets.includes(jwt)) secrets.push(jwt);
  return secrets;
}

function deriveKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

let warnedAboutFallback = false;

function getVaultKey(): Buffer {
  const secrets = getVaultSecrets();
  const primary = secrets[0];
  if (!primary) {
    throw new Error('[pinVault] No vault key configured.');
  }
  const dedicated = getConsolePinKey().trim();
  if (!dedicated && !warnedAboutFallback) {
    warnedAboutFallback = true;
    console.warn(
      '[pinVault] CONSOLE_PIN_KEY is not set — PINs are stored encrypted under the ' +
        'JWT_SECRET fallback. Configure a dedicated CONSOLE_PIN_KEY.'
    );
  }
  return deriveKey(primary);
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

  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const data = Buffer.from(parts[3], 'base64url');

  for (const secret of getVaultSecrets()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret), iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      // try next candidate
    }
  }
  return null;
}
