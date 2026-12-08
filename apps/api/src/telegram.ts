import type { Hono } from 'hono';
import { kvDelete, kvGet, kvPut, type WorkerBindings } from './kv.ts';
import { executeMcpToolForToken, verifyMcpToken } from './mcp.ts';

const TG_CHAT_PREFIX = 'tg:chat:';
const TG_CACHE_TTL_MS = 20_000;

/* ==================== АНТИ-СПАМ И КЭШ ОТВЕТОВ ==================== */

const tgRateBuckets = new Map<string, { count: number; resetAt: number }>();
const tgWarnCooldown = new Map<number, number>();
const tgResponseCache = new Map<string, { text: string; keyboard: InlineButton[][]; expiresAt: number }>();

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
}

interface TgChatBinding {
  encryptedToken: string;
  tokenHash: string;
  studentName: string;
  linkedAt: number;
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
  return env?.TELEGRAM_WEBHOOK_SECRET || env?.TELEGRAM_BOT_TOKEN || '';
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

/* ==================== МЕНЮ И ФОРМАТИРОВАНИЕ ==================== */

function mainMenuKeyboard(): InlineButton[][] {
  return [
    [
      { text: '📅 Сегодня', callback_data: 'tg:today' },
      { text: '📆 Завтра', callback_data: 'tg:tomorrow' },
      { text: '🗓 Неделя', callback_data: 'tg:week:0' },
    ],
    [
      { text: '📊 Оценки', callback_data: 'tg:marks:current' },
      { text: '🔔 Изменения', callback_data: 'tg:updates' },
    ],
    [
      { text: '📢 Объявления', callback_data: 'tg:announces' },
      { text: '✉️ Сообщения', callback_data: 'tg:messages' },
      { text: '🚫 Пропуски', callback_data: 'tg:absences' },
    ],
  ];
}

function dayScheduleKeyboard(isTomorrow: boolean): InlineButton[][] {
  return [
    [
      { text: isTomorrow ? '📅 Сегодня' : '🔄 Обновить', callback_data: isTomorrow ? 'tg:today' : 'tg:refresh:today' },
      { text: isTomorrow ? '🔄 Обновить' : '📆 Завтра', callback_data: isTomorrow ? 'tg:refresh:tomorrow' : 'tg:tomorrow' },
      { text: '🗓 Неделя', callback_data: 'tg:week:0' },
    ],
    [{ text: '🏠 Меню', callback_data: 'tg:menu' }],
  ];
}

function weekScheduleKeyboard(weekNum: number): InlineButton[][] {
  return [
    [
      { text: '◀ Пред.', callback_data: `tg:week:${Math.max(1, weekNum - 1)}` },
      { text: '📅 Сегодня', callback_data: 'tg:today' },
      { text: 'След. ▶', callback_data: `tg:week:${weekNum + 1}` },
    ],
    [{ text: '🏠 Меню', callback_data: 'tg:menu' }],
  ];
}

function marksKeyboard(activeMode: 'current' | 'history' | 'rating'): InlineButton[][] {
  return [
    [
      { text: activeMode === 'current' ? '• Текущие' : 'Текущие', callback_data: 'tg:marks:current' },
      { text: activeMode === 'history' ? '• История' : 'История', callback_data: 'tg:marks:history' },
      { text: activeMode === 'rating' ? '• Рейтинг' : 'Рейтинг', callback_data: 'tg:marks:rating' },
    ],
    [{ text: '🏠 Меню', callback_data: 'tg:menu' }],
  ];
}

function backToMenuKeyboard(): InlineButton[][] {
  return [[{ text: '🏠 Меню', callback_data: 'tg:menu' }]];
}

interface FormattedPair {
  num: number | null;
  time: string;
  discipline: string;
  type?: string;
  teacher?: string;
  room?: string;
  isDistance?: boolean;
  isConsultation?: boolean;
}

function formatDayHtml(data: {
  weekday?: string;
  dateLabel?: string;
  isoDate?: string;
  week?: number;
  isHoliday?: boolean;
  pairs?: FormattedPair[];
}): string {
  const titleDate = escapeHtml(data.dateLabel || data.isoDate || '');
  const header = `📅 <b>${escapeHtml(data.weekday || 'День')}</b>${titleDate ? `, ${titleDate}` : ''}${data.week ? ` · ${data.week} нед.` : ''}`;
  const pairs = data.pairs ?? [];
  if (pairs.length === 0) {
    return `${header}\n\n${data.isHoliday ? '🏖 Каникулы — занятий нет.' : '🌿 Выходной день — занятий нет.'}`;
  }

  const lines = [header, ''];
  for (const p of pairs) {
    const badge = p.isConsultation ? '💬 Консультация' : p.num ? `${p.num} пара` : 'Занятие';
    const time = p.time ? ` · <code>${escapeHtml(p.time)}</code>` : '';
    const type = p.type ? ` <i>(${escapeHtml(p.type)})</i>` : '';
    const room = p.isDistance
      ? '💻 Дистант'
      : p.room
        ? `🏫 <code>${escapeHtml(p.room)}</code>`
        : '';
    const teacher = p.teacher ? `👤 ${escapeHtml(p.teacher)}` : '';
    const details = [room, teacher].filter(Boolean).join(' · ');

    lines.push(`<b>${badge}</b>${time}`);
    lines.push(`${escapeHtml(p.discipline)}${type}`);
    if (details) lines.push(details);
    lines.push('');
  }
  return truncateLines(lines);
}

function formatWeekHtml(structured: Record<string, unknown>, fallbackText: string): string {
  const week = typeof structured.week === 'number' ? structured.week : undefined;
  const dateRange = typeof structured.dateRange === 'string' ? structured.dateRange : '';
  const isHoliday = Boolean(structured.isHoliday);
  const days = Array.isArray(structured.days)
    ? (structured.days as Array<{
        weekday: string;
        dateLabel: string;
        pairs: FormattedPair[];
      }>)
    : [];

  if (days.length === 0) {
    return `<pre>${escapeHtml(fallbackText)}</pre>`;
  }

  const lines: string[] = [
    `🗓 <b>Неделя ${week ?? ''}</b>${dateRange ? ` (${escapeHtml(dateRange)})` : ''}${isHoliday ? ' · Каникулы' : ''}`,
    '',
  ];

  for (const day of days) {
    lines.push(`<b>${escapeHtml(day.weekday)}</b> (${escapeHtml(day.dateLabel)})`);
    if (!day.pairs || day.pairs.length === 0) {
      lines.push('  — занятий нет');
    } else {
      for (const p of day.pairs) {
        const num = p.isConsultation ? 'Конс.' : p.num ? `${p.num}` : '•';
        const time = p.time ? ` ${escapeHtml(p.time)}` : '';
        const room = p.isDistance ? 'Дистант' : p.room ? escapeHtml(p.room) : '';
        lines.push(
          `  <code>${num}${time}</code> <b>${escapeHtml(p.discipline)}</b>${p.type ? ` (${escapeHtml(p.type)})` : ''}${room ? ` · <code>${room}</code>` : ''}`,
        );
      }
    }
    lines.push('');
  }

  return truncateLines(lines);
}

function formatMarksHtml(
  mode: 'current' | 'history' | 'rating',
  structured: Record<string, unknown> | undefined,
  fallbackText: string,
): string {
  if (!structured) {
    return truncateLines(fallbackText.split('\n').map(escapeHtml));
  }

  if (mode === 'current') {
    const term = typeof structured.term === 'number' ? structured.term : undefined;
    const subjects = Array.isArray(structured.subjects)
      ? (structured.subjects as Array<{
          discipline: string;
          totalPoints: number;
          statusText: string;
          hasPendingCheckpoints?: boolean;
          checkpoints?: Array<{ label: string; points: number; maxPoints: number; graded: boolean }>;
        }>)
      : [];

    if (subjects.length === 0) {
      return `📊 <b>Текущие оценки${term ? ` (${term} сем.)` : ''}</b>\n\nДанных по контрольным точкам пока нет.`;
    }

    const lines: string[] = [`📊 <b>Текущие оценки${term ? ` · ${term} семестр` : ''}</b>`, ''];
    for (const s of subjects) {
      const pts = `<code>${s.totalPoints}/100</code>`;
      const status = s.statusText ? ` · <i>${escapeHtml(s.statusText)}</i>` : '';
      lines.push(`<b>${escapeHtml(s.discipline)}</b> — ${pts}${status}`);
      if (Array.isArray(s.checkpoints) && s.checkpoints.length > 0) {
        const cpText = s.checkpoints
          .map((cp) =>
            cp.graded
              ? `${escapeHtml(cp.label)}: ${cp.points}/${cp.maxPoints}`
              : `${escapeHtml(cp.label)}: —/${cp.maxPoints}`,
          )
          .join(' | ');
        lines.push(`  <i>${cpText}</i>`);
      }
    }
    return truncateLines(lines);
  }

  return truncateLines(fallbackText.split('\n').map(escapeHtml));
}

function formatListHtml(title: string, fallbackText: string): string {
  const lines = fallbackText.split('\n');
  const out = [`<b>${escapeHtml(title)}</b>`, ''];
  for (const line of lines) {
    out.push(escapeHtml(line));
  }
  return truncateLines(out);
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
    if (action === 'tg:today' || action === 'tg:tomorrow') {
      const isTomorrow = action === 'tg:tomorrow';
      const out = await executeMcpToolForToken(
        loaded.rawToken,
        'get_today_schedule',
        { dateOffsetDays: isTomorrow ? 1 : 0 },
        env,
      );
      const html = out.structuredContent
        ? formatDayHtml(out.structuredContent as Parameters<typeof formatDayHtml>[0])
        : escapeHtml(out.text);
      return saveCache({ text: html, keyboard: dayScheduleKeyboard(isTomorrow) });
    }

    if (action.startsWith('tg:week:')) {
      const weekArg = Number(action.slice('tg:week:'.length));
      const args = Number.isFinite(weekArg) && weekArg > 0 ? { week: Math.trunc(weekArg) } : {};
      const out = await executeMcpToolForToken(loaded.rawToken, 'get_schedule', args, env);
      const actualWeek =
        out.structuredContent && typeof out.structuredContent.week === 'number'
          ? out.structuredContent.week
          : weekArg > 0
            ? weekArg
            : 1;
      const html = out.structuredContent
        ? formatWeekHtml(out.structuredContent, out.text)
        : escapeHtml(out.text);
      return saveCache({ text: html, keyboard: weekScheduleKeyboard(actualWeek) });
    }

    if (action.startsWith('tg:marks:')) {
      const modeRaw = action.slice('tg:marks:'.length);
      const mode: 'current' | 'history' | 'rating' =
        modeRaw === 'history' || modeRaw === 'rating' ? modeRaw : 'current';
      const out = await executeMcpToolForToken(loaded.rawToken, 'get_marks', { mode }, env);
      return saveCache({
        text: formatMarksHtml(mode, out.structuredContent, out.text),
        keyboard: marksKeyboard(mode),
      });
    }

    if (action === 'tg:announces') {
      const out = await executeMcpToolForToken(loaded.rawToken, 'get_announces', {}, env);
      return saveCache({
        text: formatListHtml('📢 Объявления ЕТИС', out.text),
        keyboard: backToMenuKeyboard(),
      });
    }

    if (action === 'tg:messages') {
      const out = await executeMcpToolForToken(loaded.rawToken, 'get_messages', { page: 1 }, env);
      return saveCache({
        text: formatListHtml('✉️ Сообщения от преподавателей', out.text),
        keyboard: backToMenuKeyboard(),
      });
    }

    if (action === 'tg:absences') {
      const out = await executeMcpToolForToken(loaded.rawToken, 'get_absences', {}, env);
      return saveCache({
        text: formatListHtml('🚫 Пропущенные занятия', out.text),
        keyboard: backToMenuKeyboard(),
      });
    }

    if (action === 'tg:updates') {
      const out = await executeMcpToolForToken(loaded.rawToken, 'check_updates', {}, env);
      return {
        text: formatListHtml('🔔 Проверка обновлений ЕТИС', out.text),
        keyboard: backToMenuKeyboard(),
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

export function registerTelegramRoutes(app: Hono<{ Bindings: WorkerBindings }>) {
  app.post('/api/tg/webhook', async (c) => {
    const botToken = c.env?.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      return c.json({ ok: false, error: 'Telegram bot is not configured' }, 503);
    }

    const expectedSecret = c.env?.TELEGRAM_WEBHOOK_SECRET;
    if (expectedSecret) {
      const providedSecret = c.req.header('x-telegram-bot-api-secret-token') ?? '';
      if (!timingSafeEqualStr(providedSecret, expectedSecret)) {
        return c.json({ ok: false, error: 'Unauthorized' }, 401);
      }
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
      // Сразу удаляем сообщение пользователя, чтобы токен не оставался в истории чата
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
        const encryptedToken = await encryptTgToken(getBindSecret(c.env), rawToken);
        const binding: TgChatBinding = {
          encryptedToken,
          tokenHash: verified.tokenHash,
          studentName: verified.record.studentName,
          linkedAt: Date.now(),
        };
        await kvPut(c.env, `${TG_CHAT_PREFIX}${chatId}`, JSON.stringify(binding), { permanent: true });
      }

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

    if (text.startsWith('/logout')) {
      await kvDelete(c.env, `${TG_CHAT_PREFIX}${chatId}`);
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
          text: '🔓 Аккаунт не подключён. Отправьте <code>/connect ваш_MCP_токен</code>.',
        });
        return c.json({ ok: true });
      }
      const verified = await verifyMcpToken(loaded.rawToken, c.env);
      if (!verified.ok) {
        await kvDelete(c.env, `${TG_CHAT_PREFIX}${chatId}`);
        await tgApiCall(botToken, 'sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: '⚠️ Привязанный MCP-токен был отозван. Создайте новый токен и отправьте <code>/connect новый_токен</code>.',
        });
        return c.json({ ok: true });
      }
      await tgApiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          `🎓 <b>Подключённый аккаунт</b>\n` +
          `Студент: <b>${escapeHtml(verified.record.studentName)}</b>\n` +
          `Токен: <code>${escapeHtml(verified.record.maskedToken)}</code>\n` +
          `Автопродление 24/7: ${verified.record.encryptedCreds ? '✅ включено' : '❌ выключено'}`,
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
          '/connect <code>&lt;токен&gt;</code> — привязать токен (из раздела «Внешние сервисы»)\n' +
          '/today — расписание на сегодня\n' +
          '/tomorrow — расписание на завтра\n' +
          '/week [N] — расписание на неделю\n' +
          '/marks — оценки и баллы КТ\n' +
          '/announces — объявления деканата\n' +
          '/messages — сообщения преподавателей\n' +
          '/absences — пропущенные занятия\n' +
          '/updates — проверить изменения в ЕТИС\n' +
          '/status — статус подключения\n' +
          '/logout — отвязать аккаунт',
        reply_markup: { inline_keyboard: mainMenuKeyboard() },
      });
      return c.json({ ok: true });
    }

    let action = 'tg:menu';
    if (text.startsWith('/today')) action = 'tg:today';
    else if (text.startsWith('/tomorrow')) action = 'tg:tomorrow';
    else if (text.startsWith('/week')) {
      const m = text.match(/^\/week(?:@\S+)?\s+(\d+)/);
      action = `tg:week:${m ? Number(m[1]) : 0}`;
    } else if (text.startsWith('/marks')) action = 'tg:marks:current';
    else if (text.startsWith('/announces')) action = 'tg:announces';
    else if (text.startsWith('/messages')) action = 'tg:messages';
    else if (text.startsWith('/absences')) action = 'tg:absences';
    else if (text.startsWith('/updates')) action = 'tg:updates';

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
}
