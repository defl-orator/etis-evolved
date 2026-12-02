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

export function resolveEtisUrl(pathOrHref: string): URL {
  if (pathOrHref.startsWith('https://student.psu.ru/')) {
    return new URL(pathOrHref);
  }
  const cleanPath = pathOrHref.replace(/^\/+/, '');
  return new URL(`${ETIS_BASE_URL}/${cleanPath}`);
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
  const url = resolveEtisUrl(pathOrHref);
  return fetch(url.toString(), {
    method: 'GET',
    headers: {
      Cookie: cookieHeader,
      'User-Agent': USER_AGENT,
      Referer: `${ETIS_BASE_URL}/stu.timetable`,
    },
  });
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
