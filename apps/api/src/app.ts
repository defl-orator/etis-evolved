import * as cheerio from 'cheerio';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  formatAppDocumentTitle,
  parseAbsencesPage,
  parseAnnounces,
  parseGenericEtisPage,
  parseMarksDiplomaPage,
  parseMarksRatingPage,
  parseMenu,
  parseMessagesPage,
  parsePersonalRecords,
  parsePointUpdates,
  parseSessionHistory,
  parseSessionMarks,
  parseTeachPlan,
  parseTeachPlanDetails,
  parseTimeTable,
  resolveAppRouteFromPath,
  resolveAppSubRouteFromPath,
} from '@etis-pwa/core';
import {
  fetchEtisBinary,
  fetchEtisPage,
  loginToEtis,
  logoutFromEtis,
  pingEtisSession,
  postEtisForm,
} from './etis-client.ts';
import { registerExtensionRoutes, type WorkerBindings } from './extensions.ts';
import { registerMcpRoutes, syncMcpTokenCookieIfPresent } from './mcp.ts';
import { registerTelegramRoutes } from './telegram.ts';
import { registerTranslateRoutes } from './translate.ts';

const SESSION_COOKIE = 'etis_session';

const PAGE_ID_TO_ETIS: Record<string, { path: string; title: string }> = {
  teachers: { path: 'stu.teachers', title: 'Преподаватели' },
  feedback: { path: 'est_pkg.show_list', title: 'Обратная связь' },
  attendance: { path: 'stu.absence', title: 'Пропущенные занятия' },
  'visits-journal': { path: 'stu_jour.group_tt', title: 'Журнал посещений' },
  'pe-slots': { path: 'stu_phs.show_slots', title: 'Запись на физкультуру' },
  library: { path: 'stu.library', title: 'Библиотека' },
  resources: { path: 'stu.electr', title: 'Электронные ресурсы' },
  advice: { path: 'stu_plus.advice', title: 'Рекомендации и советы' },
  'edu-standard': { path: 'stu.ses', title: 'Образовательный стандарт' },
  about: { path: 'stu.about', title: 'О ресурсе' },
  orders: { path: 'stu.orders', title: 'Приказы' },
  certificates: { path: 'cert_pkg.stu_certif', title: 'Заказ справок' },
  contracts: { path: 'stu_pay.contract_list', title: 'Договоры' },
  'blank-forms': { path: 'stu_plus.blank_forms', title: 'Бланки форм и документов' },
  portfolio: { path: 'stu.sc_portfolio', title: 'Портфолио' },
  'term-test': { path: 'stu.term_test', title: 'Анкетирование по семестру' },
  surveys: { path: 'stu.special_est_list', title: 'Опросы' },
  'change-password': { path: 'stu.change_pass_form', title: 'Смена пароля' },
  'change-email': { path: 'stu_email_pkg.change_email', title: 'Указать email' },
  'personal-records': { path: 'stu.change_pr_page', title: 'Смена личной записи' },
  'schedule-detail': { path: 'stu.schedule_detail', title: 'Подробное расписание' },
};

export const app = new Hono<{ Bindings: WorkerBindings }>();

const ALLOWED_ORIGINS = new Set([
  'https://etisevolved.ru',
  'https://www.etisevolved.ru',
  'https://etis-evolved.defl-orator.workers.dev',
]);

function isLocalRequestUrl(reqUrl: string): boolean {
  try {
    const { hostname } = new URL(reqUrl);
    return hostname === 'localhost' || hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function isTrustedOrigin(origin: string | undefined, reqUrl: string): string {
  if (!origin) return '';
  if (ALLOWED_ORIGINS.has(origin)) return origin;
  if (isLocalRequestUrl(reqUrl) && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return origin;
  }
  return '';
}

const APP_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; frame-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'";

/* ==================== ЛЁГКИЙ IN-MEMORY RATE LIMITER ==================== */
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(bucketKey: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(bucketKey);
  if (!entry || now >= entry.resetAt) {
    if (rateBuckets.size > 2000) {
      for (const [k, v] of rateBuckets) {
        if (now >= v.resetAt) rateBuckets.delete(k);
      }
    }
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function getClientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return (
    c.req.header('cf-connecting-ip') ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

app.use('*', async (c, next) => {
  await next();
  c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  c.header('Cross-Origin-Opener-Policy', 'same-origin');
  if (!c.res.headers.has('Content-Security-Policy')) {
    c.header('Content-Security-Policy', APP_CSP);
  }
  try {
    const host = new URL(c.req.url).hostname.toLowerCase();
    if (host.endsWith('.workers.dev')) {
      c.header('X-Robots-Tag', 'noindex, nofollow');
    }
  } catch {
    // ignore invalid URL
  }
});

app.use(
  '/api/*',
  cors({
    origin: (origin, c) => isTrustedOrigin(origin, c.req.url),
    credentials: true,
    allowHeaders: ['Content-Type', 'X-Admin-Key'],
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  }),
);

app.use('/api/*', async (c, next) => {
  const path = c.req.path;
  const method = c.req.method;
  const ip = getClientIp(c);

  // Defense-in-depth CSRF-проверка для мутирующих запросов с браузерными заголовками (кроме Telegram webhook)
  if (
    (method === 'POST' || method === 'PUT' || method === 'DELETE') &&
    path !== '/api/tg/webhook'
  ) {
    const secFetchSite = c.req.header('sec-fetch-site')?.toLowerCase();
    const origin = c.req.header('origin')?.trim();
    let reqOrigin = '';
    try {
      reqOrigin = new URL(c.req.url).origin;
    } catch {
      reqOrigin = '';
    }
    const originTrusted = Boolean(
      origin && (origin === reqOrigin || isTrustedOrigin(origin, c.req.url)),
    );
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      if (!originTrusted) {
        return c.json({ ok: false, error: 'Запрос отклонён политикой безопасности (CSRF)' }, 403);
      }
    }
    // Приватные/WebView-браузеры (Lightning, FOSS и др.) могут слать Origin: null на same-origin POST
    if (origin && origin !== 'null' && !originTrusted) {
      return c.json({ ok: false, error: 'Недопустимый источник запроса' }, 403);
    }
  }

  let rule: { key: string; limit: number; windowMs: number } | null = null;
  if (method === 'POST' && path === '/api/auth/login') {
    rule = { key: `login:${ip}`, limit: 20, windowMs: 5 * 60_000 };
  } else if (method === 'POST' && path === '/api/auth/recover') {
    rule = { key: `recover:${ip}`, limit: 10, windowMs: 10 * 60_000 };
  } else if (path === '/api/ics/fetch') {
    rule = { key: `ics:${ip}`, limit: 20, windowMs: 60_000 };
  } else if ((method === 'PUT' || method === 'DELETE') && path.startsWith('/api/sync/')) {
    rule = { key: `sync-write:${ip}`, limit: 60, windowMs: 60_000 };
  } else if (method === 'GET' && path.startsWith('/api/sync/')) {
    rule = { key: `sync-read:${ip}`, limit: 60, windowMs: 60_000 };
  } else if (path === '/api/admin/verify') {
    rule = { key: `admin-verify:${ip}`, limit: 15, windowMs: 10 * 60_000 };
  } else if (path.startsWith('/api/admin/')) {
    rule = { key: `admin:${ip}`, limit: 60, windowMs: 10 * 60_000 };
  } else if (method === 'POST' && path.startsWith('/api/telemetry/')) {
    rule = { key: `telemetry:${ip}`, limit: 30, windowMs: 60_000 };
  } else if (method === 'POST' && path === '/api/translate') {
    rule = { key: `translate:${ip}`, limit: 60, windowMs: 60_000 };
  } else if (method === 'POST' && path === '/api/mcp/token') {
    rule = { key: `mcp-token-write:${ip}`, limit: 10, windowMs: 5 * 60_000 };
  } else if ((method === 'POST' || method === 'DELETE') && path.startsWith('/api/mcp/token')) {
    rule = { key: `mcp-token-manage:${ip}`, limit: 20, windowMs: 5 * 60_000 };
  }

  if (rule && !checkRateLimit(rule.key, rule.limit, rule.windowMs)) {
    c.header('Retry-After', String(Math.ceil(rule.windowMs / 1000)));
    return c.json({ ok: false, error: 'Слишком много запросов. Попробуйте позже.' }, 429);
  }
  await next();
});

app.use('/mcp', async (c, next) => {
  if (c.req.method === 'POST') {
    const ip = getClientIp(c);
    if (!checkRateLimit(`mcp-rpc:${ip}`, 60, 60_000)) {
      c.header('Retry-After', '60');
      return c.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32005, message: 'Rate limit exceeded. Try again later.' },
        },
        429,
      );
    }
  }
  await next();
});

registerExtensionRoutes(app);
registerMcpRoutes(app);
registerTelegramRoutes(app);
registerTranslateRoutes(app);

function readSession(c: Parameters<typeof getCookie>[0]): string | null {
  const raw = getCookie(c, SESSION_COOKIE);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    service: 'etis-evolved-api',
    timestamp: new Date().toISOString(),
  }),
);

app.get('/api/auth/me', async (c) => {
  const session = readSession(c);
  if (!session) {
    return c.json({ ok: false, authenticated: false, error: 'Не авторизован' }, 401);
  }

  try {
    const { html, unauthorized } = await fetchEtisPage('stu.timetable', session);
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, authenticated: false, error: 'Сессия ЕТИС истекла' }, 401);
    }

    const student = parseMenu(html);
    return c.json({ ok: true, authenticated: true, data: { student } });
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : 'Ошибка соединения с student.psu.ru' },
      502,
    );
  }
});

app.post('/api/auth/login', async (c) => {
  const body: { username?: string; password?: string } = await c.req
    .json<{ username?: string; password?: string }>()
    .catch(() => ({}));

  if (!body.username?.trim() || !body.password?.trim()) {
    return c.json({ ok: false, error: 'Введите email и пароль' }, 400);
  }

  try {
    const result = await loginToEtis(body.username, body.password);
    if (!result.ok || !result.cookieHeader) {
      return c.json({ ok: false, error: result.error ?? 'Ошибка авторизации' }, 401);
    }

    setCookie(c, SESSION_COOKIE, encodeURIComponent(result.cookieHeader), {
      httpOnly: true,
      sameSite: 'Lax',
      secure: c.req.url.startsWith('https://'),
      path: '/',
      maxAge: 60 * 60 * 24 * 14,
    });

    const page = await fetchEtisPage('stu.timetable', result.cookieHeader);
    const student = page.unauthorized ? null : parseMenu(page.html);
    await syncMcpTokenCookieIfPresent(c, result.cookieHeader, student?.name);

    return c.json({ ok: true, data: { student } });
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : 'Нет связи с сервером student.psu.ru' },
      502,
    );
  }
});

app.post('/api/auth/keepalive', async (c) => {
  const session = readSession(c);
  if (!session) {
    return c.json({ ok: false, alive: false, error: 'Сессия ЕТИС истекла' }, 401);
  }

  try {
    const { alive, updatedCookie } = await pingEtisSession(session);
    if (!alive) {
      return c.json({ ok: false, alive: false, error: 'Сессия ЕТИС истекла' }, 401);
    }

    const freshCookie = updatedCookie ?? session;
    setCookie(c, SESSION_COOKIE, encodeURIComponent(freshCookie), {
      httpOnly: true,
      sameSite: 'Lax',
      secure: c.req.url.startsWith('https://'),
      path: '/',
      maxAge: 60 * 60 * 24 * 14,
    });
    await syncMcpTokenCookieIfPresent(c, freshCookie);

    return c.json({ ok: true, data: { alive: true } });
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : 'Нет связи с student.psu.ru' },
      502,
    );
  }
});

app.post('/api/auth/logout', async (c) => {
  const session = readSession(c);
  if (session) await logoutFromEtis(session);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

app.post('/api/auth/recover', async (c) => {
  const body = await c.req.json<{ email?: string }>().catch(() => ({} as { email?: string }));
  const email = body.email?.trim() ?? '';
  if (!email) {
    return c.json({ ok: false, error: 'Введите email для восстановления пароля' }, 400);
  }
  try {
    const { html } = await postEtisForm('stu_email_pkg.send_r_email', null, {
      p_step: '1',
      p_email: email,
    });
    const $ = cheerio.load(html);
    const errText = $('.error_message').text().replace(/\s+/g, ' ').trim();
    if (errText) {
      return c.json({ ok: false, error: errText }, 400);
    }
    return c.json({
      ok: true,
      data: { message: 'Инструкция для восстановления пароля отправлена на указанный email.' },
    });
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : 'Ошибка соединения с student.psu.ru' },
      502,
    );
  }
});

app.get('/api/timetable', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const week = c.req.query('week');
  const cons = c.req.query('cons') ?? 'y';

  try {
    const { html, unauthorized } = await fetchEtisPage('stu.timetable', session, {
      p_week: week,
      p_cons: cons,
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }

    return c.json({
      ok: true,
      data: {
        timetable: parseTimeTable(html),
        student: parseMenu(html),
      },
    });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

/* ==================== ОЦЕНКИ (ВСЕ 4 РЕЖИМА: current, session, rating, diplom) ==================== */
app.get('/api/marks', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const term = c.req.query('term');
  try {
    const { html, unauthorized } = await fetchEtisPage('stu.signs', session, {
      p_mode: 'current',
      p_term: term,
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    return c.json({ ok: true, data: parseSessionMarks(html) });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

app.get('/api/marks/history', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  try {
    const { html, unauthorized } = await fetchEtisPage('stu.signs', session, {
      p_mode: 'session',
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    return c.json({ ok: true, data: parseSessionHistory(html) });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

app.get('/api/marks/rating', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const term = c.req.query('term');
  try {
    const { html, unauthorized } = await fetchEtisPage('stu.signs', session, {
      p_mode: 'rating',
      p_term: term,
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    return c.json({ ok: true, data: parseMarksRatingPage(html) });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

app.get('/api/marks/diploma', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  try {
    const { html, unauthorized } = await fetchEtisPage('stu.signs', session, {
      p_mode: 'diplom',
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    return c.json({ ok: true, data: parseMarksDiplomaPage(html) });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

app.get('/api/marks/updates', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const targetUrl = c.req.query('url');
  if (!targetUrl) return c.json({ ok: false, error: 'Не указан url истории баллов' }, 400);

  try {
    const { html, unauthorized } = await fetchEtisPage(targetUrl, session);
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    return c.json({ ok: true, data: parsePointUpdates(html) });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

/* ==================== УЧЕБНЫЙ ПЛАН (все подвкладки) ==================== */
app.get('/api/teach-plan', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const mode = c.req.query('mode') ?? 'short';
  let path = 'stu.teach_plan';
  let params: Record<string, string | undefined> | undefined = { p_mode: mode };

  if (mode === 'fcl') {
    path = 'stu.fcl_choice';
    params = undefined;
  } else if (mode === 'ebl') {
    path = 'ebl_stu.ebl_choice';
    params = undefined;
  } else if (mode === 'choose_dis') {
    path = 'stu.teach_plan';
    params = { p_mode: 'choose_dis' };
  }

  try {
    const { html, unauthorized } = await fetchEtisPage(path, session, params);
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }

    const extra = parseTeachPlanDetails(html, mode);

    if (mode === 'short') {
      return c.json({
        ok: true,
        data: {
          mode,
          semesters: parseTeachPlan(html),
          extra,
          generic: parseGenericEtisPage(html, 'Мой учебный план'),
        },
      });
    }

    return c.json({
      ok: true,
      data: {
        mode,
        semesters: [],
        extra,
        generic: parseGenericEtisPage(html, 'Мой учебный план'),
      },
    });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

/* ==================== ОБЪЯВЛЕНИЯ И СООБЩЕНИЯ ==================== */
app.get('/api/announces', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  try {
    let page = await fetchEtisPage('stu.announce', session);
    if (page.unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    let items = parseAnnounces(page.html);
    if (items.length === 0) {
      page = await fetchEtisPage('stu_ann.announces', session);
      if (!page.unauthorized) items = parseAnnounces(page.html);
    }
    return c.json({ ok: true, data: items });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

app.get('/api/messages', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const pageParam = c.req.query('page');
  try {
    const { html, unauthorized } = await fetchEtisPage('stu.teacher_notes', session, {
      p_page: pageParam,
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    return c.json({ ok: true, data: parseMessagesPage(html) });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

app.post('/api/messages/reply', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const body = await c.req
    .json<{ answerID?: string; content?: string }>()
    .catch(() => ({} as { answerID?: string; content?: string }));
  const answerID = body.answerID?.trim() ?? '';
  const content = body.content?.trim() ?? '';
  if (!answerID || !content) {
    return c.json({ ok: false, error: 'Введите текст ответа' }, 400);
  }

  try {
    const { html, unauthorized } = await postEtisForm('stu.send_reply', session, {
      p_anv_id: answerID,
      p_msg_txt: content,
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    const $ = cheerio.load(html);
    const errText = $('.error_message').text().replace(/\s+/g, ' ').trim();
    if (errText) {
      return c.json({ ok: false, error: errText }, 400);
    }
    return c.json({ ok: true, data: { sent: true } });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка отправки ответа' }, 502);
  }
});

app.get('/api/absences', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const term = c.req.query('term');
  try {
    const { html, unauthorized } = await fetchEtisPage('stu.absence', session, {
      p_term: term,
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    return c.json({ ok: true, data: parseAbsencesPage(html) });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

/* ==================== ЛИЧНЫЕ ЗАПИСИ И НАСТРОЙКИ АККАУНТА (POST из ETIS-mobile) ==================== */
app.get('/api/personal-records', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  try {
    const { html, unauthorized } = await fetchEtisPage('stu.change_pr_page', session);
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    return c.json({ ok: true, data: parsePersonalRecords(html) });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

app.post('/api/personal-records/switch', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const body = await c.req.json<{ id?: string }>().catch(() => ({} as { id?: string }));
  const id = body.id?.trim();
  if (!id) return c.json({ ok: false, error: 'Не указан ID личной записи' }, 400);

  try {
    const { unauthorized } = await fetchEtisPage('stu.change_pr', session, { p_pr_id: id });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    const page = await fetchEtisPage('stu.timetable', session);
    const student = page.unauthorized ? null : parseMenu(page.html);
    return c.json({ ok: true, data: { switched: true, student } });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка переключения записи' }, 502);
  }
});

app.post('/api/account/password', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const body = await c.req
    .json<{ oldPassword?: string; newPassword?: string }>()
    .catch(() => ({} as { oldPassword?: string; newPassword?: string }));
  const oldPassword = body.oldPassword?.trim() ?? '';
  const newPassword = body.newPassword?.trim() ?? '';
  if (!oldPassword || !newPassword) {
    return c.json({ ok: false, error: 'Заполните старый и новый пароль' }, 400);
  }

  try {
    const { html, unauthorized } = await postEtisForm('stu.change_pass', session, {
      p_old: oldPassword,
      p_new: newPassword,
      p_new_confirm: newPassword,
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    const $ = cheerio.load(html);
    const errText = $('.error_message').text().replace(/\s+/g, ' ').trim();
    if (errText) {
      return c.json({ ok: false, error: errText }, 400);
    }
    return c.json({ ok: true, data: { message: 'Пароль успешно изменён' } });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка смены пароля' }, 502);
  }
});

app.post('/api/account/email', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const body = await c.req.json<{ email?: string }>().catch(() => ({} as { email?: string }));
  const email = body.email?.trim() ?? '';
  if (!email) {
    return c.json({ ok: false, error: 'Введите корректный email' }, 400);
  }

  try {
    const { html, unauthorized } = await postEtisForm('stu_email_pkg.change_email', session, {
      p_step: '1',
      p_email: email,
    });
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    const $ = cheerio.load(html);
    const errText = $('.error_message').text().replace(/\s+/g, ' ').trim();
    if (errText) {
      return c.json({ ok: false, error: errText }, 400);
    }
    return c.json({ ok: true, data: { message: 'Запрос на смену email отправлен. Проверьте почту для подтверждения.' } });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка смены email' }, 502);
  }
});

const BLOCKED_GENERIC_ETIS_PATHS_RE =
  /(?:^|\/)(?:stu\.logout|stu\.change_pr|stu\.change_pass|stu\.send_reply|stu_email_pkg\.)/i;

/* ==================== УНИВЕРСАЛЬНЫЙ ПРОКСИ ДЛЯ ВСЕХ ОСТАЛЬНЫХ ВКЛАДОК ЕТИС ==================== */
app.get('/api/page/:pageId', async (c) => {
  const session = readSession(c);
  if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

  const pageId = c.req.param('pageId');
  const customHref = c.req.query('href')?.trim();
  const mapping = PAGE_ID_TO_ETIS[pageId];

  if (customHref && BLOCKED_GENERIC_ETIS_PATHS_RE.test(customHref.split('?')[0])) {
    return c.json({ ok: false, error: 'Недопустимый раздел ЕТИС для GET-прокси' }, 400);
  }

  const targetPath = customHref || mapping?.path;
  if (!targetPath) {
    return c.json({ ok: false, error: `Неизвестный раздел: ${pageId}` }, 404);
  }

  try {
    const { html, unauthorized } = await fetchEtisPage(targetPath, session);
    if (unauthorized) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
    }
    return c.json({
      ok: true,
      data: parseGenericEtisPage(html, mapping?.title ?? 'Раздел ЕТИС'),
    });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка ЕТИС' }, 502);
  }
});

/* ==================== ПРОКСИ СКАЧИВАНИЯ ФАЙЛОВ ИЗ ЕТИС ==================== */
const SAFE_INLINE_MIME_PREFIXES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/plain',
  'audio/',
  'video/',
];

function isSafeInlineMime(contentType: string | null): boolean {
  if (!contentType) return false;
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return SAFE_INLINE_MIME_PREFIXES.some((prefix) =>
    prefix.endsWith('/') ? mime.startsWith(prefix) : mime === prefix,
  );
}

app.get('/api/file', async (c) => {
  const session = readSession(c);
  if (!session) return c.text('Необходима авторизация', 401);

  const target = c.req.query('url');
  const inlineMode = c.req.query('inline') === '1';
  if (!target) return c.text('Не указан url файла', 400);

  try {
    const upstream = await fetchEtisBinary(target, session);
    const headers = new Headers();
    const contentType = upstream.headers.get('content-type');
    const contentDisposition = upstream.headers.get('content-disposition');
    const allowInline = inlineMode && isSafeInlineMime(contentType);

    if (contentType) {
      headers.set('Content-Type', contentType);
    } else {
      headers.set('Content-Type', 'application/octet-stream');
    }

    if (allowInline) {
      if (contentDisposition) {
        headers.set('Content-Disposition', contentDisposition.replace(/^\s*attachment\b/i, 'inline'));
      } else {
        headers.set('Content-Disposition', 'inline');
      }
    } else if (contentDisposition) {
      headers.set('Content-Disposition', contentDisposition.replace(/^\s*inline\b/i, 'attachment'));
    } else {
      headers.set('Content-Disposition', 'attachment');
    }

    // Изолируем проксируемые файлы от основного origin (защита от XSS через HTML/SVG)
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Access-Control-Expose-Headers', 'Content-Disposition, Content-Type, Content-Length');
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return c.text('Не удалось скачать файл из ЕТИС', 502);
  }
});

/* ==================== SPA МАРШРУТИЗАЦИЯ ДЛЯ /app/* НА CLOUDFLARE ASSETS ==================== */
function serveAppSpaShell(c: { req: { url: string; raw: Request }; env?: WorkerBindings }) {
  const reqUrl = new URL(c.req.url);
  if (/\.[a-z0-9]{1,8}$/i.test(reqUrl.pathname) && !reqUrl.pathname.endsWith('/index.html')) {
    return c.env?.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : new Response('Not Found', { status: 404 });
  }

  const cleanPath = reqUrl.pathname.replace(/\/+$/, '') || '/app';
  const matched = resolveAppRouteFromPath(reqUrl.pathname);
  const isKnownRoute = cleanPath === '/app' || Boolean(matched);

  if (!isKnownRoute) {
    return new Response(
      `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>Страница не найдена — ЕТИС EVOLVED</title></head><body style="font-family:system-ui,-apple-system,sans-serif;padding:40px 20px;max-width:560px;margin:0 auto;line-height:1.5"><h1>404 — Страница не найдена</h1><p>Запрошенный раздел не существует в ЕТИС EVOLVED.</p><p><a href="/">На главную</a> · <a href="/app/">Открыть приложение</a> · <a href="/app/guest">Поиск расписания</a></p></body></html>`,
      {
        status: 404,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      },
    );
  }

  const assets = c.env?.ASSETS;
  if (!assets) {
    return new Response('App static assets unavailable', { status: 404 });
  }

  const shellUrl = new URL('/app/index.html', reqUrl.origin);
  return assets.fetch(new Request(shellUrl.toString(), { method: 'GET' })).then(async (res) => {
    if (!res.ok) return res;
    let html = await res.text();

    const isPrivateAppRoute = cleanPath !== '/app' && matched?.id !== 'guest-search';
    const responseHeaders: Record<string, string> = {
      'Content-Type': 'text/html; charset=utf-8',
      // Кэшируем публичный HTML-оболочки (/app/ и /app/guest) на Cloudflare Edge на 5 мин (экономия запросов Worker)
      'Cache-Control': isPrivateAppRoute
        ? 'private, no-cache, must-revalidate'
        : 'public, max-age=0, s-maxage=300, must-revalidate',
    };

    if (matched?.id === 'guest-search') {
      const guestTitle = 'Поиск расписания ПГНИУ (группы, преподаватели, аудитории) — ЕТИС EVOLVED';
      const guestDesc =
        'Бесплатный гостевой поиск расписания занятий ПГНИУ по учебным группам, преподавателям и аудиториям без входа в ЕТИС.';
      const guestUrl = 'https://etisevolved.ru/app/guest';
      html = html
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${guestTitle}</title>`)
        .replace(
          /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="description" content="${guestDesc}" />`,
        )
        .replace(
          /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
          `<link rel="canonical" href="${guestUrl}" />`,
        )
        .replace(
          /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:url" content="${guestUrl}" />`,
        )
        .replace(
          /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:title" content="${guestTitle}" />`,
        )
        .replace(
          /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:description" content="${guestDesc}" />`,
        )
        .replace(
          /<meta\s+name="twitter:url"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="twitter:url" content="${guestUrl}" />`,
        )
        .replace(
          /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="twitter:title" content="${guestTitle}" />`,
        )
        .replace(
          /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="twitter:description" content="${guestDesc}" />`,
        )
        .replace(
          '<div id="root"></div>',
          `<div id="root"><main class="etis-ssr-fallback" style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:40px auto;padding:0 16px"><h1>Поиск расписания ПГНИУ без входа</h1><p>${guestDesc}</p><p><a href="/">О проекте ЕТИС EVOLVED</a> · <a href="/app/">Войти в личный кабинет ЕТИС</a></p></main></div>`,
        );
    } else {
      const subMatched = resolveAppSubRouteFromPath(reqUrl.pathname);
      const title = subMatched
        ? formatAppDocumentTitle(subMatched.title)
        : matched
          ? formatAppDocumentTitle(matched.title)
          : formatAppDocumentTitle();
      html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`);

      if (isPrivateAppRoute) {
        html = html.replace(
          /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
          '<meta name="robots" content="noindex, follow" />',
        );
        responseHeaders['X-Robots-Tag'] = 'noindex, follow';
      } else {
        html = html.replace(
          '<div id="root"></div>',
          '<div id="root"><main class="etis-ssr-fallback" style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:40px auto;padding:0 16px"><h1>ЕТИС EVOLVED — личный кабинет ЕТИС ПГНИУ</h1><p>Современный веб-клиент и PWA для ЕТИС ПГНИУ: расписание, оценки, аналитика GPA, дневник, оффлайн-кэш и синхронизация без расширений.</p><p><a href="/">О проекте</a> · <a href="/app/guest">Гостевой поиск расписания ПГНИУ</a></p></main></div>',
        );
      }
    }

    return new Response(html, {
      status: 200,
      headers: responseHeaders,
    });
  });
}

app.get('/app', (c) => serveAppSpaShell(c));
app.get('/app/*', (c) => serveAppSpaShell(c));
