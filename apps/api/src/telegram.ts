import type {
  McpMarkChange,
  McpScheduleChange,
  McpSnapshotMessage,
} from '@etis-pwa/core';
import type { Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import {
  kvDelete,
  kvGet,
  kvListKeys,
  kvPut,
  sha256Hex,
  timingSafeEqualHex,
  type WorkerBindings,
} from './kv.ts';
import { executeMcpToolForToken, verifyMcpToken } from './mcp.ts';

const SESSION_COOKIE = 'etis_session';
const MCP_REF_COOKIE = 'etis_mcp_ref';
const TG_CHAT_PREFIX = 'tg:chat:';
const TG_TOKEN_INDEX_PREFIX = 'tg:token:';
const TG_REMINDERS_PREFIX = 'tg:rem:';
const TG_CONSULTATIONS_PREFIX = 'tg:cons:';
const TG_INSTANT_INDEX_KEY = 'tg:instant_chats_v1';
const TG_REMINDERS_INDEX_KEY = 'tg:rem_chats_v1';
const TG_INSTANT_BATCH_SIZE = 3;
const ADMIN_TG_CHAT_KEY = 'admin:tg_chat_id';
const ADMIN_CRASH_COOLDOWN_MS = 10 * 60_000;
const TG_CACHE_TTL_MS = 20_000;
const PERM_TIMEZONE = 'Asia/Yekaterinburg';
const ITEMS_PER_PAGE = 3;
const CONS_PER_PAGE = 5;

export type TgDigestMode = 'off' | 'morning' | 'evening' | 'both';

export interface TgReminderItem {
  id: string;
  fireAt: number;
  dueLabel: string;
  subject: string;
  text: string;
  isPairReminder?: boolean;
}

export interface TgConsultationItem {
  teacher: string;
  department: string;
  schedule: string;
  room: string;
  tabName?: string;
  note?: string;
}

interface TgChatBinding {
  encryptedToken: string;
  tokenHash: string;
  studentName: string;
  linkedAt: number;
  digestMode?: TgDigestMode;
  digestSkipWeekends?: boolean;
  instantAlerts?: boolean;
}

interface TgUser {
  id: number;
  first_name?: string;
  username?: string;
}

interface TgChat {
  id: number;
  type: string;
}

interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: TgChat;
  text?: string;
}

interface TgCallbackQuery {
  id: string;
  from: TgUser;
  message?: TgMessage;
  data?: string;
}

interface TgUpdate {
  update_id?: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

interface InlineButton {
  text: string;
  callback_data: string;
}

/* ==================== АНТИ-СПАМ И КЭШ ОТВЕТОВ ==================== */

const tgRateBuckets = new Map<string, { count: number; resetAt: number }>();
const tgWarnCooldown = new Map<number, number>();
const tgResponseCache = new Map<string, { text: string; keyboard: InlineButton[][]; expiresAt: number }>();
const adminCrashNotifCooldown = new Map<string, number>();

function checkTgRateLimit(bucketKey: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = tgRateBuckets.get(bucketKey);
  if (!entry || now >= entry.resetAt) {
    if (tgRateBuckets.size > 2000) {
      for (const [k, v] of tgRateBuckets) {
        if (now >= v.resetAt) tgRateBuckets.delete(k);
      }
    }
    tgRateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function shouldSendSpamWarning(chatId: number): boolean {
  const now = Date.now();
  const lastWarn = tgWarnCooldown.get(chatId) ?? 0;
  if (now - lastWarn < 10_000) return false;
  if (tgWarnCooldown.size > 2000) {
    for (const [k, ts] of tgWarnCooldown) {
      if (now - ts >= 10_000) tgWarnCooldown.delete(k);
    }
  }
  tgWarnCooldown.set(chatId, now);
  return true;
}

export function clearTgSpamStateForTests() {
  tgRateBuckets.clear();
  tgWarnCooldown.clear();
  tgResponseCache.clear();
  adminCrashNotifCooldown.clear();
}

export async function notifyAdminCrashInTelegram(
  env: WorkerBindings | undefined,
  crash: {
    id: string;
    kind: 'react' | 'runtime' | 'promise' | 'nav';
    message: string;
    stack?: string;
    route?: string;
    platform?: string;
    buildTime?: string;
    count: number;
    isNew: boolean;
  },
): Promise<boolean> {
  const botToken = env?.TELEGRAM_BOT_TOKEN;
  if (!botToken) return false;

  const adminChatRaw = await kvGet(env, ADMIN_TG_CHAT_KEY);
  const adminChatId = adminChatRaw ? Number(adminChatRaw) : NaN;
  if (!Number.isFinite(adminChatId)) return false;

  const now = Date.now();
  const lastSent = adminCrashNotifCooldown.get(crash.id) ?? 0;
  if (!crash.isNew && now - lastSent < ADMIN_CRASH_COOLDOWN_MS) {
    return false;
  }
  if (adminCrashNotifCooldown.size > 500) {
    for (const [k, ts] of adminCrashNotifCooldown) {
      if (now - ts >= ADMIN_CRASH_COOLDOWN_MS) adminCrashNotifCooldown.delete(k);
    }
  }
  adminCrashNotifCooldown.set(crash.id, now);

  const kindTag = crash.kind.toUpperCase();
  const title =
    crash.kind === 'nav'
      ? `🆕 <b>Новая вкладка ЕТИС</b> [<code>${kindTag} ×${crash.count}</code>]`
      : `🚨 <b>Краш ЕТИС EVOLVED</b> [<code>${kindTag} ×${crash.count}</code>]`;

  const lines: string[] = [
    title,
    '',
    `<b>${escapeHtml(crash.message)}</b>`,
  ];
  if (crash.route) lines.push(`📍 Route: <code>${escapeHtml(crash.route)}</code>`);
  if (crash.platform) lines.push(`📱 Platform: <code>${escapeHtml(crash.platform)}</code>`);
  if (crash.buildTime) lines.push(`🛠 Build: <code>${escapeHtml(crash.buildTime)}</code>`);
  if (crash.stack) {
    const stackPreview = crash.stack.split('\n').slice(0, 8).join('\n').slice(0, 900);
    lines.push('', `<pre>${escapeHtml(stackPreview)}</pre>`);
  }

  const res = await tgApiCall(botToken, 'sendMessage', {
    chat_id: adminChatId,
    text: truncateLines(lines),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
  return res.ok;
}

export async function notifyAdminUnknownTabInTelegram(
  env: WorkerBindings | undefined,
  tab: {
    id: string;
    title: string;
    href: string;
    rawHref?: string;
    count: number;
    hasHtml: boolean;
    htmlSize?: number;
    tablesCount?: number;
    formsCount?: number;
    subTabs?: Array<{ title: string; href: string }>;
    captureError?: string;
    platform?: string;
    buildTime?: string;
    isNew: boolean;
    freshlyCaptured: boolean;
  },
): Promise<boolean> {
  const botToken = env?.TELEGRAM_BOT_TOKEN;
  if (!botToken) return false;

  const adminChatRaw = await kvGet(env, ADMIN_TG_CHAT_KEY);
  const adminChatId = adminChatRaw ? Number(adminChatRaw) : NaN;
  if (!Number.isFinite(adminChatId)) return false;

  const cooldownKey = `tab:${tab.id}`;
  const now = Date.now();
  const lastSent = adminCrashNotifCooldown.get(cooldownKey) ?? 0;
  if (!tab.isNew && !tab.freshlyCaptured && now - lastSent < ADMIN_CRASH_COOLDOWN_MS) {
    return false;
  }
  if (adminCrashNotifCooldown.size > 500) {
    for (const [k, ts] of adminCrashNotifCooldown) {
      if (now - ts >= ADMIN_CRASH_COOLDOWN_MS) adminCrashNotifCooldown.delete(k);
    }
  }
  adminCrashNotifCooldown.set(cooldownKey, now);

  const lines: string[] = [
    `🆕 <b>Новая вкладка ЕТИС</b> [<code>×${tab.count}</code>]`,
    '',
    `<b>${escapeHtml(tab.title)}</b>`,
    `🔗 Путь: <code>${escapeHtml(tab.href)}</code>`,
  ];
  if (tab.rawHref && tab.rawHref !== tab.href) {
    lines.push(`📎 Raw: <code>${escapeHtml(tab.rawHref.slice(0, 180))}</code>`);
  }
  if (tab.hasHtml) {
    const kb = tab.htmlSize ? `${(tab.htmlSize / 1024).toFixed(1)} КБ` : 'OK';
    const metaParts: string[] = [];
    if (typeof tab.tablesCount === 'number') metaParts.push(`таблиц: ${tab.tablesCount}`);
    if (typeof tab.formsCount === 'number') metaParts.push(`форм: ${tab.formsCount}`);
    if (tab.subTabs && tab.subTabs.length > 0) metaParts.push(`подвкладок: ${tab.subTabs.length}`);
    lines.push(
      `✅ HTML-снимок сохранён (${kb}${metaParts.length ? ` · ${metaParts.join(', ')}` : ''})`,
    );
  } else {
    lines.push(
      `⚠️ HTML не снят${tab.captureError ? `: ${escapeHtml(tab.captureError.slice(0, 120))}` : ''}`,
    );
  }
  if (tab.subTabs && tab.subTabs.length > 0) {
    lines.push(
      '',
      '<b>Подвкладки:</b>',
      ...tab.subTabs
        .slice(0, 6)
        .map((st) => `• ${escapeHtml(st.title)} — <code>${escapeHtml(st.href)}</code>`),
    );
  }
  if (tab.platform) lines.push('', `📱 Platform: <code>${escapeHtml(tab.platform)}</code>`);
  if (tab.buildTime) lines.push(`🛠 Build: <code>${escapeHtml(tab.buildTime)}</code>`);
  lines.push('', 'Откройте админ-панель → «Вкладки», чтобы посмотреть или скачать HTML.');

  const res = await tgApiCall(botToken, 'sendMessage', {
    chat_id: adminChatId,
    text: truncateLines(lines),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
  return res.ok;
}

/* ==================== КРИПТОГРАФИЯ ПРИВЯЗКИ ==================== */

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

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveTgBindKey(secret: string, salt: Uint8Array): Promise<CryptoKey> {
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
      info: enc.encode('etis-evolved-tg-bind-v1'),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptTgToken(secret: string, rawToken: string): Promise<string> {
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveTgBindKey(secret, salt);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(rawToken),
  );
  return `v1.${bytesToBase64(salt)}.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptTgToken(secret: string, blob: string): Promise<string | null> {
  try {
    const parts = blob.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const salt = base64ToBytes(parts[1]);
    const iv = base64ToBytes(parts[2]);
    const cipher = base64ToBytes(parts[3]);
    const key = await deriveTgBindKey(secret, salt);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipher as BufferSource,
    );
    const decoded = new TextDecoder().decode(plainBuf);
    return decoded.startsWith('etis_mcp_') ? decoded : null;
  } catch {
    return null;
  }
}

function getBindSecret(env: WorkerBindings | undefined): string {
  return env?.TG_BIND_SECRET || env?.TELEGRAM_WEBHOOK_SECRET || env?.TELEGRAM_BOT_TOKEN || '';
}

/* ==================== TELEGRAM BOT API ==================== */

async function tgApiCall(
  botToken: string,
  method: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; description?: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return (await res.json()) as { ok: boolean; description?: string };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : 'Network error' };
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function truncateLines(lines: string[], maxChars = 3850): string {
  const out: string[] = [];
  let len = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const nextLen = len + line.length + (out.length > 0 ? 1 : 0);
    if (nextLen > maxChars) {
      out.push(`\n<i>…и ещё ${lines.length - i} строк(и)</i>`);
      break;
    }
    out.push(line);
    len = nextLen;
  }
  return out.join('\n');
}

/* ==================== МЕНЮ И КЛАВИАТУРЫ ==================== */

function mainMenuKeyboard(): InlineButton[][] {
  return [
    [
      { text: '🗓 Расписание', callback_data: 'tg:week:0' },
      { text: '📊 Оценки', callback_data: 'tg:marks:current:0' },
    ],
    [
      { text: '📢 Объявления', callback_data: 'tg:announces:1:0' },
      { text: '🎧 Консультации', callback_data: 'tg:cons:etis:0' },
    ],
    [
      { text: '🔔 Уведомления', callback_data: 'tg:notif' },
    ],
  ];
}

function quickScheduleMenuKeyboard(): InlineButton[][] {
  return [
    [
      { text: '🗓 Расписание', callback_data: 'tg:week:0' },
      { text: '🏠 Меню', callback_data: 'tg:menu' },
    ],
  ];
}

function weekScheduleKeyboard(weekNum: number, minWeek: number, maxWeek: number): InlineButton[][] {
  const navRow: InlineButton[] = [];
  if (weekNum > minWeek) {
    navRow.push({ text: '◀ Пред. нед.', callback_data: `tg:week:${weekNum - 1}` });
  }
  navRow.push({ text: `${weekNum} нед.`, callback_data: `tg:refresh:week:${weekNum}` });
  if (weekNum < maxWeek) {
    navRow.push({ text: 'След. нед. ▶', callback_data: `tg:week:${weekNum + 1}` });
  }
  return [
    navRow,
    [
      { text: '🔄 Обновить', callback_data: `tg:refresh:week:${weekNum}` },
      { text: '🏠 Меню', callback_data: 'tg:menu' },
    ],
  ];
}

function marksKeyboard(
  activeMode: 'current' | 'history' | 'rating',
  term = 0,
  latestTerm = 0,
): InlineButton[][] {
  const rows: InlineButton[][] = [
    [
      { text: activeMode === 'current' ? '• Семестр' : 'Семестр', callback_data: 'tg:marks:current:0' },
      { text: activeMode === 'history' ? '• Сессии' : 'Сессии', callback_data: 'tg:marks:history:0' },
      { text: activeMode === 'rating' ? '• Рейтинг' : 'Рейтинг', callback_data: 'tg:marks:rating:0' },
    ],
  ];

  if ((activeMode === 'current' || activeMode === 'rating') && term > 0) {
    const termRow: InlineButton[] = [];
    if (term > 1) {
      termRow.push({ text: `◀ ${term - 1} сем.`, callback_data: `tg:marks:${activeMode}:${term - 1}` });
    }
    termRow.push({ text: `${term} сем.`, callback_data: `tg:refresh:marks:${activeMode}:${term}` });
    if (latestTerm > term) {
      termRow.push({ text: `${term + 1} сем. ▶`, callback_data: `tg:marks:${activeMode}:${term + 1}` });
    }
    if (termRow.length > 1) rows.push(termRow);
  }

  rows.push([
    { text: '🔄 Обновить', callback_data: `tg:refresh:marks:${activeMode}:${term}` },
    { text: '🏠 Меню', callback_data: 'tg:menu' },
  ]);
  return rows;
}

function announcesKeyboard(
  page: number,
  totalPages: number,
  isTruncated: boolean,
  expanded: boolean,
): InlineButton[][] {
  const rows: InlineButton[][] = [
    [
      { text: '• Объявления', callback_data: 'tg:announces:1:0' },
      { text: 'Сообщения', callback_data: 'tg:messages:1:1:0' },
    ],
  ];
  if (isTruncated || expanded) {
    rows.push([
      {
        text: expanded ? '🔼 Свернуть' : '📖 Показать полностью',
        callback_data: `tg:announces:${page}:${expanded ? 0 : 1}`,
      },
    ]);
  }
  const navRow: InlineButton[] = [];
  if (page > 1) {
    navRow.push({ text: '◀ Пред.', callback_data: `tg:announces:${page - 1}:0` });
  }
  navRow.push({ text: `${page} / ${totalPages}`, callback_data: `tg:refresh:announces:${page}:${expanded ? 1 : 0}` });
  if (page < totalPages) {
    navRow.push({ text: 'След. ▶', callback_data: `tg:announces:${page + 1}:0` });
  }
  rows.push(navRow);
  rows.push([
    { text: '🔄 Обновить', callback_data: `tg:refresh:announces:${page}:${expanded ? 1 : 0}` },
    { text: '🏠 Меню', callback_data: 'tg:menu' },
  ]);
  return rows;
}

function messagesKeyboard(
  etisPage: number,
  lastEtisPage: number,
  subPage: number,
  totalSubPages: number,
  isTruncated: boolean,
  expanded: boolean,
): InlineButton[][] {
  const rows: InlineButton[][] = [
    [
      { text: 'Объявления', callback_data: 'tg:announces:1:0' },
      { text: '• Сообщения', callback_data: 'tg:messages:1:1:0' },
    ],
  ];
  if (isTruncated || expanded) {
    rows.push([
      {
        text: expanded ? '🔼 Свернуть' : '📖 Показать полностью',
        callback_data: `tg:messages:${etisPage}:${subPage}:${expanded ? 0 : 1}`,
      },
    ]);
  }
  const navRow: InlineButton[] = [];
  if (subPage > 1) {
    navRow.push({ text: '◀ Пред.', callback_data: `tg:messages:${etisPage}:${subPage - 1}:0` });
  } else if (etisPage > 1) {
    navRow.push({ text: '◀ Пред.', callback_data: `tg:messages:${etisPage - 1}:last:0` });
  }

  navRow.push({
    text: lastEtisPage > 1 ? `Стр. ${etisPage} · ${subPage}/${totalSubPages}` : `${subPage} / ${totalSubPages}`,
    callback_data: `tg:refresh:messages:${etisPage}:${subPage}:${expanded ? 1 : 0}`,
  });

  if (subPage < totalSubPages) {
    navRow.push({ text: 'След. ▶', callback_data: `tg:messages:${etisPage}:${subPage + 1}:0` });
  } else if (etisPage < lastEtisPage) {
    navRow.push({ text: 'След. ▶', callback_data: `tg:messages:${etisPage + 1}:1:0` });
  }

  rows.push(navRow);
  rows.push([
    { text: '🔄 Обновить', callback_data: `tg:refresh:messages:${etisPage}:${subPage}:${expanded ? 1 : 0}` },
    { text: '🏠 Меню', callback_data: 'tg:menu' },
  ]);
  return rows;
}

function consultationsEtisKeyboard(weekNum: number, minWeek: number, maxWeek: number): InlineButton[][] {
  const tabRow: InlineButton[] = [
    { text: '• Из ЕТИС', callback_data: 'tg:cons:etis:0' },
    { text: 'Из файла', callback_data: 'tg:cons:file:1' },
  ];
  const navRow: InlineButton[] = [];
  if (weekNum > minWeek) {
    navRow.push({ text: '◀ Пред. нед.', callback_data: `tg:cons:etis:${weekNum - 1}` });
  }
  navRow.push({ text: `${weekNum} нед.`, callback_data: `tg:refresh:cons:etis:${weekNum}` });
  if (weekNum < maxWeek) {
    navRow.push({ text: 'След. нед. ▶', callback_data: `tg:cons:etis:${weekNum + 1}` });
  }
  return [
    tabRow,
    navRow,
    [
      { text: '🔄 Обновить', callback_data: `tg:refresh:cons:etis:${weekNum}` },
      { text: '🏠 Меню', callback_data: 'tg:menu' },
    ],
  ];
}

function consultationsFileKeyboard(page: number, totalPages: number): InlineButton[][] {
  const tabRow: InlineButton[] = [
    { text: 'Из ЕТИС', callback_data: 'tg:cons:etis:0' },
    { text: '• Из файла', callback_data: 'tg:cons:file:1' },
  ];
  const rows: InlineButton[][] = [tabRow];
  if (totalPages > 1) {
    const navRow: InlineButton[] = [];
    if (page > 1) navRow.push({ text: '◀ Пред.', callback_data: `tg:cons:file:${page - 1}` });
    navRow.push({ text: `${page} / ${totalPages}`, callback_data: `tg:cons:file:${page}` });
    if (page < totalPages) navRow.push({ text: 'След. ▶', callback_data: `tg:cons:file:${page + 1}` });
    rows.push(navRow);
  }
  rows.push([{ text: '🏠 Меню', callback_data: 'tg:menu' }]);
  return rows;
}

function notificationsMenuKeyboard(instantAlerts: boolean): InlineButton[][] {
  return [
    [
      {
        text: instantAlerts ? '• ⚡ Мгновенно (Вкл)' : '⚡ Мгновенно',
        callback_data: 'tg:notif:instant:toggle',
      },
      { text: '⏰ Сводка', callback_data: 'tg:digest' },
    ],
    [{ text: '📌 Напоминания', callback_data: 'tg:reminders' }],
    [{ text: '🏠 Меню', callback_data: 'tg:menu' }],
  ];
}

function digestKeyboard(mode: TgDigestMode, skipWeekends = false): InlineButton[][] {
  return [
    [
      {
        text: mode === 'morning' ? '• 🌅 Утром (08:00)' : '🌅 Утром (08:00)',
        callback_data: 'tg:digest:set:morning',
      },
      {
        text: mode === 'evening' ? '• 🌆 Вечером (20:00)' : '🌆 Вечером (20:00)',
        callback_data: 'tg:digest:set:evening',
      },
    ],
    [
      {
        text: mode === 'both' ? '• 🌅+🌆 Утром и вечером' : '🌅+🌆 Утром и вечером',
        callback_data: 'tg:digest:set:both',
      },
      {
        text: mode === 'off' ? '• 🔕 Выключить' : '🔕 Выключить',
        callback_data: 'tg:digest:set:off',
      },
    ],
    [
      {
        text: skipWeekends ? '• 🚫 Без выходных (Сб–Вс)' : '📅 Включая выходные (Сб–Вс)',
        callback_data: 'tg:digest:weekends:toggle',
      },
    ],
    [
      { text: '◀ Уведомления', callback_data: 'tg:notif' },
      { text: '🏠 Меню', callback_data: 'tg:menu' },
    ],
  ];
}

function backToMenuKeyboard(): InlineButton[][] {
  return [[{ text: '🏠 Меню', callback_data: 'tg:menu' }]];
}

export interface DigestDiffLike {
  hasAnyChanges?: boolean;
  isFirstBaseline?: boolean;
  termChanged?: boolean;
  marksChanges?: McpMarkChange[];
  scheduleChanges?: McpScheduleChange[];
  newAnnounces?: McpSnapshotMessage[];
  newMessages?: McpSnapshotMessage[];
}

function fmtTgPts(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/**
 * Форматирует diff изменений ЕТИС в наглядный Telegram HTML (без «Началась другая учебная неделя»).
 * При mode === 'instant' подбирает заголовок под категорию изменений.
 */
export function formatTelegramDiffHtml(
  diff?: DigestDiffLike,
  options?: { mode?: 'instant' | 'digest' },
): string | null {
  if (!diff || !diff.hasAnyChanges || diff.isFirstBaseline) return null;

  const marks = diff.marksChanges ?? [];
  const schedule = diff.scheduleChanges ?? [];
  const announces = diff.newAnnounces ?? [];
  const messages = diff.newMessages ?? [];

  const sectionsCount =
    (marks.length > 0 ? 1 : 0) +
    (schedule.length > 0 ? 1 : 0) +
    (announces.length > 0 ? 1 : 0) +
    (messages.length > 0 ? 1 : 0) +
    (diff.termChanged && marks.length === 0 ? 1 : 0);

  if (sectionsCount === 0) return null;

  const mode = options?.mode ?? 'instant';
  const showSectionHeaders = mode === 'digest' || sectionsCount > 1;
  const blocks: string[] = [];

  if (marks.length > 0) {
    const bySubject = new Map<string, McpMarkChange[]>();
    for (const m of marks) {
      const list = bySubject.get(m.subject) ?? [];
      list.push(m);
      bySubject.set(m.subject, list);
    }
    const secLines: string[] = [];
    if (showSectionHeaders) secLines.push('📊 <b>Оценки</b>');
    for (const [subject, items] of bySubject) {
      if (secLines.length > 0) secLines.push('');
      secLines.push(`<b>${escapeHtml(subject)}</b>`);
      for (const m of items) {
        const dot = m.delta > 0 ? '🟢' : m.delta < 0 ? '🔴' : '⚪';
        const deltaStr = m.delta > 0 ? `+${fmtTgPts(m.delta)}` : fmtTgPts(m.delta);
        const cpLabel = m.checkpoint ? escapeHtml(m.checkpoint) : 'Итого';
        secLines.push(
          `${dot} <code>${deltaStr} б.</code> · ${cpLabel} <i>(${fmtTgPts(m.prevPoints)} → ${fmtTgPts(m.currPoints)})</i>`,
        );
      }
    }
    blocks.push(secLines.join('\n'));
  } else if (diff.termChanged) {
    blocks.push('📊 <b>Начался новый семестр</b>\n<i>Откройте «Оценки», чтобы посмотреть предметы.</i>');
  }

  if (schedule.length > 0) {
    const byDay = new Map<string, McpScheduleChange[]>();
    for (const s of schedule) {
      const dayKey = s.dateLabel ? `${s.weekday}, ${s.dateLabel}` : s.weekday;
      const list = byDay.get(dayKey) ?? [];
      list.push(s);
      byDay.set(dayKey, list);
    }
    const secLines: string[] = [];
    if (showSectionHeaders) secLines.push('🗓 <b>Расписание</b>');
    for (const [dayLabel, items] of byDay) {
      if (secLines.length > 0) secLines.push('');
      secLines.push(`<b>${escapeHtml(dayLabel)}</b>`);
      for (const s of items) {
        const icon = s.kind === 'added' ? '➕' : s.kind === 'removed' ? '➖' : '✏️';
        const timePrefix = s.timeStart ? `<code>${escapeHtml(s.timeStart)}</code> · ` : '';
        const cleanDetails =
          s.timeStart && s.details.startsWith(s.timeStart)
            ? s.details.slice(s.timeStart.length).replace(/^\s*[·—-]\s*/, '')
            : s.details;
        secLines.push(`${icon} ${timePrefix}${escapeHtml(cleanDetails || s.subject)}`);
      }
    }
    blocks.push(secLines.join('\n'));
  }

  if (announces.length > 0) {
    const secLines: string[] = [];
    if (showSectionHeaders) secLines.push('📢 <b>Объявления</b>');
    for (const a of announces) {
      if (secLines.length > 0 && !showSectionHeaders) secLines.push('');
      secLines.push(`• <b>${escapeHtml(a.subject)}</b>`);
      const meta = [a.date, a.author].filter(Boolean).map(escapeHtml).join(' · ');
      if (meta) secLines.push(`  <i>${meta}</i>`);
    }
    blocks.push(secLines.join('\n'));
  }

  if (messages.length > 0) {
    const secLines: string[] = [];
    if (showSectionHeaders) secLines.push('✉️ <b>Сообщения</b>');
    for (const msg of messages) {
      if (secLines.length > 0 && !showSectionHeaders) secLines.push('');
      secLines.push(`• <b>${escapeHtml(msg.subject)}</b>`);
      const meta = [msg.date, msg.author].filter(Boolean).map(escapeHtml).join(' · ');
      if (meta) secLines.push(`  <i>${meta}</i>`);
    }
    blocks.push(secLines.join('\n'));
  }

  if (mode === 'digest') {
    return blocks.join('\n\n');
  }

  let header = '⚡ <b>Изменения в ЕТИС</b>';
  if (sectionsCount === 1) {
    if (marks.length > 0) header = '📊 <b>Новые баллы в ЕТИС</b>';
    else if (schedule.length > 0) header = '🗓 <b>Изменения в расписании</b>';
    else if (announces.length > 0) header = '📢 <b>Новые объявления</b>';
    else if (messages.length > 0) header = '✉️ <b>Новые сообщения</b>';
  }

  return `${header}\n\n${blocks.join('\n\n')}`;
}

export function buildDigestResultKeyboard(diff?: DigestDiffLike): InlineButton[][] {
  const menuBtn: InlineButton = { text: '🏠 Меню', callback_data: 'tg:menu' };
  if (!diff || !diff.hasAnyChanges || diff.isFirstBaseline) {
    return [[menuBtn]];
  }

  const actionBtns: InlineButton[] = [];
  if ((diff.marksChanges && diff.marksChanges.length > 0) || diff.termChanged) {
    actionBtns.push({ text: '📊 Оценки', callback_data: 'tg:marks:current:0' });
  }
  if (diff.scheduleChanges && diff.scheduleChanges.length > 0) {
    actionBtns.push({ text: '🗓 Расписание', callback_data: 'tg:week:0' });
  }
  if (diff.newAnnounces && diff.newAnnounces.length > 0) {
    actionBtns.push({ text: '📢 Объявления', callback_data: 'tg:announces:1:0' });
  }
  if (diff.newMessages && diff.newMessages.length > 0) {
    actionBtns.push({ text: '💬 Сообщения', callback_data: 'tg:messages:1:1:0' });
  }

  if (actionBtns.length === 0) {
    return [[menuBtn]];
  }

  const rows: InlineButton[][] = [];
  for (let i = 0; i < actionBtns.length; i += 2) {
    rows.push(actionBtns.slice(i, i + 2));
  }
  const lastRow = rows[rows.length - 1];
  if (lastRow && lastRow.length === 1) {
    lastRow.push(menuBtn);
  } else {
    rows.push([menuBtn]);
  }
  return rows;
}

/* ==================== ФОРМАТИРОВАНИЕ ДАННЫХ ЕТИС ==================== */

interface EtisPairShape {
  position?: number | null;
  timeStart?: string;
  timeEnd?: string;
  subject?: string;
  shortType?: string;
  audience?: string;
  teacher?: string;
  isDistance?: boolean;
  isConsultation?: boolean;
}

function formatDayHtml(structured: Record<string, unknown>, fallbackText: string): string {
  const day =
    structured.day && typeof structured.day === 'object'
      ? (structured.day as {
          weekday?: string;
          dateLabel?: string;
          isoDate?: string;
          pairs?: EtisPairShape[];
        })
      : null;

  const weekday = day?.weekday || (typeof structured.weekday === 'string' ? structured.weekday : 'День');
  const dateLabel = day?.dateLabel || (typeof structured.isoDate === 'string' ? structured.isoDate : '');
  const week = typeof structured.week === 'number' ? structured.week : undefined;
  const isHoliday = Boolean(structured.isHoliday);
  const pairs = day?.pairs ?? (Array.isArray(structured.pairs) ? (structured.pairs as EtisPairShape[]) : []);

  if (!day && !structured.weekday) {
    return escapeHtml(fallbackText);
  }

  const header = `📅 <b>${escapeHtml(weekday)}</b>${dateLabel ? `, ${escapeHtml(dateLabel)}` : ''}${week ? ` · ${week} нед.` : ''}`;
  if (pairs.length === 0) {
    return `${header}\n\n${isHoliday ? '🏖 Каникулы — занятий нет.' : '🌿 Выходной день — занятий нет.'}`;
  }

  const lines = [header, ''];
  for (const p of pairs) {
    const badge = p.isConsultation ? '💬 Консультация' : p.position ? `${p.position} пара` : 'Занятие';
    const time =
      p.timeStart && p.timeEnd
        ? ` · <code>${escapeHtml(p.timeStart)}–${escapeHtml(p.timeEnd)}</code>`
        : p.timeStart
          ? ` · <code>${escapeHtml(p.timeStart)}</code>`
          : '';
    const type = p.shortType ? ` <i>(${escapeHtml(p.shortType)})</i>` : '';
    const room = p.isDistance
      ? '💻 Дистант'
      : p.audience
        ? `🏫 <code>${escapeHtml(p.audience)}</code>`
        : '';
    const teacher = p.teacher ? `👤 ${escapeHtml(p.teacher)}` : '';
    const details = [room, teacher].filter(Boolean).join(' · ');

    lines.push(`<b>${badge}</b>${time}`);
    lines.push(`${escapeHtml(p.subject || 'Предмет')}${type}`);
    if (details) lines.push(details);
    lines.push('');
  }
  return truncateLines(lines);
}

function formatWeekHtml(
  structured: Record<string, unknown>,
  fallbackText: string,
): { html: string; week: number; minWeek: number; maxWeek: number } {
  const tt =
    structured.timetable && typeof structured.timetable === 'object'
      ? (structured.timetable as {
          week?: number;
          dateRange?: string;
          weekInfo?: { first?: number; last?: number };
          days?: Array<{
            weekday: string;
            dateLabel: string;
            pairs: EtisPairShape[];
          }>;
        })
      : null;

  const week = tt?.week ?? 1;
  const minWeek = tt?.weekInfo?.first ?? 1;
  const maxWeek = tt?.weekInfo?.last ?? Math.max(week + 1, 25);
  const dateRange = tt?.dateRange ?? '';
  const isHoliday = Boolean(structured.isHoliday);
  const days = tt?.days ?? [];

  if (days.length === 0) {
    return {
      html: `<pre>${escapeHtml(fallbackText)}</pre>`,
      week,
      minWeek,
      maxWeek,
    };
  }

  const lines: string[] = [
    `🗓 <b>Неделя ${week}</b>${dateRange ? ` (${escapeHtml(dateRange)})` : ''}${isHoliday ? ' · Каникулы' : ''}`,
    '',
  ];

  for (const day of days) {
    lines.push(`<b>${escapeHtml(day.weekday)}</b> (${escapeHtml(day.dateLabel)})`);
    if (!day.pairs || day.pairs.length === 0) {
      lines.push('  — занятий нет');
    } else {
      for (const p of day.pairs) {
        const num = p.isConsultation ? 'Конс.' : p.position ? `${p.position}` : '•';
        const time = p.timeStart ? ` ${escapeHtml(p.timeStart)}` : '';
        const room = p.isDistance ? 'Дистант' : p.audience ? escapeHtml(p.audience) : '';
        lines.push(
          `  <code>${num}${time}</code> <b>${escapeHtml(p.subject || 'Предмет')}</b>${p.shortType ? ` (${escapeHtml(p.shortType)})` : ''}${room ? ` · <code>${room}</code>` : ''}`,
        );
      }
    }
    lines.push('');
  }

  return { html: truncateLines(lines), week, minWeek, maxWeek };
}

function buildProgressBar(value: number, max: number, width = 8): string {
  const safeMax = max > 0 ? max : 100;
  const ratio = Math.max(0, Math.min(1, value / safeMax));
  const filled = Math.round(ratio * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

function gradeStatusDot(
  totalPoints: number,
  gradedMaxPoints: number,
  hasPending: boolean,
  currentGrade: string | null,
): string {
  const g = (currentGrade ?? '').toLowerCase();
  if (!hasPending) {
    if (g.includes('отл') || g.includes('зач') && !g.includes('незач')) return '🟢';
    if (g.includes('хор')) return '🔵';
    if (g.includes('удов') && !g.includes('неуд')) return '🟡';
    if (g.includes('неуд') || g.includes('незач')) return '🔴';
    if (totalPoints >= 81) return '🟢';
    if (totalPoints >= 61) return '🔵';
    if (totalPoints >= 41) return '🟡';
    return '🔴';
  }
  if (gradedMaxPoints <= 0) return '⚪';
  const ratio = totalPoints / gradedMaxPoints;
  if (ratio >= 0.8) return '🟢';
  if (ratio >= 0.6) return '🔵';
  if (ratio >= 0.4) return '🟡';
  return '🔴';
}

function historyGradeDot(grade: string): string {
  const g = grade.toLowerCase();
  if (g.includes('неуд') || g.includes('незач') || g === '2') return '🔴';
  if (g.includes('отл') || g.includes('зач') || g === '5') return '🟢';
  if (g.includes('хор') || g === '4') return '🔵';
  if (g.includes('удов') || g === '3') return '🟡';
  return '⚪';
}

function formatMarksHtml(
  mode: 'current' | 'history' | 'rating',
  structured: Record<string, unknown> | undefined,
  fallbackText: string,
): { html: string; term: number; latestTerm: number } {
  if (mode === 'current' && structured?.marks && typeof structured.marks === 'object') {
    const marks = structured.marks as {
      sessionName?: string;
      currentSession?: number;
      latestSession?: number;
      subjects?: Array<{
        name: string;
        totalPoints: number;
        scaleMax: number;
        gradedMaxPoints: number;
        pendingMaxPoints: number;
        pendingCheckpointsCount: number;
        hasPendingCheckpoints: boolean;
        currentGrade: string | null;
        checkpoints?: Array<{
          theme: string;
          type: string;
          status: 'graded' | 'absent' | 'not_graded_yet';
          points: number | null;
          maxScore: number;
        }>;
      }>;
    };

    const term = marks.currentSession ?? 0;
    const latestTerm = marks.latestSession ?? term;
    const title = marks.sessionName || (term ? `${term} семестр` : 'Текущие оценки');
    const subjects = marks.subjects ?? [];

    if (subjects.length === 0) {
      return {
        html: `📊 <b>${escapeHtml(title)}</b>\n\n<i>Данных по контрольным точкам пока нет.</i>`,
        term,
        latestTerm,
      };
    }

    const lines: string[] = [`📊 <b>${escapeHtml(title)}</b>`, ''];
    for (const s of subjects) {
      const dot = gradeStatusDot(
        s.totalPoints,
        s.gradedMaxPoints,
        s.hasPendingCheckpoints,
        s.currentGrade,
      );
      const bar = buildProgressBar(s.totalPoints, s.scaleMax);
      const pts = `<code>${fmtTgPts(s.totalPoints)}/${fmtTgPts(s.scaleMax)}</code>`;
      const status = !s.hasPendingCheckpoints && s.currentGrade
        ? `· <b>${escapeHtml(s.currentGrade)}</b>`
        : s.gradedMaxPoints > 0
          ? `<i>(из ${fmtTgPts(s.gradedMaxPoints)} доступн.)</i>`
          : '<i>(оценок пока нет)</i>';

      const cps = Array.isArray(s.checkpoints)
        ? s.checkpoints
            .map((cp) => {
              if (cp.status === 'not_graded_yet') {
                return cp.maxScore > 0 ? `<i>—/${fmtTgPts(cp.maxScore)}</i>` : '<i>—</i>';
              }
              if (cp.status === 'absent') {
                return cp.maxScore > 0 ? `<code>н/${fmtTgPts(cp.maxScore)}</code>` : '<code>н</code>';
              }
              if (cp.maxScore <= 0) return `<code>+${fmtTgPts(cp.points ?? 0)}</code>`;
              return `<code>${fmtTgPts(cp.points ?? 0)}/${fmtTgPts(cp.maxScore)}</code>`;
            })
            .filter(Boolean)
        : [];

      lines.push(`${dot} <b>${escapeHtml(s.name)}</b>`);
      lines.push(`${pts} <code>${bar}</code> ${status}`);
      if (cps.length > 0) {
        lines.push(`КТ: ${cps.join(' · ')}`);
      }
      lines.push('');
    }
    return { html: truncateLines(lines), term, latestTerm };
  }

  if (mode === 'history' && Array.isArray(structured?.semesters)) {
    const semesters = structured.semesters as Array<{
      title: string;
      gpa: number;
      grades: Array<{ subject: string; grade: string }>;
    }>;
    if (semesters.length === 0) {
      return {
        html: '🎓 <b>Итоги сессий</b>\n\n<i>История оценок пока пуста.</i>',
        term: 0,
        latestTerm: 0,
      };
    }
    const lines: string[] = ['🎓 <b>Итоги сессий</b>', ''];
    for (const sem of semesters) {
      const gpaStr = Number.isFinite(sem.gpa) && sem.gpa > 0 ? ` · GPA <code>${sem.gpa.toFixed(2)}</code>` : '';
      lines.push(`<b>${escapeHtml(sem.title)}</b>${gpaStr}`);
      for (const g of sem.grades ?? []) {
        const dot = historyGradeDot(g.grade || '');
        lines.push(`${dot} ${escapeHtml(g.subject)} — <code>${escapeHtml(g.grade)}</code>`);
      }
      lines.push('');
    }
    return { html: truncateLines(lines), term: 0, latestTerm: 0 };
  }

  if (mode === 'rating' && structured?.rating && typeof structured.rating === 'object') {
    const rating = structured.rating as {
      terms?: Array<{ value: number; label?: string; active: boolean }>;
      rows?: Array<{ group: string; valueText: string }>;
    };
    const activeObj = rating.terms?.find((t) => t.active);
    const activeTerm = activeObj?.value ?? 0;
    const latestTerm = Math.max(activeTerm, ...(rating.terms ?? []).map((t) => t.value));
    const termLabel = activeObj?.label || (activeTerm ? `${activeTerm} семестр` : 'текущий период');
    const rows = rating.rows ?? [];
    if (rows.length === 0) {
      return {
        html: `🏆 <b>Рейтинг</b> · <i>${escapeHtml(termLabel)}</i>\n\n<i>Данные рейтинга недоступны.</i>`,
        term: activeTerm,
        latestTerm,
      };
    }
    const lines: string[] = [`🏆 <b>Рейтинг</b> · <i>${escapeHtml(termLabel)}</i>`, ''];
    for (const r of rows) {
      lines.push(`• <b>${escapeHtml(r.group)}</b> — <code>${escapeHtml(r.valueText)}</code>`);
    }
    return { html: truncateLines(lines), term: activeTerm, latestTerm };
  }

  return {
    html: truncateLines(fallbackText.split('\n').map(escapeHtml)),
    term: 0,
    latestTerm: 0,
  };
}

const PREVIEW_TEXT_LIMIT = 260;

function formatBodyPreview(raw: string, expanded: boolean): { body: string; isTruncated: boolean } {
  const clean = raw.trim();
  if (!clean) return { body: '', isTruncated: false };
  if (expanded || clean.length <= PREVIEW_TEXT_LIMIT) {
    return { body: clean, isTruncated: clean.length > PREVIEW_TEXT_LIMIT };
  }
  const cut = clean.slice(0, PREVIEW_TEXT_LIMIT);
  const lastSpace = cut.lastIndexOf(' ');
  const shortened = (lastSpace > 160 ? cut.slice(0, lastSpace) : cut).trimEnd();
  return { body: `${shortened}…`, isTruncated: true };
}

function formatAnnouncesPageHtml(
  items: Array<{ date: string; subject: string; author?: string; text: string }>,
  page: number,
  expanded: boolean,
): { html: string; page: number; totalPages: number; isTruncated: boolean } {
  const totalPages = Math.max(1, items.length);
  const safePage = Math.max(1, Math.min(page, totalPages));
  const item = items[safePage - 1];

  if (!item) {
    return {
      html: '📢 <b>Объявления ЕТИС</b>\n\nОбъявлений пока нет.',
      page: 1,
      totalPages: 1,
      isTruncated: false,
    };
  }

  const author = item.author ? ` · <i>${escapeHtml(item.author)}</i>` : '';
  const { body, isTruncated } = formatBodyPreview(item.text || '', expanded);
  const lines: string[] = [
    `📢 <b>Объявления ЕТИС</b> (${safePage}/${totalPages})`,
    '',
    ...(item.subject ? [`<b>${escapeHtml(item.subject)}</b>`] : []),
    `<code>${escapeHtml(item.date)}</code>${author}`,
    ...(body ? ['', escapeHtml(body)] : []),
  ];
  return { html: truncateLines(lines), page: safePage, totalPages, isTruncated };
}

function formatMessagesPageHtml(
  items: Array<{ date: string; author: string; subject: string; text: string }>,
  etisPage: number,
  lastEtisPage: number,
  subPageRaw: number | 'last',
  expanded: boolean,
): { html: string; subPage: number; totalSubPages: number; isTruncated: boolean } {
  const totalSubPages = Math.max(1, items.length);
  const subPage =
    subPageRaw === 'last'
      ? totalSubPages
      : Math.max(1, Math.min(subPageRaw, totalSubPages));
  const item = items[subPage - 1];

  if (!item) {
    return {
      html: '✉️ <b>Сообщения от преподавателей</b>\n\nСообщений пока нет.',
      subPage: 1,
      totalSubPages: 1,
      isTruncated: false,
    };
  }

  const pageLabel =
    lastEtisPage > 1 ? `стр. ${etisPage}, ${subPage}/${totalSubPages}` : `${subPage}/${totalSubPages}`;
  const { body, isTruncated } = formatBodyPreview(item.text || '', expanded);
  const lines: string[] = [
    `✉️ <b>Сообщения преподавателей</b> (${pageLabel})`,
    '',
    ...(item.subject ? [`<b>${escapeHtml(item.subject)}</b>`] : []),
    `<code>${escapeHtml(item.date)}</code> · 👤 <i>${escapeHtml(item.author)}</i>`,
    ...(body ? ['', escapeHtml(body)] : []),
  ];
  return { html: truncateLines(lines), subPage, totalSubPages, isTruncated };
}

function formatListHtml(title: string, fallbackText: string): string {
  const lines = fallbackText.split('\n');
  const out = [`<b>${escapeHtml(title)}</b>`, ''];
  for (const line of lines) {
    out.push(escapeHtml(line));
  }
  return truncateLines(out);
}

function digestLabel(mode: TgDigestMode): string {
  if (mode === 'morning') return '🌅 Утром (08:00 по Перми)';
  if (mode === 'evening') return '🌆 Вечером (20:00 по Перми)';
  if (mode === 'both') return '🌅+🌆 Утром (08:00) и вечером (20:00)';
  return '🔕 Выключена';
}

/* ==================== ОБРАБОТКА КОМАНД И CALLBACK ==================== */

async function loadChatBinding(
  env: WorkerBindings | undefined,
  chatId: number,
): Promise<{ rawToken: string; binding: TgChatBinding } | null> {
  const raw = await kvGet(env, `${TG_CHAT_PREFIX}${chatId}`);
  if (!raw) return null;
  try {
    const binding = JSON.parse(raw) as TgChatBinding;
    const rawToken = await decryptTgToken(getBindSecret(env), binding.encryptedToken);
    if (!rawToken) return null;
    return { rawToken, binding };
  } catch {
    return null;
  }
}

async function readInstantChatIds(env: WorkerBindings | undefined): Promise<number[]> {
  const raw = await kvGet(env, TG_INSTANT_INDEX_KEY);
  if (raw === null) {
    // Одноразовый бэкфилл индекса из существующих tg:chat:* (если instantAlerts включали до появления индекса)
    const keys = await kvListKeys(env, TG_CHAT_PREFIX);
    const ids: number[] = [];
    for (const key of keys) {
      const chatId = Number(key.slice(TG_CHAT_PREFIX.length));
      if (!Number.isFinite(chatId)) continue;
      const chatRaw = await kvGet(env, key);
      if (!chatRaw) continue;
      try {
        const binding = JSON.parse(chatRaw) as Partial<TgChatBinding>;
        if (binding.instantAlerts) ids.push(chatId);
      } catch {
        // ignore corrupted binding
      }
    }
    const unique = Array.from(new Set(ids));
    await kvPut(env, TG_INSTANT_INDEX_KEY, JSON.stringify(unique), { permanent: true }).catch(
      () => {},
    );
    return unique;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.map((v) => Number(v)).filter((n) => Number.isFinite(n))),
    );
  } catch {
    return [];
  }
}

async function setInstantChatMembership(
  env: WorkerBindings | undefined,
  chatId: number,
  enabled: boolean,
): Promise<void> {
  const current = await readInstantChatIds(env);
  const has = current.includes(chatId);
  if (enabled && has) return;
  if (!enabled && !has) return;
  const next = enabled ? [...current, chatId] : current.filter((id) => id !== chatId);
  await kvPut(env, TG_INSTANT_INDEX_KEY, JSON.stringify(next), { permanent: true });
}

async function readReminderChatIds(env: WorkerBindings | undefined): Promise<number[]> {
  const raw = await kvGet(env, TG_REMINDERS_INDEX_KEY);
  if (raw === null) {
    // Одноразовый бэкфилл индекса напоминаний из существующих tg:rem:*
    const keys = await kvListKeys(env, TG_REMINDERS_PREFIX);
    const unique = Array.from(
      new Set(
        keys
          .map((k) => Number(k.slice(TG_REMINDERS_PREFIX.length)))
          .filter((n) => Number.isFinite(n)),
      ),
    );
    await kvPut(env, TG_REMINDERS_INDEX_KEY, JSON.stringify(unique), { permanent: true }).catch(
      () => {},
    );
    return unique;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.map((v) => Number(v)).filter((n) => Number.isFinite(n))),
    );
  } catch {
    return [];
  }
}

async function setReminderChatMembership(
  env: WorkerBindings | undefined,
  chatId: number,
  hasReminders: boolean,
): Promise<void> {
  const current = await readReminderChatIds(env);
  const has = current.includes(chatId);
  if (hasReminders && has) return;
  if (!hasReminders && !has) return;
  const next = hasReminders ? [...current, chatId] : current.filter((id) => id !== chatId);
  await kvPut(env, TG_REMINDERS_INDEX_KEY, JSON.stringify(next), { permanent: true });
}

async function runActionForChat(
  env: WorkerBindings | undefined,
  chatId: number,
  rawAction: string,
): Promise<{ text: string; keyboard: InlineButton[][] }> {
  const bypassCache = rawAction.startsWith('tg:refresh:') || rawAction === 'tg:updates';
  const action = rawAction.startsWith('tg:refresh:')
    ? `tg:${rawAction.slice('tg:refresh:'.length)}`
    : rawAction;

  if (action === 'tg:menu') {
    const loaded = await loadChatBinding(env, chatId);
    if (!loaded) {
      return {
        text: '👋 Привет! Я бот <b>ЕТИС EVOLVED</b>.\n\nЧтобы подключить свой аккаунт ЕТИС:\n1. Откройте сайт <b>ЕТИС EVOLVED → Профиль → Внешние сервисы</b>\n2. Создайте токен доступа (рекомендуется включить «Автопродление 24/7»)\n3. Отправьте сюда команду:\n<code>/connect ваш_токен</code>\n\n<i>Токен подходит и для бота, и для ИИ-агентов (MCP). Сообщение с токеном будет сразу удалено из чата.</i>',
        keyboard: [],
      };
    }
    return {
      text: `🎓 <b>ЕТИС EVOLVED</b>\nСтудент: <b>${escapeHtml(loaded.binding.studentName)}</b>\n\nВыберите раздел:`,
      keyboard: mainMenuKeyboard(),
    };
  }

  const loaded = await loadChatBinding(env, chatId);
  if (!loaded) {
    return {
      text: '🔒 Сначала привяжите аккаунт ЕТИС:\n<code>/connect ваш_токен</code>\n\nТокен создаётся в <b>ЕТИС EVOLVED → Профиль → Внешние сервисы</b>.',
      keyboard: [],
    };
  }

  if (action === 'tg:notif' || action === 'tg:notif:instant:toggle') {
    let instantAlerts = Boolean(loaded.binding.instantAlerts);
    if (action === 'tg:notif:instant:toggle') {
      instantAlerts = !instantAlerts;
      const updated: TgChatBinding = { ...loaded.binding, instantAlerts };
      await kvPut(env, `${TG_CHAT_PREFIX}${chatId}`, JSON.stringify(updated), { permanent: true });
      await setInstantChatMembership(env, chatId, instantAlerts).catch(() => {});
    }
    const mode: TgDigestMode = loaded.binding.digestMode ?? 'off';
    const skipWeekends = Boolean(loaded.binding.digestSkipWeekends);
    const digestSummary =
      mode === 'off'
        ? digestLabel(mode)
        : `${digestLabel(mode)}${skipWeekends ? ' (кроме выходных)' : ''}`;
    return {
      text:
        `🔔 <b>Уведомления ЕТИС</b>\n\n` +
        `⚡ <b>Мгновенно:</b> ${instantAlerts ? '✅ Включено (каждые 5 мин, 07:00–00:00)' : '❌ Выключено'}\n` +
        `⏰ <b>Сводка:</b> ${digestSummary}\n\n` +
        `<i>В режиме «Мгновенно» бот почти сразу присылает любые изменения в оценках, расписании, объявлениях и сообщениях.</i>`,
      keyboard: notificationsMenuKeyboard(instantAlerts),
    };
  }

  if (
    action === 'tg:digest' ||
    action.startsWith('tg:digest:set:') ||
    action === 'tg:digest:weekends:toggle'
  ) {
    let mode: TgDigestMode = loaded.binding.digestMode ?? 'off';
    let skipWeekends = Boolean(loaded.binding.digestSkipWeekends);
    let changed = false;
    if (action.startsWith('tg:digest:set:')) {
      const next = action.slice('tg:digest:set:'.length) as TgDigestMode;
      if (next === 'off' || next === 'morning' || next === 'evening' || next === 'both') {
        if (next !== mode) {
          mode = next;
          changed = true;
        }
      }
    } else if (action === 'tg:digest:weekends:toggle') {
      skipWeekends = !skipWeekends;
      changed = true;
    }
    if (changed) {
      const updated: TgChatBinding = {
        ...loaded.binding,
        digestMode: mode,
        digestSkipWeekends: skipWeekends,
      };
      await kvPut(env, `${TG_CHAT_PREFIX}${chatId}`, JSON.stringify(updated), { permanent: true });
    }
    return {
      text:
        `⏰ <b>Сводка ЕТИС</b>\n\n` +
        `Текущий режим: <b>${digestLabel(mode)}</b>\n` +
        `Выходные (Сб–Вс): <b>${skipWeekends ? '🚫 Не присылать' : '📅 Присылать'}</b>\n\n` +
        `Бот будет присылать расписание и новые изменения в оценках, расписании и объявлениях.`,
      keyboard: digestKeyboard(mode, skipWeekends),
    };
  }

  if (action === 'tg:reminders' || action.startsWith('tg:rem:del:')) {
    const remKey = `${TG_REMINDERS_PREFIX}${chatId}`;
    let items: TgReminderItem[] = [];
    const rawRem = await kvGet(env, remKey);
    if (rawRem) {
      try {
        items = JSON.parse(rawRem) as TgReminderItem[];
      } catch {
        items = [];
      }
    }
    if (action.startsWith('tg:rem:del:')) {
      const delId = action.slice('tg:rem:del:'.length);
      const nextItems = items.filter((r) => r.id !== delId);
      if (nextItems.length !== items.length) {
        items = nextItems;
        if (items.length === 0) {
          await kvDelete(env, remKey);
        } else {
          await kvPut(env, remKey, JSON.stringify(items), { expirationTtl: 60 * 60 * 24 * 60 });
        }
      }
    }

    const upcoming = items
      .filter((r) => r.fireAt > Date.now() - 60_000)
      .sort((a, b) => a.fireAt - b.fireAt);

    if (upcoming.length === 0) {
      return {
        text:
          '📌 <b>Напоминания о парах</b>\n\n' +
          'Активных напоминаний нет.\n\n' +
          'Добавить напоминание можно на сайте ЕТИС EVOLVED:\n' +
          '• <b>На телефоне:</b> свайпните по паре справа налево → вкладка «Напоминание»\n' +
          '• <b>На ПК:</b> нажмите на значок карандаша ✎ справа от преподавателя → вкладка «Напоминание»',
        keyboard: [
          [
            { text: '◀ Уведомления', callback_data: 'tg:notif' },
            { text: '🏠 Меню', callback_data: 'tg:menu' },
          ],
        ],
      };
    }

    const lines = ['📌 <b>Запланированные напоминания</b>', ''];
    const kb: InlineButton[][] = [];
    for (const r of upcoming.slice(0, 10)) {
      lines.push(`⏰ <code>${escapeHtml(r.dueLabel)}</code> · <b>${escapeHtml(r.subject)}</b>`);
      if (r.text) lines.push(`  <i>${escapeHtml(r.text)}</i>`);
      kb.push([
        {
          text: `❌ Удалить: ${r.subject.slice(0, 26)}`,
          callback_data: `tg:rem:del:${r.id.slice(0, 48)}`,
        },
      ]);
    }
    kb.push([
      { text: '◀ Уведомления', callback_data: 'tg:notif' },
      { text: '🏠 Меню', callback_data: 'tg:menu' },
    ]);
    return { text: truncateLines(lines), keyboard: kb };
  }

  const cacheKey = `${loaded.binding.tokenHash}:${action}`;
  if (!bypassCache) {
    const cached = tgResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { text: cached.text, keyboard: cached.keyboard };
    }
  }

  const saveCache = (res: { text: string; keyboard: InlineButton[][] }) => {
    if (action !== 'tg:updates') {
      if (tgResponseCache.size > 500) {
        const now = Date.now();
        for (const [k, v] of tgResponseCache) {
          if (v.expiresAt <= now) tgResponseCache.delete(k);
        }
      }
      tgResponseCache.set(cacheKey, { ...res, expiresAt: Date.now() + TG_CACHE_TTL_MS });
    }
    return res;
  };

  try {
    if (action.startsWith('tg:week:') || action.startsWith('tg:day:')) {
      const weekArg = action.startsWith('tg:week:') ? Number(action.slice('tg:week:'.length)) : 0;
      const args = Number.isFinite(weekArg) && weekArg > 0 ? { week: Math.trunc(weekArg) } : {};
      const out = await executeMcpToolForToken(loaded.rawToken, 'get_schedule', args, env);
      const formatted = out.structuredContent
        ? formatWeekHtml(out.structuredContent, out.text)
        : { html: escapeHtml(out.text), week: weekArg > 0 ? weekArg : 1, minWeek: 1, maxWeek: 25 };
      return saveCache({
        text: formatted.html,
        keyboard: weekScheduleKeyboard(formatted.week, formatted.minWeek, formatted.maxWeek),
      });
    }

    if (action.startsWith('tg:marks:')) {
      const parts = action.split(':');
      const modeRaw = parts[2];
      const termArg = Number(parts[3] ?? 0);
      const mode: 'current' | 'history' | 'rating' =
        modeRaw === 'history' || modeRaw === 'rating' ? modeRaw : 'current';
      const args: Record<string, unknown> = { mode };
      if (Number.isFinite(termArg) && termArg > 0 && (mode === 'current' || mode === 'rating')) {
        args.term = Math.trunc(termArg);
      }
      const out = await executeMcpToolForToken(loaded.rawToken, 'get_marks', args, env);
      const formatted = formatMarksHtml(mode, out.structuredContent, out.text);
      return saveCache({
        text: formatted.html,
        keyboard: marksKeyboard(mode, formatted.term, formatted.latestTerm),
      });
    }

    if (action.startsWith('tg:announces:')) {
      const parts = action.split(':');
      const pageArg = Number(parts[2] ?? 1);
      const page = Number.isFinite(pageArg) && pageArg > 0 ? Math.trunc(pageArg) : 1;
      const expanded = parts[3] === '1';
      const out = await executeMcpToolForToken(loaded.rawToken, 'get_announces', {}, env);
      const items = Array.isArray(out.structuredContent?.items)
        ? (out.structuredContent.items as Array<{
            date: string;
            subject: string;
            author?: string;
            text: string;
          }>)
        : [];
      const formatted = formatAnnouncesPageHtml(items, page, expanded);
      return saveCache({
        text: formatted.html,
        keyboard: announcesKeyboard(formatted.page, formatted.totalPages, formatted.isTruncated, expanded),
      });
    }

    if (action.startsWith('tg:messages:')) {
      const parts = action.split(':');
      const etisPageArg = Number(parts[2] ?? 1);
      const etisPage = Number.isFinite(etisPageArg) && etisPageArg > 0 ? Math.trunc(etisPageArg) : 1;
      const subPageRaw: number | 'last' =
        parts[3] === 'last'
          ? 'last'
          : Number.isFinite(Number(parts[3])) && Number(parts[3]) > 0
            ? Math.trunc(Number(parts[3]))
            : 1;
      const expanded = parts[4] === '1';

      const out = await executeMcpToolForToken(loaded.rawToken, 'get_messages', { page: etisPage }, env);
      const items = Array.isArray(out.structuredContent?.items)
        ? (out.structuredContent.items as Array<{
            date: string;
            author: string;
            subject: string;
            text: string;
          }>)
        : [];
      const lastEtisPage =
        typeof out.structuredContent?.lastPage === 'number' ? out.structuredContent.lastPage : etisPage;
      const formatted = formatMessagesPageHtml(items, etisPage, lastEtisPage, subPageRaw, expanded);
      return saveCache({
        text: formatted.html,
        keyboard: messagesKeyboard(
          etisPage,
          lastEtisPage,
          formatted.subPage,
          formatted.totalSubPages,
          formatted.isTruncated,
          expanded,
        ),
      });
    }

    if (action.startsWith('tg:cons:etis:')) {
      const weekArg = Number(action.slice('tg:cons:etis:'.length));
      const args: Record<string, unknown> = { showConsultations: true };
      if (Number.isFinite(weekArg) && weekArg > 0) args.week = Math.trunc(weekArg);
      const out = await executeMcpToolForToken(loaded.rawToken, 'get_schedule', args, env);
      const tt =
        out.structuredContent?.timetable && typeof out.structuredContent.timetable === 'object'
          ? (out.structuredContent.timetable as {
              week?: number;
              dateRange?: string;
              weekInfo?: { first?: number; last?: number };
              days?: Array<{
                weekday: string;
                dateLabel: string;
                pairs: Array<EtisPairShape & { typeLabel?: string }>;
              }>;
            })
          : null;
      const week = tt?.week ?? (weekArg > 0 ? Math.trunc(weekArg) : 1);
      const minWeek = tt?.weekInfo?.first ?? 1;
      const maxWeek = tt?.weekInfo?.last ?? Math.max(week + 1, 25);

      const consItems: Array<{ day: string; time: string; subject: string; teacher: string; room: string }> = [];
      for (const d of tt?.days ?? []) {
        for (const p of d.pairs ?? []) {
          const isCons =
            Boolean(p.isConsultation) ||
            (p.shortType ?? '').toLowerCase().includes('конс') ||
            (p.typeLabel ?? '').toLowerCase().includes('консульт') ||
            (p.subject ?? '').toLowerCase().includes('консультац');
          if (!isCons) continue;
          consItems.push({
            day: `${d.weekday}, ${d.dateLabel}`,
            time: p.timeStart && p.timeEnd ? `${p.timeStart}–${p.timeEnd}` : p.timeStart || '',
            subject: p.subject || 'Консультация',
            teacher: p.teacher || '',
            room: p.isDistance ? 'Дистант' : p.audience || '',
          });
        }
      }

      const header = `🎧 <b>Консультации из ЕТИС</b> · ${week} нед.${tt?.dateRange ? ` (${escapeHtml(tt.dateRange)})` : ''}`;
      if (consItems.length === 0) {
        return saveCache({
          text: `${header}\n\nНа этой неделе системных консультаций в ЕТИС нет.`,
          keyboard: consultationsEtisKeyboard(week, minWeek, maxWeek),
        });
      }
      const lines = [header, ''];
      for (const cItem of consItems) {
        lines.push(`<b>${escapeHtml(cItem.day)}</b>${cItem.time ? ` · <code>${escapeHtml(cItem.time)}</code>` : ''}`);
        lines.push(escapeHtml(cItem.subject));
        const meta = [
          cItem.room ? `🏫 <code>${escapeHtml(cItem.room)}</code>` : '',
          cItem.teacher ? `👤 ${escapeHtml(cItem.teacher)}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        if (meta) lines.push(meta);
        lines.push('');
      }
      return saveCache({
        text: truncateLines(lines),
        keyboard: consultationsEtisKeyboard(week, minWeek, maxWeek),
      });
    }

    if (action.startsWith('tg:cons:file:') || action.startsWith('tg:cons:search:')) {
      const isSearch = action.startsWith('tg:cons:search:');
      const searchQuery = isSearch ? action.slice('tg:cons:search:'.length).trim().toLowerCase() : '';
      const pageArg = isSearch ? 1 : Number(action.slice('tg:cons:file:'.length));
      const page = Number.isFinite(pageArg) && pageArg > 0 ? Math.trunc(pageArg) : 1;

      const rawCons = await kvGet(env, `${TG_CONSULTATIONS_PREFIX}${chatId}`);
      let allItems: TgConsultationItem[] = [];
      if (rawCons) {
        try {
          allItems = JSON.parse(rawCons) as TgConsultationItem[];
        } catch {
          allItems = [];
        }
      }

      const filtered = searchQuery
        ? allItems.filter(
            (cItem) =>
              cItem.teacher.toLowerCase().includes(searchQuery) ||
              cItem.department.toLowerCase().includes(searchQuery) ||
              cItem.schedule.toLowerCase().includes(searchQuery) ||
              cItem.room.toLowerCase().includes(searchQuery),
          )
        : allItems;

      const totalPages = Math.max(1, Math.ceil(filtered.length / CONS_PER_PAGE));
      const safePage = Math.max(1, Math.min(page, totalPages));
      const slice = filtered.slice((safePage - 1) * CONS_PER_PAGE, safePage * CONS_PER_PAGE);

      if (allItems.length === 0) {
        return {
          text:
            '🎧 <b>Консультации из файла</b>\n\n' +
            'Загруженных файлов консультаций пока нет.\n\n' +
            'Загрузите DOCX-файл графика консультаций на сайте ЕТИС EVOLVED (Меню расписания «⋯» → Консультации) — он автоматически синхронизируется с ботом.',
          keyboard: consultationsFileKeyboard(1, 1),
        };
      }

      if (slice.length === 0) {
        return {
          text: `🎧 <b>Консультации из файла</b>\n\nПо запросу «${escapeHtml(searchQuery)}» ничего не найдено.`,
          keyboard: consultationsFileKeyboard(1, 1),
        };
      }

      const title = isSearch
        ? `🎧 <b>Поиск консультаций:</b> «${escapeHtml(searchQuery)}» (${filtered.length})`
        : `🎧 <b>Консультации из файла</b> (${safePage}/${totalPages})`;
      const lines = [title, ''];
      for (const cItem of slice) {
        lines.push(`👤 <b>${escapeHtml(cItem.teacher)}</b>`);
        if (cItem.department) lines.push(`<i>${escapeHtml(cItem.department)}</i>`);
        const details = [
          cItem.schedule ? `🕒 ${escapeHtml(cItem.schedule)}` : '',
          cItem.room ? `🏫 <code>${escapeHtml(cItem.room)}</code>` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        if (details) lines.push(details);
        if (cItem.note) lines.push(`📝 <i>${escapeHtml(cItem.note)}</i>`);
        lines.push('');
      }
      if (!isSearch) {
        lines.push('<i>Поиск: /consultations Фамилия</i>');
      }
      return {
        text: truncateLines(lines),
        keyboard: consultationsFileKeyboard(safePage, totalPages),
      };
    }

    return {
      text: 'Неизвестная команда. Откройте /start для меню.',
      keyboard: mainMenuKeyboard(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Ошибка запроса к ЕТИС';
    if (msg.includes('отозван') || msg.includes('не найден')) {
      await kvDelete(env, `${TG_CHAT_PREFIX}${chatId}`).catch(() => {});
    }
    return {
      text: `⚠️ ${escapeHtml(msg)}`,
      keyboard: backToMenuKeyboard(),
    };
  }
}

/* ==================== АВТОМАТИЧЕСКАЯ СВОДКА И НАПОМИНАНИЯ (CRON) ==================== */

function getPermClock(ts: number): { hour: number; minute: number; isWeekend: boolean } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: PERM_TIMEZONE,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ts));
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '8');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const weekday = (parts.find((p) => p.type === 'weekday')?.value ?? '').toLowerCase();
  return {
    hour: Number.isFinite(hour) ? hour : 8,
    minute: Number.isFinite(minute) ? minute : 0,
    isWeekend: weekday.startsWith('sat') || weekday.startsWith('sun'),
  };
}

export async function runTelegramScheduledReminders(
  env: WorkerBindings | undefined,
  nowMs = Date.now(),
): Promise<{ checked: number; sent: number }> {
  const botToken = env?.TELEGRAM_BOT_TOKEN;
  if (!botToken) return { checked: 0, sent: 0 };

  // Один kvGet вместо KV.list на каждом 5-минутном тике (экономия лимита 1000 KV.list/день)
  const chatIds = await readReminderChatIds(env);
  let checked = 0;
  let sent = 0;

  for (const chatId of chatIds) {
    const key = `${TG_REMINDERS_PREFIX}${chatId}`;
    const raw = await kvGet(env, key);
    if (!raw) {
      await setReminderChatMembership(env, chatId, false).catch(() => {});
      continue;
    }
    let list: TgReminderItem[];
    try {
      list = JSON.parse(raw) as TgReminderItem[];
    } catch {
      continue;
    }
    if (!Array.isArray(list) || list.length === 0) {
      await setReminderChatMembership(env, chatId, false).catch(() => {});
      continue;
    }

    checked += 1;
    const due: TgReminderItem[] = [];
    const remaining: TgReminderItem[] = [];
    for (const item of list) {
      if (item.fireAt <= nowMs + 60_000) {
        due.push(item);
      } else {
        remaining.push(item);
      }
    }
    if (due.length === 0) continue;

    for (const item of due) {
      const heading = item.isPairReminder !== false ? '⏰ <b>Напоминание о паре</b>' : '📌 <b>Напоминание о дедлайне</b>';
      const text =
        `${heading}\n\n` +
        `📚 <b>${escapeHtml(item.subject)}</b>\n` +
        (item.dueLabel ? `🕒 <code>${escapeHtml(item.dueLabel)}</code>\n` : '') +
        (item.text ? `\n${escapeHtml(item.text)}` : '');
      const res = await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: quickScheduleMenuKeyboard() },
      });
      if (res.ok) sent += 1;
    }

    if (remaining.length === 0) {
      await kvDelete(env, key).catch(() => {});
      await setReminderChatMembership(env, chatId, false).catch(() => {});
    } else {
      await kvPut(env, key, JSON.stringify(remaining), { expirationTtl: 60 * 60 * 24 * 60 }).catch(() => {});
    }
  }

  return { checked, sent };
}

export async function runTelegramCronTick(
  env: WorkerBindings | undefined,
  scheduledTime = Date.now(),
): Promise<void> {
  await runTelegramScheduledReminders(env, scheduledTime);
  const { hour, minute } = getPermClock(scheduledTime);
  if ((hour === 8 || hour === 20) && minute < 5) {
    await runTelegramScheduledDigest(env, scheduledTime);
  }
  await runTelegramInstantAlerts(env, scheduledTime);
}

export async function runTelegramInstantAlerts(
  env: WorkerBindings | undefined,
  scheduledTime = Date.now(),
): Promise<{ checked: number; sent: number }> {
  const botToken = env?.TELEGRAM_BOT_TOKEN;
  if (!botToken) return { checked: 0, sent: 0 };

  // Не дёргаем ЕТИС и не тратим лимиты глубокой ночью (00:00–06:59 по Перми)
  const { hour: permHour } = getPermClock(scheduledTime);
  if (permHour < 7) return { checked: 0, sent: 0 };

  // Один kvGet вместо KV.list на каждом 5-минутном тике
  const allChatIds = await readInstantChatIds(env);
  if (allChatIds.length === 0) return { checked: 0, sent: 0 };

  // Если пользователей > 6, проверяем батчами по кругу, чтобы всегда укладываться в 50 subrequests
  let batch: number[];
  if (allChatIds.length <= TG_INSTANT_BATCH_SIZE) {
    batch = allChatIds;
  } else {
    const slot = Math.floor(scheduledTime / (5 * 60_000));
    const start = (slot * TG_INSTANT_BATCH_SIZE) % allChatIds.length;
    batch = [];
    for (let i = 0; i < TG_INSTANT_BATCH_SIZE; i += 1) {
      batch.push(allChatIds[(start + i) % allChatIds.length]);
    }
  }

  let checked = 0;
  let sent = 0;

  for (const chatId of batch) {
    const loaded = await loadChatBinding(env, chatId);
    if (!loaded || !loaded.binding.instantAlerts) {
      await setInstantChatMembership(env, chatId, false).catch(() => {});
      continue;
    }

    checked += 1;
    try {
      const updOut = await executeMcpToolForToken(loaded.rawToken, 'check_updates', {}, env, {
        skipTouchLastUsed: true,
      });
      const diff = updOut.structuredContent?.diff as DigestDiffLike | undefined;
      const formatted = formatTelegramDiffHtml(diff, { mode: 'instant' });
      if (!formatted) continue;

      const fullText = truncateLines(formatted.split('\n'));
      const res = await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        text: fullText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: buildDigestResultKeyboard(diff) },
      });
      if (res.ok) sent += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('отозван') || msg.includes('не найден')) {
        await kvDelete(env, `${TG_CHAT_PREFIX}${chatId}`).catch(() => {});
        await setInstantChatMembership(env, chatId, false).catch(() => {});
      }
    }
  }

  return { checked, sent };
}

export async function runTelegramScheduledDigest(
  env: WorkerBindings | undefined,
  scheduledTime = Date.now(),
): Promise<{ checked: number; sent: number }> {
  const botToken = env?.TELEGRAM_BOT_TOKEN;
  if (!botToken) return { checked: 0, sent: 0 };

  const { hour: permHour, isWeekend } = getPermClock(scheduledTime);
  const slot: 'morning' | 'evening' = permHour < 14 ? 'morning' : 'evening';
  const dayOffset = slot === 'morning' ? 0 : 1;

  const keys = await kvListKeys(env, TG_CHAT_PREFIX);
  let checked = 0;
  let sent = 0;

  for (const key of keys) {
    const chatId = Number(key.slice(TG_CHAT_PREFIX.length));
    if (!Number.isFinite(chatId)) continue;

    const loaded = await loadChatBinding(env, chatId);
    if (!loaded) continue;
    const mode = loaded.binding.digestMode ?? 'off';
    if (mode !== 'both' && mode !== slot) continue;
    if (loaded.binding.digestSkipWeekends && isWeekend) continue;

    checked += 1;
    try {
      const [dayOut, updOut] = await Promise.all([
        executeMcpToolForToken(loaded.rawToken, 'get_today_schedule', { dateOffsetDays: dayOffset }, env, {
          skipTouchLastUsed: true,
        }),
        executeMcpToolForToken(loaded.rawToken, 'check_updates', {}, env, {
          skipTouchLastUsed: true,
        }),
      ]);

      const title =
        slot === 'morning' ? '🌅 <b>Утренняя сводка ЕТИС</b>' : '🌆 <b>Вечерняя сводка ЕТИС</b>';
      const dayHtml = dayOut.structuredContent
        ? formatDayHtml(dayOut.structuredContent, dayOut.text)
        : escapeHtml(dayOut.text);

      const diff = updOut.structuredContent?.diff as DigestDiffLike | undefined;
      const digestDiffHtml = formatTelegramDiffHtml(diff, { mode: 'digest' });
      const updatesBlock = digestDiffHtml
        ? `\n\n🔔 <b>Что изменилось</b>\n\n${digestDiffHtml}`
        : '\n\n🔔 <i>Новых изменений в оценках, расписании и объявлениях нет.</i>';

      const fullText = truncateLines(`${title}\n\n${dayHtml}${updatesBlock}`.split('\n'));
      const res = await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        text: fullText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: buildDigestResultKeyboard(diff) },
      });
      if (res.ok) sent += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('отозван') || msg.includes('не найден')) {
        await kvDelete(env, key).catch(() => {});
      }
    }
  }

  return { checked, sent };
}

/* ==================== РЕГИСТРАЦИЯ WEBHOOK ==================== */

export function registerTelegramRoutes(app: Hono<{ Bindings: WorkerBindings }>) {
  app.post('/api/tg/webhook', async (c) => {
    const botToken = c.env?.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      return c.json({ ok: false, error: 'Telegram bot is not configured' }, 503);
    }

    const expectedSecret = c.env?.TELEGRAM_WEBHOOK_SECRET;
    if (!expectedSecret) {
      return c.json({ ok: false, error: 'Telegram webhook secret is not configured' }, 503);
    }
    const providedSecret = c.req.header('x-telegram-bot-api-secret-token') ?? '';
    if (!timingSafeEqualStr(providedSecret, expectedSecret)) {
      return c.json({ ok: false, error: 'Unauthorized' }, 401);
    }

    const update = await c.req.json<TgUpdate>().catch(() => null);
    if (!update) {
      return c.json({ ok: false, error: 'Invalid JSON' }, 400);
    }

    if (update.callback_query) {
      const cq = update.callback_query;
      const chatId = cq.message?.chat.id;
      const messageId = cq.message?.message_id;
      const action = cq.data ?? 'tg:menu';

      if (chatId && !checkTgRateLimit(`tg:cb:${chatId}`, 8, 20_000)) {
        await tgApiCall(botToken, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: shouldSendSpamWarning(chatId) ? '⏳ Слишком часто, подождите пару секунд' : undefined,
        });
        return c.json({ ok: true });
      }

      if (chatId && messageId) {
        const result = await runActionForChat(c.env, chatId, action);
        const editRes = await tgApiCall(botToken, 'editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: result.text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          reply_markup: result.keyboard.length ? { inline_keyboard: result.keyboard } : undefined,
        });
        if (!editRes.ok && !editRes.description?.includes('message is not modified')) {
          await tgApiCall(botToken, 'sendMessage', {
            chat_id: chatId,
            text: result.text,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            reply_markup: result.keyboard.length ? { inline_keyboard: result.keyboard } : undefined,
          });
        }
      }

      await tgApiCall(botToken, 'answerCallbackQuery', { callback_query_id: cq.id });
      return c.json({ ok: true });
    }

    const msg = update.message;
    if (!msg || !msg.text) {
      return c.json({ ok: true });
    }

    const chatId = msg.chat.id;
    const text = msg.text.trim();

    if (!checkTgRateLimit(`tg:msg:${chatId}`, 8, 20_000)) {
      if (shouldSendSpamWarning(chatId)) {
        await tgApiCall(botToken, 'sendMessage', {
          chat_id: chatId,
          text: '⏳ Слишком много запросов. Подождите несколько секунд.',
        });
      }
      return c.json({ ok: true });
    }

    // Поддержка `/connect etis_mcp_...` или просто отправки токена `etis_mcp_...`
    const connectMatch = text.match(/^(?:\/connect(?:@\S+)?\s+)?(etis_mcp_[A-Za-z0-9_-]+)$/i);
    if (connectMatch) {
      const rawToken = connectMatch[1];
      await tgApiCall(botToken, 'deleteMessage', {
        chat_id: chatId,
        message_id: msg.message_id,
      });

      if (!checkTgRateLimit(`tg:connect:${chatId}`, 5, 60_000)) {
        if (shouldSendSpamWarning(chatId)) {
          await tgApiCall(botToken, 'sendMessage', {
            chat_id: chatId,
            text: '⏳ Слишком много попыток привязки. Попробуйте через минуту.',
          });
        }
        return c.json({ ok: true });
      }

      const verified = await verifyMcpToken(rawToken, c.env);
      if (!verified.ok) {
        await tgApiCall(botToken, 'sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text:
            verified.reason === 'not_found'
              ? '❌ Этот токен не найден или был отозван. Создайте новый в <b>ЕТИС EVOLVED → Профиль → Внешние сервисы</b>.'
              : '❌ Неверный формат токена.',
        });
        return c.json({ ok: true });
      }

      const existing = await loadChatBinding(c.env, chatId);
      if (!existing || existing.binding.tokenHash !== verified.tokenHash) {
        if (existing?.binding.tokenHash) {
          await kvDelete(c.env, `${TG_TOKEN_INDEX_PREFIX}${existing.binding.tokenHash}`).catch(() => {});
        }
        const encryptedToken = await encryptTgToken(getBindSecret(c.env), rawToken);
        const binding: TgChatBinding = {
          encryptedToken,
          tokenHash: verified.tokenHash,
          studentName: verified.record.studentName,
          linkedAt: Date.now(),
          digestMode: existing?.binding.digestMode ?? 'off',
          digestSkipWeekends: existing?.binding.digestSkipWeekends ?? false,
          instantAlerts: existing?.binding.instantAlerts ?? false,
        };
        await kvPut(c.env, `${TG_CHAT_PREFIX}${chatId}`, JSON.stringify(binding), { permanent: true });
        if (binding.instantAlerts) {
          await setInstantChatMembership(c.env, chatId, true).catch(() => {});
        }
      }
      await kvPut(c.env, `${TG_TOKEN_INDEX_PREFIX}${verified.tokenHash}`, String(chatId), {
        permanent: true,
      });

      const autoLabel = verified.record.encryptedCreds
        ? '✅ Автопродление сессии 24/7 активно'
        : 'ℹ️ Автопродление 24/7 не включено (сессия обновляется вручную с сайта)';

      await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: `🎉 Аккаунт подключён!\n\n👤 <b>${escapeHtml(verified.record.studentName)}</b>\n${autoLabel}\n\nСообщение с токеном удалено из чата для безопасности.`,
        reply_markup: { inline_keyboard: mainMenuKeyboard() },
      });
      return c.json({ ok: true });
    }

    if (text.startsWith('/connect')) {
      await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: 'Укажите ваш токен доступа после команды:\n<code>/connect etis_mcp_...</code>\n\nСоздать токен можно в <b>ЕТИС EVOLVED → Профиль → Внешние сервисы</b>.',
      });
      return c.json({ ok: true });
    }

    if (text.startsWith('/admin')) {
      const arg = text.replace(/^\/admin(?:@\S+)?\s*/i, '').trim();
      if (arg && arg.toLowerCase() !== 'off') {
        await tgApiCall(botToken, 'deleteMessage', {
          chat_id: chatId,
          message_id: msg.message_id,
        });
      }

      if (!checkTgRateLimit(`tg:admin:${chatId}`, 5, 10 * 60_000)) {
        return c.json({ ok: true });
      }

      if (arg.toLowerCase() === 'off') {
        const curAdmin = await kvGet(c.env, ADMIN_TG_CHAT_KEY);
        if (curAdmin && Number(curAdmin) === chatId) {
          await kvDelete(c.env, ADMIN_TG_CHAT_KEY);
          await tgApiCall(botToken, 'sendMessage', {
            chat_id: chatId,
            text: '🔕 Уведомления о крашах отключены.',
          });
        }
        return c.json({ ok: true });
      }

      const expectedHash = c.env?.ADMIN_KEY_HASH?.trim();
      const normKey = arg.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      if (!expectedHash || !normKey) {
        await tgApiCall(botToken, 'sendMessage', {
          chat_id: chatId,
          text: '❌ Неверный админ-ключ.',
        });
        return c.json({ ok: true });
      }

      const incomingHash = await sha256Hex(normKey);
      if (!timingSafeEqualHex(incomingHash, expectedHash)) {
        await tgApiCall(botToken, 'sendMessage', {
          chat_id: chatId,
          text: '❌ Неверный админ-ключ.',
        });
        return c.json({ ok: true });
      }

      await kvPut(c.env, ADMIN_TG_CHAT_KEY, String(chatId), { permanent: true });
      await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: '✅ <b>Уведомления о крашах и новых вкладках ЕТИС включены</b> для этого чата.\n\nСообщение с ключом удалено. Отключить: <code>/admin off</code>.',
      });
      return c.json({ ok: true });
    }

    if (text.startsWith('/logout')) {
      const existing = await loadChatBinding(c.env, chatId);
      if (existing?.binding.tokenHash) {
        await kvDelete(c.env, `${TG_TOKEN_INDEX_PREFIX}${existing.binding.tokenHash}`).catch(() => {});
      }
      await kvDelete(c.env, `${TG_CHAT_PREFIX}${chatId}`);
      await kvDelete(c.env, `${TG_REMINDERS_PREFIX}${chatId}`).catch(() => {});
      await kvDelete(c.env, `${TG_CONSULTATIONS_PREFIX}${chatId}`).catch(() => {});
      await setInstantChatMembership(c.env, chatId, false).catch(() => {});
      await setReminderChatMembership(c.env, chatId, false).catch(() => {});
      await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: '👋 Аккаунт ЕТИС отвязан от этого чата. Чтобы подключиться снова, отправьте <code>/connect ваш_токен</code>.',
      });
      return c.json({ ok: true });
    }

    if (text.startsWith('/status')) {
      const loaded = await loadChatBinding(c.env, chatId);
      if (!loaded) {
        await tgApiCall(botToken, 'sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: '🔓 Аккаунт не подключён. Отправьте <code>/connect ваш_токен</code>.',
        });
        return c.json({ ok: true });
      }
      const verified = await verifyMcpToken(loaded.rawToken, c.env);
      if (!verified.ok) {
        await kvDelete(c.env, `${TG_CHAT_PREFIX}${chatId}`);
        await tgApiCall(botToken, 'sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: '⚠️ Привязанный токен был отозван. Создайте новый токен и отправьте <code>/connect новый_токен</code>.',
        });
        return c.json({ ok: true });
      }
      const mode = loaded.binding.digestMode ?? 'off';
      const skipWeekends = Boolean(loaded.binding.digestSkipWeekends);
      const instantAlerts = Boolean(loaded.binding.instantAlerts);
      await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          `🎓 <b>Подключённый аккаунт</b>\n` +
          `Студент: <b>${escapeHtml(verified.record.studentName)}</b>\n` +
          `Токен: <code>${escapeHtml(verified.record.maskedToken)}</code>\n` +
          `Автопродление 24/7: ${verified.record.encryptedCreds ? '✅ включено' : '❌ выключено'}\n` +
          `Мгновенные уведомления: ${instantAlerts ? '⚡ включены' : '❌ выключены'}\n` +
          `Сводка: <b>${digestLabel(mode)}${mode !== 'off' && skipWeekends ? ' (кроме выходных)' : ''}</b>`,
        reply_markup: { inline_keyboard: mainMenuKeyboard() },
      });
      return c.json({ ok: true });
    }

    if (text.startsWith('/help')) {
      await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          '<b>Команды бота ЕТИС EVOLVED</b>\n\n' +
          '/start — главное меню\n' +
          '/connect <code>&lt;токен&gt;</code> — привязать токен (из раздела «Настройки → Внешние сервисы»)\n' +
          '/schedule [N] — расписание на неделю\n' +
          '/marks — оценки (семестр, сессии, рейтинг)\n' +
          '/messages — объявления и сообщения\n' +
          '/consultations [фамилия] — консультации (ЕТИС и из файла)\n' +
          '/notifications — уведомления (мгновенно, сводка, напоминания)\n' +
          '/digest — настроить сводку\n' +
          '/reminders — запланированные напоминания\n' +
          '/status — статус подключения\n' +
          '/logout — отвязать аккаунт',
        reply_markup: { inline_keyboard: mainMenuKeyboard() },
      });
      return c.json({ ok: true });
    }

    let action = 'tg:menu';
    if (text.startsWith('/schedule') || text.startsWith('/week')) {
      const m = text.match(/^\/(?:schedule|week)(?:@\S+)?\s+(\d+)/);
      action = `tg:week:${m ? Number(m[1]) : 0}`;
    } else if (text.startsWith('/marks')) action = 'tg:marks:current:0';
    else if (text.startsWith('/announces') || text.startsWith('/messages')) action = 'tg:announces:1:0';
    else if (text.startsWith('/consultations')) {
      const q = text.replace(/^\/consultations(?:@\S+)?\s*/i, '').trim();
      action = q ? `tg:cons:search:${q.slice(0, 64)}` : 'tg:cons:etis:0';
    } else if (text.startsWith('/notifications') || text.startsWith('/notif')) action = 'tg:notif';
    else if (text.startsWith('/digest')) action = 'tg:digest';
    else if (text.startsWith('/reminders')) action = 'tg:reminders';

    const result = await runActionForChat(c.env, chatId, action);
    await tgApiCall(botToken, 'sendMessage', {
      chat_id: chatId,
      text: result.text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: result.keyboard.length ? { inline_keyboard: result.keyboard } : undefined,
    });

    return c.json({ ok: true });
  });

  /* ==================== API СТАТУСА БОТА И НАПОМИНАНИЙ ДЛЯ САЙТА ==================== */

  const resolveBoundChatIdFromCookies = async (
    c: Context<{ Bindings: WorkerBindings }>,
  ): Promise<number | null> => {
    const rawRef = getCookie(c, MCP_REF_COOKIE);
    if (!rawRef) return null;
    let ref = rawRef;
    try {
      ref = decodeURIComponent(rawRef);
    } catch {
      // keep raw
    }
    if (!/^[a-f0-9]{64}$/i.test(ref)) return null;
    const chatStr = await kvGet(c.env, `${TG_TOKEN_INDEX_PREFIX}${ref}`);
    if (chatStr) {
      const chatId = Number(chatStr);
      return Number.isFinite(chatId) ? chatId : null;
    }
    return null;
  };

  app.get('/api/tg/status', async (c) => {
    const session = getCookie(c, SESSION_COOKIE);
    if (!session) {
      return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    }
    const chatId = await resolveBoundChatIdFromCookies(c);
    if (!chatId) {
      return c.json({
        ok: true,
        data: { connected: false, botUsername: 'etisevolved_app', remindersCount: 0 },
      });
    }
    let remindersCount = 0;
    const rawRem = await kvGet(c.env, `${TG_REMINDERS_PREFIX}${chatId}`);
    if (rawRem) {
      try {
        const parsed = JSON.parse(rawRem) as TgReminderItem[];
        if (Array.isArray(parsed)) {
          remindersCount = parsed.filter((r) => r.fireAt > Date.now() - 60_000).length;
        }
      } catch {
        // ignore
      }
    }
    return c.json({
      ok: true,
      data: { connected: true, botUsername: 'etisevolved_app', remindersCount },
    });
  });

  app.put('/api/tg/reminders', async (c) => {
    const session = getCookie(c, SESSION_COOKIE);
    if (!session) {
      return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    }
    const chatId = await resolveBoundChatIdFromCookies(c);
    if (!chatId) {
      return c.json({ ok: true, data: { connected: false, synced: 0 } });
    }

    const body = await c.req
      .json<{ reminders?: unknown }>()
      .catch(() => ({} as { reminders?: unknown }));
    const rawList = Array.isArray(body.reminders) ? body.reminders : [];
    const nowMs = Date.now();
    const cleaned: TgReminderItem[] = [];
    const seen = new Set<string>();

    for (const entry of rawList) {
      if (!entry || typeof entry !== 'object') continue;
      const r = entry as Record<string, unknown>;
      const id = typeof r.id === 'string' ? r.id.trim().slice(0, 64) : '';
      const fireAt = typeof r.fireAt === 'number' && Number.isFinite(r.fireAt) ? Math.trunc(r.fireAt) : 0;
      const subject = typeof r.subject === 'string' ? r.subject.trim().slice(0, 140) : '';
      const text = typeof r.text === 'string' ? r.text.trim().slice(0, 400) : '';
      const dueLabel = typeof r.dueLabel === 'string' ? r.dueLabel.trim().slice(0, 64) : '';
      const isPairReminder = r.isPairReminder !== false;
      if (!id || seen.has(id) || !subject || fireAt <= nowMs - 60_000) continue;
      seen.add(id);
      cleaned.push({ id, fireAt, dueLabel, subject, text, isPairReminder });
      if (cleaned.length >= 50) break;
    }

    cleaned.sort((a, b) => a.fireAt - b.fireAt);
    const remKey = `${TG_REMINDERS_PREFIX}${chatId}`;
    const serialized = JSON.stringify(cleaned);
    const prevRaw = await kvGet(c.env, remKey);

    if (cleaned.length === 0) {
      if (prevRaw) await kvDelete(c.env, remKey);
      await setReminderChatMembership(c.env, chatId, false).catch(() => {});
    } else {
      if (prevRaw !== serialized) {
        await kvPut(c.env, remKey, serialized, { expirationTtl: 60 * 60 * 24 * 60 });
      }
      await setReminderChatMembership(c.env, chatId, true).catch(() => {});
    }

    return c.json({ ok: true, data: { connected: true, synced: cleaned.length } });
  });

  app.put('/api/tg/consultations', async (c) => {
    const session = getCookie(c, SESSION_COOKIE);
    if (!session) {
      return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    }
    const chatId = await resolveBoundChatIdFromCookies(c);
    if (!chatId) {
      return c.json({ ok: true, data: { connected: false, synced: 0 } });
    }

    const body = await c.req
      .json<{ consultations?: unknown }>()
      .catch(() => ({} as { consultations?: unknown }));
    const rawList = Array.isArray(body.consultations) ? body.consultations : [];
    const cleaned: TgConsultationItem[] = [];

    for (const entry of rawList) {
      if (!entry || typeof entry !== 'object') continue;
      const r = entry as Record<string, unknown>;
      const teacher = typeof r.teacher === 'string' ? r.teacher.trim().slice(0, 120) : '';
      const department = typeof r.department === 'string' ? r.department.trim().slice(0, 140) : '';
      const schedule = typeof r.schedule === 'string' ? r.schedule.trim().slice(0, 180) : '';
      const room = typeof r.room === 'string' ? r.room.trim().slice(0, 80) : '';
      const tabName = typeof r.tabName === 'string' ? r.tabName.trim().slice(0, 80) : undefined;
      const note = typeof r.note === 'string' ? r.note.trim().slice(0, 200) : undefined;
      if (!teacher && !schedule) continue;
      cleaned.push({ teacher, department, schedule, room, ...(tabName ? { tabName } : {}), ...(note ? { note } : {}) });
      if (cleaned.length >= 200) break;
    }

    const consKey = `${TG_CONSULTATIONS_PREFIX}${chatId}`;
    const serialized = JSON.stringify(cleaned);
    const prevRaw = await kvGet(c.env, consKey);

    if (cleaned.length === 0) {
      if (prevRaw) await kvDelete(c.env, consKey);
    } else if (prevRaw !== serialized) {
      await kvPut(c.env, consKey, serialized, { permanent: true });
    }

    return c.json({ ok: true, data: { connected: true, synced: cleaned.length } });
  });
}
