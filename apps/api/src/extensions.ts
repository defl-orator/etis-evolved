import * as cheerio from 'cheerio';
import { Hono } from 'hono';
import { deleteCookie, getCookie } from 'hono/cookie';
import {
  cutCertificateViewHtml,
  parseAboutPage,
  parseAdvicePage,
  parseBlankFormsPage,
  parseCertificatesPage,
  parseContractDetailPage,
  parseContractsPage,
  parseEduStandardPage,
  parseElectronicResourcesPage,
  parseFeedbackPage,
  parseGenericEtisPage,
  parseLibraryPage,
  parseOrdersPage,
  parsePeSlotsPage,
  parsePortfolioPage,
  parsePublicTimetableHtml,
  parseQuestionnaireForm,
  parseQuestionnaireList,
  parseSpecialSurveysPage,
  parseSubjectOrThemePage,
  parseTeachersPage,
  parseTeacherStatsPage,
  parseTimeTable,
  parseVisitsJournalPage,
  parseVisitsPairPage,
  type IGuestAudience,
  type IGuestFaculty,
  type IGuestGroup,
  type IGuestTeacher,
  type IPair,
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
  ASSETS?: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };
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

async function kvPut(
  env: WorkerBindings | undefined,
  key: string,
  value: string,
  options?: { permanent?: boolean },
): Promise<void> {
  if (env?.ETIS_SYNC_KV) {
    if (options?.permanent) {
      await env.ETIS_SYNC_KV.put(key, value);
    } else {
      // Храним зашифрованный сейф до 180 дней с автопродлением при каждой синхронизации
      await env.ETIS_SYNC_KV.put(key, value, { expirationTtl: 60 * 60 * 24 * 180 });
    }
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

// Кэш полного справочника преподавателей ПГНИУ (напрямую с student.psu.ru/pls/stu_cus_et/tt_pkg.show_prep)
let cachedPsuTeachers: IGuestTeacher[] | null = null;
let cachedPsuTeachersAt = 0;
const TEACHERS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface IndexedAudienceEntry {
  id: number;
  name: string;
  building: string;
  byWeek: Map<number, Map<string, IPair[]>>;
}

const indexedAudiencesByKey = new Map<string, IndexedAudienceEntry>();
const indexedAudiencesById = new Map<number, IndexedAudienceEntry>();
let nextIndexedAudienceId = 900_001;

function indexAudiencesFromTimetable(tt: ITimeTable): void {
  for (const day of tt.days) {
    for (const pair of day.pairs) {
      const rawAud = (pair.audience || '').trim();
      if (!rawAud || /дистанц/i.test(rawAud)) continue;
      const cleanName = rawAud.replace(/^ауд\.?\s*/i, '').trim();
      if (!cleanName) continue;
      const buildingMatch =
        cleanName.match(/\/\s*(\d+[а-яa-z]?)/i) ??
        (pair.building || '').match(/(\d+[а-яa-z]?)/i);
      const building = buildingMatch?.[1] ?? '';
      const key = `${cleanName.toLowerCase()}::${building.toLowerCase()}`;
      let entry = indexedAudiencesByKey.get(key);
      if (!entry) {
        entry = {
          id: nextIndexedAudienceId++,
          name: cleanName,
          building,
          byWeek: new Map(),
        };
        indexedAudiencesByKey.set(key, entry);
        indexedAudiencesById.set(entry.id, entry);
      }
      if (!entry.byWeek.has(tt.week)) entry.byWeek.set(tt.week, new Map());
      const weekMap = entry.byWeek.get(tt.week)!;
      if (!weekMap.has(day.weekday)) weekMap.set(day.weekday, []);
      const list = weekMap.get(day.weekday)!;
      if (!list.some((x) => x.timeStart === pair.timeStart && x.subject === pair.subject)) {
        list.push(pair);
      }
    }
  }
}

const PSU_TEACHERS_KV_KEY = 'cache:psu_teachers_v1';

async function getLivePsuTeachersDirectory(env?: WorkerBindings): Promise<IGuestTeacher[]> {
  if (cachedPsuTeachers && Date.now() - cachedPsuTeachersAt < TEACHERS_CACHE_TTL_MS) {
    return cachedPsuTeachers;
  }

  // 1. Быстрый KV-кэш справочника преподавателей (24 часа, <5мс ответ!)
  try {
    const kvRaw = await kvGet(env, PSU_TEACHERS_KV_KEY);
    if (kvRaw) {
      const parsed = JSON.parse(kvRaw) as IGuestTeacher[];
      if (Array.isArray(parsed) && parsed.length > 50) {
        cachedPsuTeachers = parsed;
        cachedPsuTeachersAt = Date.now();
        return parsed;
      }
    }
  } catch {
    // fallback to live fetch
  }

  try {
    const html = await fetchPublicEtisPage('tt_pkg.show_prep');
    const list: IGuestTeacher[] = [];
    const seen = new Set<string>();

    // Лёгкий быстрый regex-парсер без тяжёлого Cheerio DOM на 305 КБ HTML (идеально для Cloudflare Workers!)
    const rowRe = /<td[^>]*>([\s\S]*?add_rev\((\d+)\)[\s\S]*?)<\/td>/gi;
    let m: RegExpExecArray | null;
    while ((m = rowRe.exec(html)) !== null) {
      const tdHtml = m[1];
      const id = m[2];
      if (!id || seen.has(id)) continue;
      const boldMatch = tdHtml.match(/<b[^>]*>([\s\S]*?)<\/b>/i);
      const name = boldMatch
        ? boldMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
        : '';
      if (!name) continue;
      seen.add(id);

      const lines = tdHtml
        .replace(/<b[^>]*>[\s\S]*?<\/b>/i, '')
        .replace(/<a[^>]*>[\s\S]*?<\/a>/gi, '')
        .split(/<br\s*\/?>/i)
        .map((s) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim())
        .filter((s) => s.length > 2 && !/добавить онлайн/i.test(s));

      list.push({
        id,
        name,
        cathedraName: lines.slice(0, 2).join(' · ') || undefined,
      });
    }

    if (list.length > 0) {
      cachedPsuTeachers = list;
      cachedPsuTeachersAt = Date.now();
      if (env?.ETIS_SYNC_KV) {
        await env.ETIS_SYNC_KV.put(PSU_TEACHERS_KV_KEY, JSON.stringify(list), {
          expirationTtl: 60 * 60 * 24,
        }).catch(() => {});
      }
    }
    return list;
  } catch {
    return cachedPsuTeachers ?? [];
  }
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
    const timer = setTimeout(() => controller.abort(), 2500);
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

  /* ==================== 0.13 ОБРАТНАЯ СВЯЗЬ (est_pkg.show_list) ==================== */
  app.get('/api/feedback', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    const href = c.req.query('href')?.trim();
    const target = href || 'est_pkg.show_list';
    try {
      const { html, unauthorized } = await fetchEtisPage(target, session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseFeedbackPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки обратной связи' },
        502,
      );
    }
  });

  /* ==================== 0.14 БЛАНКИ ФОРМ И ДОКУМЕНТОВ (stu_plus.blank_forms) ==================== */
  app.get('/api/blank-forms', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    try {
      const { html, unauthorized } = await fetchEtisPage('stu_plus.blank_forms', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseBlankFormsPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки бланков форм' },
        502,
      );
    }
  });

  /* ==================== 0.15 ОБРАЗОВАТЕЛЬНЫЙ СТАНДАРТ (stu.ses) ==================== */
  app.get('/api/edu-standard', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    try {
      const { html, unauthorized } = await fetchEtisPage('stu.ses', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseEduStandardPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки образовательного стандарта' },
        502,
      );
    }
  });

  /* ==================== 0.16 ПОРТФОЛИО (stu.sc_portfolio) ==================== */
  app.get('/api/portfolio', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    try {
      const { html, unauthorized } = await fetchEtisPage('stu.sc_portfolio', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parsePortfolioPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки портфолио' },
        502,
      );
    }
  });

  /* ==================== 0.17 СПЕЦИАЛЬНЫЕ ОПРОСЫ (stu.special_est_list) ==================== */
  app.get('/api/special-surveys', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    try {
      const { html, unauthorized } = await fetchEtisPage('stu.special_est_list', session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseSpecialSurveysPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки специальных опросов' },
        502,
      );
    }
  });

  app.post('/api/special-surveys/submit', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    const body = await c.req
      .json<{ action?: string; fields?: Record<string, string> }>()
      .catch(() => ({} as { action?: string; fields?: Record<string, string> }));
    const fields = body.fields ?? {};
    const rawAction = (body.action ?? '').trim().replace(/^\/+/, '');
    const safeAction =
      rawAction && /^[a-z0-9_.-]+(\?[^#\s]*)?$/i.test(rawAction) && !rawAction.includes('..')
        ? rawAction
        : 'stu.special_est_action';
    try {
      const { html, unauthorized } = await postEtisForm(safeAction, session, fields);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      const $ = cheerio.load(html);
      const errText = $('.error_message').text().replace(/\s+/g, ' ').trim();
      if (errText) return c.json({ ok: false, error: errText }, 400);
      return c.json({ ok: true, data: parseSpecialSurveysPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка отправки опроса' },
        502,
      );
    }
  });

  /* ==================== 0.18 СТАТИСТИКА ПРЕПОДАВАТЕЛЕЙ (teacher-stats) ==================== */
  app.get('/api/teacher-stats', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    const href = c.req.query('href')?.trim();
    if (!href) return c.json({ ok: false, error: 'Не указана ссылка на статистику' }, 400);
    try {
      const { html, unauthorized } = await fetchEtisPage(href, session);
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      return c.json({ ok: true, data: parseTeacherStatsPage(html) });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка загрузки статистики' },
        502,
      );
    }
  });

  /* ==================== 0.19 СОХРАНЕНИЕ ВЫБОРА В УЧЕБНОМ ПЛАНЕ (fcl/ebl/choose_dis) ==================== */
  app.post('/api/teach-plan/submit', async (c) => {
    const session = readSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    const body = await c.req
      .json<{ action?: string; fields?: Record<string, string> }>()
      .catch(() => ({} as { action?: string; fields?: Record<string, string> }));
    const rawAction = (body.action ?? '').trim().replace(/^\/+/, '');
    if (!rawAction || !/^[a-z0-9_.-]+(\?[^#\s]*)?$/i.test(rawAction) || rawAction.includes('..')) {
      return c.json({ ok: false, error: 'Некорректный адрес формы учебного плана' }, 400);
    }
    try {
      const { html, unauthorized } = await postEtisForm(rawAction, session, body.fields ?? {});
      if (unauthorized) {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла' }, 401);
      }
      const $ = cheerio.load(html);
      const errText = $('.error_message').text().replace(/\s+/g, ' ').trim();
      if (errText) return c.json({ ok: false, error: errText }, 400);
      return c.json({ ok: true, data: { saved: true } });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'Ошибка сохранения выбора' },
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

    // 1. Пытаемся сначала через psutech, если сервис снова поднимется
    const raw = await fetchPsutechJson<Array<Record<string, unknown>>>('/teachers/search', { query });
    if (Array.isArray(raw) && raw.length > 0) {
      const list: IGuestTeacher[] = raw
        .map((t) => ({
          id: String(t.id ?? t.teacher_id ?? t.peo_id ?? ''),
          name: String(t.name ?? t.full_name ?? ''),
          cathedraId: t.cathedra_id ? String(t.cathedra_id) : undefined,
          cathedraName: t.cathedra_name ? String(t.cathedra_name) : undefined,
        }))
        .filter((t) => t.id && t.name);
      return c.json({ ok: true, data: list });
    }

    // 2. Прямой живой справочник преподавателей ПГНИУ с student.psu.ru (1200+ преподавателей, работает без psutech!)
    const directory = await getLivePsuTeachersDirectory(c.env);
    const q = query.toLowerCase();
    const matched = directory
      .filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          (t.cathedraName && t.cathedraName.toLowerCase().includes(q)),
      )
      .slice(0, 40);
    return c.json({ ok: true, data: matched });
  });

  app.get('/api/guest/audiences', async (c) => {
    const query = c.req.query('query')?.trim() ?? '';
    const building = c.req.query('building')?.trim() ?? '';
    if (!query && !building) return c.json({ ok: true, data: [] });
    const raw = await fetchPsutechJson<Array<Record<string, unknown>>>('/audience/search', {
      query,
      building: building || undefined,
    });
    if (Array.isArray(raw) && raw.length > 0) {
      const list: IGuestAudience[] = raw
        .map((a) => ({
          id: Number(a.id ?? 0),
          name: String(a.string ?? a.name ?? a.number ?? ''),
          building: a.building ? String(a.building) : building || undefined,
        }))
        .filter((a) => a.id > 0 && a.name);
      return c.json({ ok: true, data: list });
    }

    // Fallback: если psutech.damego.ru недоступен, индексируем аудитории из расписания текущей сессии и загруженных преподавателей
    const session = readSession(c);
    if (session && indexedAudiencesByKey.size === 0) {
      try {
        const { html, unauthorized } = await fetchEtisPage('stu.timetable', session);
        if (!unauthorized) {
          indexAudiencesFromTimetable(parseTimeTable(html));
        }
      } catch {
        // silent
      }
    }

    const q = query.toLowerCase();
    const b = building.toLowerCase();
    const fallbackList: IGuestAudience[] = Array.from(indexedAudiencesByKey.values())
      .filter((a) => {
        const matchQ = !q || a.name.toLowerCase().includes(q) || `ауд.${a.name}`.toLowerCase().includes(q);
        const matchB = !b || a.building.toLowerCase() === b;
        return matchQ && matchB;
      })
      .slice(0, 30)
      .map((a) => ({ id: a.id, name: a.name, building: a.building || undefined }));

    return c.json({ ok: true, data: fallbackList });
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
    const month = now.getMonth() + 1;
    const eduYear = month >= 8 ? now.getFullYear() : now.getFullYear() - 1;
    const defaultTerm = month >= 8 || month === 1 ? '1' : '2';
    if (!teacherId) return c.json({ ok: false, error: 'Не указан преподаватель' }, 400);

    try {
      const fetchForYear = async (ty: number, term: string) => {
        const html = await fetchPublicEtisPage('tt_pkg.show_prep', {
          P_TERM: term,
          P_WEEK: week,
          P_SDIV_ID: cathedraId,
          P_PEO_ID: teacherId,
          P_TY_ID: ty,
        });
        return parsePublicTimetableHtml(html, week);
      };

      let parsed = await fetchForYear(eduYear, defaultTerm);
      const hasPairs = (tt: ITimeTable) => tt.days.some((d) => d.pairs.length > 0);
      // Если в текущем семестре пусто (например, ещё не выгружен новый учебный год), пробуем предыдущий год
      if (!hasPairs(parsed)) {
        const fallbackPrev = await fetchForYear(eduYear - 1, defaultTerm);
        if (hasPairs(fallbackPrev)) parsed = fallbackPrev;
      }
      indexAudiencesFromTimetable(parsed);
      return c.json({ ok: true, data: parsed });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Не удалось загрузить расписание преподавателя' }, 502);
    }
  });

  app.get('/api/guest/timetable/audience', async (c) => {
    const audienceId = c.req.query('audienceId');
    const week = Number(c.req.query('week') ?? 1);
    if (!audienceId) return c.json({ ok: false, error: 'Не указана аудитория' }, 400);

    const indexed = indexedAudiencesById.get(Number(audienceId));
    if (indexed) {
      const weekMap = indexed.byWeek.get(week) ?? Array.from(indexed.byWeek.values())[0];
      const days = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'].map(
        (weekday) => ({
          weekday,
          dateLabel: '',
          pairs: weekMap?.get(weekday) ?? [],
        }),
      );
      return c.json({
        ok: true,
        data: {
          week,
          dateRange: `Неделя ${week}`,
          weekInfo: { first: 1, last: 18, selected: week },
          days,
        },
      });
    }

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

  /* ==================== 8. АДМИН-ПАНЕЛЬ: ВЕРСИИ САЙТА И ГЛОБАЛЬНЫЕ УВЕДОМЛЕНИЯ (Cloudflare KV) ==================== */
  const ADMIN_KEY_SHA256 = 'd9cd97e815cd6159f3fdcfa913614247dd85751b1753a8fb127c0a3f7642d8e5';
  const ADMIN_CONFIG_KV_KEY = 'admin:app_config_v1';

  interface AppVersionEntry {
    id: string;
    version: string;
    date: string;
    title?: string;
    notes: string;
  }

  interface GlobalBroadcastNotification {
    id: string;
    title: string;
    subject?: string;
    body: string;
    type: 'info' | 'success' | 'warning' | 'error';
    icon?: string;
    targetUrl?: string;
    createdAt: number;
    active: boolean;
  }

  interface AppPublicConfig {
    currentVersion: string;
    updatedAt: number;
    versions: AppVersionEntry[];
    notifications: GlobalBroadcastNotification[];
  }

  const getDefaultAppConfig = (): AppPublicConfig => ({
    currentVersion: '1.0.0',
    updatedAt: Date.now(),
    versions: [
      {
        id: 'v-1-0-0',
        version: '1.0.0',
        date: new Date().toISOString().slice(0, 10),
        title: 'ЕТИС EVOLVED',
        notes: 'Объединение ЕТИС Reborn и ЕТИС Mobile в современном PWA-клиенте.',
      },
    ],
    notifications: [],
  });

  app.get('/api/public/app-config', async (c) => {
    const fallback = getDefaultAppConfig();
    try {
      const raw = await kvGet(c.env, ADMIN_CONFIG_KV_KEY);
      if (!raw) {
        return c.json({ ok: true, data: fallback });
      }
      const parsed = JSON.parse(raw) as Partial<AppPublicConfig>;
      const config: AppPublicConfig = {
        currentVersion: typeof parsed.currentVersion === 'string' && parsed.currentVersion.trim()
          ? parsed.currentVersion.trim()
          : fallback.currentVersion,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
        versions: Array.isArray(parsed.versions) ? parsed.versions : fallback.versions,
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      };
      return c.json({ ok: true, data: config });
    } catch {
      return c.json({ ok: true, data: fallback });
    }
  });

  app.put('/api/admin/app-config', async (c) => {
    const rawKey = (c.req.header('X-Admin-Key') ?? '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!rawKey) {
      return c.json({ ok: false, error: 'Не передан ключ администратора' }, 403);
    }
    const incomingHash = await sha256Hex(rawKey);
    if (incomingHash !== ADMIN_KEY_SHA256) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }

    const body = await c.req
      .json<Partial<AppPublicConfig>>()
      .catch(() => null);
    if (!body) {
      return c.json({ ok: false, error: 'Некорректное тело запроса' }, 400);
    }

    const sanitizedVersions: AppVersionEntry[] = Array.isArray(body.versions)
      ? body.versions
          .filter((v) => v && typeof v.version === 'string' && v.version.trim())
          .slice(0, 40)
          .map((v, i) => ({
            id: String(v.id || `ver-${Date.now()}-${i}`),
            version: String(v.version).trim().slice(0, 32),
            date: String(v.date || new Date().toISOString().slice(0, 10)).trim().slice(0, 32),
            title: v.title ? String(v.title).trim().slice(0, 120) : undefined,
            notes: String(v.notes || '').trim().slice(0, 2000),
          }))
      : getDefaultAppConfig().versions;

    const sanitizedNotifs: GlobalBroadcastNotification[] = Array.isArray(body.notifications)
      ? body.notifications
          .filter((n) => n && typeof n.title === 'string' && n.title.trim())
          .slice(0, 50)
          .map((n, i) => {
            const t =
              n.type === 'success' || n.type === 'warning' || n.type === 'error' ? n.type : 'info';
            return {
              id: String(n.id || `gnotif-${Date.now()}-${i}`),
              title: String(n.title).trim().slice(0, 80),
              subject: n.subject ? String(n.subject).trim().slice(0, 140) : undefined,
              body: String(n.body || '').trim().slice(0, 1000),
              type: t,
              icon: n.icon ? String(n.icon).trim().slice(0, 32) : 'campaign',
              targetUrl: n.targetUrl ? String(n.targetUrl).trim().slice(0, 200) : undefined,
              createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now(),
              active: n.active !== false,
            };
          })
      : [];

    const nextConfig: AppPublicConfig = {
      currentVersion:
        typeof body.currentVersion === 'string' && body.currentVersion.trim()
          ? body.currentVersion.trim().slice(0, 32)
          : sanitizedVersions[0]?.version || '1.0.0',
      updatedAt: Date.now(),
      versions: sanitizedVersions,
      notifications: sanitizedNotifs,
    };

    await kvPut(c.env, ADMIN_CONFIG_KV_KEY, JSON.stringify(nextConfig), { permanent: true });
    return c.json({ ok: true, data: nextConfig });
  });
}
