import * as cheerio from 'cheerio';
import { Hono } from 'hono';
import { deleteCookie, getCookie } from 'hono/cookie';
import {
  cutCertificateViewHtml,
  parseAboutPage,
  parseAdvicePage,
  parseCertificatesPage,
  parseContractDetailPage,
  parseContractsPage,
  parseElectronicResourcesPage,
  parseGenericEtisPage,
  parseLibraryPage,
  parseOrdersPage,
  parsePeSlotsPage,
  parsePublicTimetableHtml,
  parseQuestionnaireForm,
  parseQuestionnaireList,
  parseSubjectOrThemePage,
  parseTeachersPage,
  parseVisitsJournalPage,
  parseVisitsPairPage,
  type IGuestAudience,
  type IGuestFaculty,
  type IGuestGroup,
  type IGuestTeacher,
  type ITimeTable,
} from '@etis-pwa/core';
import { fetchEtisPage, fetchPublicEtisPage, postEtisForm } from './etis-client.ts';

export interface KvNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export type WorkerBindings = {
  ETIS_SYNC_KV?: KvNamespaceLike;
};

const SESSION_COOKIE = 'etis_session';
const PSUTECH_BASE = 'https://psutech.damego.ru/api';
const REBORN_FIREBASE_DB_URL = 'https://etisreborn-fab19-default-rtdb.europe-west1.firebasedatabase.app';

// In-memory fallback для локального Node.js dev-сервера, когда KV-биндинг не подключён
const memorySyncStore = new Map<string, string>();

const FALLBACK_FACULTIES: IGuestFaculty[] = [
  { id: '1', name: 'Механико-математический факультет' },
  { id: '2', name: 'Физический факультет' },
  { id: '3', name: 'Химический факультет' },
  { id: '4', name: 'Биологический факультет' },
  { id: '5', name: 'Геологический факультет' },
  { id: '6', name: 'Географический факультет' },
  { id: '7', name: 'Историко-политологический факультет' },
  { id: '8', name: 'Филологический факультет' },
  { id: '9', name: 'Юридический факультет' },
  { id: '10', name: 'Экономический факультет' },
  { id: '11', name: 'Факультет современных иностранных языков и литератур' },
  { id: '12', name: 'Философско-социологический факультет' },
  { id: '13', name: 'Институт компьютерных наук и технологий (ИКНТ)' },
];

function readSession(c: Parameters<typeof getCookie>[0]): string | null {
  const raw = getCookie(c, SESSION_COOKIE);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function kvGet(env: WorkerBindings | undefined, key: string): Promise<string | null> {
  if (env?.ETIS_SYNC_KV) return env.ETIS_SYNC_KV.get(key);
  return memorySyncStore.get(key) ?? null;
}

async function kvPut(env: WorkerBindings | undefined, key: string, value: string): Promise<void> {
  if (env?.ETIS_SYNC_KV) {
    // Храним зашифрованный сейф до 180 дней с автопродлением при каждой синхронизации
    await env.ETIS_SYNC_KV.put(key, value, { expirationTtl: 60 * 60 * 24 * 180 });
    return;
  }
  memorySyncStore.set(key, value);
}

async function kvDelete(env: WorkerBindings | undefined, key: string): Promise<void> {
  if (env?.ETIS_SYNC_KV) {
    await env.ETIS_SYNC_KV.delete(key);
    return;
  }
  memorySyncStore.delete(key);
}

async function fetchPsutechJson<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T | null> {
  try {
    const url = new URL(`${PSUTECH_BASE}${path}`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
      }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'ETIS-EVOLVED/1.0' },
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export function registerExtensionRoutes(app: Hono<{ Bindings: WorkerBindings }>) {
  /* ==================== 0. ОПИСАНИЕ ПРЕДМЕТА / ТЕМАТИКА (stu.tpr / stu.theme) ==================== */
  app.get('/api/subject', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const href = c.req.query('href')?.trim();
    if (!href) return c.json({ ok: false, error: 'Не указана ссылка на предмет' }, 400);

    try {
      const { html, unauthorized } = await fetchEtisPage(href, session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({
        ok: true,
        data: parseSubjectOrThemePage(html, 'Описание дисциплины'),
      });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Не удалось загрузить описание дисциплины' },
        502,
      );
    }
  });

  /* ==================== 0.5 ПРЕПОДАВАТЕЛИ (stu.teachers) ==================== */
  app.get('/api/teachers', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPage('stu.teachers', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseTeachersPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки преподавателей' },
        502,
      );
    }
  });

  /* ==================== 0.6 БИБЛИОТЕКА (stu.library & lib_search.get_books) ==================== */
  app.get('/api/library', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const rawMode = c.req.query('mode')?.trim() ?? 'recommend';
    const mode: 'recommend' | 'catalog' | 'history' =
      rawMode === 'catalog' || rawMode === 'history' ? rawMode : 'recommend';
    const q = c.req.query('q')?.trim() ?? '';

    try {
      const target =
        mode === 'catalog' && q.length >= 2
          ? `lib_search.get_books?p_filter=${encodeURIComponent(q)}`
          : `stu.library?p_mode=${mode}`;
      const { html, unauthorized } = await fetchEtisPage(target, session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseLibraryPage(html, mode) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки библиотеки' },
        502,
      );
    }
  });

  /* ==================== 0.7 ЭЛЕКТРОННЫЕ РЕСУРСЫ (stu.electr) ==================== */
  app.get('/api/electronic-resources', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPage('stu.electr', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseElectronicResourcesPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки электронных ресурсов' },
        502,
      );
    }
  });

  /* ==================== 0.8 ПРИКАЗЫ (stu.orders) ==================== */
  app.get('/api/orders', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPage('stu.orders', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseOrdersPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки приказов' },
        502,
      );
    }
  });

  /* ==================== 0.9 ДОГОВОРЫ (stu_pay.contract_list и детализация) ==================== */
  app.get('/api/contracts', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const detailHref = c.req.query('href')?.trim();
    try {
      const target = detailHref || 'stu_pay.contract_list';
      const { html, unauthorized } = await fetchEtisPage(target, session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      if (detailHref) {
        return c.json({ ok: true, data: parseContractDetailPage(html, detailHref) });
      }
      return c.json({ ok: true, data: parseContractsPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки договоров' },
        502,
      );
    }
  });

  /* ==================== 0.10 ЖУРНАЛ ПОСЕЩЕНИЙ (stu_jour.group_tt / tt_pair) ==================== */
  app.get('/api/visits-journal', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const pairHref = c.req.query('href')?.trim();
    try {
      const target = pairHref || 'stu_jour.group_tt';
      const { html, unauthorized } = await fetchEtisPage(target, session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      if (pairHref) {
        return c.json({ ok: true, data: parseVisitsPairPage(html) });
      }
      return c.json({ ok: true, data: parseVisitsJournalPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки журнала посещений' },
        502,
      );
    }
  });

  /* ==================== 0.11 РЕКОМЕНДАЦИИ И СОВЕТЫ (stu_plus.advice) ==================== */
  app.get('/api/advice', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPage('stu_plus.advice', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseAdvicePage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки рекомендаций' },
        502,
      );
    }
  });

  /* ==================== 0.12 О РЕСУРСЕ (stu.about) ==================== */
  app.get('/api/about', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPage('stu.about', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseAboutPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки страницы «О ресурсе»' },
        502,
      );
    }
  });

  /* ==================== 1. СПРАВКИ (cert_pkg.stu_certif) ==================== */
  app.get('/api/certificates', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPage('cert_pkg.stu_certif', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseCertificatesPage(html) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки справок' }, 502);
    }
  });

  app.post('/api/certificates/order', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const body = await c.req
      .json<{
        certificateId?: string;
        quantity?: string;
        delivery?: string;
        place?: string;
        note?: string;
      }>()
      .catch(() => ({} as Record<string, string | undefined>));

    if (!body.certificateId) {
      return c.json({ ok: false, error: 'Выберите вид справки' }, 400);
    }

    try {
      const { html, unauthorized } = await postEtisForm('cert_pkg.stu_certif', session, {
        p_action: 'INSERT',
        p_crtt_id: String(body.certificateId),
        p_copy: String(body.quantity || '1'),
        p_crdt_id: String(body.delivery || '1'),
        p_addr: '',
        p_cepl_id: '',
        p_place: body.place?.trim() ?? '',
        p_stu_cmnt: body.note?.trim() ?? '',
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
      return c.json({ ok: true, data: parseCertificatesPage(html) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка заказа справки' }, 502);
    }
  });

  app.get('/api/certificates/view', async (c) => {
    const session = readSession(c);
    if (!session) return c.text('Необходима авторизация', 401);

    const id = c.req.query('id');
    if (!id) return c.text('Не указан код справки', 400);

    try {
      const { html, unauthorized } = await fetchEtisPage('cert_pkg.stu_certif', session, {
        p_creq_id: id,
        p_action: 'VIEW',
      });
      if (unauthorized) return c.text('Сессия ЕТИС истекла', 401);
      const bodyHtml = cutCertificateViewHtml(html);
      return c.html(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Справка #${id}</title><style>body{font-family:system-ui,-apple-system,sans-serif;padding:24px;max-width:840px;margin:0 auto;color:#111}table{border-collapse:collapse;width:100%}</style></head><body>${bodyHtml}</body></html>`);
    } catch {
      return c.text('Не удалось открыть справку', 502);
    }
  });

  /* ==================== 2. ЗАПИСЬ НА ФИЗКУЛЬТУРУ (stu_phs.show_slots) ==================== */
  app.get('/api/pe-slots', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPage('stu_phs.show_slots', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parsePeSlotsPage(html) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки слотов' }, 502);
    }
  });

  app.post('/api/pe-slots/save', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const body = await c.req
      .json<{ action?: string; fields?: Record<string, string> }>()
      .catch(() => ({} as { action?: string; fields?: Record<string, string> }));

    const targetAction = body.action?.trim() || 'stu_phs.save_slots';
    const fields = body.fields ?? {};

    try {
      const { html, unauthorized } = await postEtisForm(targetAction, session, fields);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      const $ = cheerio.load(html);
      const errText = $('.error_message').text().replace(/\s+/g, ' ').trim();
      if (errText) {
        return c.json({ ok: false, error: errText }, 400);
      }
      // Перечитываем актуальную страницу слотов после сохранения
      const refreshed = await fetchEtisPage('stu_phs.show_slots', session);
      return c.json({ ok: true, data: parsePeSlotsPage(refreshed.html) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка сохранения записи' }, 502);
    }
  });

  /* ==================== 3. АНКЕТИРОВАНИЕ ПО СЕМЕСТРУ (stu.term_test) ==================== */
  app.get('/api/questionnaires', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPage('stu.term_test', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseQuestionnaireList(html) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки анкет' }, 502);
    }
  });

  app.get('/api/questionnaires/form', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const url = c.req.query('url');
    if (!url) return c.json({ ok: false, error: 'Не указана ссылка на анкету' }, 400);

    try {
      const { html, unauthorized } = await fetchEtisPage(url, session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseQuestionnaireForm(html) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки анкеты' }, 502);
    }
  });

  app.post('/api/questionnaires/submit', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const body = await c.req
      .json<{ action?: string; fields?: Record<string, string> }>()
      .catch(() => ({} as { action?: string; fields?: Record<string, string> }));

    const fields = body.fields ?? {};
    if (Object.keys(fields).length === 0) {
      return c.json({ ok: false, error: 'Анкета не заполнена' }, 400);
    }

    const rawAction = (body.action ?? '').trim().replace(/^\/+/, '');
    const safeAction =
      rawAction && /^[a-z0-9_.-]+(\?[^#\s]*)?$/i.test(rawAction) && !rawAction.includes('..')
        ? rawAction
        : 'stu.term_test_save';

    try {
      const { html, unauthorized } = await postEtisForm(safeAction, session, fields);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      const $ = cheerio.load(html);
      const errText = $('.error_message').text().replace(/\s+/g, ' ').trim();
      if (errText) return c.json({ ok: false, error: errText }, 400);
      return c.json({ ok: true, data: { submitted: true } });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка отправки анкеты' }, 502);
    }
  });

  /* ==================== 4. ГОСТЕВОЙ ПОИСК РАСПИСАНИЯ (БЕЗ АВТОРИЗАЦИИ) ==================== */
  app.get('/api/guest/faculties', async (c) => {
    const raw = await fetchPsutechJson<Array<{ id?: string | number; name?: string; title?: string }>>('/faculties/');
    if (Array.isArray(raw) && raw.length > 0) {
      const list: IGuestFaculty[] = raw
        .map((f) => ({ id: String(f.id ?? ''), name: String(f.name ?? f.title ?? '') }))
        .filter((f) => f.id && f.name);
      return c.json({ ok: true, data: list });
    }
    return c.json({ ok: true, data: FALLBACK_FACULTIES });
  });

  app.get('/api/guest/groups', async (c) => {
    const query = c.req.query('query')?.trim() ?? '';
    const facultyId = c.req.query('facultyId')?.trim() ?? '';
    const raw = await fetchPsutechJson<Array<Record<string, unknown>>>('/groups/search', {
      query,
      faculty_id: facultyId || undefined,
    });
    const list: IGuestGroup[] = Array.isArray(raw)
      ? raw.map((g) => ({
          id: String(g.id ?? g.group_id ?? ''),
          name: String(g.name ?? g.title ?? ''),
          facultyId: g.faculty_id ? String(g.faculty_id) : facultyId || undefined,
          facultyName: g.faculty_name ? String(g.faculty_name) : undefined,
          course: typeof g.course === 'number' ? g.course : Number(g.course) || 1,
          period: typeof g.period === 'number' ? g.period : Number(g.period) || 1,
          year: typeof g.year === 'number' ? g.year : Number(g.year) || new Date().getFullYear(),
        })).filter((g) => g.id && g.name)
      : [];
    return c.json({ ok: true, data: list });
  });

  app.get('/api/guest/teachers', async (c) => {
    const query = c.req.query('query')?.trim() ?? '';
    if (query.length < 2) return c.json({ ok: true, data: [] });
    const raw = await fetchPsutechJson<Array<Record<string, unknown>>>('/teachers/search', { query });
    const list: IGuestTeacher[] = Array.isArray(raw)
      ? raw.map((t) => ({
          id: String(t.id ?? t.teacher_id ?? t.peo_id ?? ''),
          name: String(t.name ?? t.full_name ?? ''),
          cathedraId: t.cathedra_id ? String(t.cathedra_id) : undefined,
          cathedraName: t.cathedra_name ? String(t.cathedra_name) : undefined,
        })).filter((t) => t.id && t.name)
      : [];
    return c.json({ ok: true, data: list });
  });

  app.get('/api/guest/audiences', async (c) => {
    const query = c.req.query('query')?.trim() ?? '';
    const building = c.req.query('building')?.trim() ?? '';
    if (!query && !building) return c.json({ ok: true, data: [] });
    const raw = await fetchPsutechJson<Array<Record<string, unknown>>>('/audience/search', {
      query,
      building: building || undefined,
    });
    const list: IGuestAudience[] = Array.isArray(raw)
      ? raw.map((a) => ({
          id: Number(a.id ?? 0),
          name: String(a.string ?? a.name ?? a.number ?? ''),
          building: a.building ? String(a.building) : building || undefined,
        })).filter((a) => a.id > 0 && a.name)
      : [];
    return c.json({ ok: true, data: list });
  });

  app.get('/api/guest/timetable/group', async (c) => {
    const groupId = c.req.query('groupId');
    const facultyId = c.req.query('facultyId') ?? '1';
    const course = Number(c.req.query('course') ?? 1);
    const period = Number(c.req.query('period') ?? 1);
    const year = Number(c.req.query('year') ?? new Date().getFullYear());
    const week = Number(c.req.query('week') ?? 1);
    if (!groupId) return c.json({ ok: false, error: 'Не указана группа' }, 400);

    try {
      const html = await fetchPublicEtisPage('tt_pkg.tt_show_for_stu', {
        P_FOE_ID: '1',
        P_TEDP_ID: '1',
        P_LANG: 'N',
        P_JOU: 'N',
        P_DIV_ID: facultyId,
        P_COURSE: course,
        P_TERM: period,
        P_TY_ID: year,
        P_NG_ID: groupId,
        P_TW: week,
      });
      return c.json({ ok: true, data: parsePublicTimetableHtml(html, week) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Не удалось загрузить расписание группы' }, 502);
    }
  });

  app.get('/api/guest/timetable/teacher', async (c) => {
    const teacherId = c.req.query('teacherId');
    const cathedraId = c.req.query('cathedraId') ?? '';
    const week = Number(c.req.query('week') ?? 1);
    const now = new Date();
    const eduYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
    if (!teacherId) return c.json({ ok: false, error: 'Не указан преподаватель' }, 400);

    try {
      const html = await fetchPublicEtisPage('tt_pkg.show_prep', {
        p_term: '',
        p_week: week,
        p_sdiv_id: cathedraId,
        p_peo_id: teacherId,
        p_ty_id: eduYear,
      });
      return c.json({ ok: true, data: parsePublicTimetableHtml(html, week) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Не удалось загрузить расписание преподавателя' }, 502);
    }
  });

  app.get('/api/guest/timetable/audience', async (c) => {
    const audienceId = c.req.query('audienceId');
    const week = Number(c.req.query('week') ?? 1);
    if (!audienceId) return c.json({ ok: false, error: 'Не указана аудитория' }, 400);

    const raw = await fetchPsutechJson<Record<string, unknown>>(`/audience/${encodeURIComponent(audienceId)}/timetable`, { week });
    if (!raw) {
      return c.json({ ok: false, error: 'Сервис расписания аудиторий временно недоступен' }, 502);
    }

    // Нормализуем ответ psutech к нашему формату ITimeTable
    const rawDays = Array.isArray(raw.days) ? (raw.days as Array<Record<string, unknown>>) : [];
    const normalized: ITimeTable = {
      week,
      dateRange: `Неделя ${week}`,
      weekInfo: { first: 1, last: 18, selected: week },
      days: rawDays.map((d, dIdx) => {
        const rawPairs = Array.isArray(d.pairs) ? (d.pairs as Array<Record<string, unknown>>) : [];
        const pairs = rawPairs.flatMap((p, pIdx) => {
          const lessons = Array.isArray(p.lessons) ? (p.lessons as Array<Record<string, unknown>>) : [p];
          return lessons.map((l, lIdx) => {
            const subj = (l.subject as Record<string, unknown> | undefined);
            const title = String(subj?.discipline ?? l.subject ?? l.name ?? 'Занятие');
            const teacherObj = (l.teacher as Record<string, unknown> | undefined);
            const teacher = String(teacherObj?.name ?? l.teacher ?? '');
            return {
              id: `aud-${week}-${dIdx}-${pIdx}-${lIdx}`,
              position: Number(p.position ?? pIdx + 1),
              timeStart: String(p.time ?? l.timeStart ?? '08:00'),
              timeEnd: String(l.timeEnd ?? ''),
              subject: title,
              type: 'other' as const,
              typeLabel: String(subj?.type ?? 'Занятие'),
              shortType: 'ПАРА',
              teacher,
              audience: String(l.audience ?? ''),
              building: '',
              source: 'etis' as const,
            };
          });
        });
        return {
          weekday: String(d.date ?? `День ${dIdx + 1}`),
          dateLabel: '',
          pairs,
        };
      }),
    };
    return c.json({ ok: true, data: normalized });
  });

  /* ==================== 5. ОБЛАЧНАЯ E2EE-СИНХРОНИЗАЦИЯ (Cloudflare KV + Совместимость с REBORN Firebase) ==================== */
  const REBORN_VAULT_RE = /^[a-f0-9]{24}$/i;

  app.get('/api/sync/reborn/:vaultId', async (c) => {
    const vaultId = c.req.param('vaultId');
    if (!REBORN_VAULT_RE.test(vaultId)) {
      return c.json({ ok: false, error: 'Некорректный ID сейфа ЕТИС REBORN' }, 400);
    }
    try {
      const res = await fetch(`${REBORN_FIREBASE_DB_URL}/sync/${vaultId}.json?t=${Date.now()}`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        return c.json({ ok: false, error: `Firebase HTTP ${res.status}` }, 502);
      }
      const raw = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      return c.json({ ok: true, data: { exists: Boolean(raw && raw.vaultSalt), vault: raw } });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка связи с облаком REBORN' }, 502);
    }
  });

  app.put('/api/sync/reborn/:vaultId', async (c) => {
    const vaultId = c.req.param('vaultId');
    if (!REBORN_VAULT_RE.test(vaultId)) {
      return c.json({ ok: false, error: 'Некорректный ID сейфа ЕТИС REBORN' }, 400);
    }
    const payload = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!payload || typeof payload.vaultSalt !== 'string' || typeof payload.writeToken !== 'string') {
      return c.json({ ok: false, error: 'Некорректный формат сейфа REBORN' }, 400);
    }
    try {
      const res = await fetch(`${REBORN_FIREBASE_DB_URL}/sync/${vaultId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        return c.json({ ok: false, error: `Ошибка записи в облако REBORN (HTTP ${res.status})` }, res.status === 401 || res.status === 403 ? 403 : 502);
      }
      return c.json({ ok: true, data: { synced: true, updatedAt: Date.now() } });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка записи в облако REBORN' }, 502);
    }
  });

  interface StoredSyncVault {
    writeTokenHash: string;
    ciphertext: string;
    updatedAt: number;
    deviceLabel?: string;
  }

  const VAULT_ID_RE = /^[a-f0-9]{16,64}$/i;

  app.get('/api/sync/:vaultId', async (c) => {
    const vaultId = c.req.param('vaultId');
    if (!VAULT_ID_RE.test(vaultId)) {
      return c.json({ ok: false, error: 'Некорректный идентификатор хранилища' }, 400);
    }

    const raw = await kvGet(c.env, `vault:${vaultId}`);
    if (!raw) {
      return c.json({ ok: true, data: { exists: false } });
    }
    try {
      const parsed = JSON.parse(raw) as StoredSyncVault;
      return c.json({
        ok: true,
        data: {
          exists: true,
          ciphertext: parsed.ciphertext,
          updatedAt: parsed.updatedAt,
          deviceLabel: parsed.deviceLabel,
        },
      });
    } catch {
      return c.json({ ok: false, error: 'Повреждённые данные облачного сейфа' }, 500);
    }
  });

  app.put('/api/sync/:vaultId', async (c) => {
    const vaultId = c.req.param('vaultId');
    if (!VAULT_ID_RE.test(vaultId)) {
      return c.json({ ok: false, error: 'Некорректный идентификатор хранилища' }, 400);
    }

    const body = await c.req
      .json<{ writeToken?: string; ciphertext?: string; updatedAt?: number; deviceLabel?: string }>()
      .catch(() => ({} as Record<string, unknown>));

    const writeToken = typeof body.writeToken === 'string' ? body.writeToken.trim() : '';
    const ciphertext = typeof body.ciphertext === 'string' ? body.ciphertext : '';
    if (!writeToken || !ciphertext) {
      return c.json({ ok: false, error: 'Отсутствуют зашифрованные данные или токен записи' }, 400);
    }
    if (ciphertext.length > 512 * 1024) {
      return c.json({ ok: false, error: 'Размер бэкапа превышает лимит 512 КБ' }, 413);
    }

    const incomingHash = await sha256Hex(writeToken);
    const existingRaw = await kvGet(c.env, `vault:${vaultId}`);
    if (existingRaw) {
      try {
        const existing = JSON.parse(existingRaw) as StoredSyncVault;
        if (existing.writeTokenHash && existing.writeTokenHash !== incomingHash) {
          return c.json({ ok: false, error: 'Неверный ключ доступа к облачному сейфу' }, 403);
        }
      } catch {
        // overwrite corrupted entry
      }
    }

    const record: StoredSyncVault = {
      writeTokenHash: incomingHash,
      ciphertext,
      updatedAt: typeof body.updatedAt === 'number' ? body.updatedAt : Date.now(),
      deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel.slice(0, 64) : undefined,
    };
    await kvPut(c.env, `vault:${vaultId}`, JSON.stringify(record));

    return c.json({
      ok: true,
      data: { synced: true, updatedAt: record.updatedAt },
    });
  });

  app.delete('/api/sync/:vaultId', async (c) => {
    const vaultId = c.req.param('vaultId');
    if (!VAULT_ID_RE.test(vaultId)) {
      return c.json({ ok: false, error: 'Некорректный идентификатор хранилища' }, 400);
    }

    const body = await c.req
      .json<{ writeToken?: string }>()
      .catch(() => ({} as { writeToken?: string }));
    const writeToken = body.writeToken?.trim() ?? '';
    if (!writeToken) return c.json({ ok: false, error: 'Не указан токен доступа' }, 400);

    const existingRaw = await kvGet(c.env, `vault:${vaultId}`);
    if (existingRaw) {
      const existing = JSON.parse(existingRaw) as StoredSyncVault;
      const incomingHash = await sha256Hex(writeToken);
      if (existing.writeTokenHash !== incomingHash) {
        return c.json({ ok: false, error: 'Неверный ключ доступа' }, 403);
      }
    }
    await kvDelete(c.env, `vault:${vaultId}`);
    return c.json({ ok: true, data: { deleted: true } });
  });

  /* ==================== 7. ПРОКСИ ПУБЛИЧНЫХ .ICS КАЛЕНДАРЕЙ (webcal:// и https://) ==================== */
  app.get('/api/ics/fetch', async (c) => {
    const rawUrl = c.req.query('url')?.trim() ?? '';
    if (!rawUrl) {
      return c.json({ ok: false, error: 'Не указана ссылка на календарь' }, 400);
    }
    const normalized = rawUrl.replace(/^webcal:\/\//i, 'https://');
    let parsed: URL;
    try {
      parsed = new URL(normalized);
    } catch {
      return c.json({ ok: false, error: 'Некорректная ссылка на календарь' }, 400);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return c.json({ ok: false, error: 'Поддерживаются только ссылки http(s):// и webcal://' }, 400);
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[::1\])/.test(host)
    ) {
      return c.json({ ok: false, error: 'Недопустимый адрес календаря' }, 400);
    }

    try {
      const resp = await fetch(parsed.toString(), {
        headers: {
          Accept: 'text/calendar, text/plain, */*',
          'User-Agent': 'ETIS-EVOLVED-Calendar-Sync/1.0',
        },
        redirect: 'follow',
      });
      if (!resp.ok) {
        return c.json({ ok: false, error: `Календарь вернул статус ${resp.status}` }, 502);
      }
      const text = await resp.text();
      if (text.length > 2 * 1024 * 1024) {
        return c.json({ ok: false, error: 'Файл календаря слишком большой (>2 МБ)' }, 413);
      }
      return c.json({ ok: true, data: { text } });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Не удалось загрузить календарь' },
        502,
      );
    }
  });
}
