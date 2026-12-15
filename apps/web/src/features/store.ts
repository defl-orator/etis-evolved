import type { DiaryNote, IPair } from '@etis-pwa/core';
import {
  DEFAULT_ACCENT_CONFIG,
  type AccentConfig,
  type ThemeMode,
  type ThemeSwitchMode,
} from './theme';
import type { ImportedCalendarEvent } from './ics';

export type AppLanguage = 'ru' | 'en' | 'es' | 'zh' | 'ar';

export interface MarksColumnsConfig {
  workType: boolean;
  controlType: boolean;
  passScore: boolean;
  ratingScore: boolean;
  date: boolean;
  teacher: boolean;
}

export interface RebornSettings {
  // Внешний вид
  theme: ThemeMode;
  themeSwitchMode: ThemeSwitchMode;
  oledNight: boolean;
  manualTheme: 'light' | 'dark';
  themeScheduleStart: string;
  themeScheduleEnd: string;
  accent: AccentConfig;
  glassmorphism: boolean;

  // Общие
  notificationsEnabled: boolean;
  notifyMarks: boolean;
  notifyAnnounces: boolean;
  notifyReminders: boolean;
  generateQrCode: boolean;
  screenshotWatermark: boolean;
  compactMode: boolean;
  crashReportsEnabled: boolean;
  stayLoggedIn: boolean;
  language: AppLanguage;
  showOriginalInParens: boolean;

  // Расписание
  showWindows: boolean;
  showCustomPairWindows: boolean;
  hideDaysOff: boolean;
  mergeDaysOff: boolean;
  dimPastPairs: boolean;
  datesOnLeft: boolean;
  showLunchBreak: boolean;
  showPairTimer: boolean;
  showSunday: boolean;
  scheduleViewMode: 'week' | 'day';

  // Оценки
  absoluteScores: boolean;
  compactMarks: boolean;
  marksColumns: MarksColumnsConfig;
  showGpaBadges: boolean;
}

export interface CustomPairItem {
  id: string;
  weekday: string;
  addedWeek?: number;
  recurrence?: 'once' | 'every' | 'biweekly';
  pair: IPair;
}

export interface ConsultationItem {
  id: string;
  teacher: string;
  department: string;
  schedule: string;
  room: string;
  tabName?: string;
  email?: string;
  note?: string;
  sourceUrl?: string;
  isActive?: boolean;
}

export interface ExternalCalendarSource {
  id: string;
  url: string;
  color: string;
  count: number;
}

export interface SyncPreferences {
  customPairs: boolean;
  notes: boolean;
  diary: boolean;
  theme: boolean;
  uiSettings: boolean;
  marksHistory: boolean;
  consultations: boolean;
  externalCalendars: boolean;
  weeklyHistory: boolean;
}

export interface SyncDeviceMeta {
  name: string;
  os: string;
  added: number;
  lastActive: number;
  client?: 'evolved' | 'reborn';
}

export interface SyncMeta {
  devices?: Record<string, SyncDeviceMeta>;
  removed?: Record<string, number>;
}

export interface NotificationHistoryItem {
  id: string;
  title: string;
  subject?: string;
  body?: string;
  subtitle?: string;
  type?: 'info' | 'success' | 'warning' | 'error';
  icon?: string;
  targetUrl?: string;
  timestamp: number;
  read?: boolean;
}

export interface CloudSyncCounts {
  cp?: number;
  notes?: number;
  grades?: number;
  cons?: number;
  weekly?: number;
  themeSig?: string;
  timeSpentMin?: number;
  cals?: number;
  gpa?: string;
  notifs?: number;
}

export interface PairOverride {
  subject?: string;
  teacher?: string;
  audience?: string;
  timeStart?: string;
  timeEnd?: string;
}

export interface RebornLocalData {
  settings: RebornSettings;
  notes: DiaryNote[];
  customPairs: CustomPairItem[];
  icsEvents: ImportedCalendarEvent[];
  externalCalendars?: ExternalCalendarSource[];
  consultations: ConsultationItem[];
  consultationTabsHidden?: string[];
  pairOverrides: Record<string, PairOverride>;
  importantPairIds: string[];
  joinedAt: string;
  recoveryKey: string;
  syncEnabled: boolean;
  syncPreferences?: SyncPreferences;
  syncMeta?: SyncMeta;
  cloudCounts?: CloudSyncCounts;
  usedEncryption?: boolean;

  // Дополнительные синхронизируемые данные 1-в-1 с ЕТИС REBORN
  gradesSnapshot?: Record<string, number | string>;
  weeklyPairsHistory?: Record<string, number>;
  diplomaGpa?: string | null;
  notificationsHistory?: NotificationHistoryItem[];
  timeSpentSec?: number;
  autoPrefetchAll?: boolean;
}

const STORAGE_KEY = 'etis_evolved_state_v4';

export function generateRecoveryKey(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.getRandomValues(new Uint8Array(25));
  let res = '';
  for (let i = 0; i < 25; i++) {
    if (i > 0 && i % 5 === 0) res += '-';
    res += chars[bytes[i] % chars.length];
  }
  return res;
}

export const DEFAULT_MARKS_COLUMNS: MarksColumnsConfig = {
  workType: false,
  controlType: false,
  passScore: false,
  ratingScore: false,
  date: false,
  teacher: false,
};

export const DEFAULT_SETTINGS: RebornSettings = {
  // Внешний вид
  theme: 'auto',
  themeSwitchMode: 'system',
  oledNight: false,
  manualTheme: 'light',
  themeScheduleStart: '21:00',
  themeScheduleEnd: '07:00',
  accent: DEFAULT_ACCENT_CONFIG,
  glassmorphism: false,

  // Общие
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

  // Расписание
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

  // Оценки
  absoluteScores: false,
  compactMarks: false,
  marksColumns: DEFAULT_MARKS_COLUMNS,
  showGpaBadges: true,
};

export const DEFAULT_SYNC_PREFS: SyncPreferences = {
  customPairs: true,
  notes: true,
  diary: true,
  theme: true,
  uiSettings: true,
  marksHistory: true,
  consultations: true,
  externalCalendars: true,
  weeklyHistory: true,
};

function createFreshData(): RebornLocalData {
  return {
    settings: DEFAULT_SETTINGS,
    notes: [],
    customPairs: [],
    icsEvents: [],
    externalCalendars: [],
    consultations: [],
    consultationTabsHidden: [],
    pairOverrides: {},
    importantPairIds: [],
    joinedAt: new Date().toISOString(),
    recoveryKey: '',
    syncEnabled: false,
    syncPreferences: DEFAULT_SYNC_PREFS,
    syncMeta: {},
    cloudCounts: {},
    usedEncryption: false,
    gradesSnapshot: {},
    weeklyPairsHistory: {},
    diplomaGpa: null,
    notificationsHistory: [],
    timeSpentSec: 0,
  };
}

export function loadLocalData(): RebornLocalData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createFreshData();
    }
    const parsed = JSON.parse(raw) as Partial<RebornLocalData>;
    const cleanNotes = Array.isArray(parsed.notes)
      ? parsed.notes.filter((n) => n.id !== 'seed-1' && n.id !== 'seed-2')
      : [];
    const cleanConsultations = Array.isArray(parsed.consultations)
      ? parsed.consultations.filter(
          (c) => !(c.id === 'c1' && c.teacher === 'Сидорова К. П.') && !(c.id === 'c2' && c.teacher === 'Иванов Н. В.'),
        )
      : [];

    const hasKey = typeof parsed.recoveryKey === 'string' && parsed.recoveryKey.trim().length > 0;
    const syncEnabled = Boolean(parsed.syncEnabled && hasKey);

    return {
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
        accent: {
          ...DEFAULT_ACCENT_CONFIG,
          ...(parsed.settings?.accent ?? {}),
        },
        marksColumns: {
          ...DEFAULT_MARKS_COLUMNS,
          ...(parsed.settings?.marksColumns ?? {}),
        },
      },
      notes: cleanNotes,
      customPairs: Array.isArray(parsed.customPairs) ? parsed.customPairs : [],
      icsEvents: Array.isArray(parsed.icsEvents) ? parsed.icsEvents : [],
      externalCalendars: Array.isArray(parsed.externalCalendars) ? parsed.externalCalendars : [],
      consultations: cleanConsultations,
      consultationTabsHidden: Array.isArray(parsed.consultationTabsHidden)
        ? parsed.consultationTabsHidden
        : [],
      pairOverrides: parsed.pairOverrides ?? {},
      importantPairIds: Array.isArray(parsed.importantPairIds) ? parsed.importantPairIds : [],
      joinedAt: parsed.joinedAt || new Date().toISOString(),
      recoveryKey: syncEnabled ? (parsed.recoveryKey ?? '') : '',
      syncEnabled,
      syncPreferences: {
        ...DEFAULT_SYNC_PREFS,
        ...(parsed.syncPreferences ?? {}),
      },
      syncMeta: parsed.syncMeta ?? {},
      cloudCounts: parsed.cloudCounts ?? {},
      usedEncryption: Boolean(parsed.usedEncryption),
      gradesSnapshot: parsed.gradesSnapshot ?? {},
      weeklyPairsHistory: parsed.weeklyPairsHistory ?? {},
      diplomaGpa: parsed.diplomaGpa ?? null,
      notificationsHistory: Array.isArray(parsed.notificationsHistory) ? parsed.notificationsHistory : [],
      timeSpentSec: typeof parsed.timeSpentSec === 'number' ? parsed.timeSpentSec : 0,
    };
  } catch {
    return createFreshData();
  }
}

export function saveLocalData(data: RebornLocalData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}
