/// <reference types="astro/client" />

declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
  export class DurableObject<Env = Record<string, unknown>> {
    protected ctx: {
      waitUntil(promise: Promise<unknown>): void;
      passThroughOnException(): void;
    };
    protected env: Env;
    constructor(ctx: unknown, env: Env);
  }
}

interface DurableObjectStub {
  fetch(request: Request): Promise<Response>;
}

interface DurableObjectNamespace<T = unknown> {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStub;
}

interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}
