import * as cheerio from 'cheerio';
import type { Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  buildEtisMcpSnapshot,
  diffEtisMcpSnapshots,
  parseAbsencesPage,
  parseAnnounces,
  parseCertificatesPage,
  parseMarksDiplomaPage,
  parseMarksRatingPage,
  parseMenu,
  parseMessagesPage,
  parseSessionHistory,
  parseSessionMarks,
  parseTeachPlan,
  parseTeachPlanDetails,
  parseTimeTable,
  type EtisMcpSnapshot,
  type ISessionMarks,
} from '@etis-pwa/core';
import { fetchEtisPage, loginToEtis, pingEtisSession, postEtisForm } from './etis-client.ts';
import { kvDelete, kvGet, kvPut, sha256Hex, type WorkerBindings } from './kv.ts';

const SESSION_COOKIE = 'etis_session';
const MCP_REF_COOKIE = 'etis_mcp_ref';
const MCP_TOKEN_PREFIX = 'mcp:token:';
const MCP_SNAP_PREFIX = 'mcp:snap:';
const MCP_LAST_USED_TOUCH_MS = 6 * 60 * 60 * 1000; // Обновляем lastUsedAt не чаще раза в 6 часов (экономия KV writes)
const PERM_TIMEZONE = 'Asia/Yekaterinburg';

interface McpTokenRecord {
  cookieHeader: string;
  studentName: string;
  maskedToken: string;
  createdAt: number;
  lastUsedAt?: number;
  /** Зашифрованные самим Bearer-токеном (AES-GCM-256) логин и пароль для автопродления сессии */
  encryptedCreds?: string;
}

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

async function deriveMcpCredKey(rawToken: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(rawToken),
    { name: 'HKDF' },
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      info: enc.encode('etis-evolved-mcp-relogin-v1'),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function deriveMcpCookieKey(secret: string, salt: Uint8Array): Promise<CryptoKey> {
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
      info: enc.encode('etis-evolved-mcp-cookie-v1'),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encodeStoredCookieHeader(
  env: WorkerBindings | undefined,
  cookieHeader: string,
): Promise<string> {
  const secret = env?.MCP_COOKIE_SECRET?.trim();
  if (!secret || !cookieHeader || cookieHeader.startsWith('enc:v1.')) return cookieHeader;
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveMcpCookieKey(secret, salt);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(cookieHeader),
  );
  return `enc:v1.${bytesToBase64(salt)}.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

async function decodeStoredCookieHeader(
  env: WorkerBindings | undefined,
  stored: string,
): Promise<string> {
  if (!stored.startsWith('enc:v1.')) return stored;
  const secret = env?.MCP_COOKIE_SECRET?.trim();
  if (!secret) return '';
  try {
    const parts = stored.slice(4).split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return '';
    const salt = base64ToBytes(parts[1]);
    const iv = base64ToBytes(parts[2]);
    const cipher = base64ToBytes(parts[3]);
    const key = await deriveMcpCookieKey(secret, salt);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipher as BufferSource,
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return '';
  }
}

export async function encryptMcpCredentials(
  rawToken: string,
  login: string,
  password: string,
): Promise<string> {
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveMcpCredKey(rawToken, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify({ login, password }));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return `v1.${bytesToBase64(salt)}.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptMcpCredentials(
  rawToken: string,
  blob: string,
): Promise<{ login: string; password: string } | null> {
  try {
    const parts = blob.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const salt = base64ToBytes(parts[1]);
    const iv = base64ToBytes(parts[2]);
    const cipher = base64ToBytes(parts[3]);
    const key = await deriveMcpCredKey(rawToken, salt);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipher as BufferSource,
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as {
      login?: unknown;
      password?: unknown;
    };
    if (typeof parsed.login !== 'string' || typeof parsed.password !== 'string') return null;
    if (!parsed.login.trim() || !parsed.password) return null;
    return { login: parsed.login.trim(), password: parsed.password };
  } catch {
    return null;
  }
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface McpToolDef {
  name: string;
  description: string;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
  };
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'get_student_info',
    description: 'Получить информацию о студенте ЕТИС ПГНИУ (ФИО, факультет, форма обучения, курс, количество непрочитанных объявлений/сообщений).',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_today_schedule',
    description: 'Получить расписание пар на сегодня (или на другой день через dateOffsetDays, например 1 = завтра) с учётом часового пояса Перми (UTC+5).',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        dateOffsetDays: {
          type: 'integer',
          description: 'Смещение в днях относительно сегодня (0 = сегодня, 1 = завтра, -1 = вчера). По умолчанию 0.',
        },
        showConsultations: {
          type: 'boolean',
          description: 'Включать ли консультации преподавателей. По умолчанию true.',
        },
      },
    },
  },
  {
    name: 'get_schedule',
    description: 'Получить полное расписание на текущую или указанную учебную неделю ЕТИС ПГНИУ.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        week: {
          type: 'integer',
          description: 'Номер учебной недели (если не указан, загружается текущая неделя).',
        },
        showConsultations: {
          type: 'boolean',
          description: 'Показывать консультации. По умолчанию true.',
        },
      },
    },
  },
  {
    name: 'get_marks',
    description: 'Получить оценки и баллы студента по 100-балльной шкале: текущие КТ (current), историю сессий (history), рейтинг (rating) или диплом (diploma). В current режиме учитывайте, что невыставленные КТ (not_graded_yet / hasPendingCheckpoints=true) ещё не оценены и не означают оценку «Неуд» — выводите набранные баллы из 100.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['current', 'history', 'rating', 'diploma'],
          description: 'Режим: current (текущий семестр, по умолчанию), history (оценки за сессии), rating (рейтинг), diploma (приложение к диплому).',
        },
        term: {
          type: 'integer',
          description: 'Номер семестра/триместра для режимов current или rating.',
        },
      },
    },
  },
  {
    name: 'get_announces',
    description: 'Получить официальные объявления деканата и университета в ЕТИС.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_messages',
    description: 'Получить сообщения от преподавателей из ЕТИС.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        page: {
          type: 'integer',
          description: 'Номер страницы сообщений (по умолчанию 1).',
        },
      },
    },
  },
  {
    name: 'get_absences',
    description: 'Получить список пропущенных занятий студента.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        term: {
          type: 'integer',
          description: 'Номер семестра (необязательно).',
        },
      },
    },
  },
  {
    name: 'check_updates',
    description: 'Проверить, появились ли изменения в оценках/баллах КТ, расписании текущей недели, объявлениях и сообщениях от преподавателей с момента прошлой проверки.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        saveSnapshot: {
          type: 'boolean',
          description: 'Сохранить новый снимок как базовую точку для следующей проверки. По умолчанию true.',
        },
      },
    },
  },
  {
    name: 'list_certificates',
    description: 'Показать доступные виды справок для заказа в ЕТИС (с их ID) и список уже заказанных справок со статусами.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'order_certificate',
    description: 'Заказать справку в ЕТИС ПГНИУ. Перед вызовом этого инструмента убедитесь, что пользователь явно подтвердил вид справки и параметры заказа, а также получите certificateId через list_certificates.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        certificateId: {
          type: 'string',
          description: 'ID вида справки (p_crtt_id), полученный из list_certificates.',
        },
        quantity: {
          type: 'integer',
          description: 'Количество экземпляров (по умолчанию 1).',
        },
        delivery: {
          type: 'string',
          description: 'Способ получения (p_crdt_id, по умолчанию "1").',
        },
        place: {
          type: 'string',
          description: 'Место предъявления справки (если требуется для выбранного типа).',
        },
        note: {
          type: 'string',
          description: 'Комментарий к заявке (необязательно).',
        },
      },
      required: ['certificateId'],
    },
  },
  {
    name: 'get_teach_plan',
    description: 'Получить учебный план студента по семестрам.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['short', 'fcl', 'ebl', 'choose_dis'],
          description: 'Режим учебного плана (по умолчанию short).',
        },
      },
    },
  },
];

function readCookieDecoded(c: Context<{ Bindings: WorkerBindings }>, name: string): string | null {
  const raw = getCookie(c, name);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function generateMcpToken(): string {
  const bytes = new Uint8Array(27);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const b64url = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `etis_mcp_${b64url}`;
}

function maskMcpToken(token: string): string {
  if (token.length <= 14) return 'etis_mcp_****';
  return `${token.slice(0, 12)}…${token.slice(-4)}`;
}

function getPermDateInfo(offsetDays = 0): { isoDate: string; weekdayRu: string } {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  const isoDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: PERM_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
  const weekdayRaw = new Intl.DateTimeFormat('ru-RU', {
    timeZone: PERM_TIMEZONE,
    weekday: 'long',
  }).format(target);
  const weekdayRu = weekdayRaw.charAt(0).toUpperCase() + weekdayRaw.slice(1);
  return { isoDate, weekdayRu };
}

class EtisSessionExpiredError extends Error {
  constructor() {
    super('Сессия ЕТИС истекла. Откройте ЕТИС EVOLVED, войдите в аккаунт и нажмите «Обновить сессию» в разделе Профиль → Внешние сервисы.');
  }
}

async function fetchEtisChecked(
  path: string,
  cookieHeader: string,
  params?: Record<string, string | number | undefined>,
): Promise<string> {
  const res = await fetchEtisPage(path, cookieHeader, params);
  if (res.unauthorized) throw new EtisSessionExpiredError();
  return res.html;
}

async function fetchAnnouncesList(cookieHeader: string) {
  let html = await fetchEtisChecked('stu.announce', cookieHeader);
  let items = parseAnnounces(html);
  if (items.length === 0) {
    const res2 = await fetchEtisPage('stu_ann.announces', cookieHeader);
    if (!res2.unauthorized) items = parseAnnounces(res2.html);
  }
  return items;
}

function formatDayScheduleText(
  weekday: string,
  dateLabel: string,
  pairs: Array<{ position: number; timeStart: string; timeEnd: string; subject: string; shortType: string; audience: string; teacher: string; isDistance?: boolean }>,
  week: number,
  isHoliday: boolean,
): string {
  if (pairs.length === 0) {
    return `${weekday} (${dateLabel}, ${week} неделя): ${isHoliday ? 'Каникулы — пар нет' : 'Выходной — пар нет'}.`;
  }
  const lines = [`${weekday} (${dateLabel}, ${week} неделя):`];
  for (const p of pairs) {
    const loc = p.isDistance ? 'дистант' : p.audience || 'ауд. не указана';
    const teacher = p.teacher ? `, ${p.teacher}` : '';
    lines.push(`${p.position} пара (${p.timeStart}–${p.timeEnd}) [${p.shortType}] ${p.subject} — ${loc}${teacher}`);
  }
  return lines.join('\n');
}

function formatDiffSummary(diff: ReturnType<typeof diffEtisMcpSnapshots>, curr: EtisMcpSnapshot): string {
  if (diff.isFirstBaseline) {
    return [
      `Базовый снимок ЕТИС сохранён (${curr.capturedAt}).`,
      `Текущий статус: ${curr.week} неделя (${curr.dateRange}), предметов с баллами: ${curr.subjects.length}, объявлений: ${curr.announces.length}, сообщений: ${curr.messages.length}.`,
      'При следующем вызове check_updates покажу все изменения по сравнению с этим снимком.',
    ].join('\n');
  }

  if (!diff.hasAnyChanges && !diff.weekChanged) {
    return `Изменений нет с прошлой проверки (${diff.previousCheckedAt ?? 'недавно'}).`;
  }

  const lines: string[] = [];
  if (diff.weekChanged) {
    lines.push(`• Началась другая учебная неделя: сейчас ${curr.week} неделя (${curr.dateRange}).`);
  }
  if (diff.marksChanges.length > 0) {
    lines.push(`• Изменения в оценках / баллах (${diff.marksChanges.length}):`);
    for (const m of diff.marksChanges) {
      const sign = m.delta > 0 ? `+${m.delta}` : String(m.delta);
      const cp = m.checkpoint ? ` — ${m.checkpoint}` : '';
      lines.push(`  - ${m.subject}${cp}: ${m.prevPoints} → ${m.currPoints} (${sign} б., шкала 100)`);
    }
  }
  if (diff.scheduleChanges.length > 0) {
    lines.push(`• Изменения в расписании (${diff.scheduleChanges.length}):`);
    for (const s of diff.scheduleChanges) {
      lines.push(`  - ${s.weekday} (${s.dateLabel}): ${s.details}`);
    }
  }
  if (diff.newAnnounces.length > 0) {
    lines.push(`• Новые объявления (${diff.newAnnounces.length}):`);
    for (const a of diff.newAnnounces) {
      lines.push(`  - [${a.date}] ${a.subject}${a.author ? ` (${a.author})` : ''}`);
    }
  }
  if (diff.newMessages.length > 0) {
    lines.push(`• Новые сообщения от преподавателей (${diff.newMessages.length}):`);
    for (const msg of diff.newMessages) {
      lines.push(`  - [${msg.date}] ${msg.author}: ${msg.subject}`);
    }
  }
  if (lines.length === 0) {
    return `Сменена учебная неделя (${curr.week} неделя), новых оценок, объявлений и сообщений нет.`;
  }
  return lines.join('\n');
}

export function formatCurrentMarksForMcp(marks: ISessionMarks) {
  const enrichedSubjects = marks.subjects.map((s) => {
    const nonEntrance = s.checkpoints.filter(
      (cp) => cp.maxScore > 0 && !/входн/i.test(cp.theme) && !/входн/i.test(cp.controlType ?? ''),
    );
    const plannedMax = Math.round(nonEntrance.reduce((acc, cp) => acc + cp.maxScore, 0) * 10) / 10;
    const scaleMax = plannedMax >= 100 ? plannedMax : 100;
    const gradedMaxPoints = s.maxPoints;
    const pendingCheckpoints = nonEntrance.filter((cp) => cp.isUnknown);
    const pendingMaxPoints = Math.max(0, Math.round((scaleMax - gradedMaxPoints) * 10) / 10);
    const hasPendingCheckpoints =
      pendingCheckpoints.length > 0 || nonEntrance.length === 0 || gradedMaxPoints < scaleMax;

    return {
      id: s.id,
      name: s.name,
      totalPoints: s.totalPoints,
      scaleMax,
      gradedMaxPoints,
      pendingMaxPoints,
      pendingCheckpointsCount: pendingCheckpoints.length,
      hasPendingCheckpoints,
      currentGrade: hasPendingCheckpoints ? null : (s.currentGrade || null),
      gradeStatus: hasPendingCheckpoints ? 'pending_checkpoints' : 'all_checkpoints_graded',
      isCredit: s.isCredit,
      checkpoints: s.checkpoints.map((cp) => ({
        theme: cp.theme,
        type: cp.type,
        status: cp.isAbsent ? 'absent' : cp.isUnknown ? 'not_graded_yet' : 'graded',
        points: cp.isUnknown || cp.isAbsent ? null : cp.points,
        maxScore: cp.maxScore,
        passScore: cp.passScore,
        date: cp.date ?? null,
      })),
    };
  });

  const lines = enrichedSubjects.map((s) => {
    const statusText = s.hasPendingCheckpoints
      ? `выставлено КТ на ${s.gradedMaxPoints} из ${s.scaleMax} б., не выставлено ещё ${s.pendingMaxPoints} б.${s.pendingCheckpointsCount > 0 ? ` (${s.pendingCheckpointsCount} КТ ожидают оценки)` : ''}`
      : `все КТ выставлены, оценка: ${s.currentGrade || 'без оценки'}`;
    const cpBrief = s.checkpoints
      .map((cp) =>
        cp.status === 'not_graded_yet'
          ? `${cp.theme}: не выставлено (макс. ${cp.maxScore})`
          : cp.status === 'absent'
            ? `${cp.theme}: н (макс. ${cp.maxScore})`
            : `${cp.theme}: ${cp.points}/${cp.maxScore}`,
      )
      .join('; ');
    return `• ${s.name}: ${s.totalPoints}/${s.scaleMax} б. (${statusText})${cpBrief ? `\n  КТ: ${cpBrief}` : ''}`;
  });

  return {
    text: `${marks.sessionName || `Семестр ${marks.currentSession}`} (баллы указаны из 100; предметы с невыставленными КТ не являются неудом):\n${lines.join('\n') || 'Оценок пока нет.'}`,
    structuredContent: {
      mode: 'current',
      note: 'Баллы указаны по 100-балльной шкале. Если hasPendingCheckpoints=true, часть КТ ещё не выставлена — итоговая оценка пока отсутствует (не писать «Неуд»).',
      marks: {
        sessionName: marks.sessionName,
        currentSession: marks.currentSession,
        latestSession: marks.latestSession,
        subjects: enrichedSubjects,
      },
    },
  };
}

async function runMcpTool(
  name: string,
  args: Record<string, unknown>,
  tokenHash: string,
  record: McpTokenRecord,
  env: WorkerBindings | undefined,
): Promise<{ text: string; structuredContent?: Record<string, unknown>; isError?: boolean }> {
  const cookie = record.cookieHeader;

  if (name === 'get_student_info') {
    const html = await fetchEtisChecked('stu.timetable', cookie);
    const student = parseMenu(html);
    return {
      text: `${student.name} | ${student.faculty} | ${student.educationForm || 'очная'} | курс ${student.course || '—'} | объявлений: ${student.announceCount ?? 0}, сообщений: ${student.messageCount ?? 0}`,
      structuredContent: { student },
    };
  }

  if (name === 'get_today_schedule') {
    const offset = typeof args.dateOffsetDays === 'number' && Number.isFinite(args.dateOffsetDays)
      ? Math.trunc(args.dateOffsetDays)
      : 0;
    const showCons = args.showConsultations !== false ? 'y' : 'n';
    const { isoDate, weekdayRu } = getPermDateInfo(offset);

    const html = await fetchEtisChecked('stu.timetable', cookie, { p_cons: showCons });
    let timetable = parseTimeTable(html);

    // Если смещение выходит за пределы загруженной недели, вычислим и догрузим целевую неделю
    let matchedDay =
      timetable.days.find((d) => d.isoDate === isoDate) ??
      timetable.days.find((d) => d.weekday.toLowerCase() === weekdayRu.toLowerCase() && offset === 0);

    if (!matchedDay && offset !== 0) {
      const firstIso = timetable.days[0]?.isoDate;
      let weekDelta = offset > 0 ? 1 : -1;
      if (firstIso) {
        const diffDays = Math.round(
          (Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${firstIso}T00:00:00Z`)) / 86_400_000,
        );
        weekDelta = Math.floor(diffDays / 7);
      }
      const targetWeek = Math.max(
        timetable.weekInfo.first,
        Math.min(timetable.weekInfo.last, timetable.week + weekDelta),
      );
      if (targetWeek !== timetable.week) {
        const targetHtml = await fetchEtisChecked('stu.timetable', cookie, {
          p_week: targetWeek,
          p_cons: showCons,
        });
        const targetTt = parseTimeTable(targetHtml);
        timetable = targetTt;
        matchedDay = targetTt.days.find((d) => d.isoDate === isoDate);
      }
    }

    const isHoliday = Boolean(timetable.weekInfo.holidayWeeks?.includes(timetable.week));
    if (!matchedDay) {
      return {
        text: `${weekdayRu} (${isoDate}): ${isHoliday ? 'Каникулы — занятий нет.' : 'Выходной день — занятий нет.'}`,
        structuredContent: { isoDate, weekday: weekdayRu, week: timetable.week, isHoliday, pairs: [] },
      };
    }

    return {
      text: formatDayScheduleText(matchedDay.weekday, matchedDay.dateLabel, matchedDay.pairs, timetable.week, isHoliday),
      structuredContent: {
        isoDate,
        week: timetable.week,
        dateRange: timetable.dateRange,
        isHoliday,
        day: matchedDay,
      },
    };
  }

  if (name === 'get_schedule') {
    const week = typeof args.week === 'number' && Number.isFinite(args.week) ? Math.trunc(args.week) : undefined;
    const cons = args.showConsultations !== false ? 'y' : 'n';
    const html = await fetchEtisChecked('stu.timetable', cookie, { p_week: week, p_cons: cons });
    const timetable = parseTimeTable(html);
    const isHoliday = Boolean(timetable.weekInfo.holidayWeeks?.includes(timetable.week));
    const daySummaries = timetable.days.map((d) =>
      formatDayScheduleText(d.weekday, d.dateLabel, d.pairs, timetable.week, isHoliday),
    );
    return {
      text: `Расписание: ${timetable.week} неделя (${timetable.dateRange})\n\n${daySummaries.join('\n\n')}`,
      structuredContent: { timetable, isHoliday },
    };
  }

  if (name === 'get_marks') {
    const mode =
      args.mode === 'history' || args.mode === 'rating' || args.mode === 'diploma'
        ? args.mode
        : 'current';
    const term = typeof args.term === 'number' && Number.isFinite(args.term) ? Math.trunc(args.term) : undefined;

    if (mode === 'history') {
      const html = await fetchEtisChecked('stu.signs', cookie, { p_mode: 'session' });
      const semesters = parseSessionHistory(html);
      const summary = semesters
        .map((s) => `${s.title} (GPA ${s.gpa.toFixed(2)}): ${s.grades.map((g) => `${g.subject} — ${g.grade}`).join('; ')}`)
        .join('\n');
      return {
        text: summary || 'История оценок за сессии пуста.',
        structuredContent: { mode, semesters },
      };
    }

    if (mode === 'rating') {
      const html = await fetchEtisChecked('stu.signs', cookie, { p_mode: 'rating', p_term: term });
      const rating = parseMarksRatingPage(html);
      const activeTerm = rating.terms.find((t) => t.active)?.label ?? (term ? `семестр ${term}` : 'текущий период');
      const ratingLines = rating.rows
        .map((r) => `• ${r.group}: ${r.valueText}`)
        .join('\n');
      return {
        text: `Рейтинг (${activeTerm}):\n${ratingLines || 'Данные рейтинга недоступны.'}`,
        structuredContent: { mode, rating },
      };
    }

    if (mode === 'diploma') {
      const html = await fetchEtisChecked('stu.signs', cookie, { p_mode: 'diplom' });
      const diploma = parseMarksDiplomaPage(html);
      return {
        text: `Средний балл диплома: ${diploma.gpa.toFixed(2)} (дисциплин с оценками: ${diploma.gradedCount}, всего в приложении: ${diploma.rows.length}${diploma.hasDebts ? ', есть задолженности' : ''}).`,
        structuredContent: { mode, diploma },
      };
    }

    const html = await fetchEtisChecked('stu.signs', cookie, { p_mode: 'current', p_term: term });
    return formatCurrentMarksForMcp(parseSessionMarks(html));
  }

  if (name === 'get_announces') {
    const items = await fetchAnnouncesList(cookie);
    const text =
      items.length === 0
        ? 'Объявлений нет.'
        : items
            .slice(0, 15)
            .map((a) => `[${a.date}] ${a.subject}${a.author ? ` (${a.author})` : ''}\n${a.text}`)
            .join('\n\n');
    return { text, structuredContent: { count: items.length, items } };
  }

  if (name === 'get_messages') {
    const page = typeof args.page === 'number' && Number.isFinite(args.page) ? Math.trunc(args.page) : undefined;
    const html = await fetchEtisChecked('stu.teacher_notes', cookie, { p_page: page });
    const data = parseMessagesPage(html);
    const text =
      data.items.length === 0
        ? 'Сообщений от преподавателей нет.'
        : data.items
            .slice(0, 15)
            .map((m) => `[${m.date}] ${m.author} — ${m.subject}\n${m.text}`)
            .join('\n\n');
    return { text, structuredContent: { page: data.page, lastPage: data.lastPage, items: data.items } };
  }

  if (name === 'get_absences') {
    const term = typeof args.term === 'number' && Number.isFinite(args.term) ? Math.trunc(args.term) : undefined;
    const html = await fetchEtisChecked('stu.absence', cookie, { p_term: term });
    const data = parseAbsencesPage(html);
    const text =
      data.rows.length === 0
        ? 'Пропущенных занятий нет.'
        : `Всего пропусков: ${data.total} (уваж.: ${data.valid}, неуваж.: ${data.invalid})\n` +
          data.rows
            .map((r) => {
              const datesStr = r.dates.map((d) => `${d.date}${d.valid ? ' (уваж.)' : ''}`).join(', ');
              return `• ${r.subject} [${r.workType}] — ${datesStr}`;
            })
            .join('\n');
    return { text, structuredContent: { ...data } };
  }

  if (name === 'check_updates') {
    const saveSnapshot = args.saveSnapshot !== false;
    const [ttHtml, marksHtml, announces, msgHtml] = await Promise.all([
      fetchEtisChecked('stu.timetable', cookie, { p_cons: 'y' }),
      fetchEtisChecked('stu.signs', cookie, { p_mode: 'current' }),
      fetchAnnouncesList(cookie),
      fetchEtisChecked('stu.teacher_notes', cookie),
    ]);

    const curr = buildEtisMcpSnapshot({
      timetable: parseTimeTable(ttHtml),
      marks: parseSessionMarks(marksHtml),
      announces,
      messages: parseMessagesPage(msgHtml).items,
    });

    const snapKey = `${MCP_SNAP_PREFIX}${tokenHash}`;
    const prevRaw = await kvGet(env, snapKey);
    let prev: EtisMcpSnapshot | null = null;
    if (prevRaw) {
      try {
        prev = JSON.parse(prevRaw) as EtisMcpSnapshot;
      } catch {
        prev = null;
      }
    }

    const diff = diffEtisMcpSnapshots(prev, curr);
    if (saveSnapshot && (diff.isFirstBaseline || diff.hasAnyChanges || diff.weekChanged)) {
      await kvPut(env, snapKey, JSON.stringify(curr));
    }

    return {
      text: formatDiffSummary(diff, curr),
      structuredContent: { diff, snapshot: { week: curr.week, term: curr.term, capturedAt: curr.capturedAt } },
    };
  }

  if (name === 'list_certificates') {
    const html = await fetchEtisChecked('cert_pkg.stu_certif', cookie);
    const data = parseCertificatesPage(html);
    const availText = data.available.map((c) => `• id="${c.id}" — ${c.name}`).join('\n') || 'Нет доступных видов справок';
    const orderedText =
      data.certificates
        .slice(0, 10)
        .map((c) => `• [${c.date}] ${c.name} — статус: ${c.status}`)
        .join('\n') || 'Заказанных справок пока нет';
    return {
      text: `Доступные справки для заказа:\n${availText}\n\nЗаказанные справки:\n${orderedText}`,
      structuredContent: { ...data },
    };
  }

  if (name === 'order_certificate') {
    const certificateId = typeof args.certificateId === 'string' ? args.certificateId.trim() : '';
    if (!certificateId) {
      return {
        text: 'Ошибка: передайте certificateId (узнать ID можно через list_certificates).',
        isError: true,
      };
    }

    const quantity = typeof args.quantity === 'number' && Number.isFinite(args.quantity) && args.quantity > 0
      ? Math.min(10, Math.trunc(args.quantity))
      : 1;
    const delivery = typeof args.delivery === 'string' && args.delivery.trim() ? args.delivery.trim() : '1';
    const place = typeof args.place === 'string' ? args.place.trim() : '';
    const note = typeof args.note === 'string' ? args.note.trim() : '';

    const { html, unauthorized } = await postEtisForm('cert_pkg.stu_certif', cookie, {
      p_action: 'INSERT',
      p_crtt_id: certificateId,
      p_copy: String(quantity),
      p_crdt_id: delivery,
      p_addr: '',
      p_cepl_id: '',
      p_place: place,
      p_stu_cmnt: note,
    });
    if (unauthorized) throw new EtisSessionExpiredError();

    const $ = cheerio.load(html);
    const errText = $('.error_message').text().replace(/\s+/g, ' ').trim();
    if (errText) {
      return { text: `ЕТИС отклонил заказ справки: ${errText}`, isError: true };
    }

    const updated = parseCertificatesPage(html);
    const latest = updated.certificates[0];
    return {
      text: latest
        ? `Справка заказана: ${latest.name} (${latest.date}, статус: ${latest.status}).`
        : 'Запрос на заказ справки отправлен в ЕТИС.',
      structuredContent: { ordered: latest ?? null, certificates: updated.certificates },
    };
  }

  if (name === 'get_teach_plan') {
    const mode =
      args.mode === 'fcl' || args.mode === 'ebl' || args.mode === 'choose_dis' ? args.mode : 'short';
    let path = 'stu.teach_plan';
    let params: Record<string, string | undefined> | undefined = { p_mode: mode };
    if (mode === 'fcl') {
      path = 'stu.fcl_choice';
      params = undefined;
    } else if (mode === 'ebl') {
      path = 'ebl_stu.ebl_choice';
      params = undefined;
    }

    const html = await fetchEtisChecked(path, cookie, params);
    const semesters = mode === 'short' ? parseTeachPlan(html) : [];
    const extra = parseTeachPlanDetails(html, mode);
    const lines = semesters.map(
      (s) => `• ${s.title}: ${s.sections.flatMap((sec) => sec.rows.map((r) => `${r.subject} (${r.reporting})`)).join(', ')}`,
    );
    return {
      text: lines.join('\n') || `Данные учебного плана (${mode}) загружены.`,
      structuredContent: { mode, semesters, extra },
    };
  }

  return { text: `Неизвестный инструмент: ${name}`, isError: true };
}

/** Автоматически синхронизирует куку ЕТИС в привязанном MCP-токене при логине или keepalive на сайте. */
export async function syncMcpTokenCookieIfPresent(
  c: Context<{ Bindings: WorkerBindings }>,
  newCookieHeader: string,
  studentName?: string,
): Promise<void> {
  const ref = readCookieDecoded(c, MCP_REF_COOKIE);
  if (!ref || !/^[a-f0-9]{64}$/i.test(ref)) return;
  const key = `${MCP_TOKEN_PREFIX}${ref}`;
  const raw = await kvGet(c.env, key);
  if (!raw) return;
  try {
    const record = JSON.parse(raw) as McpTokenRecord;
    const nextName = studentName || record.studentName;
    const currentPlainCookie = await decodeStoredCookieHeader(c.env, record.cookieHeader);
    if (currentPlainCookie === newCookieHeader && record.studentName === nextName) {
      return;
    }
    record.cookieHeader = await encodeStoredCookieHeader(c.env, newCookieHeader);
    record.studentName = nextName;
    await kvPut(c.env, key, JSON.stringify(record)).catch(() => {});
  } catch {
    // ignore corrupted entry
  }
}

export type McpTokenVerifyResult =
  | { ok: true; tokenHash: string; tokenKey: string; record: McpTokenRecord }
  | { ok: false; reason: 'invalid_format' | 'not_found' | 'corrupted' };

export async function verifyMcpToken(
  rawToken: string,
  env: WorkerBindings | undefined,
): Promise<McpTokenVerifyResult> {
  if (!rawToken || !rawToken.startsWith('etis_mcp_')) {
    return { ok: false, reason: 'invalid_format' };
  }
  const tokenHash = await sha256Hex(rawToken);
  const tokenKey = `${MCP_TOKEN_PREFIX}${tokenHash}`;
  const rawRecord = await kvGet(env, tokenKey);
  if (!rawRecord) {
    return { ok: false, reason: 'not_found' };
  }
  try {
    const record = JSON.parse(rawRecord) as McpTokenRecord;
    record.cookieHeader = await decodeStoredCookieHeader(env, record.cookieHeader);
    return { ok: true, tokenHash, tokenKey, record };
  } catch {
    return { ok: false, reason: 'corrupted' };
  }
}

export async function executeMcpToolForToken(
  rawToken: string,
  toolName: string,
  toolArgs: Record<string, unknown>,
  env: WorkerBindings | undefined,
  options?: { skipTouchLastUsed?: boolean },
): Promise<{
  text: string;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  studentName: string;
  autoRelogin: boolean;
}> {
  const verified = await verifyMcpToken(rawToken, env);
  if (!verified.ok) {
    throw new Error(
      verified.reason === 'not_found'
        ? 'MCP-токен отозван или не найден. Создайте новый токен в ЕТИС EVOLVED → Профиль → Внешние сервисы.'
        : 'Неверный или повреждённый MCP-токен.',
    );
  }
  const { tokenHash, tokenKey, record } = verified;

  let out: { text: string; structuredContent?: Record<string, unknown>; isError?: boolean };
  try {
    out = await runMcpTool(toolName, toolArgs, tokenHash, record, env);
  } catch (err) {
    if (!(err instanceof EtisSessionExpiredError) || !record.encryptedCreds) {
      throw err;
    }
    const creds = await decryptMcpCredentials(rawToken, record.encryptedCreds);
    if (!creds) {
      throw new Error(
        'Не удалось расшифровать данные автопродления. Перевыпустите MCP-токен в ЕТИС EVOLVED → Профиль → Внешние сервисы.',
      );
    }
    const relogin = await loginToEtis(creds.login, creds.password);
    if (!relogin.ok || !relogin.cookieHeader) {
      throw new Error(
        'Автопродление сессии ЕТИС не удалось (возможно, изменился пароль). Перевыпустите MCP-токен в ЕТИС EVOLVED → Профиль → Внешние сервисы.',
      );
    }
    record.cookieHeader = relogin.cookieHeader;
    const toStore: McpTokenRecord = {
      ...record,
      cookieHeader: await encodeStoredCookieHeader(env, relogin.cookieHeader),
    };
    await kvPut(env, tokenKey, JSON.stringify(toStore));
    out = await runMcpTool(toolName, toolArgs, tokenHash, record, env);
  }

  const now = Date.now();
  if (!options?.skipTouchLastUsed && now - (record.lastUsedAt ?? 0) > MCP_LAST_USED_TOUCH_MS) {
    record.lastUsedAt = now;
    const toStore: McpTokenRecord = {
      ...record,
      cookieHeader: await encodeStoredCookieHeader(env, record.cookieHeader),
    };
    await kvPut(env, tokenKey, JSON.stringify(toStore)).catch(() => {});
  }

  return {
    ...out,
    studentName: record.studentName,
    autoRelogin: Boolean(record.encryptedCreds),
  };
}

export function registerMcpRoutes(app: Hono<{ Bindings: WorkerBindings }>) {
  /* ==================== УПРАВЛЕНИЕ MCP-ТОКЕНАМИ ИЗ ПРОФИЛЯ САЙТА ==================== */
  app.get('/api/mcp/token', async (c) => {
    const ref = readCookieDecoded(c, MCP_REF_COOKIE);
    if (!ref || !/^[a-f0-9]{64}$/i.test(ref)) {
      return c.json({ ok: true, data: { exists: false } });
    }
    const raw = await kvGet(c.env, `${MCP_TOKEN_PREFIX}${ref}`);
    if (!raw) {
      deleteCookie(c, MCP_REF_COOKIE, { path: '/' });
      return c.json({ ok: true, data: { exists: false } });
    }
    try {
      const record = JSON.parse(raw) as McpTokenRecord;
      return c.json({
        ok: true,
        data: {
          exists: true,
          maskedToken: record.maskedToken,
          studentName: record.studentName,
          createdAt: record.createdAt,
          lastUsedAt: record.lastUsedAt ?? null,
          autoRelogin: Boolean(record.encryptedCreds),
        },
      });
    } catch {
      return c.json({ ok: true, data: { exists: false } });
    }
  });

  app.post('/api/mcp/token', async (c) => {
    const session = readCookieDecoded(c, SESSION_COOKIE);
    if (!session) {
      return c.json({ ok: false, error: 'Сначала войдите в аккаунт ЕТИС' }, 401);
    }

    const reqBody = await c.req
      .json<{ autoRelogin?: boolean; login?: string; password?: string }>()
      .catch(() => ({} as { autoRelogin?: boolean; login?: string; password?: string }));
    const wantAutoRelogin = Boolean(reqBody?.autoRelogin);
    const reloginLogin = typeof reqBody?.login === 'string' ? reqBody.login.trim() : '';
    const reloginPassword = typeof reqBody?.password === 'string' ? reqBody.password : '';

    if (wantAutoRelogin && (!reloginLogin || !reloginPassword)) {
      return c.json(
        { ok: false, error: 'Для автопродления укажите Email и пароль ЕТИС' },
        400,
      );
    }

    try {
      let activeCookie = session;
      if (wantAutoRelogin) {
        const loginRes = await loginToEtis(reloginLogin, reloginPassword);
        if (!loginRes.ok || !loginRes.cookieHeader) {
          return c.json(
            {
              ok: false,
              error: loginRes.error || 'Неверный логин или пароль ЕТИС для автопродления',
            },
            401,
          );
        }
        activeCookie = loginRes.cookieHeader;
      }

      const { html, unauthorized } = await fetchEtisPage('stu.timetable', activeCookie);
      if (unauthorized) {
        return c.json({ ok: false, error: 'Сессия ЕТИС истекла — войдите заново' }, 401);
      }
      const student = parseMenu(html);

      // Удаляем предыдущий токен, если пользователь его перевыпускает
      const oldRef = readCookieDecoded(c, MCP_REF_COOKIE);
      if (oldRef && /^[a-f0-9]{64}$/i.test(oldRef)) {
        await kvDelete(c.env, `${MCP_TOKEN_PREFIX}${oldRef}`);
        await kvDelete(c.env, `${MCP_SNAP_PREFIX}${oldRef}`);
      }

      const token = generateMcpToken();
      const tokenHash = await sha256Hex(token);
      const maskedToken = maskMcpToken(token);
      const now = Date.now();
      const encryptedCreds = wantAutoRelogin
        ? await encryptMcpCredentials(token, reloginLogin, reloginPassword)
        : undefined;

      const record: McpTokenRecord = {
        cookieHeader: await encodeStoredCookieHeader(c.env, activeCookie),
        studentName: student.name || 'Студент ПГНИУ',
        maskedToken,
        createdAt: now,
        ...(encryptedCreds ? { encryptedCreds } : {}),
      };
      await kvPut(c.env, `${MCP_TOKEN_PREFIX}${tokenHash}`, JSON.stringify(record));

      setCookie(c, MCP_REF_COOKIE, tokenHash, {
        httpOnly: true,
        sameSite: 'Lax',
        secure: c.req.url.startsWith('https://'),
        path: '/',
        maxAge: 60 * 60 * 24 * 180,
      });

      return c.json({
        ok: true,
        data: {
          token,
          maskedToken,
          studentName: record.studentName,
          createdAt: now,
          autoRelogin: Boolean(encryptedCreds),
        },
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Не удалось создать MCP-токен';
      const friendly = /limit exceeded/i.test(rawMsg)
        ? 'Дневной лимит записей Cloudflare KV исчерпан — он автоматически сбросится в 05:00 по Перми (00:00 UTC). Попробуйте снова после сброса.'
        : rawMsg;
      return c.json({ ok: false, error: friendly }, /limit exceeded/i.test(rawMsg) ? 429 : 502);
    }
  });

  app.post('/api/mcp/token/sync', async (c) => {
    const session = readCookieDecoded(c, SESSION_COOKIE);
    if (!session) return c.json({ ok: false, error: 'Необходима авторизация в ЕТИС' }, 401);
    const ref = readCookieDecoded(c, MCP_REF_COOKIE);
    if (!ref || !/^[a-f0-9]{64}$/i.test(ref)) {
      return c.json({ ok: false, error: 'Активный MCP-токен на этом браузере не найден' }, 404);
    }

    const ping = await pingEtisSession(session);
    if (!ping.alive) {
      return c.json({ ok: false, error: 'Текущая сессия ЕТИС истекла — войдите заново' }, 401);
    }

    const key = `${MCP_TOKEN_PREFIX}${ref}`;
    const raw = await kvGet(c.env, key);
    if (!raw) return c.json({ ok: false, error: 'Токен был отозван или истёк' }, 404);

    const record = JSON.parse(raw) as McpTokenRecord;
    record.cookieHeader = await encodeStoredCookieHeader(c.env, ping.updatedCookie ?? session);
    await kvPut(c.env, key, JSON.stringify(record));
    return c.json({ ok: true, data: { synced: true, updatedAt: Date.now() } });
  });

  app.delete('/api/mcp/token', async (c) => {
    const ref = readCookieDecoded(c, MCP_REF_COOKIE);
    if (ref && /^[a-f0-9]{64}$/i.test(ref)) {
      await kvDelete(c.env, `${MCP_TOKEN_PREFIX}${ref}`);
      await kvDelete(c.env, `${MCP_SNAP_PREFIX}${ref}`);
    }
    deleteCookie(c, MCP_REF_COOKIE, { path: '/' });
    return c.json({ ok: true, data: { revoked: true } });
  });

  /* ==================== REMOTE STREAMABLE HTTP MCP (/mcp) ==================== */
  const setMcpCors = (c: Context) => {
    c.header('Access-Control-Allow-Origin', '*');
    c.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    c.header(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Accept',
    );
    c.header('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  };

  app.options('/mcp', (c) => {
    setMcpCors(c);
    return c.body(null, 204);
  });

  app.get('/mcp', (c) => {
    setMcpCors(c);
    const accept = c.req.header('accept') ?? '';
    if (accept.includes('text/event-stream')) {
      return c.text('Standalone GET SSE stream is not used; send JSON-RPC requests via POST /mcp.', 405);
    }
    return c.json({
      ok: true,
      name: 'etis-evolved-mcp',
      version: '1.0.0',
      transport: 'streamable-http',
      auth: 'Authorization: Bearer <etis_mcp_token>',
      toolsCount: MCP_TOOLS.length,
    });
  });

  app.delete('/mcp', (c) => {
    setMcpCors(c);
    return c.body(null, 204);
  });

  app.post('/mcp', async (c) => {
    setMcpCors(c);
    const authHeader = c.req.header('authorization') ?? '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const rawToken = (bearerMatch?.[1] ?? '').trim();

    if (!rawToken || !rawToken.startsWith('etis_mcp_')) {
      c.header('WWW-Authenticate', 'Bearer realm="etis-evolved-mcp"');
      return c.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32001,
            message: 'Missing or invalid MCP Bearer token. Generate one in ЕТИС EVOLVED → Профиль → Внешние сервисы.',
          },
        },
        401,
      );
    }

    const tokenHash = await sha256Hex(rawToken);
    const tokenKey = `${MCP_TOKEN_PREFIX}${tokenHash}`;
    const rawRecord = await kvGet(c.env, tokenKey);
    if (!rawRecord) {
      c.header('WWW-Authenticate', 'Bearer realm="etis-evolved-mcp"');
      return c.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32001,
            message: 'MCP token revoked or expired. Create a new token in ЕТИС EVOLVED → Профиль → Внешние сервисы.',
          },
        },
        401,
      );
    }

    let record: McpTokenRecord;
    try {
      record = JSON.parse(rawRecord) as McpTokenRecord;
      record.cookieHeader = await decodeStoredCookieHeader(c.env, record.cookieHeader);
    } catch {
      return c.json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Corrupted token state' } }, 500);
    }

    const body = await c.req.json<JsonRpcRequest | JsonRpcRequest[]>().catch(() => null);
    if (!body) {
      return c.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON' } }, 400);
    }

    const runToolWithAutoRelogin = async (
      toolName: string,
      toolArgs: Record<string, unknown>,
    ) => {
      try {
        return await runMcpTool(toolName, toolArgs, tokenHash, record, c.env);
      } catch (err) {
        if (!(err instanceof EtisSessionExpiredError) || !record.encryptedCreds) {
          throw err;
        }
        const creds = await decryptMcpCredentials(rawToken, record.encryptedCreds);
        if (!creds) {
          throw new Error(
            'Не удалось расшифровать данные автопродления. Перевыпустите MCP-токен в ЕТИС EVOLVED → Профиль → Внешние сервисы.',
          );
        }
        const relogin = await loginToEtis(creds.login, creds.password);
        if (!relogin.ok || !relogin.cookieHeader) {
          throw new Error(
            'Автопродление сессии ЕТИС не удалось (возможно, изменился пароль). Перевыпустите MCP-токен в ЕТИС EVOLVED → Профиль → Внешние сервисы.',
          );
        }
        record.cookieHeader = relogin.cookieHeader;
        const toStore: McpTokenRecord = {
          ...record,
          cookieHeader: await encodeStoredCookieHeader(c.env, relogin.cookieHeader),
        };
        await kvPut(c.env, tokenKey, JSON.stringify(toStore));
        return await runMcpTool(toolName, toolArgs, tokenHash, record, c.env);
      }
    };

    const handleSingle = async (req: JsonRpcRequest): Promise<Record<string, unknown> | null> => {
      const id = req.id !== undefined ? req.id : null;
      const isNotification = req.id === undefined;
      const method = req.method ?? '';
      const params = req.params ?? {};

      if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
        return null;
      }

      if (method === 'initialize') {
        const clientProto = typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26';
        const supportedProto = clientProto === '2024-11-05' ? '2024-11-05' : '2025-03-26';
        c.header('Mcp-Session-Id', c.req.header('mcp-session-id') || crypto.randomUUID());
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: supportedProto,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
            },
            serverInfo: { name: 'etis-evolved-mcp', version: '1.0.0' },
            instructions:
              'MCP-сервер для ЕТИС ПГНИУ (ЕТИС EVOLVED). Используйте get_today_schedule для расписания на сегодня, check_updates для отслеживания изменений оценок/расписания/объявлений, list_certificates и order_certificate для справок (перед order_certificate получите явное подтверждение пользователя).',
          },
        };
      }

      if (isNotification) return null;

      if (method === 'ping') {
        return { jsonrpc: '2.0', id, result: {} };
      }

      if (method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
      }

      if (method === 'tools/call') {
        const toolName = typeof params.name === 'string' ? params.name : '';
        const toolArgs =
          params.arguments && typeof params.arguments === 'object'
            ? (params.arguments as Record<string, unknown>)
            : {};

        if (!toolName) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Missing tool name' } };
        }

        try {
          const out = await runToolWithAutoRelogin(toolName, toolArgs);
          const now = Date.now();
          if (now - (record.lastUsedAt ?? 0) > MCP_LAST_USED_TOUCH_MS) {
            record.lastUsedAt = now;
            const toStore: McpTokenRecord = {
              ...record,
              cookieHeader: await encodeStoredCookieHeader(c.env, record.cookieHeader),
            };
            await kvPut(c.env, tokenKey, JSON.stringify(toStore)).catch(() => {});
          }
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: out.text }],
              ...(out.structuredContent ? { structuredContent: out.structuredContent } : {}),
              ...(out.isError ? { isError: true } : {}),
            },
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Ошибка выполнения инструмента ЕТИС';
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: msg }],
              isError: true,
            },
          };
        }
      }

      if (method === 'resources/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: [
              { uri: 'etis://student/profile', name: 'Профиль студента', mimeType: 'application/json' },
              { uri: 'etis://schedule/today', name: 'Расписание на сегодня', mimeType: 'application/json' },
              { uri: 'etis://marks/current', name: 'Текущие оценки (КТ)', mimeType: 'application/json' },
              { uri: 'etis://announces/latest', name: 'Последние объявления', mimeType: 'application/json' },
            ],
          },
        };
      }

      if (method === 'resources/read') {
        const uri = typeof params.uri === 'string' ? params.uri : '';
        const toolMap: Record<string, string> = {
          'etis://student/profile': 'get_student_info',
          'etis://schedule/today': 'get_today_schedule',
          'etis://marks/current': 'get_marks',
          'etis://announces/latest': 'get_announces',
        };
        const mapped = toolMap[uri];
        if (!mapped) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource URI: ${uri}` } };
        }
        try {
          const out = await runToolWithAutoRelogin(mapped, {});
          const now = Date.now();
          if (now - (record.lastUsedAt ?? 0) > MCP_LAST_USED_TOUCH_MS) {
            record.lastUsedAt = now;
            const toStore: McpTokenRecord = {
              ...record,
              cookieHeader: await encodeStoredCookieHeader(c.env, record.cookieHeader),
            };
            await kvPut(c.env, tokenKey, JSON.stringify(toStore)).catch(() => {});
          }
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(out.structuredContent ?? { summary: out.text }, null, 2),
                },
              ],
            },
          };
        } catch (err) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32002, message: err instanceof Error ? err.message : 'Failed to read resource' },
          };
        }
      }

      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
    };

    if (Array.isArray(body)) {
      const results = (await Promise.all(body.map(handleSingle))).filter(
        (item): item is Record<string, unknown> => item !== null,
      );
      if (results.length === 0) return c.body(null, 202);
      return c.json(results);
    }

    const responseObj = await handleSingle(body);
    if (!responseObj) return c.body(null, 202);
    return c.json(responseObj);
  });
}
