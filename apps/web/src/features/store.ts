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
  consultations: ConsultationItem[];
  pairOverrides: Record<string, PairOverride>;
}

const STORAGE_KEY = 'etis_evolved_state_v4';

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

  // Оценки
  absoluteScores: false,
  compactMarks: true,
  marksColumns: DEFAULT_MARKS_COLUMNS,
  showGpaBadges: true,
};

const SEED_NOTES: DiaryNote[] = [
  {
    id: 'seed-1',
    subject: 'Научно-исследовательский семинар по экономическим исследованиям',
    pairId: 'demo-p3',
    text: 'Подготовить презентацию и список источников (до 10 слайдов)',
    dueDate: '2026-11-06 16:00',
    done: false,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'seed-2',
    subject: 'Операционные системы (зачёт)',
    text: 'Досдать лабораторную по синхронизации потоков (+3 балла до зачёта)',
    dueDate: '2026-11-10 12:00',
    done: false,
    createdAt: new Date().toISOString(),
  },
];

const SEED_CONSULTATIONS: ConsultationItem[] = [
  {
    id: 'c1',
    teacher: 'Сидорова К. П.',
    department: 'Кафедра ПМИ',
    schedule: 'Вторник, 14:00–15:00',
    room: '302/8',
  },
  {
    id: 'c2',
    teacher: 'Иванов Н. В.',
    department: 'Кафедра ИТ',
    schedule: 'Четверг, 15:15–16:45',
    room: '309/2',
  },
];

export function loadLocalData(): RebornLocalData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        settings: DEFAULT_SETTINGS,
        notes: SEED_NOTES,
        customPairs: [],
        icsEvents: [],
        consultations: SEED_CONSULTATIONS,
        pairOverrides: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<RebornLocalData>;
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
      notes: Array.isArray(parsed.notes) ? parsed.notes : SEED_NOTES,
      customPairs: Array.isArray(parsed.customPairs) ? parsed.customPairs : [],
      icsEvents: Array.isArray(parsed.icsEvents) ? parsed.icsEvents : [],
      consultations: Array.isArray(parsed.consultations)
        ? parsed.consultations
        : SEED_CONSULTATIONS,
      pairOverrides: parsed.pairOverrides ?? {},
    };
  } catch {
    return {
      settings: DEFAULT_SETTINGS,
      notes: SEED_NOTES,
      customPairs: [],
      icsEvents: [],
      consultations: SEED_CONSULTATIONS,
      pairOverrides: {},
    };
  }
}

export function saveLocalData(data: RebornLocalData): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}
