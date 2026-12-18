import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { env as cfWorkersEnv } from 'cloudflare:workers';

let loaded = false;

function getCfEnv(): Record<string, unknown> {
  const globalCf = (globalThis as Record<string, unknown>).__safeblogConsoleEnv as
    | Record<string, unknown>
    | undefined;
  if (globalCf && Object.keys(globalCf).length > 0) {
    return globalCf;
  }
  if (cfWorkersEnv && typeof cfWorkersEnv === 'object') {
    return cfWorkersEnv;
  }
  return {};
}

function readVar(key: string): string {
  const cfVal = getCfEnv()[key];
  if (typeof cfVal === 'string' && cfVal.trim()) {
    return cfVal.trim();
  }
  const procVal = typeof process !== 'undefined' ? process.env?.[key] : undefined;
  if (typeof procVal === 'string' && procVal.trim()) {
    return procVal.trim();
  }
  return '';
}

export function isCloudflareRuntime(): boolean {
  if (Object.keys(getCfEnv()).length > 0) return true;
  return typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
}

export function loadEnv(): void {
  if (loaded) return;
  loaded = true;

  if (isCloudflareRuntime()) return;

  try {
    const cwd = process.cwd();
    const candidates = [
      path.resolve(cwd, '.env'),
      path.resolve(cwd, '..', '.env'),
      path.resolve(cwd, 'console', '.env'),
    ];

    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        dotenv.config({ path: filePath, override: false });
      }
    }
  } catch {
    // Ignore filesystem errors in edge runtimes
  }
}

loadEnv();

export const DEFAULT_DEV_PASSCODE = 'safeblog2026';

export function getConsolePassword(): { password: string; isDefault: boolean } {
  loadEnv();
  const configured = readVar('CONSOLE_ADMIN_PASSWORD');
  if (configured) {
    return { password: configured, isDefault: false };
  }
  return { password: DEFAULT_DEV_PASSCODE, isDefault: true };
}

export function getJwtSecret(): string {
  loadEnv();
  return readVar('JWT_SECRET') || 'safeblog_super_secret_jwt_key_development_only';
}

export function getMongoUri(): string {
  loadEnv();
  return readVar('MONGODB_URI');
}

export function getBackendNodesEnv(): string {
  loadEnv();
  return readVar('BACKEND_NODES');
}

export function getConsolePinKey(): string {
  loadEnv();
  return readVar('CONSOLE_PIN_KEY');
}

export function getEnvDiagnostics() {
  loadEnv();
  const { isDefault } = getConsolePassword();
  const googleId = readVar('GOOGLE_CLIENT_ID');
  return {
    nodeEnv: readVar('NODE_ENV') || (isCloudflareRuntime() ? 'production' : 'development'),
    mongodbConfigured: Boolean(readVar('MONGODB_URI')),
    jwtSecretConfigured: Boolean(readVar('JWT_SECRET')),
    googleClientIdConfigured: Boolean(
      googleId && !googleId.includes('your_google_client_id_here')
    ),
    giphyConfigured: Boolean(readVar('GIPHY_API_KEY')),
    consolePasswordConfigured: !isDefault,
    consolePinKeyConfigured: Boolean(getConsolePinKey()),
    backendNodesEnvCount: getBackendNodesEnv()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean).length,
  };
}
