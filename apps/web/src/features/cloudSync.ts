import { decryptE2EE, encryptE2EE } from './crypto';
import type { RebornLocalData, RebornSettings } from './store';
import { DEFAULT_ACCENT_CONFIG } from './theme';

const API_BASE = import.meta.env.VITE_API_URL ?? '';
const LAST_SYNC_TS_KEY = 'etis_evolved_last_cloud_sync_ts';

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

/**
 * Определяет, является ли мастер-ключ ключом формата ЕТИС REBORN (5×5 блоков XXXXX-XXXXX-XXXXX-XXXXX-XXXXX).
 */
export function isRebornMasterKey(key: string): boolean {
  const trimmed = key.trim().toUpperCase();
  if (!trimmed || trimmed.startsWith('EVLD-')) return false;
  const clean = trimmed.replace(/[^A-Z0-9]/g, '');
  return clean.length === 25;
}

/**
 * Генерирует новый мастер-ключ, полностью совместимый с ЕТИС REBORN (25 символов 5×5).
 */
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

function getDeviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Mac/i.test(ua)
        ? 'macOS'
        : /Windows/i.test(ua)
          ? 'Windows'
          : 'Web';
  const browser = /Safari/i.test(ua) && !/Chrome/i.test(ua)
    ? 'Safari'
    : /Firefox/i.test(ua)
      ? 'Firefox'
      : /Edg/i.test(ua)
        ? 'Edge'
        : 'Chrome';
  return `${os} · ${browser}`;
}

export function getLastCloudSyncTs(): number {
  const raw = localStorage.getItem(LAST_SYNC_TS_KEY);
  const parsed = raw ? Number(raw) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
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
  consultations: RebornLocalData['consultations'];
  pairOverrides: RebornLocalData['pairOverrides'];
  importantPairIds: RebornLocalData['importantPairIds'];
  joinedAt: string;
}

function safeJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/* ==================== REBORN ↔ EVOLVED DATA TRANSLATION ==================== */
function rebornPlainToEvolvedPayload(
  plain: Record<string, string>,
  base: RebornLocalData,
): SyncPayload {
  const nextSettings: RebornSettings = {
    ...base.settings,
    accent: { ...base.settings.accent },
    marksColumns: { ...base.settings.marksColumns },
  };

  // Тема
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

  // Акцентные цвета (Reborn accent_config)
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

  // Общие настройки (Reborn general_config)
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

  // Важные пары
  const importantPairIds = Array.isArray(safeJson<unknown>(plain.important_pairs, null))
    ? safeJson<string[]>(plain.important_pairs, base.importantPairIds)
    : base.importantPairIds;

  // Задачи дневника (Reborn diary_tasks → Evolved notes)
  let notes = base.notes;
  const rDiary = safeJson<Array<Record<string, any>>>(plain.diary_tasks, []);
  if (Array.isArray(rDiary) && rDiary.length > 0) {
    notes = rDiary.map((t, idx) => ({
      id: String(t.id ?? `reborn-d-${idx}`),
      subject: String(t.subject ?? 'Общее задание'),
      text: String(t.text ?? t.title ?? ''),
      details: t.details ? String(t.details) : undefined,
      dueDate: String(t.dueDate ?? t.deadline ?? 'Без срока'),
      done: Boolean(t.done ?? t.completed),
      createdAt: String(t.createdAt ?? new Date().toISOString()),
    })).filter((n) => n.text);
  }

  // Также проверяем наше поле evolved_snapshot, если ранее сохраняли из EVOLVED
  const evolvedSnap = safeJson<Partial<SyncPayload> | null>(plain.evolved_snapshot, null);
  if (evolvedSnap && evolvedSnap.settings) {
    return {
      settings: { ...nextSettings, ...evolvedSnap.settings },
      notes: evolvedSnap.notes ?? notes,
      customPairs: evolvedSnap.customPairs ?? base.customPairs,
      icsEvents: evolvedSnap.icsEvents ?? base.icsEvents,
      consultations: evolvedSnap.consultations ?? base.consultations,
      pairOverrides: evolvedSnap.pairOverrides ?? base.pairOverrides,
      importantPairIds: evolvedSnap.importantPairIds ?? importantPairIds,
      joinedAt: evolvedSnap.joinedAt ?? base.joinedAt,
    };
  }

  return {
    settings: nextSettings,
    notes,
    customPairs: base.customPairs,
    icsEvents: base.icsEvents,
    consultations: base.consultations,
    pairOverrides: base.pairOverrides,
    importantPairIds,
    joinedAt: base.joinedAt,
  };
}

function evolvedToRebornFields(data: RebornLocalData): Record<string, string> {
  const s = data.settings;
  const themeMode =
    s.themeSwitchMode === 'system'
      ? 'auto'
      : s.themeSwitchMode === 'schedule'
        ? 'schedule'
        : 'manual';

  const lightColors = s.accent.lightColors.map(hexToRebornColor);
  const darkColors = s.accent.darkColors.map(hexToRebornColor);

  const accentConfig = {
    separateThemes: s.accent.separateThemeColors,
    isGradient: s.accent.useGradient,
    isThreeColors: s.accent.threeColors,
    isGlass: s.glassmorphism,
    colors: lightColors,
    light: {
      isGradient: s.accent.useGradient,
      isThreeColors: s.accent.threeColors,
      colors: lightColors,
    },
    dark: {
      isGradient: s.accent.useGradient,
      isThreeColors: s.accent.threeColors,
      colors: darkColors,
    },
  };

  const generalConfig = {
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
  };

  const snapshot: SyncPayload = {
    settings: data.settings,
    notes: data.notes,
    customPairs: data.customPairs,
    icsEvents: data.icsEvents,
    consultations: data.consultations,
    pairOverrides: data.pairOverrides,
    importantPairIds: data.importantPairIds,
    joinedAt: data.joinedAt,
  };

  return {
    theme_mode: themeMode,
    theme: s.manualTheme === 'light' ? 'light' : s.oledNight ? 'night' : 'dark',
    theme_dark_variant: s.oledNight ? 'night' : 'dark',
    theme_schedule_start: s.themeScheduleStart,
    theme_schedule_end: s.themeScheduleEnd,
    accent_config: JSON.stringify(accentConfig),
    general_config: JSON.stringify(generalConfig),
    important_pairs: JSON.stringify(data.importantPairIds),
    diary_tasks: JSON.stringify(data.notes),
    evolved_snapshot: JSON.stringify(snapshot),
  };
}

/**
 * Единая точка выгрузки:
 * - Ключ формата REBORN (5×5) → синхронизирует напрямую с Firebase RTDB ЕТИС REBORN (сохраняя остальные поля Reborn!)
 * - Ключ формата EVOLVED (EVLD-...) → синхронизирует с Cloudflare KV `ETIS_SYNC_KV`
 */
export async function pushCloudSync(
  data: RebornLocalData,
): Promise<{ updatedAt: number; provider: 'reborn' | 'evolved' }> {
  if (isRebornMasterKey(data.recoveryKey)) {
    const vaultId = await rebornVaultId(data.recoveryKey);
    const writeToken = await rebornWriteToken(data.recoveryKey);

    // Скачиваем и расшифровываем существующие поля Reborn, чтобы ничего не затереть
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

    const mergedPlain = { ...existingPlain, ...evolvedToRebornFields(data) };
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
    return { updatedAt: ts, provider: 'reborn' };
  }

  // Cloudflare KV E2EE vault (EVLD-...)
  const vaultId = await deriveVaultId(data.recoveryKey);
  const writeToken = await deriveWriteToken(data.recoveryKey);

  const payload: SyncPayload = {
    settings: data.settings,
    notes: data.notes,
    customPairs: data.customPairs,
    icsEvents: data.icsEvents,
    consultations: data.consultations,
    pairOverrides: data.pairOverrides,
    importantPairIds: data.importantPairIds,
    joinedAt: data.joinedAt,
  };

  const ciphertext = await encryptE2EE(payload, data.recoveryKey);
  const updatedAt = Date.now();

  const res = await fetch(`${API_BASE}/api/sync/${vaultId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writeToken,
      ciphertext,
      updatedAt,
      deviceLabel: getDeviceLabel(),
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
  return { updatedAt: finalTs, provider: 'evolved' };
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

    const fallbackBase = baseData ?? ({
      settings: {
        theme: 'auto',
        themeSwitchMode: 'system',
        oledNight: true,
        manualTheme: 'light',
        themeScheduleStart: '21:00',
        themeScheduleEnd: '07:00',
        accent: DEFAULT_ACCENT_CONFIG,
        glassmorphism: true,
        notificationsEnabled: true,
        notifyMarks: true,
        notifyAnnounces: true,
        notifyReminders: true,
        generateQrCode: true,
        screenshotWatermark: false,
        quickLogin: true,
        compactMode: false,
        showWindows: true,
        showCustomPairWindows: true,
        hideDaysOff: false,
        mergeDaysOff: true,
        dimPastPairs: false,
        datesOnLeft: false,
        showLunchBreak: true,
        showPairTimer: true,
        showSunday: true,
        scheduleViewMode: 'week',
        absoluteScores: false,
        compactMarks: true,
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
      consultations: [],
      pairOverrides: {},
      importantPairIds: [],
      joinedAt: new Date().toISOString(),
      recoveryKey: masterKey,
      syncEnabled: true,
    } as RebornLocalData);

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
