import type { DiaryNote, IPair } from '@etis-pwa/core';
import {
  DEFAULT_ACCENT_CONFIG,
  type AccentConfig,
  type ThemeMode,
  type ThemeSwitchMode,
} from './theme';
import type { ImportedCalendarEvent } from './ics';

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
  quickLogin: boolean;
  compactMode: boolean;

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
  usedEncryption?: boolean;
}

const STORAGE_KEY = 'etis_evolved_state_v4';

export function generateRecoveryKey(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
  return `EVLD-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}`;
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
  oledNight: true,
  manualTheme: 'light',
  themeScheduleStart: '21:00',
  themeScheduleEnd: '07:00',
  accent: DEFAULT_ACCENT_CONFIG,
  glassmorphism: true,

  // Общие
  notificationsEnabled: true,
  notifyMarks: true,
  notifyAnnounces: true,
  notifyReminders: true,
  generateQrCode: true,
  screenshotWatermark: false,
  quickLogin: true,
  compactMode: false,

  // Расписание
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

  // Оценки
  absoluteScores: false,
  compactMarks: true,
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
    recoveryKey: generateRecoveryKey(),
    syncEnabled: true,
    syncPreferences: DEFAULT_SYNC_PREFS,
    usedEncryption: false,
  };
}

export function loadLocalData(): RebornLocalData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createFreshData();
    }
    const parsed = JSON.parse(raw) as Partial<RebornLocalData>;
    // Очищаем устаревшие демо-заглушки из ранних версий, если они остались
    const cleanNotes = Array.isArray(parsed.notes)
      ? parsed.notes.filter((n) => n.id !== 'seed-1' && n.id !== 'seed-2')
      : [];
    const cleanConsultations = Array.isArray(parsed.consultations)
      ? parsed.consultations.filter(
          (c) => !(c.id === 'c1' && c.teacher === 'Сидорова К. П.') && !(c.id === 'c2' && c.teacher === 'Иванов Н. В.'),
        )
      : [];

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
      recoveryKey: parsed.recoveryKey || generateRecoveryKey(),
      syncEnabled: parsed.syncEnabled ?? true,
      syncPreferences: {
        ...DEFAULT_SYNC_PREFS,
        ...(parsed.syncPreferences ?? {}),
      },
      usedEncryption: Boolean(parsed.usedEncryption),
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
