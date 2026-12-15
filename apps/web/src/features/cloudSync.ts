import { decryptE2EE, encryptE2EE } from './crypto';
import {
  parseConsultationRoom,
  parseConsultationSchedule,
} from './consultationsSchedule';
import {
  DEFAULT_SYNC_PREFS,
  type CloudSyncCounts,
  type ConsultationItem,
  type CustomPairItem,
  type ExternalCalendarSource,
  type NotificationHistoryItem,
  type RebornLocalData,
  type RebornSettings,
  type SyncDeviceMeta,
  type SyncMeta,
} from './store';
import { DEFAULT_ACCENT_CONFIG } from './theme';

const API_BASE = import.meta.env.VITE_API_URL ?? '';
const LAST_SYNC_TS_KEY = 'etis_evolved_last_cloud_sync_ts';
const DEVICE_ID_KEY = 'etis_device_id';
const DEVICE_NAME_KEY = 'etis_device_name';

// Полная таблица соответствия имён цветов ЕТИС REBORN ↔ HEX (60 цветов)
const REBORN_COLOR_MAP: Record<string, string> = {
  red: '#FF3B30', crimson: '#DC143C', ruby: '#C2185B', darkred: '#800000', berry: '#880E4F',
  pink: '#FF2D55', fuchsia: '#FF007F', rose: '#FF94A5', magenta: '#E91E63', peach: '#FFAB91',
  purple: '#9C27B0', deepviolet: '#673AB7', plum: '#4A148C', violet: '#7C4DFF',
  indigo: '#5856D6', lilac: '#CE93D8', lightpurple: '#E58FFF', lavender: '#B388FF',
  midnight: '#0D1B2A', darkblue: '#1A237E', cobalt: '#3F51B5', ultramarine: '#2979FF',
  blue: '#007AFF', lightblue: '#5AC8FA', sky: '#80D8FF', electricblue: '#00E5FF', aqua: '#00B0FF',
  ocean: '#006064', cyan: '#00BCD4', teal: '#30B0C7', turquoise: '#1DE9B6', mint: '#00C7BE',
  emerald: '#00E676', pine: '#004D40', darkgreen: '#1B5E20', forest: '#2E7D32', green: '#34C759',
  chartreuse: '#76FF03', lime: '#AEEA00', pistachio: '#C6FF00', olive: '#827717',
  yellow: '#FFCC00', gold: '#FFD700', amber: '#FFAB00',
  orange: '#FF9500', tangerine: '#FF6D00', deeporange: '#FF5722', coral: '#FF6E40',
  terracotta: '#D84315', rust: '#BF360C', chocolate: '#5D4037', brown: '#A2845E',
  caramel: '#8D6E63', sand: '#CDB380',
  bluegrey: '#607D8B', slate: '#708090', charcoal: '#37474F', silver: '#9E9E9E',
  graphite: '#333333', black: '#212121',
};

const HEX_TO_REBORN_COLOR: Record<string, string> = Object.fromEntries(
  Object.entries(REBORN_COLOR_MAP).map(([name, hex]) => [hex.toUpperCase(), name]),
);

function rebornColorToHex(val: string | undefined, fallback: string): string {
  if (!val) return fallback;
  if (val.startsWith('#')) return val;
  return REBORN_COLOR_MAP[val.toLowerCase()] ?? fallback;
}

function hexToRebornColor(hex: string): string {
  return HEX_TO_REBORN_COLOR[hex.toUpperCase()] ?? hex;
}

export function getThemeSignature(settings: RebornSettings): string {
  const c = settings.accent;
  const cols = c.useGradient
    ? c.threeColors
      ? c.lightColors.slice(0, 3)
      : c.lightColors.slice(0, 2)
    : [c.lightColors[0]];
  return `${cols.map((x) => x.toUpperCase()).join(',')}|${settings.theme}|${settings.glassmorphism ? 1 : 0}`;
}

export function getCurrentDeviceId(): string {
  try {
    let id = localStorage?.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = 'dev_' + Math.random().toString(36).slice(2, 10);
      localStorage?.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'dev_' + Math.random().toString(36).slice(2, 10);
  }
}

export function detectDeviceInfo(): { name: string; os: string; isMobile: boolean } {
  const ua = navigator.userAgent || '';
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const os = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Mac/i.test(navigator.platform || ua)
        ? 'macOS'
        : /Win/i.test(navigator.platform || ua)
          ? 'Windows'
          : 'Linux';
  const browser = /Firefox/i.test(ua)
    ? 'Firefox'
    : /Edg/i.test(ua)
      ? 'Edge'
      : /YaBrowser/i.test(ua)
        ? 'Yandex'
        : /Chrome|CriOS/i.test(ua)
          ? 'Chrome'
          : 'Safari';
  const savedName = localStorage.getItem(DEVICE_NAME_KEY);
  const name = savedName || `${isMobile ? 'Смартфон' : 'ПК'} (${browser})`;
  if (!savedName) localStorage.setItem(DEVICE_NAME_KEY, name);
  return { name, os, isMobile };
}

export function renameCurrentDevice(newName: string): void {
  const clean = newName.trim().slice(0, 48);
  if (clean) localStorage.setItem(DEVICE_NAME_KEY, clean);
}

export function registerDeviceInMeta(existing?: SyncMeta): SyncMeta {
  const id = getCurrentDeviceId();
  const info = detectDeviceInfo();
  const devices: Record<string, SyncDeviceMeta> = { ...(existing?.devices ?? {}) };
  devices[id] = {
    name: info.name,
    os: info.os,
    added: devices[id]?.added || Date.now(),
    lastActive: Date.now(),
    client: 'evolved',
  };
  return {
    devices,
    removed: { ...(existing?.removed ?? {}) },
  };
}

export function removeDeviceFromMeta(existing: SyncMeta | undefined, deviceIdToRemove: string): SyncMeta {
  const devices: Record<string, SyncDeviceMeta> = { ...(existing?.devices ?? {}) };
  delete devices[deviceIdToRemove];
  const removed: Record<string, number> = {
    ...(existing?.removed ?? {}),
    [deviceIdToRemove]: Date.now(),
  };
  return { devices, removed };
}

export function mergeSyncMeta(localMeta?: SyncMeta, cloudMeta?: SyncMeta): SyncMeta {
  const localDevices = localMeta?.devices ?? {};
  const cloudDevices = cloudMeta?.devices ?? {};
  const localRemoved = localMeta?.removed ?? {};
  const cloudRemoved = cloudMeta?.removed ?? {};

  const mergedRemoved: Record<string, number> = { ...cloudRemoved };
  for (const [id, ts] of Object.entries(localRemoved)) {
    mergedRemoved[id] = Math.max(mergedRemoved[id] || 0, Number(ts) || 0);
  }

  const mergedDevices: Record<string, SyncDeviceMeta> = {};
  const allIds = new Set([...Object.keys(cloudDevices), ...Object.keys(localDevices)]);
  for (const id of allIds) {
    const cDev = cloudDevices[id];
    const lDev = localDevices[id];
    let chosen: SyncDeviceMeta;
    if (cDev && lDev) {
      const cTime = cDev.lastActive || cDev.added || 0;
      const lTime = lDev.lastActive || lDev.added || 0;
      const newer = lTime >= cTime ? lDev : cDev;
      chosen = {
        ...newer,
        added: Math.min(cDev.added || newer.added || Date.now(), lDev.added || newer.added || Date.now()),
      };
    } else {
      chosen = (lDev || cDev)!;
    }

    const removedAt = mergedRemoved[id] || 0;
    const activeAt = chosen.lastActive || chosen.added || 0;
    if (removedAt > 0 && removedAt >= activeAt) continue;
    mergedDevices[id] = chosen;
  }

  return { devices: mergedDevices, removed: mergedRemoved };
}

export function isRebornMasterKey(key: string): boolean {
  const trimmed = key.trim().toUpperCase();
  if (!trimmed || trimmed.startsWith('EVLD-')) return false;
  const clean = trimmed.replace(/[^A-Z0-9]/g, '');
  return clean.length === 25;
}

export function generateRebornCompatibleKey(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.getRandomValues(new Uint8Array(25));
  let res = '';
  for (let i = 0; i < 25; i++) {
    if (i > 0 && i % 5 === 0) res += '-';
    res += chars[bytes[i] % chars.length];
  }
  return res;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/* ==================== REBORN CRYPTO (100% идентично etis-reborn/vite/src/sync/crypto.ts) ==================== */
async function rebornDeriveBits(masterKey: string, salt: string, info: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const cleanKey = masterKey.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(cleanKey), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(`${salt}_${info}`), iterations: 150_000, hash: 'SHA-256' },
    baseKey,
    256,
  );
  return new Uint8Array(bits);
}

async function rebornVaultId(masterKey: string): Promise<string> {
  const bytes = await rebornDeriveBits(masterKey, 'global_vault_domain', 'id');
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

async function rebornWriteToken(masterKey: string): Promise<string> {
  const bytes = await rebornDeriveBits(masterKey, 'global_write_guard', 'token');
  return uint8ToBase64(bytes);
}

async function rebornDeriveAesKey(masterKey: string, dynamicSaltBytes: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const cleanKey = masterKey.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(cleanKey), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: dynamicSaltBytes as BufferSource, iterations: 150_000, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function rebornEncryptWithKey(plainText: string, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new TextEncoder();
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plainText)),
  );
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv, 0);
  combined.set(cipher, iv.length);
  return uint8ToBase64(combined);
}

async function rebornDecryptWithKey(cipherBase64: string, key: CryptoKey): Promise<string> {
  const combined = base64ToUint8(cipherBase64);
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  return new TextDecoder().decode(decrypted);
}

/* ==================== EVOLVED KV CRYPTO ==================== */
async function deriveDomainBits(masterKey: string, domain: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const clean = masterKey.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(clean), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(`etis_evolved_${domain}_v1`),
      iterations: 120_000,
      hash: 'SHA-256',
    },
    baseKey,
    256,
  );
  return new Uint8Array(bits);
}

export async function deriveVaultId(masterKey: string): Promise<string> {
  const bytes = await deriveDomainBits(masterKey, 'vault_id');
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

export async function deriveWriteToken(masterKey: string): Promise<string> {
  const bytes = await deriveDomainBits(masterKey, 'write_token');
  return uint8ToBase64(bytes);
}

export function getLastCloudSyncTs(): number {
  try {
    const raw = localStorage?.getItem(LAST_SYNC_TS_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function setLastCloudSyncTs(ts: number): void {
  try {
    localStorage.setItem(LAST_SYNC_TS_KEY, String(ts));
  } catch {
    // ignore
  }
}

export interface SyncPayload {
  settings: RebornSettings;
  notes: RebornLocalData['notes'];
  customPairs: RebornLocalData['customPairs'];
  icsEvents: RebornLocalData['icsEvents'];
  externalCalendars?: RebornLocalData['externalCalendars'];
  consultations: RebornLocalData['consultations'];
  consultationTabsHidden?: RebornLocalData['consultationTabsHidden'];
  pairOverrides: RebornLocalData['pairOverrides'];
  importantPairIds: RebornLocalData['importantPairIds'];
  joinedAt: string;
  syncMeta?: SyncMeta;
  cloudCounts?: CloudSyncCounts;
  gradesSnapshot?: Record<string, number | string>;
  weeklyPairsHistory?: Record<string, number>;
  diplomaGpa?: string | null;
  notificationsHistory?: NotificationHistoryItem[];
  timeSpentSec?: number;
  autoPrefetchAll?: boolean;
}

function safeJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const NOTIF_DEDUP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function notifContentKey(n: NotificationHistoryItem): string {
  const title = (n.title || '').trim().toLowerCase();
  const subject = (n.subject || '').trim().toLowerCase();
  const body = (n.body || n.subtitle || '').trim().toLowerCase();
  const target = (n.targetUrl || '').trim().toLowerCase();
  return `${title}|${subject}|${body}|${target}`;
}

export function dedupeNotifications(
  list: NotificationHistoryItem[] = [],
): NotificationHistoryItem[] {
  const sorted = [...list]
    .filter((n): n is NotificationHistoryItem => Boolean(n && n.id))
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  const result: NotificationHistoryItem[] = [];
  const byId = new Map<string, number>();

  for (const item of sorted) {
    const idIdx = byId.get(item.id);
    if (idIdx !== undefined) {
      const prev = result[idIdx];
      result[idIdx] = {
        ...prev,
        read: Boolean(prev.read || item.read),
        timestamp: Math.max(prev.timestamp || 0, item.timestamp || 0),
      };
      continue;
    }

    const key = notifContentKey(item);
    const contentIdx =
      key !== '|||'
        ? result.findIndex(
            (existing) =>
              notifContentKey(existing) === key &&
              Math.abs((existing.timestamp || 0) - (item.timestamp || 0)) <= NOTIF_DEDUP_WINDOW_MS,
          )
        : -1;

    if (contentIdx >= 0) {
      const prev = result[contentIdx];
      result[contentIdx] = {
        ...prev,
        read: Boolean(prev.read || item.read),
        timestamp: Math.max(prev.timestamp || 0, item.timestamp || 0),
      };
      byId.set(item.id, contentIdx);
      continue;
    }

    byId.set(item.id, result.length);
    result.push(item);
  }

  return result.slice(0, 40);
}

export function mergeNotifications(
  localList: NotificationHistoryItem[] = [],
  cloudList: NotificationHistoryItem[] = [],
): NotificationHistoryItem[] {
  return dedupeNotifications([...cloudList, ...localList]);
}

function formatGpaDisplay(raw?: string | null): string {
  if (!raw) return '—';
  if (raw === 'none' || raw === '0') return 'Нет';
  if (raw === 'debts') return 'Долги';
  const n = Number.parseFloat(raw);
  return Number.isNaN(n) || n === 0 ? 'Нет' : n.toFixed(2);
}

function computeCloudCountsFromRebornPlain(plain: Record<string, string>, settings: RebornSettings): CloudSyncCounts {
  const counts: CloudSyncCounts = {};
  if (plain.custom_pairs) {
    const arr = safeJson<unknown[]>(plain.custom_pairs, []);
    counts.cp = Array.isArray(arr) ? arr.length : 0;
  }
  if (plain.subject_notes || plain.diary_tasks) {
    const sn = safeJson<{ specific?: Record<string, unknown>; next_unbound?: Record<string, unknown> }>(
      plain.subject_notes,
      {},
    );
    const snCnt = Object.keys(sn.specific ?? {}).length + Object.keys(sn.next_unbound ?? {}).length;
    const diaryArr = safeJson<unknown[]>(plain.diary_tasks, []);
    counts.notes = Math.max(snCnt, Array.isArray(diaryArr) ? diaryArr.length : 0);
  }
  if (plain.grades_snapshot) {
    const obj = safeJson<{ grades?: Record<string, unknown> }>(plain.grades_snapshot, {});
    counts.grades = Object.keys(obj.grades ?? obj ?? {}).length;
  }
  if (plain.consultation_files) {
    const files = safeJson<unknown[]>(plain.consultation_files, []);
    counts.cons = Array.isArray(files) ? files.length : 0;
  }
  if (plain.weekly_pairs_history) {
    const obj = safeJson<Record<string, unknown>>(plain.weekly_pairs_history, {});
    counts.weekly = Object.keys(obj).length;
  }
  if (plain.external_cals) {
    const arr = safeJson<unknown[]>(plain.external_cals, []);
    counts.cals = Array.isArray(arr) ? arr.length : 0;
  }
  if (plain.diploma_gpa !== undefined) {
    counts.gpa = formatGpaDisplay(plain.diploma_gpa);
  }
  if (plain.notifications_history) {
    const arr = safeJson<unknown[]>(plain.notifications_history, []);
    counts.notifs = Array.isArray(arr) ? arr.length : 0;
  }
  if (plain.time_spent) {
    const secs = Number.parseInt(plain.time_spent, 10) || 0;
    counts.timeSpentMin = Math.round(secs / 60);
  }
  if (plain.accent_config) {
    counts.themeSig = getThemeSignature(settings);
  }
  return counts;
}

/* ==================== REBORN ↔ EVOLVED DATA TRANSLATION ==================== */
function rebornPlainToEvolvedPayload(
  plain: Record<string, string>,
  base: RebornLocalData,
): SyncPayload {
  const prefs = { ...DEFAULT_SYNC_PREFS, ...(base.syncPreferences ?? {}) };
  const nextSettings: RebornSettings = {
    ...base.settings,
    accent: { ...base.settings.accent },
    marksColumns: { ...base.settings.marksColumns },
  };

  // Тема и цвета
  if (prefs.theme) {
    const rMode = plain.theme_mode;
    if (rMode === 'auto' || rMode === 'system') {
      nextSettings.themeSwitchMode = 'system';
      nextSettings.theme = 'auto';
    } else if (rMode === 'schedule') {
      nextSettings.themeSwitchMode = 'schedule';
      nextSettings.theme = 'auto';
    } else if (rMode === 'manual' || rMode === 'off') {
      nextSettings.themeSwitchMode = 'off';
    }
    if (plain.theme_dark_variant) {
      nextSettings.oledNight = plain.theme_dark_variant === 'night';
    }
    if (plain.theme === 'light' || plain.theme === 'dark' || plain.theme === 'night') {
      nextSettings.manualTheme = plain.theme === 'light' ? 'light' : 'dark';
      if (nextSettings.themeSwitchMode === 'off') nextSettings.theme = plain.theme;
    }
    if (plain.theme_schedule_start) nextSettings.themeScheduleStart = plain.theme_schedule_start;
    if (plain.theme_schedule_end) nextSettings.themeScheduleEnd = plain.theme_schedule_end;

    const rAccent = safeJson<Record<string, any>>(plain.accent_config, {});
    if (Object.keys(rAccent).length > 0) {
      const parseTuple = (arr: unknown, fallback: [string, string, string]): [string, string, string] => {
        if (!Array.isArray(arr) || arr.length === 0) return fallback;
        return [
          rebornColorToHex(arr[0], fallback[0]),
          rebornColorToHex(arr[1] ?? arr[0], fallback[1]),
          rebornColorToHex(arr[2] ?? arr[1] ?? arr[0], fallback[2]),
        ];
      };
      nextSettings.accent.separateThemeColors = Boolean(rAccent.separateThemes);
      nextSettings.accent.useGradient = rAccent.isGradient !== false;
      nextSettings.accent.threeColors = rAccent.isThreeColors === true;
      nextSettings.glassmorphism = rAccent.isGlass !== false;

      if (rAccent.separateThemes) {
        nextSettings.accent.lightColors = parseTuple(rAccent.light?.colors, DEFAULT_ACCENT_CONFIG.lightColors);
        nextSettings.accent.darkColors = parseTuple(rAccent.dark?.colors, DEFAULT_ACCENT_CONFIG.darkColors);
      } else if (Array.isArray(rAccent.colors)) {
        const tuple = parseTuple(rAccent.colors, DEFAULT_ACCENT_CONFIG.lightColors);
        nextSettings.accent.lightColors = tuple;
        nextSettings.accent.darkColors = tuple;
      }
    }
  }

  // Настройки интерфейса
  if (prefs.uiSettings) {
    const rGen = safeJson<Record<string, any>>(plain.general_config, {});
    if (Object.keys(rGen).length > 0) {
      if (typeof rGen.dimPastPairs === 'boolean') nextSettings.dimPastPairs = rGen.dimPastPairs;
      if (typeof rGen.hideDaysOff === 'boolean') nextSettings.hideDaysOff = rGen.hideDaysOff;
      if (typeof rGen.mergeDaysOff === 'boolean') nextSettings.mergeDaysOff = rGen.mergeDaysOff;
      if (typeof rGen.showSunday === 'boolean') nextSettings.showSunday = rGen.showSunday;
      if (typeof rGen.absoluteScores === 'boolean') nextSettings.absoluteScores = rGen.absoluteScores;
      if (typeof rGen.compactGrades === 'boolean') nextSettings.compactMarks = rGen.compactGrades;
      if (typeof rGen.watermark === 'boolean') nextSettings.screenshotWatermark = rGen.watermark;
      if (typeof rGen.datesLeft === 'boolean') nextSettings.datesOnLeft = rGen.datesLeft;
      if (typeof rGen.generateQR === 'boolean') nextSettings.generateQrCode = rGen.generateQR;
      if (typeof rGen.showGaps === 'boolean') nextSettings.showWindows = rGen.showGaps;
      if (typeof rGen.showGapsCustom === 'boolean') nextSettings.showCustomPairWindows = rGen.showGapsCustom;
      if (typeof rGen.showBigBreak === 'boolean') nextSettings.showLunchBreak = rGen.showBigBreak;
      if (typeof rGen.liveTimer === 'boolean') nextSettings.showPairTimer = rGen.liveTimer;
      if (typeof rGen.gradeNotifications === 'boolean') nextSettings.notifyMarks = rGen.gradeNotifications;
      if (rGen.compactGradesConfig && typeof rGen.compactGradesConfig === 'object') {
        const c = rGen.compactGradesConfig;
        nextSettings.marksColumns = {
          workType: c.showWorkType ?? nextSettings.marksColumns.workType,
          controlType: c.showControlType ?? nextSettings.marksColumns.controlType,
          passScore: c.showPassScore ?? nextSettings.marksColumns.passScore,
          ratingScore: c.showRating ?? nextSettings.marksColumns.ratingScore,
          date: c.showDate ?? nextSettings.marksColumns.date,
          teacher: c.showTeacher ?? nextSettings.marksColumns.teacher,
        };
      }
    }
  }

  // Важные пары
  const importantPairIds =
    prefs.notes && plain.important_pairs
      ? safeJson<string[]>(plain.important_pairs, base.importantPairIds)
      : base.importantPairIds;

  // Свои пары (Reborn custom_pairs → Evolved CustomPairItem[])
  let customPairs = base.customPairs;
  if (prefs.customPairs && plain.custom_pairs) {
    const rawCp = safeJson<Array<Record<string, any>>>(plain.custom_pairs, []);
    if (Array.isArray(rawCp)) {
      customPairs = rawCp.map((p, idx): CustomPairItem => {
        if (p.pair && typeof p.pair === 'object') return p as unknown as CustomPairItem;
        const typeStr = String(p.type ?? 'лич').toLowerCase();
        const type: CustomPairItem['pair']['type'] = typeStr.includes('лек')
          ? 'lecture'
          : typeStr.includes('практ')
            ? 'practice'
            : typeStr.includes('лаб')
              ? 'lab'
              : typeStr.includes('конс')
                ? 'consultation'
                : 'custom';
        return {
          id: String(p.id ?? `rcp-${idx}`),
          weekday: String(p.dayName ?? p.weekday ?? 'Понедельник'),
          addedWeek: typeof p.addedWeek === 'number' ? p.addedWeek : undefined,
          recurrence: p.recurrence === 'every' || p.recurrence === 'biweekly' ? p.recurrence : 'once',
          pair: {
            id: String(p.id ?? `rcp-${idx}`),
            position: 0,
            timeStart: String(p.startTime ?? '08:00'),
            timeEnd: String(p.endTime ?? '09:30'),
            subject: String(p.subject ?? 'Занятие'),
            type,
            typeLabel: String(p.type ?? 'Личное'),
            shortType: String(p.type ?? 'ЛИЧ').toUpperCase(),
            teacher: String(p.teacher ?? ''),
            audience: String(p.aud ?? ''),
            building: '',
            isCustom: true,
            source: 'custom',
          },
        };
      });
    }
  }

  // Заметки и дневник
  let notes = base.notes;
  const RU_WEEKDAYS = [
    'Понедельник',
    'Вторник',
    'Среда',
    'Четверг',
    'Пятница',
    'Суббота',
    'Воскресенье',
  ];
  const parseLocalDayIdx = (iso?: string, dayName?: string): number | undefined => {
    if (iso) {
      const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) {
        const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        if (!Number.isNaN(d.getTime())) {
          return (d.getDay() + 6) % 7; // 0 = Пн ... 6 = Вс
        }
      }
    }
    if (dayName) {
      const idx = RU_WEEKDAYS.findIndex((w) => w.toLowerCase() === dayName.trim().toLowerCase());
      if (idx >= 0) return idx;
    }
    return undefined;
  };

  if ((prefs.diary || prefs.notes) && (plain.diary_tasks || plain.subject_notes)) {
    const merged: RebornLocalData['notes'] = [];
    const seen = new Set<string>();
    const diaryFingerprints = new Set<string>();
    const rDiary = safeJson<Array<Record<string, any>>>(plain.diary_tasks, []);
    if (Array.isArray(rDiary)) {
      for (const [idx, t] of rDiary.entries()) {
        const id = String(t.id ?? `reborn-d-${idx}`);
        const text = String(t.text ?? t.title ?? '').trim();
        if (!text || seen.has(id)) continue;
        seen.add(id);
        const subjectStr = String(t.subject ?? 'Общее задание');
        diaryFingerprints.add(`${subjectStr.toLowerCase()}::${text.toLowerCase()}`);

        const isFloating = Boolean(t.isFloatingNext ?? t.carryOver);
        const rawDate =
          typeof t.deadlineDate === 'string' && t.deadlineDate.trim()
            ? t.deadlineDate.trim()
            : typeof t.isoDate === 'string' && t.isoDate.trim()
              ? t.isoDate.trim()
              : undefined;
        const rawTime =
          typeof t.deadlineTime === 'string' && t.deadlineTime.trim()
            ? t.deadlineTime.trim()
            : undefined;
        const computedDue = isFloating
          ? 'На следующую пару'
          : rawDate
            ? `${rawDate}${rawTime ? ` ${rawTime}` : ''}`
            : String(t.dueDate ?? t.deadline ?? 'Без срока');
        const weekNum =
          typeof t.week === 'number' && Number.isFinite(t.week)
            ? t.week
            : typeof t.week === 'string' && /^\d+$/.test(t.week)
              ? Number(t.week)
              : undefined;
        const dayIdx =
          typeof t.dayIdx === 'number' && t.dayIdx >= 0 && t.dayIdx <= 6
            ? t.dayIdx
            : parseLocalDayIdx(rawDate, typeof t.dayName === 'string' ? t.dayName : undefined);

        merged.push({
          id,
          subject: subjectStr,
          pairId: t.pairId ? String(t.pairId) : undefined,
          text,
          details: t.details ? String(t.details) : undefined,
          carryOver: isFloating || undefined,
          dueDate: computedDue,
          isoDate: rawDate,
          week: weekNum,
          dayIdx,
          reminder: t.reminder ? String(t.reminder) : undefined,
          done: Boolean(t.completed ?? t.done),
          createdAt: String(t.createdAt ?? new Date().toISOString()),
        });
      }
    }
    const rSubjNotes = safeJson<{
      specific?: Record<string, string | { text?: string; completed?: boolean; done?: boolean }>;
      next_unbound?: Record<string, string | { text?: string; completed?: boolean; done?: boolean }>;
    }>(plain.subject_notes, {});
    for (const [k, v] of Object.entries(rSubjNotes.specific ?? {})) {
      const id = `sn-spec-${k}`;
      const text = typeof v === 'string' ? v.trim() : String(v?.text ?? '').trim();
      const isDone = typeof v === 'object' && v !== null ? Boolean(v.completed ?? v.done) : false;
      const subjectLabel = k.replace(/_/g, ' ');
      if (!text || seen.has(id)) continue;
      // Не дублируем уже существующие (в том числе завершённые!) задания из diary_tasks
      if (diaryFingerprints.has(`${subjectLabel.toLowerCase()}::${text.toLowerCase()}`)) continue;
      seen.add(id);
      merged.push({
        id,
        subject: subjectLabel,
        pairId: k,
        text,
        dueDate: 'Без срока',
        done: isDone,
        createdAt: new Date().toISOString(),
      });
    }
    for (const [subj, v] of Object.entries(rSubjNotes.next_unbound ?? {})) {
      const id = `sn-next-${subj}`;
      const text = typeof v === 'string' ? v.trim() : String(v?.text ?? '').trim();
      const isDone = typeof v === 'object' && v !== null ? Boolean(v.completed ?? v.done) : false;
      if (!text || seen.has(id)) continue;
      if (diaryFingerprints.has(`${subj.toLowerCase()}::${text.toLowerCase()}`)) continue;
      seen.add(id);
      merged.push({
        id,
        subject: subj,
        text,
        carryOver: true,
        dueDate: 'На следующую пару',
        done: isDone,
        createdAt: new Date().toISOString(),
      });
    }
    if (merged.length > 0 || plain.diary_tasks === '[]') {
      notes = merged;
    }
  }

  // Файлы консультаций (Reborn consultation_files → ConsultationItem[])
  let consultations = base.consultations;
  let consultationTabsHidden = base.consultationTabsHidden ?? [];
  if (prefs.consultations && plain.consultation_files) {
    const files = safeJson<Array<Record<string, any>>>(plain.consultation_files, []);
    if (Array.isArray(files)) {
      const items: ConsultationItem[] = [];
      const hidden: string[] = [];
      for (const f of files) {
        const tabName = String(f.title ?? 'Консультации');
        if (f.isActive === false) hidden.push(tabName);
        const teachers = Array.isArray(f.teachers) ? f.teachers : [];
        for (const [ti, t] of teachers.entries()) {
          const evList = Array.isArray(t.events) ? t.events : [];
          const scheduleFromEvents = evList
            .map((ev: Record<string, any>) => {
              const wPrefix =
                ev.weekType === 'even' ? '(Чёт) ' : ev.weekType === 'odd' ? '(Нечёт) ' : '';
              const dayName = String(ev.dayName ?? '').trim();
              const start = String(ev.startTime ?? '').trim();
              const end = String(ev.endTime ?? '').trim();
              const timePart = start ? `${start}${end ? `-${end}` : ''}` : '';
              return `${wPrefix}${dayName}${timePart ? ` ${timePart}` : ''}`.trim();
            })
            .filter(Boolean)
            .join('; ');
          const roomsFromEvents = Array.from(
            new Set(evList.map((ev: Record<string, any>) => String(ev.aud ?? '').trim()).filter(Boolean)),
          ).join(', ');
          const linksFromEvents = Array.from(
            new Set(evList.map((ev: Record<string, any>) => String(ev.link ?? '').trim()).filter(Boolean)),
          );
          const rawNote = t.note ?? t.notes;
          const noteParts = [
            rawNote ? String(rawNote).trim() : '',
            ...linksFromEvents,
          ].filter(Boolean);

          items.push({
            id: String(t.id ?? `${f.id ?? 'cf'}-${ti}`),
            teacher: String(t.name ?? t.teacher ?? ''),
            department: String(t.department ?? t.degree ?? t.position ?? ''),
            schedule: String(t.schedule ?? t.time ?? scheduleFromEvents ?? ''),
            room: String(t.room ?? t.aud ?? roomsFromEvents),
            email: t.email ? String(t.email) : undefined,
            note: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
            sourceUrl: f.sourceUrl ? String(f.sourceUrl) : undefined,
            tabName,
            isActive: t.isActive === true,
          });
        }
      }
      if (items.length > 0 || files.length === 0) {
        consultations = items;
        consultationTabsHidden = hidden;
      }
    }
  }

  // Внешние календари
  let externalCalendars = base.externalCalendars ?? [];
  if (prefs.externalCalendars && plain.external_cals) {
    const rawCals = safeJson<Array<{ url?: string; color?: string } | string>>(plain.external_cals, []);
    if (Array.isArray(rawCals)) {
      externalCalendars = rawCals
        .map((c, idx): ExternalCalendarSource | null => {
          const url = typeof c === 'string' ? c : c?.url;
          if (!url) return null;
          const color = typeof c === 'string' ? '#AF52DE' : c?.color || '#AF52DE';
          const existing = externalCalendars.find((x) => x.url === url);
          return { id: existing?.id ?? `ext-${idx}`, url, color, count: existing?.count ?? 0 };
        })
        .filter((x): x is ExternalCalendarSource => Boolean(x));
    }
  }

  // История оценок, расписания, диплом, уведомления, время использования, устройства
  let gradesSnapshot = base.gradesSnapshot ?? {};
  if (prefs.marksHistory && plain.grades_snapshot) {
    const rawG = safeJson<{ grades?: Record<string, number | string> }>(plain.grades_snapshot, {});
    gradesSnapshot = rawG.grades ?? (rawG as Record<string, number | string>);
  }

  let weeklyPairsHistory = base.weeklyPairsHistory ?? {};
  if (prefs.weeklyHistory && plain.weekly_pairs_history) {
    weeklyPairsHistory = safeJson<Record<string, number>>(plain.weekly_pairs_history, weeklyPairsHistory);
  }

  const diplomaGpa = plain.diploma_gpa !== undefined ? plain.diploma_gpa : (base.diplomaGpa ?? null);

  let notificationsHistory = base.notificationsHistory ?? [];
  if (plain.notifications_history) {
    const cloudNotifs = safeJson<NotificationHistoryItem[]>(plain.notifications_history, []);
    notificationsHistory = mergeNotifications(notificationsHistory, cloudNotifs);
  }

  const cloudSecs = plain.time_spent ? Number.parseInt(plain.time_spent, 10) || 0 : 0;
  const timeSpentSec = Math.max(base.timeSpentSec ?? 0, cloudSecs);

  const cloudMeta = plain.sync_meta ? safeJson<SyncMeta>(plain.sync_meta, {}) : undefined;
  const syncMeta = registerDeviceInMeta(mergeSyncMeta(base.syncMeta, cloudMeta));
  const cloudCounts = computeCloudCountsFromRebornPlain(plain, nextSettings);

  // Дополнительно сливаем evolved_snapshot (если он есть для pairOverrides/icsEvents)
  const evolvedSnap = safeJson<Partial<SyncPayload> | null>(plain.evolved_snapshot, null);

  return {
    settings: nextSettings,
    notes: notes.length > 0 ? notes : (evolvedSnap?.notes ?? base.notes),
    customPairs: customPairs.length > 0 ? customPairs : (evolvedSnap?.customPairs ?? base.customPairs),
    icsEvents: evolvedSnap?.icsEvents ?? base.icsEvents,
    externalCalendars,
    consultations: consultations.length > 0 ? consultations : (evolvedSnap?.consultations ?? base.consultations),
    consultationTabsHidden,
    pairOverrides: evolvedSnap?.pairOverrides ?? base.pairOverrides,
    importantPairIds,
    joinedAt: evolvedSnap?.joinedAt ?? base.joinedAt,
    syncMeta,
    cloudCounts,
    gradesSnapshot,
    weeklyPairsHistory,
    diplomaGpa,
    notificationsHistory,
    timeSpentSec,
    autoPrefetchAll: evolvedSnap?.autoPrefetchAll ?? base.autoPrefetchAll,
  };
}

function evolvedToRebornFields(
  data: RebornLocalData,
  existingPlain: Record<string, string>,
): Record<string, string> {
  const prefs = { ...DEFAULT_SYNC_PREFS, ...(data.syncPreferences ?? {}) };
  const s = data.settings;
  const out: Record<string, string> = { ...existingPlain };

  // Устройства (sync_meta — всегда синхронизируется!)
  const cloudMeta = existingPlain.sync_meta ? safeJson<SyncMeta>(existingPlain.sync_meta, {}) : {};
  const mergedMeta = registerDeviceInMeta(mergeSyncMeta(data.syncMeta, cloudMeta));
  out.sync_meta = JSON.stringify(mergedMeta);

  if (prefs.theme) {
    const themeMode =
      s.themeSwitchMode === 'system'
        ? 'auto'
        : s.themeSwitchMode === 'schedule'
          ? 'schedule'
          : 'manual';
    const lightColors = s.accent.lightColors.map(hexToRebornColor);
    const darkColors = s.accent.darkColors.map(hexToRebornColor);
    out.theme_mode = themeMode;
    out.theme = s.manualTheme === 'light' ? 'light' : s.oledNight ? 'night' : 'dark';
    out.theme_dark_variant = s.oledNight ? 'night' : 'dark';
    out.theme_schedule_start = s.themeScheduleStart;
    out.theme_schedule_end = s.themeScheduleEnd;
    out.accent_config = JSON.stringify({
      separateThemes: s.accent.separateThemeColors,
      isGradient: s.accent.useGradient,
      isThreeColors: s.accent.threeColors,
      isGlass: s.glassmorphism,
      colors: lightColors,
      light: { isGradient: s.accent.useGradient, isThreeColors: s.accent.threeColors, colors: lightColors },
      dark: { isGradient: s.accent.useGradient, isThreeColors: s.accent.threeColors, colors: darkColors },
    });
  }

  if (prefs.uiSettings) {
    out.general_config = JSON.stringify({
      dimPastPairs: s.dimPastPairs,
      hideDaysOff: s.hideDaysOff,
      mergeDaysOff: s.mergeDaysOff,
      showSunday: s.showSunday,
      absoluteScores: s.absoluteScores,
      compactGrades: s.compactMarks,
      gradeNotifications: s.notifyMarks,
      watermark: s.screenshotWatermark,
      datesLeft: s.datesOnLeft,
      generateQR: s.generateQrCode,
      showGaps: s.showWindows,
      showGapsCustom: s.showCustomPairWindows,
      showBigBreak: s.showLunchBreak,
      liveTimer: s.showPairTimer,
      compactGradesConfig: {
        showWorkType: s.marksColumns.workType,
        showControlType: s.marksColumns.controlType,
        showPassScore: s.marksColumns.passScore,
        showRating: s.marksColumns.ratingScore,
        showDate: s.marksColumns.date,
        showTeacher: s.marksColumns.teacher,
      },
    });
  }

  if (prefs.customPairs) {
    out.custom_pairs = JSON.stringify(
      data.customPairs.map((cp) => ({
        id: cp.id,
        dayName: cp.weekday,
        addedWeek: cp.addedWeek,
        recurrence: cp.recurrence ?? 'once',
        subject: cp.pair.subject,
        startTime: cp.pair.timeStart,
        endTime: cp.pair.timeEnd,
        type: cp.pair.shortType.toLowerCase(),
        aud: cp.pair.audience,
        teacher: cp.pair.teacher,
      })),
    );
  }

  if (prefs.notes) {
    out.important_pairs = JSON.stringify(data.importantPairIds);
    const specific: Record<string, string> = {};
    const nextUnbound: Record<string, { text: string }> = {};
    for (const n of data.notes) {
      if (n.done) continue;
      if (n.carryOver) nextUnbound[n.subject] = { text: n.text };
      else if (n.pairId) specific[n.pairId] = n.text;
    }
    out.subject_notes = JSON.stringify({ specific, next_unbound: nextUnbound });
  }

  if (prefs.diary) {
    const RU_DAYS = [
      'Понедельник',
      'Вторник',
      'Среда',
      'Четверг',
      'Пятница',
      'Суббота',
      'Воскресенье',
    ];
    const diaryTasks = data.notes
      .filter((n) => !n.id.startsWith('sn-spec-'))
      .map((n) => {
        const m = (n.dueDate || '').match(/(\d{4}-\d{2}-\d{2})(?:[\sT]+(\d{2}:\d{2}))?/);
        const deadlineDate = n.isoDate || m?.[1] || '';
        const deadlineTime = m?.[2] || '';
        const dayName =
          typeof n.dayIdx === 'number' && n.dayIdx >= 0 && n.dayIdx <= 6
            ? RU_DAYS[n.dayIdx]
            : undefined;
        return {
          id: n.id,
          subject: n.subject,
          title: n.text,
          text: n.text,
          details: n.details ?? '',
          deadlineDate,
          deadlineTime,
          dueDate: n.dueDate,
          isFloatingNext: Boolean(n.carryOver),
          week: n.week,
          dayIdx: n.dayIdx,
          dayName,
          completed: Boolean(n.done),
          done: Boolean(n.done),
          reminder: n.reminder ?? 'none',
          createdAt: n.createdAt,
        };
      });
    out.diary_tasks = JSON.stringify(diaryTasks);
  }

  if (prefs.marksHistory && data.gradesSnapshot && Object.keys(data.gradesSnapshot).length > 0) {
    out.grades_snapshot = JSON.stringify({ grades: data.gradesSnapshot });
  }

  if (prefs.consultations) {
    const byTab = new Map<string, ConsultationItem[]>();
    for (const c of data.consultations) {
      const tab = c.tabName?.trim() || 'Консультации';
      if (!byTab.has(tab)) byTab.set(tab, []);
      byTab.get(tab)!.push(c);
    }
    const hidden = new Set(data.consultationTabsHidden ?? []);
    const files = Array.from(byTab.entries()).map(([title, list], idx) => ({
      id: `cons-tab-${idx}`,
      title,
      name: title,
      isActive: !hidden.has(title),
      sourceUrl: list[0]?.sourceUrl ?? null,
      teachers: list.map((t) => {
        const slots = parseConsultationSchedule(t.schedule);
        const linkMatch = t.note?.match(/https?:\/\/\S+/i);
        const link = linkMatch ? linkMatch[0].replace(/[.,;)]+$/, '') : '';
        const rawRoom = t.room?.trim() || '';
        const isOnlineOnlyRoom = Boolean(link && /^(онлайн|дистанционно|online)$/i.test(rawRoom));
        const parsedRoom = isOnlineOnlyRoom
          ? { audience: '', building: '' }
          : parseConsultationRoom(rawRoom);
        const aud = parsedRoom.audience
          ? `${parsedRoom.audience}${parsedRoom.building ? `/${parsedRoom.building}` : ''}`
          : '';
        return {
          id: t.id,
          name: t.teacher,
          degree: t.department,
          department: t.department,
          schedule: t.schedule,
          room: t.room,
          email: t.email,
          notes: t.note,
          note: t.note,
          isActive: t.isActive === true,
          events: slots.map((s) => ({
            dayName: s.weekday,
            startTime: s.timeStart,
            endTime: s.timeEnd,
            weekType: s.weekType,
            aud,
            link,
          })),
        };
      }),
    }));
    out.consultation_files = JSON.stringify(files);
  }

  if (prefs.externalCalendars) {
    out.external_cals = JSON.stringify(
      (data.externalCalendars ?? []).map((c) => ({ url: c.url, color: c.color })),
    );
  }

  if (prefs.weeklyHistory && data.weeklyPairsHistory && Object.keys(data.weeklyPairsHistory).length > 0) {
    out.weekly_pairs_history = JSON.stringify(data.weeklyPairsHistory);
  }

  if (data.diplomaGpa) {
    out.diploma_gpa = data.diplomaGpa;
  }

  const existingNotifs = existingPlain.notifications_history
    ? safeJson<NotificationHistoryItem[]>(existingPlain.notifications_history, [])
    : [];
  const mergedNotifs = mergeNotifications(data.notificationsHistory ?? [], existingNotifs);
  if (mergedNotifs.length > 0) {
    out.notifications_history = JSON.stringify(mergedNotifs);
  }

  const existingSecs = existingPlain.time_spent ? Number.parseInt(existingPlain.time_spent, 10) || 0 : 0;
  const maxSecs = Math.max(data.timeSpentSec ?? 0, existingSecs);
  if (maxSecs > 0) {
    out.time_spent = String(maxSecs);
  }

  const snapshot: SyncPayload = {
    settings: data.settings,
    notes: data.notes,
    customPairs: data.customPairs,
    icsEvents: data.icsEvents,
    externalCalendars: data.externalCalendars,
    consultations: data.consultations,
    consultationTabsHidden: data.consultationTabsHidden,
    pairOverrides: data.pairOverrides,
    importantPairIds: data.importantPairIds,
    joinedAt: data.joinedAt,
    syncMeta: mergedMeta,
    gradesSnapshot: data.gradesSnapshot,
    weeklyPairsHistory: data.weeklyPairsHistory,
    diplomaGpa: data.diplomaGpa,
    notificationsHistory: mergedNotifs,
    timeSpentSec: maxSecs,
    autoPrefetchAll: data.autoPrefetchAll || undefined,
  };
  out.evolved_snapshot = JSON.stringify(snapshot);

  return out;
}

/**
 * Единая точка выгрузки:
 * - Ключ формата REBORN (5×5) → синхронизирует напрямую с Firebase RTDB ЕТИС REBORN (все поля + sync_meta устройств!)
 * - Ключ формата EVOLVED (EVLD-...) → синхронизирует с Cloudflare KV `ETIS_SYNC_KV`
 */
export async function pushCloudSync(
  data: RebornLocalData,
): Promise<{
  updatedAt: number;
  provider: 'reborn' | 'evolved';
  syncMeta: SyncMeta;
  cloudCounts: CloudSyncCounts;
  notificationsHistory: NotificationHistoryItem[];
}> {
  if (isRebornMasterKey(data.recoveryKey)) {
    const vaultId = await rebornVaultId(data.recoveryKey);
    const writeToken = await rebornWriteToken(data.recoveryKey);

    const existingPlain: Record<string, string> = {};
    try {
      const getRes = await fetch(`${API_BASE}/api/sync/reborn/${vaultId}`);
      const getJson = (await getRes.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: { exists?: boolean; vault?: Record<string, string> };
      };
      const rawVault = getJson.data?.vault;
      if (rawVault && typeof rawVault.vaultSalt === 'string') {
        const oldSalt = base64ToUint8(rawVault.vaultSalt);
        const oldKey = await rebornDeriveAesKey(data.recoveryKey, oldSalt);
        for (const [k, v] of Object.entries(rawVault)) {
          if (k === 'vaultSalt' || k === 'writeToken' || typeof v !== 'string') continue;
          try {
            existingPlain[k] = await rebornDecryptWithKey(v, oldKey);
          } catch {
            // skip
          }
        }
      }
    } catch {
      // proceed with fresh vault
    }

    const mergedPlain = evolvedToRebornFields(data, existingPlain);
    const newSalt = crypto.getRandomValues(new Uint8Array(16));
    const newKey = await rebornDeriveAesKey(data.recoveryKey, newSalt);

    const outVault: Record<string, string> = {
      vaultSalt: uint8ToBase64(newSalt),
      writeToken,
    };
    for (const [k, v] of Object.entries(mergedPlain)) {
      outVault[k] = await rebornEncryptWithKey(v, newKey);
    }

    const putRes = await fetch(`${API_BASE}/api/sync/reborn/${vaultId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(outVault),
    });
    const putJson = (await putRes.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      data?: { updatedAt?: number };
    };
    if (!putRes.ok || !putJson.ok) {
      throw new Error(putJson.error ?? 'Ошибка синхронизации с облаком ЕТИС REBORN');
    }
    const ts = putJson.data?.updatedAt ?? Date.now();
    setLastCloudSyncTs(ts);
    const syncMeta = safeJson<SyncMeta>(mergedPlain.sync_meta, registerDeviceInMeta(data.syncMeta));
    const cloudCounts = computeCloudCountsFromRebornPlain(mergedPlain, data.settings);
    const mergedNotifs = safeJson<NotificationHistoryItem[]>(
      mergedPlain.notifications_history,
      dedupeNotifications(data.notificationsHistory ?? []),
    );
    return {
      updatedAt: ts,
      provider: 'reborn',
      syncMeta,
      cloudCounts,
      notificationsHistory: mergedNotifs,
    };
  }

  // Cloudflare KV E2EE vault (legacy EVLD-...)
  const vaultId = await deriveVaultId(data.recoveryKey);
  const writeToken = await deriveWriteToken(data.recoveryKey);
  const syncMeta = registerDeviceInMeta(data.syncMeta);
  const dedupedNotifs = dedupeNotifications(data.notificationsHistory ?? []);
  const consTabs = new Set(data.consultations.map((c) => c.tabName?.trim() || 'Консультации'));
  const cloudCounts: CloudSyncCounts = {
    cp: data.customPairs.length,
    notes: data.notes.length,
    grades: Object.keys(data.gradesSnapshot ?? {}).length,
    cons: consTabs.size,
    weekly: Object.keys(data.weeklyPairsHistory ?? {}).length,
    themeSig: getThemeSignature(data.settings),
    timeSpentMin: Math.round((data.timeSpentSec ?? 0) / 60),
    cals: (data.externalCalendars ?? []).length,
    gpa: formatGpaDisplay(data.diplomaGpa),
    notifs: dedupedNotifs.length,
  };

  const payload: SyncPayload = {
    settings: data.settings,
    notes: data.notes,
    customPairs: data.customPairs,
    icsEvents: data.icsEvents,
    externalCalendars: data.externalCalendars,
    consultations: data.consultations,
    consultationTabsHidden: data.consultationTabsHidden,
    pairOverrides: data.pairOverrides,
    importantPairIds: data.importantPairIds,
    joinedAt: data.joinedAt,
    syncMeta,
    cloudCounts,
    gradesSnapshot: data.gradesSnapshot,
    weeklyPairsHistory: data.weeklyPairsHistory,
    diplomaGpa: data.diplomaGpa,
    notificationsHistory: dedupedNotifs,
    timeSpentSec: data.timeSpentSec,
  };

  const ciphertext = await encryptE2EE(payload, data.recoveryKey);
  const updatedAt = Date.now();
  const info = detectDeviceInfo();

  const res = await fetch(`${API_BASE}/api/sync/${vaultId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writeToken,
      ciphertext,
      updatedAt,
      deviceLabel: `${info.os} · ${info.name}`,
    }),
  });

  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    data?: { updatedAt: number };
  };
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? `Ошибка облачной синхронизации (HTTP ${res.status})`);
  }

  const finalTs = json.data?.updatedAt ?? updatedAt;
  setLastCloudSyncTs(finalTs);
  return {
    updatedAt: finalTs,
    provider: 'evolved',
    syncMeta,
    cloudCounts,
    notificationsHistory: dedupedNotifs,
  };
}

/**
 * Единая точка загрузки: автоматически распознаёт ключ REBORN (5×5) или EVOLVED (EVLD-...).
 */
export async function pullCloudSync(
  masterKey: string,
  baseData?: RebornLocalData,
): Promise<{
  exists: boolean;
  payload?: SyncPayload;
  updatedAt?: number;
  deviceLabel?: string;
  provider: 'reborn' | 'evolved';
}> {
  if (isRebornMasterKey(masterKey)) {
    const vaultId = await rebornVaultId(masterKey);
    const res = await fetch(`${API_BASE}/api/sync/reborn/${vaultId}`);
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      data?: { exists?: boolean; vault?: Record<string, string> };
    };
    if (!res.ok || !json.ok) {
      throw new Error(json.error ?? 'Ошибка загрузки из облака ЕТИС REBORN');
    }
    const rawVault = json.data?.vault;
    if (!json.data?.exists || !rawVault || typeof rawVault.vaultSalt !== 'string') {
      return { exists: false, provider: 'reborn' };
    }

    const saltBytes = base64ToUint8(rawVault.vaultSalt);
    const aesKey = await rebornDeriveAesKey(masterKey, saltBytes);
    const plain: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawVault)) {
      if (k === 'vaultSalt' || k === 'writeToken' || typeof v !== 'string') continue;
      try {
        plain[k] = await rebornDecryptWithKey(v, aesKey);
      } catch {
        // ignore undecryptable field
      }
    }

    if (Object.keys(plain).length === 0) {
      throw new Error('Не удалось расшифровать сейф ЕТИС REBORN — проверьте ключ');
    }

    const fallbackBase: RebornLocalData =
      baseData ?? {
        settings: {
          theme: 'auto',
          themeSwitchMode: 'system',
          oledNight: false,
          manualTheme: 'light',
          themeScheduleStart: '21:00',
          themeScheduleEnd: '07:00',
          accent: DEFAULT_ACCENT_CONFIG,
          glassmorphism: false,
          notificationsEnabled: true,
          notifyMarks: true,
          notifyAnnounces: true,
          notifyReminders: true,
          generateQrCode: true,
          screenshotWatermark: false,
          compactMode: false,
          crashReportsEnabled: true,
          stayLoggedIn: true,
          language: 'ru',
          showOriginalInParens: true,
          showWindows: true,
          showCustomPairWindows: true,
          hideDaysOff: true,
          mergeDaysOff: true,
          dimPastPairs: false,
          datesOnLeft: false,
          showLunchBreak: true,
          showPairTimer: true,
          showSunday: true,
          scheduleViewMode: 'week',
          absoluteScores: false,
          compactMarks: false,
          marksColumns: {
            workType: false,
            controlType: false,
            passScore: false,
            ratingScore: false,
            date: false,
            teacher: false,
          },
          showGpaBadges: true,
        },
        notes: [],
        customPairs: [],
        icsEvents: [],
        externalCalendars: [],
        consultations: [],
        pairOverrides: {},
        importantPairIds: [],
        joinedAt: new Date().toISOString(),
        recoveryKey: masterKey,
        syncEnabled: true,
      };

    const payload = rebornPlainToEvolvedPayload(plain, fallbackBase);
    const ts = Date.now();
    setLastCloudSyncTs(ts);
    return {
      exists: true,
      payload,
      updatedAt: ts,
      deviceLabel: 'ЕТИС REBORN Cloud',
      provider: 'reborn',
    };
  }

  // Cloudflare KV E2EE vault (EVLD-...)
  const vaultId = await deriveVaultId(masterKey);
  const res = await fetch(`${API_BASE}/api/sync/${vaultId}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    data?: { exists: boolean; ciphertext?: string; updatedAt?: number; deviceLabel?: string };
  };
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? `Ошибка загрузки облака (HTTP ${res.status})`);
  }

  if (!json.data?.exists || !json.data.ciphertext) {
    return { exists: false, provider: 'evolved' };
  }

  const payload = await decryptE2EE<SyncPayload>(json.data.ciphertext, masterKey);
  if (json.data.updatedAt) {
    setLastCloudSyncTs(json.data.updatedAt);
  }

  return {
    exists: true,
    payload,
    updatedAt: json.data.updatedAt,
    deviceLabel: json.data.deviceLabel,
    provider: 'evolved',
  };
}
