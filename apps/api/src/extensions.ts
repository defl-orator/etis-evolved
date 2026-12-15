import * as cheerio from 'cheerio';
import { Hono } from 'hono';
import { deleteCookie } from 'hono/cookie';
import { notifyAdminCrashInTelegram, notifyAdminUnknownTabInTelegram } from './telegram.ts';
import { sanitizeUnknownTabHtml, type UnknownTabEntry } from './unknown-tabs.ts';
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
  parseVisitsJournalPage,
  parseVisitsPairPage,
  type IGuestAudience,
  type IGuestFaculty,
  type IGuestGroup,
  type IGuestTeacher,
  type IPair,
  type ITimeTable,
} from '@etis-pwa/core';
import { fetchPublicEtisPage, resolveEtisUrl } from './etis-client.ts';
import { fetchEtisPageWithRelogin, postEtisFormWithRelogin, resolveActiveSession } from './session-relogin.ts';
import { kvDelete, kvGet, kvPut, sha256Hex, timingSafeEqualHex, type WorkerBindings } from './kv.ts';

export type { WorkerBindings };

const SESSION_COOKIE = 'etis_session';
const REBORN_FIREBASE_DB_URL = 'https://etisreborn-fab19-default-rtdb.europe-west1.firebasedatabase.app';

const PSU_FACULTIES: IGuestFaculty[] = [
  { id: 'ФМ', name: 'Физико-математический институт (Мехмат / Физфак)' },
  { id: 'ИКНТ', name: 'Институт компьютерных наук и технологий (ИКНТ)' },
  { id: 'ХМ', name: 'Химический факультет' },
  { id: 'БЛ', name: 'Биологический факультет' },
  { id: 'ГЛ', name: 'Геологический факультет' },
  { id: 'ГР', name: 'Географический факультет' },
  { id: 'ИП', name: 'Историко-политологический факультет' },
  { id: 'ФК', name: 'Филологический факультет' },
  { id: 'ЮР', name: 'Юридический факультет' },
  { id: 'ЭК', name: 'Экономический факультет' },
  { id: 'СФ', name: 'Факультет современных иностранных языков и литератур' },
  { id: 'ФС', name: 'Философско-социологический факультет' },
  { id: 'КП', name: 'Колледж профессионального образования (КПО)' },
  { id: 'ЛЦ', name: 'Лицей ПГНИУ' },
  { id: 'ПГУ', name: 'Общеуниверситетские и межфакультетские группы' },
];

const FACULTY_PREFIX_ALIASES: Record<string, string> = {
  ИТ: 'ИКНТ',
  ИКНТ: 'ИКНТ',
  ФМ: 'ФМ',
  ММ: 'ФМ',
  ФЗ: 'ФМ',
  ХМ: 'ХМ',
  БЛ: 'БЛ',
  ГЛ: 'ГЛ',
  ГР: 'ГР',
  ИП: 'ИП',
  ФК: 'ФК',
  ФЛ: 'ФК',
  ЮР: 'ЮР',
  ЭК: 'ЭК',
  СФ: 'СФ',
  ФС: 'ФС',
  КП: 'КП',
  ЛЦ: 'ЛЦ',
  ПГУ: 'ПГУ',
};

const FACULTY_NAME_BY_ID = new Map(PSU_FACULTIES.map((f) => [f.id, f.name]));

const PAIR_END_BY_START: Record<string, { pos: number; end: string }> = {
  '08:00': { pos: 1, end: '09:35' },
  '09:45': { pos: 2, end: '11:20' },
  '11:30': { pos: 3, end: '13:05' },
  '13:30': { pos: 4, end: '15:05' },
  '15:15': { pos: 5, end: '16:50' },
  '17:00': { pos: 6, end: '18:35' },
  '18:45': { pos: 7, end: '20:15' },
  '20:25': { pos: 8, end: '21:55' },
};

const WEEKDAYS_MON_SAT = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
] as const;

function getCurrentEduYear(now = new Date()): number {
  const year = now.getFullYear();
  const sept1 = new Date(year, 8, 1);
  // Понедельник недели, содержащей 1 сентября
  const dow = (sept1.getDay() + 6) % 7;
  const academicStart = new Date(year, 8, 1 - dow);
  if (now >= academicStart) return year;
  return year - 1;
}

function getCurrentEduWeek(now = new Date()): number {
  const eduYear = getCurrentEduYear(now);
  const sept1 = new Date(eduYear, 8, 1);
  const dow = (sept1.getDay() + 6) % 7;
  const firstMonday = new Date(eduYear, 8, 1 - dow);
  const diffDays = Math.floor((now.getTime() - firstMonday.getTime()) / (24 * 60 * 60 * 1000));
  const week = Math.floor(diffDays / 7) + 1;
  return Math.max(1, Math.min(47, week));
}

function hashAudienceId(name: string): number {
  let h = 2166136261;
  const clean = name.trim().toLowerCase();
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 100_000 + ((h >>> 0) % 899_900_000);
}

// Кэш полного справочника преподавателей ПГНИУ (напрямую с student.psu.ru/pls/stu_cus_et/tt_pkg.show_prep)
let cachedPsuTeachers: IGuestTeacher[] | null = null;
let cachedPsuTeachersAt = 0;
const TEACHERS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const PSU_TEACHERS_KV_KEY = 'cache:psu_teachers_v2';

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

    // Строгий regex внутри одного <td>...</td> (без захвата предыдущей ячейки «Нет занятий»)
    const rowRe = /<td[^>]*>((?:(?!<\/td>)[\s\S])*?add_rev\((\d+)\)(?:(?!<\/td>)[\s\S])*?)<\/td>/gi;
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
        .filter((s) => s.length > 2 && !/добавить онлайн|нет занятий/i.test(s));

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

/* ==================== ЖИВОЙ ИНДЕКС АУДИТОРИЙ И ГРУПП ПГНИУ (напрямую с student.psu.ru) ==================== */
interface CompactIndexPair {
  d: number; // 0..5 (Пн..Сб)
  t: string; // "08:00"
  s: string; // subject
  p: string; // teacher
  g?: string; // groups (for audience timetable)
  a?: string; // audience (for group timetable)
}

interface WeeklyPsuMeta {
  year: number;
  week: number;
  audiences: IGuestAudience[];
  groups: IGuestGroup[];
}

interface WeeklyPsuIndex {
  meta: WeeklyPsuMeta;
  audPairs: Record<string, CompactIndexPair[]>;
  grpPairs: Record<string, CompactIndexPair[]>;
  builtAt: number;
}

const WEEK_INDEX_MEM_TTL_MS = 60 * 60 * 1000; // 1 час в памяти инстанса
const WEEK_INDEX_KV_TTL_SEC = 60 * 60 * 12; // 12 часов в Cloudflare KV
const weekIndexMemCache = new Map<string, WeeklyPsuIndex>();
const weekMetaMemCache = new Map<string, { meta: WeeklyPsuMeta; at: number }>();
const inflightWeekBuilds = new Map<string, Promise<WeeklyPsuIndex | null>>();

function parseSubjectTypeMeta(subjectRaw: string): {
  subject: string;
  type: IPair['type'];
  typeLabel: string;
  shortType: string;
} {
  let subject = subjectRaw.trim();
  let type: IPair['type'] = 'other';
  let typeLabel = 'Занятие';
  let shortType = 'ПАРА';

  const typeMatch = subject.match(/\((лек|практ|лаб|сем|конс|экз|зач)[^)]*\)\s*$/i);
  if (typeMatch) {
    const tag = typeMatch[1].toLowerCase();
    subject = subject.slice(0, typeMatch.index).trim();
    if (tag.startsWith('лек')) {
      type = 'lecture';
      typeLabel = 'Лекция';
      shortType = 'ЛЕК';
    } else if (tag.startsWith('лаб')) {
      type = 'lab';
      typeLabel = 'Лабораторная';
      shortType = 'ЛАБ';
    } else if (tag.startsWith('практ') || tag.startsWith('сем')) {
      type = 'practice';
      typeLabel = 'Практика';
      shortType = 'ПРАКТ';
    } else if (tag.startsWith('конс')) {
      typeLabel = 'Консультация';
      shortType = 'КОНС';
    } else if (tag.startsWith('экз')) {
      typeLabel = 'Экзамен';
      shortType = 'ЭКЗ';
    } else if (tag.startsWith('зач')) {
      typeLabel = 'Зачёт';
      shortType = 'ЗАЧ';
    }
  }
  return { subject: subject || subjectRaw.trim(), type, typeLabel, shortType };
}

function decodeBasicHtmlEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function parseShowPrepWeekHtml(html: string, year: number, week: number): WeeklyPsuIndex {
  const rows = html.split(/<tr[^>]*>/i);
  let currentTeacher = '';

  const audInfoMap = new Map<string, IGuestAudience>();
  const audPairsMap = new Map<string, CompactIndexPair[]>();
  const grpInfoMap = new Map<string, IGuestGroup>();
  const grpPairsMap = new Map<string, CompactIndexPair[]>();

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];

    // Строка начала блока преподавателя содержит add_rev(ID)
    if (row.includes('add_rev(')) {
      const b = row.match(/<b[^>]*>([\s\S]*?)<\/b>/i);
      if (b) {
        currentTeacher = decodeBasicHtmlEntities(b[1].replace(/<[^>]+>/g, ''))
          .replace(/\s+/g, ' ')
          .trim();
      }
    }

    const timeMatch = row.match(/<td[^>]*align="center"[^>]*>(\d{1,2}:\d{2})<\/td>/i);
    if (!timeMatch) continue;
    const timeStart = timeMatch[1].padStart(5, '0');
    const afterTime = row.slice((timeMatch.index ?? 0) + timeMatch[0].length);
    const cells = afterTime.split(/<td[^>]*>/i);

    for (let d = 0; d < 6; d++) {
      const cell = cells[d + 1];
      if (!cell || cell.length < 25) continue;
      const endTd = cell.indexOf('</td>');
      const cellBody = endTd >= 0 ? cell.slice(0, endTd) : cell;
      if (!cellBody.includes('<b')) continue;

      const subjMatch = cellBody.match(/<b[^>]*>([\s\S]*?)<\/b>/i);
      if (!subjMatch) continue;
      const subject = decodeBasicHtmlEntities(subjMatch[1].replace(/<[^>]+>/g, ''))
        .replace(/\s+/g, ' ')
        .trim();
      if (!subject) continue;

      // Аудитории в ячейке (вида "ауд.512/2" или "ауд.138в/1")
      const audSet = new Set<string>();
      const audRe = /ауд\.?\s*([^\s<,&;()]+)/gi;
      let am: RegExpExecArray | null;
      while ((am = audRe.exec(cellBody)) !== null) {
        const cleanAud = am[1].replace(/[.,;]+$/, '').trim();
        if (cleanAud && /\d/.test(cleanAud)) {
          audSet.add(cleanAud);
        }
      }

      // Группы в ячейке (ссылки с p_fullname=...)
      const grpList: string[] = [];
      const grpSet = new Set<string>();
      const grpRe = /p_fullname=[^>]+>([^<]+)</gi;
      let gm: RegExpExecArray | null;
      while ((gm = grpRe.exec(cellBody)) !== null) {
        const cleanGrp = decodeBasicHtmlEntities(gm[1]).replace(/\s+/g, ' ').trim();
        if (cleanGrp && !grpSet.has(cleanGrp)) {
          grpSet.add(cleanGrp);
          grpList.push(cleanGrp);
        }
      }

      const groupsSummary = grpList.slice(0, 5).join(', ') + (grpList.length > 5 ? ` +${grpList.length - 5}` : '');
      const firstAud = audSet.values().next().value ?? '';

      for (const audName of audSet) {
        const audId = hashAudienceId(audName);
        const audKey = String(audId);
        if (!audInfoMap.has(audKey)) {
          const bm = audName.match(/\/(\d+[а-яa-z]?)$/i);
          audInfoMap.set(audKey, {
            id: audId,
            name: audName,
            building: bm?.[1] ?? undefined,
          });
        }
        let arr = audPairsMap.get(audKey);
        if (!arr) {
          arr = [];
          audPairsMap.set(audKey, arr);
        }
        if (!arr.some((x) => x.d === d && x.t === timeStart && x.s === subject && x.p === currentTeacher)) {
          arr.push({ d, t: timeStart, s: subject, p: currentTeacher, g: groupsSummary || undefined });
        }
      }

      for (const grpName of grpList) {
        if (!grpInfoMap.has(grpName)) {
          const prefMatch = grpName.match(/^([А-ЯЁA-Z0-9]+)\//);
          const rawPrefix = prefMatch?.[1] ?? '';
          const facultyId = FACULTY_PREFIX_ALIASES[rawPrefix] ?? undefined;
          const yearMatch = grpName.match(/-(\d{4})\b/);
          const entryYear = yearMatch ? Number(yearMatch[1]) : undefined;
          const course = entryYear ? Math.max(1, Math.min(6, year - entryYear + 1)) : 1;
          grpInfoMap.set(grpName, {
            id: grpName,
            name: grpName,
            facultyId,
            facultyName: facultyId ? FACULTY_NAME_BY_ID.get(facultyId) : undefined,
            course,
            period: week <= 22 ? 1 : 2,
            year,
          });
        }
        let arr = grpPairsMap.get(grpName);
        if (!arr) {
          arr = [];
          grpPairsMap.set(grpName, arr);
        }
        if (!arr.some((x) => x.d === d && x.t === timeStart && x.s === subject && x.p === currentTeacher)) {
          arr.push({ d, t: timeStart, s: subject, p: currentTeacher, a: firstAud || undefined });
        }
      }
    }
  }

  const audiences = Array.from(audInfoMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'ru', { numeric: true }),
  );
  const groups = Array.from(grpInfoMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'ru', { numeric: true }),
  );

  return {
    meta: { year, week, audiences, groups },
    audPairs: Object.fromEntries(audPairsMap),
    grpPairs: Object.fromEntries(grpPairsMap),
    builtAt: Date.now(),
  };
}

async function buildAndCacheWeeklyPsuIndex(
  week: number,
  env?: WorkerBindings,
): Promise<WeeklyPsuIndex | null> {
  const safeWeek = Math.max(1, Math.min(47, Math.round(week) || getCurrentEduWeek()));
  const eduYear = getCurrentEduYear();
  const cacheKey = `${eduYear}:${safeWeek}`;

  const mem = weekIndexMemCache.get(cacheKey);
  if (mem && Date.now() - mem.builtAt < WEEK_INDEX_MEM_TTL_MS) {
    return mem;
  }

  const existing = inflightWeekBuilds.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<WeeklyPsuIndex | null> => {
    try {
      const fetchWeek = async (ty: number) => {
        const html = await fetchPublicEtisPage('tt_pkg.show_prep', {
          p_term: '',
          p_week: safeWeek,
          p_ty_id: ty,
        });
        return parseShowPrepWeekHtml(html, ty, safeWeek);
      };

      let built = await fetchWeek(eduYear);
      if (built.meta.audiences.length === 0 && built.meta.groups.length === 0) {
        const prev = await fetchWeek(eduYear - 1);
        if (prev.meta.audiences.length > 0 || prev.meta.groups.length > 0) {
          built = prev;
        }
      }

      if (built.meta.audiences.length > 0 || built.meta.groups.length > 0) {
        weekIndexMemCache.set(cacheKey, built);
        weekMetaMemCache.set(cacheKey, { meta: built.meta, at: built.builtAt });
        if (env?.ETIS_SYNC_KV) {
          await Promise.all([
            env.ETIS_SYNC_KV.put(
              `cache:psu_week_meta_v1:${cacheKey}`,
              JSON.stringify(built.meta),
              { expirationTtl: WEEK_INDEX_KV_TTL_SEC },
            ),
            env.ETIS_SYNC_KV.put(
              `cache:psu_week_aud_v1:${cacheKey}`,
              JSON.stringify(built.audPairs),
              { expirationTtl: WEEK_INDEX_KV_TTL_SEC },
            ),
            env.ETIS_SYNC_KV.put(
              `cache:psu_week_grp_v1:${cacheKey}`,
              JSON.stringify(built.grpPairs),
              { expirationTtl: WEEK_INDEX_KV_TTL_SEC },
            ),
          ]).catch(() => {});
        }
      }
      return built;
    } catch {
      return null;
    } finally {
      inflightWeekBuilds.delete(cacheKey);
    }
  })();

  inflightWeekBuilds.set(cacheKey, task);
  return task;
}

async function getWeeklyPsuMeta(week: number, env?: WorkerBindings): Promise<WeeklyPsuMeta | null> {
  const safeWeek = Math.max(1, Math.min(47, Math.round(week) || getCurrentEduWeek()));
  const cacheKey = `${getCurrentEduYear()}:${safeWeek}`;

  const mem = weekMetaMemCache.get(cacheKey);
  if (mem && Date.now() - mem.at < WEEK_INDEX_MEM_TTL_MS) {
    return mem.meta;
  }

  try {
    const kvRaw = await kvGet(env, `cache:psu_week_meta_v1:${cacheKey}`);
    if (kvRaw) {
      const parsed = JSON.parse(kvRaw) as WeeklyPsuMeta;
      if (parsed && Array.isArray(parsed.audiences) && Array.isArray(parsed.groups)) {
        weekMetaMemCache.set(cacheKey, { meta: parsed, at: Date.now() });
        return parsed;
      }
    }
  } catch {
    // fallback to live build
  }

  const built = await buildAndCacheWeeklyPsuIndex(safeWeek, env);
  return built?.meta ?? null;
}

async function getWeeklyPsuPairsMap(
  kind: 'aud' | 'grp',
  week: number,
  env?: WorkerBindings,
): Promise<Record<string, CompactIndexPair[]> | null> {
  const safeWeek = Math.max(1, Math.min(47, Math.round(week) || getCurrentEduWeek()));
  const cacheKey = `${getCurrentEduYear()}:${safeWeek}`;

  const mem = weekIndexMemCache.get(cacheKey);
  if (mem && Date.now() - mem.builtAt < WEEK_INDEX_MEM_TTL_MS) {
    return kind === 'aud' ? mem.audPairs : mem.grpPairs;
  }

  try {
    const kvRaw = await kvGet(env, `cache:psu_week_${kind}_v1:${cacheKey}`);
    if (kvRaw) {
      return JSON.parse(kvRaw) as Record<string, CompactIndexPair[]>;
    }
  } catch {
    // fallback to live build
  }

  const built = await buildAndCacheWeeklyPsuIndex(safeWeek, env);
  if (!built) return null;
  return kind === 'aud' ? built.audPairs : built.grpPairs;
}

const MONTHS_GEN_RU = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
] as const;

function getWeekDayDate(week: number, dayIndex: number, eduYear = getCurrentEduYear()): Date {
  const sept1 = new Date(eduYear, 8, 1);
  const dow = (sept1.getDay() + 6) % 7;
  const firstMonday = new Date(eduYear, 8, 1 - dow);
  return new Date(
    firstMonday.getFullYear(),
    firstMonday.getMonth(),
    firstMonday.getDate() + (week - 1) * 7 + dayIndex,
  );
}

function formatRuDayMonth(d: Date): string {
  return `${d.getDate()} ${MONTHS_GEN_RU[d.getMonth()]}`;
}

function formatIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatShortDateRange(mon: Date, sat: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${mon.getDate()}.${pad(mon.getMonth() + 1)}–${sat.getDate()}.${pad(sat.getMonth() + 1)}`;
}

function compactPairsToTimeTable(
  entries: CompactIndexPair[],
  week: number,
  mode: 'audience' | 'group',
): ITimeTable {
  const eduYear = getCurrentEduYear();
  const monDate = getWeekDayDate(week, 0, eduYear);
  const satDate = getWeekDayDate(week, 5, eduYear);

  const days = WEEKDAYS_MON_SAT.map((weekday, dIdx) => {
    const dayDate = getWeekDayDate(week, dIdx, eduYear);
    const dayItems = entries
      .filter((e) => e.d === dIdx)
      .sort((a, b) => a.t.localeCompare(b.t));

    const pairs: IPair[] = dayItems.map((item, idx) => {
      const slot = PAIR_END_BY_START[item.t];
      const meta = parseSubjectTypeMeta(item.s);
      let audience = mode === 'audience' ? (item.g || '') : (item.a || '');
      let building = '';
      if (mode === 'group' && audience) {
        const bm = audience.match(/\/(\d+[а-яa-z]?)$/i);
        if (bm) {
          building = bm[1];
          audience = audience.replace(/\/\d+[а-яa-z]?$/i, '');
        }
      }
      return {
        id: `${mode}-${week}-${dIdx}-${idx}`,
        position: slot?.pos ?? idx + 1,
        timeStart: item.t,
        timeEnd: slot?.end ?? '',
        subject: meta.subject,
        type: meta.type,
        typeLabel: meta.typeLabel,
        shortType: meta.shortType,
        teacher: item.p || '',
        audience,
        building,
        source: 'etis',
      };
    });

    return {
      weekday,
      dateLabel: formatRuDayMonth(dayDate),
      isoDate: formatIsoDate(dayDate),
      pairs,
    };
  });

  return {
    week,
    dateRange: formatShortDateRange(monDate, satDate),
    weekInfo: { first: 1, last: 47, selected: week },
    days,
  };
}

export function registerExtensionRoutes(app: Hono<{ Bindings: WorkerBindings }>) {
  /* ==================== 0. ОПИСАНИЕ ПРЕДМЕТА / ТЕМАТИКА (stu.tpr / stu.theme) ==================== */
  app.get('/api/subject', async (c) => {
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const href = c.req.query('href')?.trim();
    if (!href) return c.json({ ok: false, error: 'Не указана ссылка на предмет' }, 400);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, href);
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu.teachers');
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
    const session = await resolveActiveSession(c);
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
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, target);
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu.electr');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu.orders');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const detailHref = c.req.query('href')?.trim();
    try {
      const target = detailHref || 'stu_pay.contract_list';
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, target);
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const pairHref = c.req.query('href')?.trim();
    try {
      const target = pairHref || 'stu_jour.group_tt';
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, target);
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu_plus.advice');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu.about');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    const href = c.req.query('href')?.trim();
    const target = href || 'est_pkg.show_list';
    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, target);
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu_plus.blank_forms');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu.ses');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu.sc_portfolio');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu.special_est_list');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    const body = await c.req
      .json<{ action?: string; fields?: Record<string, string> }>()
      .catch(() => ({} as { action?: string; fields?: Record<string, string> }));
    const fields = body.fields ?? {};
    const rawAction = (body.action ?? '').trim().replace(/^\/+/, '');
    const safeAction =
      rawAction &&
      /^stu\.special_est[a-z0-9_.-]*(\?[^#\s]*)?$/i.test(rawAction) &&
      !rawAction.includes('..')
        ? rawAction
        : 'stu.special_est_action';
    try {
      const { html, unauthorized } = await postEtisFormWithRelogin(c, safeAction, fields);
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    const href = c.req.query('href')?.trim();
    if (!href) return c.json({ ok: false, error: 'Не указана ссылка на статистику' }, 400);
    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, href);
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    const body = await c.req
      .json<{ action?: string; fields?: Record<string, string> }>()
      .catch(() => ({} as { action?: string; fields?: Record<string, string> }));
    const rawAction = (body.action ?? '').trim().replace(/^\/+/, '');
    if (
      !rawAction ||
      !/^(?:stu\.teach_plan|stu\.fcl_|ebl_stu\.)[a-z0-9_.-]*(\?[^#\s]*)?$/i.test(rawAction) ||
      rawAction.includes('..')
    ) {
      return c.json({ ok: false, error: 'Некорректный адрес формы учебного плана' }, 400);
    }
    try {
      const { html, unauthorized } = await postEtisFormWithRelogin(c, rawAction, body.fields ?? {});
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'cert_pkg.stu_certif');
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
    const session = await resolveActiveSession(c);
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
      const { html, unauthorized } = await postEtisFormWithRelogin(c, 'cert_pkg.stu_certif', {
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
    const session = await resolveActiveSession(c);
    if (!session) return c.text('Необходима авторизация', 401);

    const id = c.req.query('id')?.trim() ?? '';
    if (!id || !/^[a-zA-Z0-9_-]{1,32}$/.test(id)) {
      return c.text('Некорректный код справки', 400);
    }

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'cert_pkg.stu_certif', {
        p_creq_id: id,
        p_action: 'VIEW',
      });
      if (unauthorized) return c.text('Сессия ЕТИС истекла', 401);
      const bodyHtml = cutCertificateViewHtml(html);
      const safeId = id.replace(/[<>&"']/g, '');
      c.header(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      );
      return c.html(
        `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Справка #${safeId}</title><style>body{font-family:system-ui,-apple-system,sans-serif;padding:24px;max-width:840px;margin:0 auto;color:#111}table{border-collapse:collapse;width:100%}</style></head><body>${bodyHtml}</body></html>`,
      );
    } catch {
      return c.text('Не удалось открыть справку', 502);
    }
  });

  /* ==================== 2. ЗАПИСЬ НА ФИЗКУЛЬТУРУ (stu_phs.show_slots) ==================== */
  app.get('/api/pe-slots', async (c) => {
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu_phs.show_slots');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const body = await c.req
      .json<{ action?: string; fields?: Record<string, string> }>()
      .catch(() => ({} as { action?: string; fields?: Record<string, string> }));

    const rawAction = (body.action ?? '').trim().replace(/^\/+/, '');
    const targetAction =
      rawAction &&
      /^stu_phs\.[a-z0-9_.-]+(\?[^#\s]*)?$/i.test(rawAction) &&
      !rawAction.includes('..')
        ? rawAction
        : 'stu_phs.save_slots';
    const fields = body.fields ?? {};

    try {
      const { html, unauthorized } = await postEtisFormWithRelogin(c, targetAction, fields);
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
      const refreshed = await fetchEtisPageWithRelogin(c, 'stu_phs.show_slots');
      return c.json({ ok: true, data: parsePeSlotsPage(refreshed.html) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Ошибка сохранения записи' }, 502);
    }
  });

  /* ==================== 3. АНКЕТИРОВАНИЕ ПО СЕМЕСТРУ (stu.term_test) ==================== */
  app.get('/api/questionnaires', async (c) => {
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, 'stu.term_test');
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
    const session = await resolveActiveSession(c);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация' }, 401);

    const url = c.req.query('url');
    if (!url) return c.json({ ok: false, error: 'Не указана ссылка на анкету' }, 400);

    try {
      const { html, unauthorized } = await fetchEtisPageWithRelogin(c, url);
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
    const session = await resolveActiveSession(c);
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
      rawAction &&
      /^stu\.term_test[a-z0-9_.-]*(\?[^#\s]*)?$/i.test(rawAction) &&
      !rawAction.includes('..')
        ? rawAction
        : 'stu.term_test_save';

    try {
      const { html, unauthorized } = await postEtisFormWithRelogin(c, safeAction, fields);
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

  /* ==================== 4. ГОСТЕВОЙ ПОИСК РАСПИСАНИЯ (БЕЗ АВТОРИЗАЦИИ — НАПРЯМУЮ С student.psu.ru) ==================== */
  app.get('/api/guest/faculties', (c) => {
    c.header('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    return c.json({ ok: true, data: PSU_FACULTIES });
  });

  app.get('/api/guest/groups', async (c) => {
    const query = c.req.query('query')?.trim() ?? '';
    const facultyId = c.req.query('facultyId')?.trim() ?? '';
    if (!query && !facultyId) return c.json({ ok: true, data: [] });

    const currentWeek = getCurrentEduWeek();
    let meta = await getWeeklyPsuMeta(currentWeek, c.env);
    if (!meta || meta.groups.length === 0) {
      meta = await getWeeklyPsuMeta(Math.max(1, currentWeek - 1), c.env);
    }
    const allGroups = meta?.groups ?? [];
    const q = query.toLowerCase();
    const matched = allGroups
      .filter((g) => {
        const matchFac = !facultyId || g.facultyId === facultyId;
        const matchQ =
          !q ||
          g.name.toLowerCase().includes(q) ||
          (g.facultyName && g.facultyName.toLowerCase().includes(q));
        return matchFac && matchQ;
      })
      .slice(0, 50);

    c.header('Cache-Control', 'public, max-age=1800, stale-while-revalidate=86400');
    return c.json({ ok: true, data: matched });
  });

  app.get('/api/guest/teachers', async (c) => {
    const query = c.req.query('query')?.trim() ?? '';
    if (query.length < 2) return c.json({ ok: true, data: [] });

    const directory = await getLivePsuTeachersDirectory(c.env);
    const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').trim();
    const qNorm = norm(query);
    const qTokens = qNorm
      .replace(/\./g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    const matched = directory
      .filter((t) => {
        const nameNorm = norm(t.name);
        if (nameNorm.includes(qNorm)) return true;
        if (t.cathedraName && norm(t.cathedraName).includes(qNorm)) return true;
        if (qTokens.length >= 2) {
          const nameWords = nameNorm.split(/\s+/).filter(Boolean);
          if (nameWords.length >= qTokens.length) {
            return qTokens.every((qt, idx) => nameWords[idx]?.startsWith(qt));
          }
        }
        return false;
      })
      .slice(0, 50);
    c.header('Cache-Control', 'public, max-age=1800, stale-while-revalidate=86400');
    return c.json({ ok: true, data: matched });
  });

  app.get('/api/guest/audiences', async (c) => {
    const query = c.req.query('query')?.trim() ?? '';
    const building = c.req.query('building')?.trim() ?? '';
    if (!query && !building) return c.json({ ok: true, data: [] });

    const currentWeek = getCurrentEduWeek();
    let meta = await getWeeklyPsuMeta(currentWeek, c.env);
    if (!meta || meta.audiences.length === 0) {
      meta = await getWeeklyPsuMeta(Math.max(1, currentWeek - 1), c.env);
    }
    const allAudiences = meta?.audiences ?? [];
    const q = query.toLowerCase().replace(/^ауд\.?\s*/i, '');
    const b = building.toLowerCase();
    const matched = allAudiences
      .filter((a) => {
        const matchQ =
          !q ||
          a.name.toLowerCase().includes(q) ||
          `ауд.${a.name}`.toLowerCase().includes(q);
        const matchB = !b || (a.building ?? '').toLowerCase() === b;
        return matchQ && matchB;
      })
      .slice(0, 60);

    c.header('Cache-Control', 'public, max-age=1800, stale-while-revalidate=86400');
    return c.json({ ok: true, data: matched });
  });

  app.get('/api/guest/timetable/group', async (c) => {
    const groupId = c.req.query('groupId')?.trim();
    const week = Number(c.req.query('week') ?? getCurrentEduWeek());
    if (!groupId) return c.json({ ok: false, error: 'Не указана группа' }, 400);

    try {
      const grpMap = await getWeeklyPsuPairsMap('grp', week, c.env);
      if (!grpMap) {
        return c.json({ ok: false, error: 'Не удалось загрузить расписание ПГНИУ за выбранную неделю' }, 502);
      }
      const entries = grpMap[groupId] ?? [];
      c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
      return c.json({ ok: true, data: compactPairsToTimeTable(entries, week, 'group') });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Не удалось загрузить расписание группы' }, 502);
    }
  });

  app.get('/api/guest/timetable/teacher', async (c) => {
    const teacherId = c.req.query('teacherId');
    const cathedraId = c.req.query('cathedraId') ?? '';
    const week = Number(c.req.query('week') ?? getCurrentEduWeek());
    const eduYear = getCurrentEduYear();
    if (!teacherId) return c.json({ ok: false, error: 'Не указан преподаватель' }, 400);

    try {
      // p_term='' обязателен при передаче p_week (иначе ЕТИС игнорирует неделю и возвращает весь семестр)
      const fetchForYear = async (ty: number) => {
        const html = await fetchPublicEtisPage('tt_pkg.show_prep', {
          p_term: '',
          p_week: week,
          p_sdiv_id: cathedraId,
          p_peo_id: teacherId,
          p_ty_id: ty,
        });
        return parsePublicTimetableHtml(html, week);
      };

      let parsed = await fetchForYear(eduYear);
      const hasPairs = (tt: ITimeTable) => tt.days.some((d) => d.pairs.length > 0);
      if (!hasPairs(parsed)) {
        const fallbackPrev = await fetchForYear(eduYear - 1);
        if (hasPairs(fallbackPrev)) parsed = fallbackPrev;
      }
      c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
      return c.json({ ok: true, data: parsed });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Не удалось загрузить расписание преподавателя' }, 502);
    }
  });

  app.get('/api/guest/timetable/audience', async (c) => {
    const audienceId = c.req.query('audienceId')?.trim();
    const week = Number(c.req.query('week') ?? getCurrentEduWeek());
    if (!audienceId) return c.json({ ok: false, error: 'Не указана аудитория' }, 400);

    try {
      const audMap = await getWeeklyPsuPairsMap('aud', week, c.env);
      if (!audMap) {
        return c.json({ ok: false, error: 'Не удалось загрузить расписание аудиторий с student.psu.ru' }, 502);
      }
      const entries = audMap[audienceId] ?? [];
      c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
      return c.json({ ok: true, data: compactPairsToTimeTable(entries, week, 'audience') });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'Не удалось загрузить расписание аудитории' }, 502);
    }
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
        if (existing.writeTokenHash && !timingSafeEqualHex(existing.writeTokenHash, incomingHash)) {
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
      if (!timingSafeEqualHex(existing.writeTokenHash, incomingHash)) {
        return c.json({ ok: false, error: 'Неверный ключ доступа' }, 403);
      }
    }
    await kvDelete(c.env, `vault:${vaultId}`);
    return c.json({ ok: true, data: { deleted: true } });
  });

  /* ==================== 7. ПРОКСИ ПУБЛИЧНЫХ .ICS КАЛЕНДАРЕЙ (webcal:// и https://) ==================== */
  app.get('/api/ics/fetch', async (c) => {
    // Требуем реальную сессию ЕТИС — заголовки Origin/Referer/Sec-Fetch-Site легко подделать вне браузера
    const session = await resolveActiveSession(c);
    if (!session) {
      return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    }

    const rawUrl = c.req.query('url')?.trim() ?? '';
    if (!rawUrl || rawUrl.length > 2048) {
      return c.json({ ok: false, error: 'Не указана ссылка на календарь' }, 400);
    }
    const normalized = rawUrl.replace(/^webcal:\/\//i, 'https://');

    const isBlockedHost = (rawHost: string) => {
      const h = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
      if (!h) return true;
      if (
        h === 'localhost' ||
        h.endsWith('.localhost') ||
        h.endsWith('.local') ||
        h.endsWith('.internal') ||
        h.endsWith('.arpa')
      ) {
        return true;
      }
      // Блокируем числовые/hex/octal IPv4 (например 0x7f000001, 2130706433, 0177.0.0.1, 127.1)
      if (/^(0x[0-9a-f]+|\d+)$/i.test(h)) return true;
      if (/^0\d+\./.test(h)) return true;
      // Приватные/локальные/link-local/CGNAT IPv4 и IPv4-mapped IPv6
      const ipv4Clean = h.startsWith('::ffff:') ? h.slice(7) : h;
      if (
        /^(127\.|10\.|192\.168\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|172\.(1[6-9]|2\d|3[01])\.|0\.|22[4-9]\.|23\d\.|24\d\.|25[0-5]\.)/.test(
          ipv4Clean,
        )
      ) {
        return true;
      }
      // Сокращённые IPv4 вида 127.1, 10.1
      if (/^(127|10|0)\.\d+(\.\d+)?$/.test(ipv4Clean)) return true;
      // Приватные/локальные IPv6
      if (h === '::1' || h === '::' || /^(fe[89ab][0-9a-f]:|fc|fd|::ffff:)/i.test(h)) {
        return true;
      }
      return false;
    };

    const validateCalendarUrl = (candidate: string): URL | null => {
      let u: URL;
      try {
        u = new URL(candidate);
      } catch {
        return null;
      }
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      if (u.username || u.password) return null;
      if (u.port && u.port !== '80' && u.port !== '443') return null;
      if (isBlockedHost(u.hostname)) return null;
      return u;
    };

    let currentUrl = validateCalendarUrl(normalized);
    if (!currentUrl) {
      return c.json({ ok: false, error: 'Недопустимый адрес календаря' }, 400);
    }

    try {
      let resp: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        resp = await fetch(currentUrl.toString(), {
          headers: {
            Accept: 'text/calendar, text/plain, */*',
            'User-Agent': 'ETIS-EVOLVED-Calendar-Sync/1.0',
          },
          redirect: 'manual',
        });

        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) break;
          const next = validateCalendarUrl(new URL(loc, currentUrl).toString());
          if (!next) {
            return c.json({ ok: false, error: 'Недопустимый редирект календаря' }, 400);
          }
          currentUrl = next;
          continue;
        }
        break;
      }

      if (!resp || !resp.ok) {
        return c.json({ ok: false, error: `Календарь вернул статус ${resp?.status ?? 502}` }, 502);
      }
      const contentLen = Number(resp.headers.get('content-length') ?? '0');
      if (contentLen > 2 * 1024 * 1024) {
        return c.json({ ok: false, error: 'Файл календаря слишком большой (>2 МБ)' }, 413);
      }
      const text = await resp.text();
      if (text.length > 2 * 1024 * 1024) {
        return c.json({ ok: false, error: 'Файл календаря слишком большой (>2 МБ)' }, 413);
      }
      if (!text.includes('BEGIN:VCALENDAR')) {
        return c.json({ ok: false, error: 'Ответ сервера не является корректным файлом .ics' }, 400);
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
  // Хэш админ-ключа задаётся исключительно через секрет `wrangler secret put ADMIN_KEY_HASH` (fail-closed)
  const ADMIN_CONFIG_KV_KEY = 'admin:app_config_v1';

  async function verifyAdminHeader(c: {
    req: { header: (name: string) => string | undefined };
    env?: WorkerBindings;
  }): Promise<boolean> {
    const expectedHash = c.env?.ADMIN_KEY_HASH?.trim();
    if (!expectedHash) return false;
    const rawKey = (c.req.header('X-Admin-Key') ?? '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!rawKey) return false;
    const incomingHash = await sha256Hex(rawKey);
    return timingSafeEqualHex(incomingHash, expectedHash);
  }

  app.get('/api/admin/verify', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Недостаточно прав' }, 403);
    }
    return c.json({ ok: true, data: { isAdmin: true } });
  });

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
    currentVersion: '1.0.4',
    updatedAt: Date.now(),
    versions: [
      {
        id: 'v-1-0-4',
        version: '1.0.4',
        date: '2026-12-15',
        title: 'Автологин и уведомления об оценках',
        notes: 'Добавлен режим «Оставаться в системе» с автоматическим продлением сессии ЕТИС. Пофикшены и улучшены уведомления об изменениях оценок на сайте и в Telegram-боте (с указанием предмета, КТ и дельты баллов), а также отображение баллов и кэш при переключении семестров.',
      },
      {
        id: 'v-1-0-3',
        version: '1.0.3',
        date: '2026-12-12',
        title: 'Объединение настроек с профилем и фиксы',
        notes: 'Объединены настройки и профиль в единое окно. Пофикшены синхронизация и дублирование уведомлений, отображение истории изменений баллов в оценках, а также загрузка расписания без мигания устаревшего кэша.',
      },
      {
        id: 'v-1-0-2',
        version: '1.0.2',
        date: '2026-12-12',
        title: 'Консультации в Telegram и фиксы вкладок',
        notes: 'В Telegram-бот добавлены консультации (из ЕТИС и загруженного файла) и динамические кнопки в сводках по реальным изменениям. Пофикшены вкладки, уведомления о новых объявлениях и снятие индикатора непрочитанных.',
      },
      {
        id: 'v-1-0-1',
        version: '1.0.1',
        date: '2026-12-08',
        title: 'Telegram-бот и исправления кэша',
        notes: 'Добавлен Telegram-бот (@etisevolved_app) с расписанием, оценками, объявлениями и автосводками по единому токену из раздела «Внешние сервисы». Исправлено сохранение оффлайн-кэша расписания после перезагрузки и на других устройствах.',
      },
      {
        id: 'v-1-0-0',
        version: '1.0.0',
        date: '2026-12-02',
        title: 'ЕТИС EVOLVED',
        notes: 'Объединение ЕТИС REBORN и ЕТИС Mobile. Поддержка MCP сервера. Встроенный ридер документов.',
      },
    ],
    notifications: [],
  });

  app.get('/api/public/app-config', async (c) => {
    c.header('Cache-Control', 'public, max-age=120, stale-while-revalidate=600');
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
    if (!(await verifyAdminHeader(c))) {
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

  /* ==================== 9. ТЕЛЕМЕТРИЯ КРАШЕЙ (ОБЕЗЛИЧЕННАЯ, БЕЗ PII) ==================== */
  interface CrashReportEntry {
    id: string;
    kind: 'react' | 'runtime' | 'promise' | 'nav';
    message: string;
    stack?: string;
    componentStack?: string;
    buildTime?: string;
    count: number;
    firstSeen: number;
    lastSeen: number;
    routes: string[];
    platforms: string[];
  }

  const CRASHES_KV_KEY = 'admin:crashes:v1';
  const CRASH_REPEAT_WRITE_COOLDOWN_MS = 5 * 60 * 1000;
  const recentCrashWriteAt = new Map<string, number>();

  app.post('/api/telemetry/crash', async (c) => {
    const rawText = await c.req.text().catch(() => '');
    if (!rawText || rawText.length > 8192) {
      return c.json({ ok: false, error: 'Некорректный размер отчёта' }, 400);
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return c.json({ ok: false, error: 'Некорректный JSON' }, 400);
    }

    const message = String(body.message ?? '').trim().slice(0, 400);
    if (!message) {
      return c.json({ ok: false, error: 'Пустое сообщение об ошибке' }, 400);
    }

    const rawKind = String(body.kind ?? 'runtime');
    const kind: CrashReportEntry['kind'] =
      rawKind === 'react' || rawKind === 'promise' || rawKind === 'nav' ? rawKind : 'runtime';
    const stack = body.stack ? String(body.stack).trim().slice(0, 2400) : undefined;
    const componentStack = body.componentStack
      ? String(body.componentStack).trim().slice(0, 1200)
      : undefined;
    const route = String(body.route ?? '/app')
      .split('?')[0]
      .split('#')[0]
      .trim()
      .slice(0, 120);
    const platform = String(body.platform ?? 'Unknown').trim().slice(0, 80);
    const buildTime = body.buildTime ? String(body.buildTime).trim().slice(0, 40) : undefined;

    const topFrame = (stack ?? '').split('\n')[0]?.trim().slice(0, 120) ?? '';
    const fingerprint = (await sha256Hex(`${kind}|${message.slice(0, 180)}|${topFrame}`)).slice(0, 16);
    const now = Date.now();

    // Повторные идентичные краши в пределах 5 минут не дёргают KV (защита от выжигания лимита KV writes)
    const lastWrittenAt = recentCrashWriteAt.get(fingerprint) ?? 0;
    if (lastWrittenAt > 0 && now - lastWrittenAt < CRASH_REPEAT_WRITE_COOLDOWN_MS) {
      return c.json({ ok: true });
    }
    if (recentCrashWriteAt.size > 500) {
      for (const [k, ts] of recentCrashWriteAt) {
        if (now - ts >= CRASH_REPEAT_WRITE_COOLDOWN_MS) recentCrashWriteAt.delete(k);
      }
    }
    recentCrashWriteAt.set(fingerprint, now);

    let list: CrashReportEntry[] = [];
    try {
      const existingRaw = await kvGet(c.env, CRASHES_KV_KEY);
      if (existingRaw) {
        const parsed = JSON.parse(existingRaw);
        if (Array.isArray(parsed)) list = parsed as CrashReportEntry[];
      }
    } catch {
      list = [];
    }

    const idx = list.findIndex((item) => item.id === fingerprint);
    if (idx >= 0) {
      const prev = list[idx];
      const nextRoutes = Array.from(new Set([route, ...(prev.routes ?? [])])).slice(0, 8);
      const nextPlatforms = Array.from(new Set([platform, ...(prev.platforms ?? [])])).slice(0, 8);
      list[idx] = {
        ...prev,
        stack: stack || prev.stack,
        componentStack: componentStack || prev.componentStack,
        buildTime: buildTime || prev.buildTime,
        count: (prev.count || 1) + 1,
        lastSeen: now,
        routes: nextRoutes,
        platforms: nextPlatforms,
      };
    } else {
      list.unshift({
        id: fingerprint,
        kind,
        message,
        stack,
        componentStack,
        buildTime,
        count: 1,
        firstSeen: now,
        lastSeen: now,
        routes: route ? [route] : [],
        platforms: platform ? [platform] : [],
      });
    }

    const savedEntry = idx >= 0 ? list[idx] : list[0];
    list.sort((a, b) => b.lastSeen - a.lastSeen);
    const trimmed = list.slice(0, 80);
    await kvPut(c.env, CRASHES_KV_KEY, JSON.stringify(trimmed), { permanent: true });

    if (savedEntry) {
      const notifyPromise = notifyAdminCrashInTelegram(c.env, {
        id: savedEntry.id,
        kind: savedEntry.kind,
        message: savedEntry.message,
        stack: savedEntry.stack,
        route,
        platform,
        buildTime: savedEntry.buildTime,
        count: savedEntry.count,
        isNew: idx < 0,
      }).catch(() => false);
      try {
        c.executionCtx.waitUntil(notifyPromise);
      } catch {
        await notifyPromise;
      }
    }

    return c.json({ ok: true });
  });

  app.get('/api/admin/crashes', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }
    try {
      const raw = await kvGet(c.env, CRASHES_KV_KEY);
      const parsed = raw ? (JSON.parse(raw) as CrashReportEntry[]) : [];
      return c.json({ ok: true, data: Array.isArray(parsed) ? parsed : [] });
    } catch {
      return c.json({ ok: true, data: [] });
    }
  });

  app.delete('/api/admin/crashes', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }
    await kvPut(c.env, CRASHES_KV_KEY, '[]', { permanent: true });
    return c.json({ ok: true, data: [] });
  });

  app.delete('/api/admin/crashes/:id', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }
    const id = c.req.param('id');
    let list: CrashReportEntry[] = [];
    try {
      const raw = await kvGet(c.env, CRASHES_KV_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed as CrashReportEntry[];
      }
    } catch {
      list = [];
    }
    const next = list.filter((item) => item.id !== id);
    await kvPut(c.env, CRASHES_KV_KEY, JSON.stringify(next), { permanent: true });
    return c.json({ ok: true, data: next });
  });

  /* ==================== 10. СТАТИСТИКА ОНЛАЙНА И УСТАНОВОК (ТОЛЬКО ДЛЯ АДМИН-ПАНЕЛИ) ==================== */
  interface StoredUsageStats {
    landingOpensTotal: number;
    landingOpensUnique: number;
    pwaInstalls: number;
    uniqueUsers: number;
    onlineSessions: Record<string, number>;
    updatedAt: number;
  }

  const STATS_KV_KEY = 'admin:stats:v1';
  const ONLINE_TTL_MS = 5 * 60 * 1000;
  const STATS_FLUSH_INTERVAL_MS = 15 * 60 * 1000; // Сбрасываем не чаще раза в 15 мин (<= 96 KV writes/день вместо 1440)
  let cachedUsageStats: StoredUsageStats | null = null;
  let lastStatsFlushAt = 0;

  async function readUsageStats(env: WorkerBindings | undefined): Promise<StoredUsageStats> {
    if (cachedUsageStats) return cachedUsageStats;
    const empty: StoredUsageStats = {
      landingOpensTotal: 0,
      landingOpensUnique: 0,
      pwaInstalls: 0,
      uniqueUsers: 0,
      onlineSessions: {},
      updatedAt: Date.now(),
    };
    try {
      const raw = await kvGet(env, STATS_KV_KEY);
      if (!raw) {
        cachedUsageStats = empty;
        return empty;
      }
      const parsed = JSON.parse(raw) as Partial<StoredUsageStats>;
      cachedUsageStats = {
        landingOpensTotal: Number(parsed.landingOpensTotal) || 0,
        landingOpensUnique: Number(parsed.landingOpensUnique) || 0,
        pwaInstalls: Number(parsed.pwaInstalls) || 0,
        uniqueUsers: Number(parsed.uniqueUsers) || 0,
        onlineSessions:
          parsed.onlineSessions && typeof parsed.onlineSessions === 'object'
            ? parsed.onlineSessions
            : {},
        updatedAt: Number(parsed.updatedAt) || Date.now(),
      };
      return cachedUsageStats;
    } catch {
      cachedUsageStats = empty;
      return empty;
    }
  }

  function pruneOnlineSessions(sessions: Record<string, number>, now: number): Record<string, number> {
    const entries = Object.entries(sessions)
      .filter(([, ts]) => typeof ts === 'number' && now - ts <= ONLINE_TTL_MS)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 500);
    return Object.fromEntries(entries);
  }

  app.post('/api/telemetry/event', async (c) => {
    const rawText = await c.req.text().catch(() => '');
    if (!rawText || rawText.length > 1024) {
      return c.json({ ok: false }, 400);
    }
    let body: { type?: string; sid?: string; unique?: boolean };
    try {
      body = JSON.parse(rawText) as { type?: string; sid?: string; unique?: boolean };
    } catch {
      return c.json({ ok: false }, 400);
    }

    const type = body.type;
    if (
      type !== 'landing_open' &&
      type !== 'heartbeat' &&
      type !== 'pwa_install' &&
      type !== 'app_visit'
    ) {
      return c.json({ ok: false }, 400);
    }

    const now = Date.now();
    const stats = await readUsageStats(c.env);
    stats.onlineSessions = pruneOnlineSessions(stats.onlineSessions, now);

    if (type === 'landing_open') {
      stats.landingOpensTotal += 1;
      if (body.unique !== false) stats.landingOpensUnique += 1;
    } else if (type === 'pwa_install') {
      stats.pwaInstalls += 1;
    } else if (type === 'app_visit') {
      stats.uniqueUsers += 1;
    } else if (type === 'heartbeat') {
      const sid = String(body.sid ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
      if (sid) {
        stats.onlineSessions[sid] = now;
      }
    }

    stats.updatedAt = now;
    // Не спамим KV на каждый heartbeat/app_visit (лимит Free Plan — 1000 KV writes/день): сбрасываем раз в 15 минут
    const shouldFlushNow =
      (type === 'pwa_install' && now - lastStatsFlushAt >= 60_000) ||
      (lastStatsFlushAt > 0 && now - lastStatsFlushAt >= STATS_FLUSH_INTERVAL_MS);
    if (lastStatsFlushAt === 0) {
      lastStatsFlushAt = now;
    } else if (shouldFlushNow) {
      lastStatsFlushAt = now;
      await kvPut(c.env, STATS_KV_KEY, JSON.stringify(stats), { permanent: true });
    }
    return c.json({ ok: true });
  });

  app.get('/api/admin/stats', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }
    const now = Date.now();
    const stats = await readUsageStats(c.env);
    const activeSessions = pruneOnlineSessions(stats.onlineSessions, now);
    return c.json({
      ok: true,
      data: {
        onlineNow: Object.keys(activeSessions).length,
        landingOpensTotal: stats.landingOpensTotal,
        landingOpensUnique: stats.landingOpensUnique,
        pwaInstalls: stats.pwaInstalls,
        uniqueUsers: stats.uniqueUsers,
        updatedAt: stats.updatedAt,
      },
    });
  });

  /* ==================== 10.5 ЛИМИТЫ CLOUDFLARE FREE PLAN (GraphQL Analytics API) ==================== */
  interface CloudflareLimitsSnapshot {
    configured: boolean;
    fetchedAt: number;
    resetAtUtc: string;
    periodDateUtc: string;
    error?: string;
    workers: {
      requests: number;
      requestsLimit: number;
      errors: number;
      subrequests: number;
      cpuP50Ms: number | null;
      cpuP99Ms: number | null;
      cpuLimitMs: number;
    };
    kv: {
      reads: number;
      readsLimit: number;
      writes: number;
      writesLimit: number;
      deletes: number;
      deletesLimit: number;
      lists: number;
      listsLimit: number;
      storageBytes: number;
      storageLimitBytes: number;
      keyCount: number;
    };
  }

  let cachedCfLimits: { data: CloudflareLimitsSnapshot; expiresAt: number } | null = null;
  const CF_LIMITS_CACHE_TTL_MS = 60_000;

  function buildEmptyCfLimits(configured: boolean, error?: string): CloudflareLimitsSnapshot {
    const now = new Date();
    const periodDateUtc = now.toISOString().slice(0, 10);
    const nextUtcMidnight = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0),
    );
    return {
      configured,
      fetchedAt: now.getTime(),
      resetAtUtc: nextUtcMidnight.toISOString(),
      periodDateUtc,
      ...(error ? { error } : {}),
      workers: {
        requests: 0,
        requestsLimit: 100_000,
        errors: 0,
        subrequests: 0,
        cpuP50Ms: null,
        cpuP99Ms: null,
        cpuLimitMs: 10,
      },
      kv: {
        reads: 0,
        readsLimit: 100_000,
        writes: 0,
        writesLimit: 1_000,
        deletes: 0,
        deletesLimit: 1_000,
        lists: 0,
        listsLimit: 1_000,
        storageBytes: 0,
        storageLimitBytes: 1024 * 1024 * 1024,
        keyCount: 0,
      },
    };
  }

  app.get('/api/admin/cf-limits', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }

    const accountId = c.env?.CF_ACCOUNT_ID?.trim();
    const apiToken = c.env?.CF_API_TOKEN?.trim();
    const forceRefresh = c.req.query('refresh') === '1';

    if (!accountId || !apiToken) {
      return c.json({ ok: true, data: buildEmptyCfLimits(false) });
    }

    const nowMs = Date.now();
    if (!forceRefresh && cachedCfLimits && cachedCfLimits.expiresAt > nowMs) {
      return c.json({ ok: true, data: cachedCfLimits.data });
    }

    const snapshot = buildEmptyCfLimits(true);
    const now = new Date(nowMs);
    const startOfUtcDay = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0),
    );
    const yesterday = new Date(startOfUtcDay.getTime() - 24 * 60 * 60 * 1000);
    const todayDate = startOfUtcDay.toISOString().slice(0, 10);
    const yesterdayDate = yesterday.toISOString().slice(0, 10);

    const query = `
      query AdminCfLimits(
        $accountTag: string!
        $startTime: Time!
        $endTime: Time!
        $todayDate: Date!
        $yesterdayDate: Date!
      ) {
        viewer {
          accounts(filter: { accountTag: $accountTag }) {
            workersInvocationsAdaptive(
              limit: 100
              filter: { datetime_geq: $startTime, datetime_leq: $endTime }
            ) {
              sum {
                requests
                errors
                subrequests
              }
              quantiles {
                cpuTimeP50
                cpuTimeP99
              }
            }
            kvOperationsAdaptiveGroups(
              limit: 100
              filter: { date_geq: $todayDate, date_leq: $todayDate }
            ) {
              sum {
                requests
              }
              dimensions {
                actionType
              }
            }
            kvStorageAdaptiveGroups(
              limit: 10
              filter: { date_geq: $yesterdayDate, date_leq: $todayDate }
              orderBy: [date_DESC]
            ) {
              max {
                keyCount
                byteCount
              }
              dimensions {
                date
              }
            }
          }
        }
      }
    `;

    try {
      const resp = await fetch('https://api.cloudflare.com/client/v4/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          query,
          variables: {
            accountTag: accountId,
            startTime: startOfUtcDay.toISOString(),
            endTime: now.toISOString(),
            todayDate,
            yesterdayDate,
          },
        }),
      });

      if (!resp.ok) {
        snapshot.error = `Cloudflare API вернул HTTP ${resp.status}`;
        return c.json({ ok: true, data: snapshot });
      }

      const payload = (await resp.json().catch(() => null)) as {
        errors?: Array<{ message?: string }>;
        data?: {
          viewer?: {
            accounts?: Array<{
              workersInvocationsAdaptive?: Array<{
                sum?: { requests?: number; errors?: number; subrequests?: number };
                quantiles?: { cpuTimeP50?: number; cpuTimeP99?: number };
              }>;
              kvOperationsAdaptiveGroups?: Array<{
                sum?: { requests?: number };
                dimensions?: { actionType?: string };
              }>;
              kvStorageAdaptiveGroups?: Array<{
                max?: { keyCount?: number; byteCount?: number };
              }>;
            }>;
          };
        };
      } | null;

      if (payload?.errors && payload.errors.length > 0 && !payload.data?.viewer?.accounts?.length) {
        snapshot.error = payload.errors[0]?.message || 'Ошибка Cloudflare GraphQL API';
        return c.json({ ok: true, data: snapshot });
      }

      const acc = payload?.data?.viewer?.accounts?.[0];
      if (acc) {
        let p50Max = 0;
        let p99Max = 0;
        let hasCpu = false;
        for (const row of acc.workersInvocationsAdaptive ?? []) {
          snapshot.workers.requests += Number(row.sum?.requests ?? 0) || 0;
          snapshot.workers.errors += Number(row.sum?.errors ?? 0) || 0;
          snapshot.workers.subrequests += Number(row.sum?.subrequests ?? 0) || 0;
          const p50 = Number(row.quantiles?.cpuTimeP50 ?? 0);
          const p99 = Number(row.quantiles?.cpuTimeP99 ?? 0);
          if (p50 > 0 || p99 > 0) {
            hasCpu = true;
            if (p50 > p50Max) p50Max = p50;
            if (p99 > p99Max) p99Max = p99;
          }
        }
        if (hasCpu) {
          // Cloudflare отдаёт cpuTimeP50/P99 в микросекундах (μs) -> переводим в миллисекунды (ms)
          snapshot.workers.cpuP50Ms = Math.round((p50Max / 1000) * 100) / 100;
          snapshot.workers.cpuP99Ms = Math.round((p99Max / 1000) * 100) / 100;
        }

        for (const row of acc.kvOperationsAdaptiveGroups ?? []) {
          const action = (row.dimensions?.actionType ?? '').toLowerCase();
          const cnt = Number(row.sum?.requests ?? 0) || 0;
          if (action === 'read') snapshot.kv.reads += cnt;
          else if (action === 'write') snapshot.kv.writes += cnt;
          else if (action === 'delete') snapshot.kv.deletes += cnt;
          else if (action === 'list') snapshot.kv.lists += cnt;
        }

        const latestStorage = acc.kvStorageAdaptiveGroups?.[0];
        if (latestStorage?.max) {
          snapshot.kv.keyCount = Number(latestStorage.max.keyCount ?? 0) || 0;
          snapshot.kv.storageBytes = Number(latestStorage.max.byteCount ?? 0) || 0;
        }
      }

      if (payload?.errors && payload.errors.length > 0) {
        snapshot.error = payload.errors[0]?.message;
      }

      cachedCfLimits = { data: snapshot, expiresAt: nowMs + CF_LIMITS_CACHE_TTL_MS };
      return c.json({ ok: true, data: snapshot });
    } catch (err) {
      snapshot.error = err instanceof Error ? err.message : 'Ошибка запроса к Cloudflare API';
      return c.json({ ok: true, data: snapshot });
    }
  });

  /* ==================== 11. НЕИЗВЕСТНЫЕ ВКЛАДКИ ЕТИС (ПОЛНЫЙ ОБЕЗЛИЧЕННЫЙ HTML-СНИМОК) ==================== */
  const UNKNOWN_TABS_KV_KEY = 'admin:unknown_tabs:v1';
  const UNKNOWN_TAB_HTML_PREFIX = 'admin:unknown_tab_html:';
  const UNKNOWN_TAB_HTML_REFRESH_MS = 30 * 24 * 60 * 60 * 1000;

  async function readUnknownTabsList(env: WorkerBindings | undefined): Promise<UnknownTabEntry[]> {
    try {
      const raw = await kvGet(env, UNKNOWN_TABS_KV_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as UnknownTabEntry[]) : [];
    } catch {
      return [];
    }
  }

  app.post('/api/telemetry/unknown-tab', async (c) => {
    const session = await resolveActiveSession(c);
    if (!session) {
      return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    }

    const rawText = await c.req.text().catch(() => '');
    if (!rawText || rawText.length > 4096) {
      return c.json({ ok: false, error: 'Некорректный размер отчёта' }, 400);
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return c.json({ ok: false, error: 'Некорректный JSON' }, 400);
    }

    const title = String(body.title ?? '').trim().slice(0, 160);
    const rawHrefInput = String(body.rawHref ?? body.href ?? '').trim().slice(0, 300);
    const hrefInput = String(body.href ?? rawHrefInput).trim().slice(0, 200);
    if (!title || !hrefInput) {
      return c.json({ ok: false, error: 'Не указаны title или href' }, 400);
    }

    // Жёсткая проверка через resolveEtisUrl — только student.psu.ru/pls/* (защита от SSRF)
    let resolvedTarget: URL;
    let resolvedBase: URL;
    try {
      resolvedTarget = resolveEtisUrl(rawHrefInput || hrefInput);
      resolvedBase = resolveEtisUrl(hrefInput.split('?')[0].split('#')[0]);
    } catch {
      return c.json({ ok: false, error: 'Разрешены только пути ЕТИС (student.psu.ru/pls/*)' }, 400);
    }

    const normHref = resolvedBase.pathname
      .replace(/^\/pls\/stu_cus_et\//i, '')
      .replace(/^\/+/, '')
      .trim();
    if (!normHref || normHref.length > 160) {
      return c.json({ ok: false, error: 'Некорректный путь вкладки' }, 400);
    }

    // Убираем чувствительные query-параметры при сохранении образца rawHref
    const safeRawHref = `${normHref}${resolvedTarget.search}`
      .replace(
        /([?&](?:token|key|pass|password|session|cookie|sid|p_session|p_pass)=)[^&\s#]+/gi,
        '$1[redacted]',
      )
      .slice(0, 260);

    const platform = String(body.platform ?? 'Unknown').trim().slice(0, 80);
    const buildTime = body.buildTime ? String(body.buildTime).trim().slice(0, 40) : undefined;
    const id = (await sha256Hex(normHref.toLowerCase())).slice(0, 16);
    const now = Date.now();

    const list = await readUnknownTabsList(c.env);
    const idx = list.findIndex((item) => item.id === id);
    const prev = idx >= 0 ? list[idx] : undefined;

    const needsHtmlCapture =
      !prev ||
      !prev.hasHtml ||
      !prev.capturedAt ||
      now - prev.capturedAt > UNKNOWN_TAB_HTML_REFRESH_MS;

    let hasHtml = prev?.hasHtml ?? false;
    let htmlSize = prev?.htmlSize;
    let truncated = prev?.truncated;
    let pageTitle = prev?.pageTitle;
    let headings = prev?.headings;
    let subTabs = prev?.subTabs;
    let tablesCount = prev?.tablesCount;
    let formsCount = prev?.formsCount;
    let capturedAt = prev?.capturedAt;
    let captureError = prev?.captureError;
    let freshlyCaptured = false;

    if (needsHtmlCapture) {
      if (session) {
        try {
          const page = await fetchEtisPageWithRelogin(c, resolvedTarget.toString());
          if (page.unauthorized) {
            if (!hasHtml) captureError = 'Сессия ЕТИС истекла при снятии HTML';
          } else if (!page.html || !page.html.trim()) {
            if (!hasHtml) captureError = 'ЕТИС вернул пустой ответ';
          } else {
            const snap = sanitizeUnknownTabHtml(page.html);
            await kvPut(c.env, `${UNKNOWN_TAB_HTML_PREFIX}${id}`, snap.html, { permanent: true });
            hasHtml = true;
            htmlSize = snap.htmlSize;
            truncated = snap.truncated;
            pageTitle = snap.pageTitle;
            headings = snap.headings;
            subTabs = snap.subTabs;
            tablesCount = snap.tablesCount;
            formsCount = snap.formsCount;
            capturedAt = now;
            captureError = undefined;
            freshlyCaptured = true;
          }
        } catch (err) {
          if (!hasHtml) {
            captureError =
              err instanceof Error ? err.message.slice(0, 160) : 'Ошибка загрузки страницы ЕТИС';
          }
        }
      } else if (!hasHtml) {
        captureError = 'Нет активной cookie-сессии ЕТИС для снятия HTML';
      }
    }

    const nextSampleRawHrefs = Array.from(
      new Set([safeRawHref, ...(prev?.sampleRawHrefs ?? [])].filter(Boolean)),
    ).slice(0, 5);
    const nextPlatforms = Array.from(
      new Set([platform, ...(prev?.platforms ?? [])].filter(Boolean)),
    ).slice(0, 8);

    const updatedEntry: UnknownTabEntry = {
      id,
      href: normHref,
      title: title || prev?.title || normHref,
      sampleRawHrefs: nextSampleRawHrefs,
      count: (prev?.count ?? 0) + 1,
      firstSeen: prev?.firstSeen ?? now,
      lastSeen: now,
      platforms: nextPlatforms,
      buildTime: buildTime || prev?.buildTime,
      hasHtml,
      htmlSize,
      truncated,
      pageTitle,
      headings,
      subTabs,
      tablesCount,
      formsCount,
      capturedAt,
      captureError,
    };

    if (idx >= 0) {
      list[idx] = updatedEntry;
    } else {
      list.unshift(updatedEntry);
    }

    list.sort((a, b) => b.lastSeen - a.lastSeen);
    const trimmed = list.slice(0, 60);
    await kvPut(c.env, UNKNOWN_TABS_KV_KEY, JSON.stringify(trimmed), { permanent: true });

    const notifyPromise = notifyAdminUnknownTabInTelegram(c.env, {
      id: updatedEntry.id,
      title: updatedEntry.title,
      href: updatedEntry.href,
      rawHref: safeRawHref,
      count: updatedEntry.count,
      hasHtml: updatedEntry.hasHtml,
      htmlSize: updatedEntry.htmlSize,
      tablesCount: updatedEntry.tablesCount,
      formsCount: updatedEntry.formsCount,
      subTabs: updatedEntry.subTabs,
      captureError: updatedEntry.captureError,
      platform,
      buildTime: updatedEntry.buildTime,
      isNew: idx < 0,
      freshlyCaptured,
    }).catch(() => false);
    try {
      c.executionCtx.waitUntil(notifyPromise);
    } catch {
      await notifyPromise;
    }

    return c.json({ ok: true, data: { id: updatedEntry.id, hasHtml: updatedEntry.hasHtml } });
  });

  app.get('/api/admin/unknown-tabs', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }
    const list = await readUnknownTabsList(c.env);
    return c.json({ ok: true, data: list });
  });

  app.get('/api/admin/unknown-tabs/:id/html', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }
    const id = c.req.param('id');
    if (!/^[a-f0-9]{16}$/i.test(id)) {
      return c.json({ ok: false, error: 'Некорректный ID вкладки' }, 400);
    }
    const list = await readUnknownTabsList(c.env);
    const entry = list.find((item) => item.id === id);
    const html = await kvGet(c.env, `${UNKNOWN_TAB_HTML_PREFIX}${id}`);
    if (!html) {
      return c.json({ ok: false, error: 'HTML-снимок для этой вкладки отсутствует' }, 404);
    }
    return c.json({
      ok: true,
      data: {
        id,
        href: entry?.href ?? id,
        title: entry?.title ?? id,
        html,
        htmlSize: entry?.htmlSize ?? html.length,
        truncated: entry?.truncated ?? false,
        capturedAt: entry?.capturedAt ?? null,
      },
    });
  });

  app.delete('/api/admin/unknown-tabs', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }
    const list = await readUnknownTabsList(c.env);
    await Promise.all(
      list.map((item) => kvDelete(c.env, `${UNKNOWN_TAB_HTML_PREFIX}${item.id}`).catch(() => {})),
    );
    await kvPut(c.env, UNKNOWN_TABS_KV_KEY, '[]', { permanent: true });
    return c.json({ ok: true, data: [] });
  });

  app.delete('/api/admin/unknown-tabs/:id', async (c) => {
    if (!(await verifyAdminHeader(c))) {
      return c.json({ ok: false, error: 'Доступ запрещён' }, 403);
    }
    const id = c.req.param('id');
    if (!/^[a-f0-9]{16}$/i.test(id)) {
      return c.json({ ok: false, error: 'Некорректный ID вкладки' }, 400);
    }
    const list = await readUnknownTabsList(c.env);
    const next = list.filter((item) => item.id !== id);
    await kvDelete(c.env, `${UNKNOWN_TAB_HTML_PREFIX}${id}`).catch(() => {});
    await kvPut(c.env, UNKNOWN_TABS_KV_KEY, JSON.stringify(next), { permanent: true });
    return c.json({ ok: true, data: next });
  });
}
