import * as cheerio from 'cheerio';
import { decodeWindows1251, encodeWindows1251Form } from '@etis-pwa/core';

export const ETIS_BASE_URL = 'https://student.psu.ru/pls/stu_cus_et';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface EtisLoginResult {
  ok: boolean;
  cookieHeader?: string;
  error?: string;
}

function extractCookies(headers: Headers): string {
  const rawList: string[] =
    typeof (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie === 'function'
      ? (headers as Headers & { getSetCookie: () => string[] }).getSetCookie()
      : headers.get('set-cookie')
        ? [headers.get('set-cookie')!]
        : [];

  const pairs = rawList
    .map((line) => line.split(';')[0]?.trim())
    .filter((pair): pair is string => Boolean(pair && pair.includes('=')));

  return pairs.join('; ');
}

export async function loginToEtis(username: string, password: string): Promise<EtisLoginResult> {
  const body = encodeWindows1251Form({
    p_redirect: '/stu.blank_page',
    p_username: username.trim(),
    p_password: password.trim(),
  });

  const res = await fetch(`${ETIS_BASE_URL}/stu.login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT,
      Origin: 'https://student.psu.ru',
      Referer: `${ETIS_BASE_URL}/stu.login`,
    },
    body,
    redirect: 'manual',
  });

  const cookieHeader = extractCookies(res.headers);

  if (!cookieHeader) {
    const html = decodeWindows1251(await res.arrayBuffer());
    const $ = cheerio.load(html);
    const etisError = $('.error_message').text().replace(/\s+/g, ' ').trim();
    return {
      ok: false,
      error: etisError || 'Неверный логин или пароль ЕТИС',
    };
  }

  return { ok: true, cookieHeader };
}

const ETIS_ALLOWED_ORIGIN = 'https://student.psu.ru';

export function resolveEtisUrl(pathOrHref: string): URL {
  const raw = pathOrHref.trim();
  if (!raw || raw.includes('..') || /[\r\n\0]/.test(raw)) {
    throw new Error('Недопустимый адрес ресурса ЕТИС');
  }

  let url: URL;
  if (/^https?:\/\//i.test(raw)) {
    url = new URL(raw);
  } else if (raw.startsWith('/')) {
    url = new URL(raw, ETIS_ALLOWED_ORIGIN);
  } else {
    url = new URL(`${ETIS_BASE_URL}/${raw}`);
  }

  if (url.origin !== ETIS_ALLOWED_ORIGIN || url.username || url.password) {
    throw new Error('Разрешены только запросы к student.psu.ru');
  }
  if (!url.pathname.startsWith('/pls/')) {
    throw new Error('Недопустимый путь на сервере student.psu.ru');
  }
  return url;
}

export async function fetchEtisPage(
  pathOrHref: string,
  cookieHeader: string,
  params?: Record<string, string | number | undefined>,
): Promise<{ html: string; unauthorized: boolean }> {
  const url = resolveEtisUrl(pathOrHref);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
  }

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      Cookie: cookieHeader,
      'User-Agent': USER_AGENT,
      Referer: `${ETIS_BASE_URL}/stu.timetable`,
    },
    redirect: 'manual',
  });

  const location = res.headers.get('location') ?? '';
  if (res.status >= 300 && res.status < 400 && location.includes('stu.login')) {
    return { html: '', unauthorized: true };
  }

  const html = decodeWindows1251(await res.arrayBuffer());
  const unauthorized =
    (html.includes('name="p_username"') && html.includes('name="p_password"')) ||
    html.includes('action="stu.login"');

  return { html, unauthorized };
}

export async function fetchEtisBinary(
  pathOrHref: string,
  cookieHeader: string,
): Promise<Response> {
  let currentUrl = resolveEtisUrl(pathOrHref);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(currentUrl.toString(), {
      method: 'GET',
      headers: {
        Cookie: cookieHeader,
        'User-Agent': USER_AGENT,
        Referer: `${ETIS_BASE_URL}/stu.timetable`,
      },
      redirect: 'manual',
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return res;
      const nextUrl = new URL(location, currentUrl);
      if (nextUrl.origin !== ETIS_ALLOWED_ORIGIN || !nextUrl.pathname.startsWith('/pls/')) {
        throw new Error('Запрещённый редирект при загрузке файла');
      }
      currentUrl = nextUrl;
      continue;
    }
    return res;
  }
  throw new Error('Слишком много редиректов при загрузке файла');
}

export async function postEtisForm(
  pathOrHref: string,
  cookieHeader: string | null,
  fields: Record<string, string>,
): Promise<{ html: string; unauthorized: boolean; status: number; updatedCookie?: string }> {
  const url = resolveEtisUrl(pathOrHref);
  const body = encodeWindows1251Form(fields);

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': USER_AGENT,
    Origin: 'https://student.psu.ru',
    Referer: `${ETIS_BASE_URL}/stu.timetable`,
  };
  if (cookieHeader) {
    headers.Cookie = cookieHeader;
  }

  const res = await fetch(url.toString(), {
    method: 'POST',
    headers,
    body,
    redirect: 'manual',
  });

  const location = res.headers.get('location') ?? '';
  if (res.status >= 300 && res.status < 400 && location.includes('stu.login')) {
    return { html: '', unauthorized: true, status: res.status };
  }

  const html = decodeWindows1251(await res.arrayBuffer());
  const unauthorized =
    Boolean(cookieHeader) &&
    ((html.includes('name="p_username"') && html.includes('name="p_password"')) ||
      html.includes('action="stu.login"'));

  const fresh = extractCookies(res.headers);
  return {
    html,
    unauthorized,
    status: res.status,
    updatedCookie: fresh && cookieHeader ? mergeCookieHeaders(cookieHeader, fresh) : undefined,
  };
}

function mergeCookieHeaders(existing: string, incoming: string): string {
  if (!incoming) return existing;
  const map = new Map<string, string>();
  for (const source of [existing, incoming]) {
    for (const part of source.split(';')) {
      const trimmed = part.trim();
      const idx = trimmed.indexOf('=');
      if (idx > 0) {
        map.set(trimmed.slice(0, idx).trim(), trimmed.slice(idx + 1).trim());
      }
    }
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export async function pingEtisSession(
  cookieHeader: string,
): Promise<{ alive: boolean; updatedCookie?: string }> {
  const res = await fetch(`${ETIS_BASE_URL}/stu.blank_page`, {
    method: 'GET',
    headers: {
      Cookie: cookieHeader,
      'User-Agent': USER_AGENT,
      Referer: `${ETIS_BASE_URL}/stu.timetable`,
    },
    redirect: 'manual',
  });

  const location = res.headers.get('location') ?? '';
  if (res.status >= 300 && res.status < 400 && location.includes('stu.login')) {
    return { alive: false };
  }

  const html = decodeWindows1251(await res.arrayBuffer());
  const unauthorized =
    (html.includes('name="p_username"') && html.includes('name="p_password"')) ||
    html.includes('action="stu.login"');

  if (unauthorized) {
    return { alive: false };
  }

  const fresh = extractCookies(res.headers);
  return {
    alive: true,
    updatedCookie: fresh ? mergeCookieHeaders(cookieHeader, fresh) : undefined,
  };
}

export async function logoutFromEtis(cookieHeader: string): Promise<void> {
  await fetch(`${ETIS_BASE_URL}/stu.logout`, {
    method: 'GET',
    headers: {
      Cookie: cookieHeader,
      'User-Agent': USER_AGENT,
    },
    redirect: 'manual',
  }).catch(() => {});
}

export async function fetchPublicEtisPage(
  pathOrHref: string,
  params?: Record<string, string | number | undefined>,
): Promise<string> {
  const url = pathOrHref.startsWith('http')
    ? new URL(pathOrHref)
    : new URL(`https://student.psu.ru/pls/stu_cus_et/${pathOrHref.replace(/^\/+/, '')}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
  }
  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  return decodeWindows1251(await res.arrayBuffer());
}
