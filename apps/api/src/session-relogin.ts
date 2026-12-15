import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  fetchEtisBinary,
  fetchEtisPage,
  loginToEtis,
  postEtisForm,
} from './etis-client.ts';
import type { WorkerBindings } from './kv.ts';
import { syncMcpTokenCookieIfPresent } from './mcp.ts';

export const SESSION_COOKIE = 'etis_session';
export const RELOGIN_COOKIE = 'etis_relogin';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 14; // 14 дней
const RELOGIN_MAX_AGE_SEC = 60 * 60 * 24 * 180; // 180 дней

type ApiContext = Context<{ Bindings: WorkerBindings }>;

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function getSessionReloginSecret(env: WorkerBindings | undefined): string {
  return (
    env?.SESSION_RELOGIN_SECRET?.trim() ||
    env?.MCP_COOKIE_SECRET?.trim() ||
    env?.TELEGRAM_WEBHOOK_SECRET?.trim() ||
    env?.ADMIN_KEY_HASH?.trim() ||
    ''
  );
}

async function deriveSessionReloginKey(secret: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HKDF' },
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      info: enc.encode('etis-evolved-web-relogin-v1'),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptSessionCredentials(
  secret: string,
  login: string,
  password: string,
): Promise<string> {
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveSessionReloginKey(secret, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify({ l: login.trim(), p: password }));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return `v1.${bytesToBase64(salt)}.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptSessionCredentials(
  secret: string,
  blob: string,
): Promise<{ login: string; password: string } | null> {
  try {
    const parts = blob.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const salt = base64ToBytes(parts[1]);
    const iv = base64ToBytes(parts[2]);
    const cipher = base64ToBytes(parts[3]);
    const key = await deriveSessionReloginKey(secret, salt);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipher as BufferSource,
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as {
      l?: unknown;
      p?: unknown;
    };
    if (typeof parsed.l !== 'string' || typeof parsed.p !== 'string') return null;
    if (!parsed.l.trim() || !parsed.p) return null;
    return { login: parsed.l.trim(), password: parsed.p };
  } catch {
    return null;
  }
}

export function readSessionCookie(c: ApiContext): string | null {
  const raw = getCookie(c, SESSION_COOKIE);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function setSessionCookie(c: ApiContext, cookieHeader: string): void {
  setCookie(c, SESSION_COOKIE, encodeURIComponent(cookieHeader), {
    httpOnly: true,
    sameSite: 'Lax',
    secure: c.req.url.startsWith('https://'),
    path: '/',
    maxAge: SESSION_MAX_AGE_SEC,
  });
}

export function hasReloginCookie(c: ApiContext): boolean {
  const raw = getCookie(c, RELOGIN_COOKIE);
  return Boolean(raw && raw.startsWith('v1.'));
}

export async function setReloginCookie(
  c: ApiContext,
  login: string,
  password: string,
): Promise<boolean> {
  const secret = getSessionReloginSecret(c.env);
  if (!secret) return false;
  const blob = await encryptSessionCredentials(secret, login, password);
  setCookie(c, RELOGIN_COOKIE, blob, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: c.req.url.startsWith('https://'),
    path: '/',
    maxAge: RELOGIN_MAX_AGE_SEC,
  });
  return true;
}

export function clearReloginCookie(c: ApiContext): void {
  deleteCookie(c, RELOGIN_COOKIE, { path: '/' });
}

export async function tryAutoRelogin(c: ApiContext): Promise<string | null> {
  const secret = getSessionReloginSecret(c.env);
  const blob = getCookie(c, RELOGIN_COOKIE);
  if (!secret || !blob) return null;

  const creds = await decryptSessionCredentials(secret, blob);
  if (!creds) {
    clearReloginCookie(c);
    return null;
  }

  const res = await loginToEtis(creds.login, creds.password);
  if (!res.ok || !res.cookieHeader) {
    // Пароль изменился или стал невалидным — удаляем куку, чтобы не спамить ЕТИС
    clearReloginCookie(c);
    return null;
  }

  setSessionCookie(c, res.cookieHeader);
  await syncMcpTokenCookieIfPresent(c, res.cookieHeader).catch(() => {});
  return res.cookieHeader;
}

export async function resolveActiveSession(c: ApiContext): Promise<string | null> {
  const existing = readSessionCookie(c);
  if (existing) return existing;
  return tryAutoRelogin(c);
}

export async function fetchEtisPageWithRelogin(
  c: ApiContext,
  pathOrHref: string,
  params?: Record<string, string | number | undefined>,
): Promise<{ html: string; unauthorized: boolean; missingSession?: boolean }> {
  let session = readSessionCookie(c);
  let attemptedRelogin = false;

  if (!session) {
    session = await tryAutoRelogin(c);
    attemptedRelogin = true;
    if (!session) {
      return { html: '', unauthorized: true, missingSession: true };
    }
  }

  let res = await fetchEtisPage(pathOrHref, session, params);
  if (res.unauthorized && !attemptedRelogin) {
    const fresh = await tryAutoRelogin(c);
    if (fresh) {
      res = await fetchEtisPage(pathOrHref, fresh, params);
    }
  }

  if (res.unauthorized) {
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
  }
  return res;
}

export async function postEtisFormWithRelogin(
  c: ApiContext,
  pathOrHref: string,
  fields: Record<string, string>,
): Promise<{
  html: string;
  unauthorized: boolean;
  status: number;
  updatedCookie?: string;
  missingSession?: boolean;
}> {
  let session = readSessionCookie(c);
  let attemptedRelogin = false;

  if (!session) {
    session = await tryAutoRelogin(c);
    attemptedRelogin = true;
    if (!session) {
      return { html: '', unauthorized: true, status: 401, missingSession: true };
    }
  }

  let res = await postEtisForm(pathOrHref, session, fields);
  if (res.unauthorized && !attemptedRelogin) {
    const fresh = await tryAutoRelogin(c);
    if (fresh) {
      res = await postEtisForm(pathOrHref, fresh, fields);
    }
  }

  if (res.unauthorized) {
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
  }
  return res;
}

export async function fetchEtisBinaryWithRelogin(
  c: ApiContext,
  pathOrHref: string,
): Promise<{ response: Response | null; unauthorized: boolean }> {
  let session = readSessionCookie(c);
  let attemptedRelogin = false;

  if (!session) {
    session = await tryAutoRelogin(c);
    attemptedRelogin = true;
    if (!session) {
      return { response: null, unauthorized: true };
    }
  }

  let res = await fetchEtisBinary(pathOrHref, session);
  const location = res.headers.get('location') ?? '';
  const isLoginRedirect = res.status >= 300 && res.status < 400 && location.includes('stu.login');
  if (isLoginRedirect && !attemptedRelogin) {
    const fresh = await tryAutoRelogin(c);
    if (fresh) {
      res = await fetchEtisBinary(pathOrHref, fresh);
    }
  }
  return { response: res, unauthorized: false };
}
