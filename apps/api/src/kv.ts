export interface KvNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list?(options?: {
    prefix?: string;
    cursor?: string;
  }): Promise<{ keys: Array<{ name: string }>; list_complete: boolean; cursor?: string }>;
}

export interface AiBindingLike {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export type WorkerBindings = {
  ETIS_SYNC_KV?: KvNamespaceLike;
  ASSETS?: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };
  AI?: AiBindingLike;
  ADMIN_KEY_HASH?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TG_BIND_SECRET?: string;
  MCP_COOKIE_SECRET?: string;
  SESSION_RELOGIN_SECRET?: string;
  CF_ACCOUNT_ID?: string;
  CF_API_TOKEN?: string;
};

// In-memory fallback для локального Node.js dev-сервера без KV-биндинга
const memorySyncStore = new Map<string, string>();

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA.length === 0 || normA.length !== normB.length) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

export async function kvGet(env: WorkerBindings | undefined, key: string): Promise<string | null> {
  if (env?.ETIS_SYNC_KV) return env.ETIS_SYNC_KV.get(key);
  return memorySyncStore.get(key) ?? null;
}

export async function kvPut(
  env: WorkerBindings | undefined,
  key: string,
  value: string,
  options?: { permanent?: boolean; expirationTtl?: number },
): Promise<void> {
  if (env?.ETIS_SYNC_KV) {
    if (options?.permanent) {
      await env.ETIS_SYNC_KV.put(key, value);
    } else {
      await env.ETIS_SYNC_KV.put(key, value, {
        expirationTtl: options?.expirationTtl ?? 60 * 60 * 24 * 180,
      });
    }
    return;
  }
  memorySyncStore.set(key, value);
}

export async function kvDelete(env: WorkerBindings | undefined, key: string): Promise<void> {
  if (env?.ETIS_SYNC_KV) {
    await env.ETIS_SYNC_KV.delete(key);
    return;
  }
  memorySyncStore.delete(key);
}

export async function kvListKeys(
  env: WorkerBindings | undefined,
  prefix: string,
): Promise<string[]> {
  if (env?.ETIS_SYNC_KV?.list) {
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await env.ETIS_SYNC_KV.list({ prefix, cursor });
      for (const k of page.keys) keys.push(k.name);
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return keys;
  }
  return Array.from(memorySyncStore.keys()).filter((k) => k.startsWith(prefix));
}
