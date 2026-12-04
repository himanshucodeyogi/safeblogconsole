import { DurableObject } from 'cloudflare:workers';
import { handle } from '@astrojs/cloudflare/handler';

interface ConsoleEnv {
  CONSOLE_DO: DurableObjectNamespace<SafeBlogConsoleDO>;
  ASSETS: Fetcher;
  [key: string]: unknown;
}

function syncEnvToProcess(env: Record<string, unknown>) {
  (globalThis as Record<string, unknown>).__safeblogConsoleEnv = env;
  const proc = (globalThis as { process?: { env?: Record<string, string> } }).process;
  if (proc && proc.env) {
    for (const [k, v] of Object.entries(env)) {
      if (typeof v === 'string' && !proc.env[k]) {
        proc.env[k] = v;
      }
    }
  }
}

export class SafeBlogConsoleDO extends DurableObject<ConsoleEnv> {
  async fetch(request: Request): Promise<Response> {
    syncEnvToProcess(this.env as unknown as Record<string, unknown>);
    return handle(request, this.env as never, this.ctx as never);
  }
}

// Bump this name after every deployment that changes routes/server code.
// Cloudflare keeps an existing DO instance pinned to the version it was first
// created with, so the same name would keep serving the previous build.
const DO_INSTANCE_NAME = 'safeblog-console-v3';

export default {
  async fetch(request: Request, env: ConsoleEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Serve static assets directly from Cloudflare edge CDN without a DO hop
    if (
      url.pathname.startsWith('/_astro/') ||
      url.pathname === '/app-logo.png' ||
      url.pathname === '/favicon.svg'
    ) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) {
        return assetRes;
      }
    }

    const id = env.CONSOLE_DO.idFromName(DO_INSTANCE_NAME);
    const stub = env.CONSOLE_DO.get(id);
    return stub.fetch(request);
  },
};
