import fs from 'node:fs';
import path from 'node:path';
import { connectDb, ConsoleServerNode } from './db';
import { getBackendNodesEnv, isCloudflareRuntime, loadEnv } from './env';

const DEFAULT_PRODUCTION_URLS = [
  'https://safeblog-be.himanshu-codeyogi.workers.dev',
  'https://safeblog-be.wearepartnerha.workers.dev',
  'https://safeblog-be.aaryankumar13084.workers.dev',
  'https://safeblog-be.codeyogiai.workers.dev',
  'https://safeblog-be.aipenthar.workers.dev',
  'https://safeblog-be.krishna-codeyogi.workers.dev',
];

export interface ServerNodeConfig {
  id: string;
  name: string;
  url: string;
  source: 'flutter-pool' | 'env' | 'custom' | 'local';
  environment: 'production' | 'staging' | 'local';
  notes?: string;
  removable?: boolean;
}

export interface ServerProbeResult extends ServerNodeConfig {
  healthState: 'healthy' | 'degraded' | 'down' | 'offline_local';
  httpStatus: number | null;
  latencyMs: number;
  databaseConnected: boolean | null;
  apiVersion: string | null;
  apiName: string | null;
  uptimeSeconds: number | null;
  googleClientIdConfigured: boolean | null;
  promptEndpointOk: boolean;
  serverTimestamp: string | null;
  error: string | null;
  checkedAt: string;
  history: Array<{ checkedAt: string; latencyMs: number; ok: boolean }>;
}

const g = globalThis as typeof globalThis & {
  __safeblogServerHistory?: Map<string, Array<{ checkedAt: string; latencyMs: number; ok: boolean }>>;
};

if (!g.__safeblogServerHistory) {
  g.__safeblogServerHistory = new Map();
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function labelFromUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith('.workers.dev')) {
      const parts = u.hostname.split('.');
      // safeblog-be.<account>.workers.dev
      return parts.length >= 3 ? `CF · ${parts[1]}` : u.hostname;
    }
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') {
      return u.port === '8787' ? 'Local Wrangler DO' : `Local Express (${u.port || '80'})`;
    }
    return u.hostname;
  } catch {
    return url;
  }
}

function parseFlutterPoolUrls(): string[] {
  if (isCloudflareRuntime()) {
    return DEFAULT_PRODUCTION_URLS;
  }
  try {
    const cwd = process.cwd();
    const candidates = [
      path.resolve(cwd, '..', 'mobile', 'lib', 'config', 'api_config.dart'),
      path.resolve(cwd, 'mobile', 'lib', 'config', 'api_config.dart'),
    ];

    for (const filePath of candidates) {
      if (!fs.existsSync(filePath)) continue;
      const content = fs.readFileSync(filePath, 'utf8');
      const listMatch = content.match(/productionUrls\s*=\s*\[([\s\S]*?)\];/);
      if (!listMatch) continue;
      const urls = Array.from(listMatch[1].matchAll(/['"](https?:\/\/[^'"]+)['"]/g)).map(
        (m) => normalizeUrl(m[1])
      );
      if (urls.length > 0) return urls;
    }
  } catch {
    // ignore parse errors
  }
  return DEFAULT_PRODUCTION_URLS;
}

export async function getConfiguredServerNodes(): Promise<ServerNodeConfig[]> {
  loadEnv();
  const map = new Map<string, ServerNodeConfig>();

  // 1. Flutter production pool (mobile/lib/config/api_config.dart)
  for (const url of parseFlutterPoolUrls()) {
    map.set(url, {
      id: Buffer.from(url).toString('base64url'),
      name: labelFromUrl(url),
      url,
      source: 'flutter-pool',
      environment: 'production',
      notes: 'Configured in mobile/lib/config/api_config.dart',
      removable: false,
    });
  }

  // 2. BACKEND_NODES env var
  const envNodes = getBackendNodesEnv()
    .split(',')
    .map((s) => normalizeUrl(s))
    .filter((s) => /^https?:\/\//i.test(s));

  for (const url of envNodes) {
    if (!map.has(url)) {
      map.set(url, {
        id: Buffer.from(url).toString('base64url'),
        name: labelFromUrl(url),
        url,
        source: 'env',
        environment: 'production',
        notes: 'Configured via BACKEND_NODES env',
        removable: false,
      });
    }
  }

  // 3. Custom nodes stored in MongoDB
  try {
    await connectDb();
    const customNodes = await ConsoleServerNode.find().sort({ createdAt: 1 }).lean();
    for (const node of customNodes) {
      const url = normalizeUrl(node.url);
      map.set(url, {
        id: node._id.toString(),
        name: node.name || labelFromUrl(url),
        url,
        source: 'custom',
        environment: node.environment || 'production',
        notes: node.notes || 'Added via Console',
        removable: true,
      });
    }
  } catch {
    // DB might be unavailable during outage diagnostics
  }

  // 4. Local development servers (only when running locally, not on Cloudflare edge)
  if (!isCloudflareRuntime()) {
    const localNodes: Array<{ url: string; name: string; notes: string }> = [
      {
        url: 'http://127.0.0.1:5000',
        name: 'Local Express API (:5000)',
        notes: 'Node.js Express server (npm run dev)',
      },
      {
        url: 'http://127.0.0.1:8787',
        name: 'Local Wrangler DO (:8787)',
        notes: 'Cloudflare Workers local dev (npm run cf:dev)',
      },
    ];

    for (const local of localNodes) {
      if (!map.has(local.url)) {
        map.set(local.url, {
          id: Buffer.from(local.url).toString('base64url'),
          name: local.name,
          url: local.url,
          source: 'local',
          environment: 'local',
          notes: local.notes,
          removable: false,
        });
      }
    }
  }

  return Array.from(map.values());
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 6000
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null; ms: number; error?: string }> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
      signal: controller.signal,
    });
    const ms = Date.now() - start;
    let data: Record<string, unknown> | null = null;
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, ms };
  } catch (err) {
    const ms = Date.now() - start;
    const message =
      err instanceof Error
        ? err.name === 'AbortError'
          ? `Timeout after ${timeoutMs}ms`
          : err.message
        : 'Network error';
    return { ok: false, status: 0, data: null, ms, error: message };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeServer(node: ServerNodeConfig): Promise<ServerProbeResult> {
  const checkedAt = new Date().toISOString();
  const timeoutMs = node.environment === 'local' ? 1800 : 6500;

  const [healthRes, rootRes, googleRes, promptRes] = await Promise.all([
    fetchJsonWithTimeout(`${node.url}/api/health`, timeoutMs),
    fetchJsonWithTimeout(`${node.url}/`, timeoutMs),
    fetchJsonWithTimeout(`${node.url}/api/auth/google-debug`, timeoutMs),
    fetchJsonWithTimeout(`${node.url}/api/blogs/prompts/today`, timeoutMs),
  ]);

  const databaseConnected =
    typeof healthRes.data?.databaseConnected === 'boolean'
      ? healthRes.data.databaseConnected
      : null;

  const apiVersion =
    typeof rootRes.data?.version === 'string' ? rootRes.data.version : null;
  const apiName = typeof rootRes.data?.name === 'string' ? rootRes.data.name : null;
  const uptimeSeconds =
    typeof healthRes.data?.uptime === 'number' ? healthRes.data.uptime : null;
  const googleClientIdConfigured =
    typeof googleRes.data?.googleClientIdConfigured === 'boolean'
      ? googleRes.data.googleClientIdConfigured
      : null;
  const promptEndpointOk = Boolean(
    promptRes.ok && typeof promptRes.data?.prompt === 'string'
  );
  const serverTimestamp =
    typeof healthRes.data?.timestamp === 'string' ? healthRes.data.timestamp : null;

  let healthState: ServerProbeResult['healthState'] = 'down';
  let error: string | null = healthRes.error || null;

  if (healthRes.ok && healthRes.data?.status === 'healthy') {
    if (databaseConnected === false) {
      healthState = 'degraded';
      error = 'API reachable but MongoDB disconnected';
    } else if (healthRes.ms >= 2500 || !promptEndpointOk) {
      healthState = 'degraded';
      if (!promptEndpointOk) error = 'Sub-route /api/blogs/prompts/today failed';
    } else {
      healthState = 'healthy';
    }
  } else if (node.environment === 'local' && healthRes.status === 0) {
    healthState = 'offline_local';
    error = 'Local dev server not running';
  } else if (!error && healthRes.status > 0) {
    error = `HTTP ${healthRes.status}`;
  }

  const historyMap = g.__safeblogServerHistory!;
  const prev = historyMap.get(node.url) || [];
  const nextHistory = [
    ...prev,
    {
      checkedAt,
      latencyMs: healthRes.ms,
      ok: healthState === 'healthy' || healthState === 'degraded',
    },
  ].slice(-20);
  historyMap.set(node.url, nextHistory);

  return {
    ...node,
    healthState,
    httpStatus: healthRes.status || null,
    latencyMs: healthRes.ms,
    databaseConnected,
    apiVersion,
    apiName,
    uptimeSeconds,
    googleClientIdConfigured,
    promptEndpointOk,
    serverTimestamp,
    error,
    checkedAt,
    history: nextHistory,
  };
}

export async function probeAllServers(): Promise<{
  nodes: ServerProbeResult[];
  summary: {
    totalProduction: number;
    healthyProduction: number;
    degradedProduction: number;
    downProduction: number;
    avgLatencyMs: number;
    localRunning: number;
    checkedAt: string;
  };
}> {
  const configured = await getConfiguredServerNodes();
  const nodes = await Promise.all(configured.map((n) => probeServer(n)));

  const prod = nodes.filter((n) => n.environment !== 'local');
  const healthyProd = prod.filter((n) => n.healthState === 'healthy');
  const degradedProd = prod.filter((n) => n.healthState === 'degraded');
  const downProd = prod.filter((n) => n.healthState === 'down');
  const responsiveProd = prod.filter((n) => n.httpStatus && n.httpStatus > 0);
  const avgLatencyMs = responsiveProd.length
    ? Math.round(
        responsiveProd.reduce((acc, n) => acc + n.latencyMs, 0) / responsiveProd.length
      )
    : 0;

  const localRunning = nodes.filter(
    (n) => n.environment === 'local' && (n.healthState === 'healthy' || n.healthState === 'degraded')
  ).length;

  return {
    nodes,
    summary: {
      totalProduction: prod.length,
      healthyProduction: healthyProd.length,
      degradedProduction: degradedProd.length,
      downProduction: downProd.length,
      avgLatencyMs,
      localRunning,
      checkedAt: new Date().toISOString(),
    },
  };
}
