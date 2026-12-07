import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  Bell,
  BellRinging,
  CalendarBlank,
  CalendarDots,
  CaretLeft,
  CaretRight,
  ChartPieSlice,
  ChatCenteredText,
  Check,
  Clock,
  Coffee,
  DotsThree,
  Export,
  ForkKnife,
  Globe,
  Headset,
  Hourglass,
  MapPin,
  PencilSimple,
  PlayCircle,
  Plus,
  PlusCircle,
  ShareNetwork,
  SpinnerGap,
  User,
  X,
} from '@phosphor-icons/react';
import type { DiaryNote, IPair, ITimeTable, ITimeTableDay } from '@etis-pwa/core';
import type {
  ConsultationItem,
  CustomPairItem,
  PairOverride,
  RebornSettings,
} from '../features/store';
import { getConsultationPairsForDay } from '../features/consultationsSchedule';
import { icsEventOccursOnDate, type ImportedCalendarEvent } from '../features/ics';
import { useCenterActiveTab } from '../features/centerActiveTab';
import { useI18n, useTranslateBatch } from '../features/i18n';
import { RebornEmptyState } from './RebornEmptyState';

export type TimetableModalType =
  | 'consultations'
  | 'sync'
  | 'summary'
  | 'share'
  | 'detailed'
  | 'custom-pair'
  | 'bells'
  | 'feedback';

interface TimetableViewProps {
  timetable: ITimeTable;
  selectedWeek: number;
  actualCurrentWeek?: number;
  onSelectWeek: (week: number) => void;
  isWeekFetching: boolean;
  settings: RebornSettings;
  onUpdateSettings: (patch: Partial<RebornSettings>) => void;
  notes: DiaryNote[];
  customPairs: CustomPairItem[];
  icsEvents: ImportedCalendarEvent[];
  consultations?: ConsultationItem[];
  consultationTabsHidden?: string[];
  pairOverrides: Record<string, PairOverride>;
  importantPairIds: string[];
  onToggleImportantPair: (pairId: string) => void;
  onOpenTimetableModal: (modal: TimetableModalType, shareWeekday?: string) => void;
  onOpenPairModal: (pair: IPair, dayIso?: string) => void;
  onOpenSubjectInfo: (pair: IPair) => void;
  onOpenTeacherTimetable?: (teacherName: string) => void;
  onOpenAudienceTimetable?: (audience: string, building?: string) => void;
  onOpenEval?: (url: string, title: string, subtitle?: string) => void;
}

interface DisplayDayGroup {
  key: string;
  weekday: string;
  title: string;
  startDateLabel: string;
  dateLabel: string;
  isoDate?: string;
  endIsoDate?: string;
  isToday?: boolean;
  isDaysOff: boolean;
  daysCount: number;
  mergedWeekdays: string[];
  pairs: IPair[];
}

function toMins(hm: string): number {
  const m = hm.match(/(\d{1,2}):(\d{2})/);
  if (!m) return -1;
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
}

function formatDuration(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  if (safe < 60) return `${safe} м`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m > 0 ? `${h} ч ${m} м` : `${h} ч`;
}

function formatMinutesFull(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  const pluralMin = (n: number) => {
    const mod100 = n % 100;
    const mod10 = n % 10;
    if (mod100 >= 11 && mod100 <= 14) return 'минут';
    if (mod10 === 1) return 'минуту';
    if (mod10 >= 2 && mod10 <= 4) return 'минуты';
    return 'минут';
  };
  if (safe < 60) return `${safe} ${pluralMin(safe)}`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m > 0 ? `${h} ч ${m} ${pluralMin(m)}` : `${h} ч`;
}

function getTodayIso(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Форматирует объединённый диапазон дат выходных (точно как в ETIS Reborn days-off.js):
 * - В одном месяце: "7–9 сентября"
 * - Через границу месяца: "30 ноября – 5 декабря"
 */
const RU_MONTH_NUM: Record<string, string> = {
  января: '01',
  февраля: '02',
  марта: '03',
  апреля: '04',
  мая: '05',
  июня: '06',
  июля: '07',
  августа: '08',
  сентября: '09',
  октября: '10',
  ноября: '11',
  декабря: '12',
};

function formatMergedDateRange(startDateStr: string, endDateStr: string): string {
  if (!startDateStr || !endDateStr) return startDateStr || endDateStr || '';
  if (startDateStr === endDateStr) return startDateStr;

  const s1 = startDateStr.replace(/\s*г\.?$/i, '').trim();
  const s2 = endDateStr.replace(/\s*г\.?$/i, '').trim();

  const textRegex = /^(\d{1,2})\s+([а-яёА-ЯЁ]+)(?:\s+(\d{4}))?/i;
  const m1 = s1.match(textRegex);
  const m2 = s2.match(textRegex);

  if (m1 && m2) {
    const d1 = m1[1];
    const month1 = m1[2];
    const d2 = m2[1];
    const month2 = m2[2];
    const y2 = m2[3] || m1[3] || '';

    if (month1.toLowerCase() === month2.toLowerCase()) {
      return `${d1}–${d2} ${month1}${y2 ? ' ' + y2 : ''}`;
    }
    const mm1 = RU_MONTH_NUM[month1.toLowerCase()];
    const mm2 = RU_MONTH_NUM[month2.toLowerCase()];
    if (mm1 && mm2) {
      return `${Number.parseInt(d1, 10)}.${mm1}-${Number.parseInt(d2, 10)}.${mm2}`;
    }
    return `${d1} ${month1} – ${d2} ${month2}${y2 ? ' ' + y2 : ''}`;
  }

  const numRegex = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/;
  const n1 = s1.match(numRegex);
  const n2 = s2.match(numRegex);
  if (n1 && n2) {
    if (n1[2] === n2[2]) {
      return `${Number.parseInt(n1[1], 10)}–${Number.parseInt(n2[1], 10)}.${n1[2]}${n2[3] ? '.' + n2[3] : ''}`;
    }
    return `${Number.parseInt(n1[1], 10)}.${n1[2]}-${Number.parseInt(n2[1], 10)}.${n2[2]}`;
  }

  return `${s1} – ${s2}`;
}

function getWindowBetween(prev: IPair, next: IPair, includeCustom: boolean): number {
  if (prev.position > 0 && next.position > 0) {
    if (next.position > prev.position + 1) {
      return next.position - prev.position - 1;
    }
    return 0;
  }
  if (!includeCustom) return 0;
  const prevEnd = toMins(prev.timeEnd);
  const nextStart = toMins(next.timeStart);
  if (prevEnd > 0 && nextStart > prevEnd) {
    const gap = nextStart - prevEnd;
    if (gap >= 75) {
      return Math.max(1, Math.round(gap / 105));
    }
  }
  return 0;
}

function hasLunchBetween(prev: IPair | null, next: IPair): boolean {
  if (!prev) return false;
  if (prev.position > 0 && next.position > 0) {
    return prev.position <= 3 && next.position >= 4;
  }
  const prevEnd = toMins(prev.timeEnd);
  const nextStart = toMins(next.timeStart);
  return prevEnd > 0 && prevEnd <= 13 * 60 + 10 && nextStart >= 13 * 60 + 25;
}

function resolveEvalUrl(raw: string): string {
  return raw.startsWith('http')
    ? raw
    : `https://student.psu.ru/pls/stu_cus_et/${raw.replace(/^\/+/, '')}`;
}

export function TimetableView({
  timetable,
  selectedWeek,
  actualCurrentWeek,
  onSelectWeek,
  isWeekFetching,
  settings,
  onUpdateSettings,
  notes,
  customPairs,
  icsEvents,
  consultations = [],
  consultationTabsHidden = [],
  pairOverrides,
  importantPairIds,
  onToggleImportantPair,
  onOpenTimetableModal,
  onOpenPairModal,
  onOpenSubjectInfo,
  onOpenTeacherTimetable,
  onOpenAudienceTimetable,
  onOpenEval,
}: TimetableViewProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [chooseDayModal, setChooseDayModal] = useState<string[] | null>(null);
  const [monthCalOpen, setMonthCalOpen] = useState(false);
  const [monthCalView, setMonthCalView] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const pendingSelectIsoRef = useRef<string | null>(null);
  const [moreStatus, setMoreStatus] = useState<'idle' | 'loading' | 'done'>('idle');
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(() => {
    const idx = timetable.days.findIndex((d) => d.isToday);
    return idx >= 0 ? idx : 0;
  });
  const {
    lang,
    t,
    translateWeekday,
    translateDateLabel,
    translatePairShortType,
    formatPersonName,
    getTranslated,
  } = useI18n();

  const translatablePairSubjects = useMemo(
    () =>
      timetable.days.flatMap((d) => d.pairs.map((p) => p.subject)).concat(
        customPairs.map((c) => c.pair.subject),
      ),
    [timetable, customPairs],
  );
  useTranslateBatch(translatablePairSubjects);

  const [now, setNow] = useState(() => new Date());
  const prevFetchingRef = useRef(false);
  const weekCapsuleRef = useRef<HTMLDivElement | null>(null);
  const hasCenteredWeekRef = useRef(false);
  const daysContainerRef = useRef<HTMLDivElement | null>(null);
  const dayTabsRef = useCenterActiveTab([selectedDayIndex, settings.scheduleViewMode]);
  const pairLookupRef = useRef<Map<string, { pair: IPair; dayIso?: string }>>(new Map());
  const callbacksRef = useRef({
    onOpenPairModal,
    onToggleImportantPair,
    onOpenTimetableModal,
    onOpenEval,
  });
  callbacksRef.current = {
    onOpenPairModal,
    onToggleImportantPair,
    onOpenTimetableModal,
    onOpenEval,
  };

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const pending = pendingSelectIsoRef.current;
    if (pending) {
      let idx = enrichedDays.findIndex((d) => d.isoDate === pending);
      if (idx < 0) {
        const m = pending.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (m) {
          const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
          const targetDow = (dt.getDay() + 6) % 7;
          idx = Math.min(targetDow, Math.max(0, enrichedDays.length - 1));
        }
      }
      if (idx >= 0) {
        setSelectedDayIndex(idx);
        pendingSelectIsoRef.current = null;
        return;
      }
    }
    const todayIdx = enrichedDays.findIndex((d) => d.isToday);
    if (todayIdx >= 0) setSelectedDayIndex(todayIdx);
    else setSelectedDayIndex(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timetable.week]);

  useEffect(() => {
    if (isWeekFetching) {
      setMenuOpen(false);
      setMoreStatus('loading');
      prevFetchingRef.current = true;
    } else if (prevFetchingRef.current) {
      prevFetchingRef.current = false;
      setMoreStatus('done');
      const t = window.setTimeout(() => setMoreStatus('idle'), 750);
      return () => window.clearTimeout(t);
    }
  }, [isWeekFetching]);

  const todayIso = getTodayIso(now);
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const weeks = useMemo(() => {
    const arr: number[] = [];
    for (let w = timetable.weekInfo.first; w <= timetable.weekInfo.last; w++) {
      arr.push(w);
    }
    return arr;
  }, [timetable.weekInfo]);

  // Автоматическое центрирование активной недели в капсуле (как в ЕТИС REBORN!)
  useEffect(() => {
    const container = weekCapsuleRef.current;
    if (!container) return;
    const raf = window.requestAnimationFrame(() => {
      const activeBtn = container.querySelector<HTMLElement>('.week-btn.active');
      if (!activeBtn) return;
      const containerRect = container.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      const delta =
        btnRect.left -
        containerRect.left -
        container.clientWidth / 2 +
        btnRect.width / 2;
      const targetLeft = Math.max(0, container.scrollLeft + delta);
      container.scrollTo({
        left: targetLeft,
        behavior: hasCenteredWeekRef.current ? 'smooth' : 'auto',
      });
      hasCenteredWeekRef.current = true;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selectedWeek, weeks.length]);

  const enrichedDays = useMemo<ITimeTableDay[]>(() => {
    const baseDays = [...timetable.days];
    const hasSunday = baseDays.some((d) => d.weekday.toLowerCase().includes('воскрес'));

    if (settings.showSunday && !hasSunday) {
      // Синтезируем карточку воскресенья на основе субботы (или последнего дня недели + 1 день)
      const MONTHS_GEN = [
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
      ];
      let sundayIso: string | undefined;
      let sundayDateLabel = '';
      const lastWithIso = [...baseDays].reverse().find((d) => d.isoDate);
      if (lastWithIso?.isoDate) {
        const m = lastWithIso.isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (m) {
          const baseDate = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
          const dayOfWeek = baseDate.getDay(); // 0=Sun..6=Sat
          const addDays = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
          const sun = new Date(
            baseDate.getFullYear(),
            baseDate.getMonth(),
            baseDate.getDate() + addDays,
          );
          sundayIso = `${sun.getFullYear()}-${String(sun.getMonth() + 1).padStart(2, '0')}-${String(sun.getDate()).padStart(2, '0')}`;
          sundayDateLabel = `${sun.getDate()} ${MONTHS_GEN[sun.getMonth()]}`;
        }
      }
      baseDays.push({
        weekday: 'Воскресенье',
        dateLabel: sundayDateLabel,
        isoDate: sundayIso,
        isToday: Boolean(sundayIso && sundayIso === todayIso),
        pairs: [],
      });
    }

    return baseDays
      .filter((day) => settings.showSunday || !day.weekday.toLowerCase().includes('воскрес'))
      .map((day) => {
        const extraCustom = customPairs
          .filter((c) => {
            if (c.weekday !== day.weekday) return false;
            const rec = c.recurrence ?? 'every';
            if (rec === 'once') {
              return c.addedWeek === undefined || c.addedWeek === timetable.week;
            }
            if (rec === 'biweekly') {
              return (
                c.addedWeek === undefined ||
                (timetable.week >= c.addedWeek && (timetable.week - c.addedWeek) % 2 === 0)
              );
            }
            return true;
          })
          .map((c) => c.pair);
        const extraIcs = icsEvents
          .filter((e) => icsEventOccursOnDate(e, day.isoDate, day.weekday))
          .map((e) => e.pair);
        const extraConsultations = getConsultationPairsForDay(
          consultations,
          consultationTabsHidden,
          timetable.week,
          day.weekday,
        );

        // Числовая сортировка по минутам начала пары (устраняет баг "11:30" раньше "9:45")
        const merged = [...day.pairs, ...extraCustom, ...extraIcs, ...extraConsultations]
          .map((p) => {
            const ov = pairOverrides[p.id];
            return ov ? { ...p, ...ov } : p;
          })
          .sort((a, b) => {
            const ma = toMins(a.timeStart);
            const mb = toMins(b.timeStart);
            if (ma >= 0 && mb >= 0 && ma !== mb) return ma - mb;
            return (a.position || 99) - (b.position || 99);
          });

        return { ...day, pairs: merged };
      });
  }, [
    timetable.days,
    timetable.week,
    customPairs,
    icsEvents,
    consultations,
    consultationTabsHidden,
    pairOverrides,
    settings.showSunday,
    todayIso,
  ]);

  const displayDays = useMemo<DisplayDayGroup[]>(() => {
    if (settings.scheduleViewMode === 'day') {
      const target = enrichedDays[Math.min(selectedDayIndex, Math.max(0, enrichedDays.length - 1))];
      if (!target) return [];
      return [
        {
          key: `${target.weekday}-${target.dateLabel}`,
          weekday: target.weekday,
          title: target.weekday,
          startDateLabel: target.dateLabel,
          dateLabel: target.dateLabel,
          isoDate: target.isoDate,
          isToday: target.isToday,
          isDaysOff: target.pairs.length === 0,
          daysCount: 1,
          mergedWeekdays: [target.weekday],
          pairs: target.pairs,
        },
      ];
    }

    const result: DisplayDayGroup[] = [];
    for (const day of enrichedDays) {
      const isOff = day.pairs.length === 0;
      if (settings.hideDaysOff && isOff) {
        continue;
      }
      const prev = result[result.length - 1];

      if (settings.mergeDaysOff && isOff && prev?.isDaysOff) {
        prev.title = `${prev.title.split('–')[0]}–${day.weekday}`;
        prev.dateLabel = formatMergedDateRange(prev.startDateLabel, day.dateLabel);
        prev.endIsoDate = day.isoDate ?? prev.endIsoDate;
        prev.isToday = Boolean(prev.isToday || day.isToday);
        prev.daysCount += 1;
        prev.mergedWeekdays.push(day.weekday);
      } else {
        result.push({
          key: `${day.weekday}-${day.dateLabel}`,
          weekday: day.weekday,
          title: day.weekday,
          startDateLabel: day.dateLabel,
          dateLabel: day.dateLabel,
          isoDate: day.isoDate,
          endIsoDate: day.isoDate,
          isToday: day.isToday,
          isDaysOff: isOff,
          daysCount: 1,
          mergedWeekdays: [day.weekday],
          pairs: day.pairs,
        });
      }
    }
    return result;
  }, [
    enrichedDays,
    selectedDayIndex,
    settings.scheduleViewMode,
    settings.mergeDaysOff,
    settings.hideDaysOff,
  ]);

  // Интерактивные свайпы карточек дней и строк пар на мобильных (как в ЕТИС REBORN: сдвиг за пальцем + пузырь + отдача)
  useEffect(() => {
    const container = daysContainerRef.current;
    if (!container) return;

    const SWIPE_ICONS: Record<string, string> = {
      note: '<svg viewBox="0 0 256 256" width="24" height="24" fill="currentColor"><path d="M227.31,73.37,182.63,28.68a16,16,0,0,0-22.63,0L36.69,152A15.86,15.86,0,0,0,32,163.31V208a16,16,0,0,0,16,16H92.69A15.86,15.86,0,0,0,104,219.31L227.31,96a16,16,0,0,0,0-22.63ZM92.69,208H48V163.31l88-88L180.69,120ZM192,108.68,147.31,64l24-24L216,84.68Z"/></svg>',
      important: '<svg viewBox="0 0 256 256" width="24" height="24" fill="currentColor"><path d="M221.8,175.94C216.25,166.38,208,139.33,208,104a80,80,0,1,0-160,0c0,35.34-8.26,62.38-13.81,71.94A16,16,0,0,0,48,200H88.81a40,40,0,0,0,78.38,0H208a16,16,0,0,0,13.8-24.06ZM128,216a24,24,0,0,1-22.62-16h45.24A24,24,0,0,1,128,216ZM48,184c7.7-13.24,16-43.92,16-80a64,64,0,1,1,128,0c0,36.05,8.28,66.73,16,80Z"/></svg>',
      eval: '<svg viewBox="0 0 256 256" width="24" height="24" fill="currentColor"><path d="M234.29,114.85l-45,38.83L203,211.75a16.4,16.4,0,0,1-24.5,17.82L128,198.49,77.47,229.57A16.4,16.4,0,0,1,53,211.75l13.76-58.07-45-38.83A16.46,16.46,0,0,1,31.08,86l59-4.76,22.76-55.08a16.36,16.36,0,0,1,30.27,0l22.75,55.08,59,4.76a16.46,16.46,0,0,1,9.37,28.86Z"/></svg>',
      share: '<svg viewBox="0 0 256 256" width="24" height="24" fill="currentColor"><path d="M216,112v96a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V112A16,16,0,0,1,56,96H80a8,8,0,0,1,0,16H56v96H200V112H176a8,8,0,0,1,0-16h24A16,16,0,0,1,216,112ZM93.66,69.66,120,43.31V136a8,8,0,0,0,16,0V43.31l26.34,26.35a8,8,0,0,0,11.32-11.32l-40-40a8,8,0,0,0-11.32,0l-40,40A8,8,0,0,0,93.66,69.66Z"/></svg>',
      add: '<svg viewBox="0 0 256 256" width="24" height="24" fill="currentColor"><path d="M224,128a8,8,0,0,1-8,8H136v80a8,8,0,0,1-16,0V136H40a8,8,0,0,1,0-16h80V40a8,8,0,0,1,16,0v80h80A8,8,0,0,1,224,128Z"/></svg>',
    };

    let bubble = document.getElementById('swipe-action-bubble');
    if (!bubble) {
      bubble = document.createElement('div');
      bubble.id = 'swipe-action-bubble';
      document.body.appendChild(bubble);
    }

    let startX = 0;
    let startY = 0;
    let currentTarget: HTMLElement | null = null;
    let originalRect: { top: number; left: number; right: number; height: number } | null = null;
    let targetType: '' | 'row' | 'day' = '';
    let isSwiping = false;
    let isScrollDetermined = false;
    let swipeAction: '' | 'note' | 'important' | 'eval' | 'share' | 'add' = '';
    let lastDiffX = 0;
    let clickPrevented = false;
    let vibrated = false;
    const THRESHOLD = 65;

    const onTouchStart = (e: TouchEvent) => {
      if (window.innerWidth > 960 && !window.matchMedia('(pointer: coarse)').matches) return;
      const rawTarget = e.target as HTMLElement | null;
      if (!rawTarget) return;
      if (rawTarget.closest('button, input, textarea, select, a')) return;

      const touch = e.touches[0];
      if (!touch) return;
      startX = touch.clientX;
      startY = touch.clientY;
      isSwiping = false;
      isScrollDetermined = false;
      swipeAction = '';
      lastDiffX = 0;
      clickPrevented = false;
      vibrated = false;
      currentTarget = null;
      originalRect = null;
      targetType = '';

      const row = rawTarget.closest('.pair-row') as HTMLElement | null;
      const dayCard = rawTarget.closest('.day-card') as HTMLElement | null;

      if (row) {
        currentTarget = row;
        targetType = 'row';
        const r = row.getBoundingClientRect();
        originalRect = { top: r.top, left: r.left, right: r.right, height: r.height };
      } else if (dayCard) {
        currentTarget = dayCard;
        targetType = 'day';
        const r = dayCard.getBoundingClientRect();
        originalRect = { top: r.top, left: r.left, right: r.right, height: r.height };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!currentTarget || !originalRect) return;
      const touch = e.touches[0];
      if (!touch) return;
      const diffX = touch.clientX - startX;
      const diffY = touch.clientY - startY;
      lastDiffX = diffX;

      if (!isScrollDetermined) {
        if (Math.abs(diffX) < 8 && Math.abs(diffY) < 8) return;
        isScrollDetermined = true;
        if (Math.abs(diffY) >= Math.abs(diffX)) {
          currentTarget = null;
          return;
        }
        isSwiping = true;
        clickPrevented = true;
        currentTarget.style.setProperty('transition', 'none', 'important');
        bubble!.className = '';
      }

      if (!isSwiping) return;
      if (e.cancelable) e.preventDefault();

      let nextAction: '' | 'note' | 'important' | 'eval' | 'share' | 'add' = '';
      if (targetType === 'day') {
        if (diffX < 0) {
          nextAction = 'share';
        } else if (diffX > 0) {
          nextAction = 'add';
        }
      } else if (targetType === 'row') {
        if (diffX < 0) {
          nextAction = 'note';
        } else if (diffX > 0) {
          const isPassed = currentTarget.dataset.pairPassed === '1';
          const canEval = currentTarget.dataset.pairEval === '1';
          if (!isPassed) nextAction = 'important';
          else if (canEval) nextAction = 'eval';
          else nextAction = '';
        }
      }

      if (!nextAction) {
        currentTarget.style.setProperty('transform', 'translateX(0px)', 'important');
        bubble!.style.opacity = '0';
        swipeAction = '';
        return;
      }

      if (swipeAction !== nextAction) {
        swipeAction = nextAction;
        bubble!.innerHTML = SWIPE_ICONS[nextAction] ?? '';
      }

      let moveX = diffX;
      if (Math.abs(moveX) > THRESHOLD) {
        moveX = (moveX > 0 ? 1 : -1) * (THRESHOLD + (Math.abs(moveX) - THRESHOLD) * 0.25);
      }
      currentTarget.style.setProperty('transform', `translateX(${moveX}px)`, 'important');

      const rect = currentTarget.getBoundingClientRect();
      bubble!.style.top = `${rect.top + rect.height / 2 - 15}px`;
      if (diffX < 0) {
        bubble!.style.left = `${originalRect.right + moveX / 2 - 15}px`;
      } else {
        bubble!.style.left = `${originalRect.left + moveX / 2 - 15}px`;
      }

      const absDiff = Math.abs(diffX);
      bubble!.style.opacity = absDiff < 18 ? '0' : String(Math.min((absDiff - 18) / 36, 1));

      if (absDiff >= THRESHOLD) {
        bubble!.className = `active-threshold action-${nextAction}`;
        if (!vibrated) {
          vibrated = true;
          navigator.vibrate?.(15);
        }
      } else {
        bubble!.className = '';
        vibrated = false;
      }
    };

    const resetSwipe = (e: TouchEvent) => {
      if (!currentTarget || !isSwiping) {
        currentTarget = null;
        isSwiping = false;
        return;
      }

      const endTouch = e.changedTouches && e.changedTouches[0];
      const endDiffX = endTouch ? endTouch.clientX - startX : lastDiffX;
      const finalDiff = Math.abs(endDiffX) > Math.abs(lastDiffX) ? endDiffX : lastDiffX;
      const target = currentTarget;
      const tType = targetType;
      const action = swipeAction;

      target.style.setProperty(
        'transition',
        'transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
        'important',
      );
      target.style.setProperty('transform', 'translateX(0px)', 'important');
      window.setTimeout(() => {
        target.style.removeProperty('transition');
        target.style.removeProperty('transform');
      }, 320);

      bubble!.style.opacity = '0';
      bubble!.className = '';

      if (clickPrevented) {
        const preventClick = (ev: MouseEvent) => {
          ev.preventDefault();
          ev.stopPropagation();
        };
        window.addEventListener('click', preventClick, true);
        window.setTimeout(() => window.removeEventListener('click', preventClick, true), 200);
      }

      if (Math.abs(finalDiff) >= THRESHOLD && action) {
        const cbs = callbacksRef.current;
        window.setTimeout(() => {
          if (tType === 'day') {
            if (action === 'share') {
              const wd = target.dataset.dayWeekday;
              if (wd) cbs.onOpenTimetableModal('share', wd);
            } else if (action === 'add') {
              const merged = (target.dataset.mergedDays ?? '')
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
              if (merged.length > 1) {
                setChooseDayModal(merged);
              } else {
                cbs.onOpenTimetableModal('custom-pair', merged[0] || target.dataset.dayWeekday);
              }
            }
          } else if (tType === 'row') {
            const pairId = target.dataset.pairId;
            const entry = pairId ? pairLookupRef.current.get(pairId) : undefined;
            if (!entry) return;
            if (action === 'note') {
              cbs.onOpenPairModal(entry.pair, entry.dayIso);
            } else if (action === 'important') {
              cbs.onToggleImportantPair(entry.pair.id);
            } else if (action === 'eval' && entry.pair.evalLink) {
              if (cbs.onOpenEval) {
                cbs.onOpenEval(entry.pair.evalLink, entry.pair.subject, entry.pair.teacher);
              } else {
                window.open(resolveEvalUrl(entry.pair.evalLink), '_blank', 'noopener,noreferrer');
              }
            }
          }
        }, 45);
      }

      currentTarget = null;
      isSwiping = false;
      clickPrevented = false;
      swipeAction = '';
    };

    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', resetSwipe, { passive: true });
    container.addEventListener('touchcancel', resetSwipe, { passive: true });

    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', resetSwipe);
      container.removeEventListener('touchcancel', resetSwipe);
      if (bubble) {
        bubble.style.opacity = '0';
        bubble.className = '';
      }
    };
  }, []);

  // Обновляем карту пар для обработчика свайпов
  pairLookupRef.current.clear();
  for (const d of displayDays) {
    for (const p of d.pairs) {
      pairLookupRef.current.set(p.id, { pair: p, dayIso: d.isoDate });
    }
  }

  const triggerMenu = (modal: TimetableModalType) => {
    setMenuOpen(false);
    onOpenTimetableModal(modal);
  };

  const isBusy = moreStatus !== 'idle';

  const isPairPastLive = (day: DisplayDayGroup, pair: IPair): boolean => {
    if (day.isoDate) {
      if (day.isoDate < todayIso) return true;
      if (day.isoDate > todayIso) return false;
      const endMins = toMins(pair.timeEnd);
      if (endMins > 0) return nowMins >= endMins;
    }
    return Boolean(pair.isPast);
  };

  return (
    <div className="reborn-main">
      <div className="week-bar-unified">
        <div className="week-capsule-inner" ref={weekCapsuleRef}>
          {weeks.map((w, idx) => {
            const isCurrentRealWeek =
              actualCurrentWeek !== undefined
                ? w === actualCurrentWeek
                : w === timetable.weekInfo.selected;
            const isSession = timetable.weekInfo.sessionWeeks?.includes(w);
            const isHoliday = timetable.weekInfo.holidayWeeks?.includes(w);
            const showSep =
              idx > 0 && w !== selectedWeek && weeks[idx - 1] !== selectedWeek;
            return (
              <div key={w} style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                {showSep && <span className="week-sep" />}
                <button
                  className={`week-btn ${w === selectedWeek ? 'active' : ''} ${
                    isCurrentRealWeek && w !== selectedWeek ? 'is-current-week' : ''
                  } ${isSession && w !== selectedWeek ? 'is-session-week' : ''} ${
                    isHoliday && w !== selectedWeek ? 'is-holiday-week' : ''
                  }`}
                  onClick={() => onSelectWeek(w)}
                  data-i18n-managed="1"
                >
                  {w === selectedWeek
                    ? lang === 'zh'
                      ? `第${w}周`
                      : `${w} ${t('tt.week')}`
                    : w}
                </button>
              </div>
            );
          })}
        </div>

        <div className="week-date-chip">{timetable.dateRange}</div>

        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button
            className={`week-more-btn ${moreStatus === 'done' ? 'is-done' : ''}`}
            disabled={isBusy}
            onClick={() => !isBusy && setMenuOpen((v) => !v)}
            title={
              moreStatus === 'loading'
                ? 'Загрузка недели…'
                : moreStatus === 'done'
                  ? 'Неделя загружена'
                  : 'Инструменты расписания'
            }
          >
            {moreStatus === 'loading' ? (
              <SpinnerGap size={19} weight="bold" className="spin-icon" />
            ) : moreStatus === 'done' ? (
              <Check size={19} weight="bold" color="var(--color-green)" />
            ) : (
              <DotsThree size={20} weight="bold" />
            )}
          </button>

          {menuOpen && !isBusy && (
            <div className="popover-menu">
              <button
                className="popover-item"
                onClick={() => {
                  setMenuOpen(false);
                  onUpdateSettings({
                    scheduleViewMode: settings.scheduleViewMode === 'week' ? 'day' : 'week',
                  });
                }}
              >
                <CalendarBlank size={20} weight="regular" />
                {settings.scheduleViewMode === 'week' ? 'Режим: по дням' : 'Режим: вся неделя'}
              </button>
              <button className="popover-item" onClick={() => triggerMenu('bells')}>
                <Clock size={20} weight="regular" /> Расписание звонков
              </button>
              <div className="sidebar-divider" style={{ margin: '5px 8px' }} />
              <button className="popover-item" onClick={() => triggerMenu('summary')}>
                <ChartPieSlice size={20} weight="regular" /> Сводка нагрузки
              </button>
              <button className="popover-item" onClick={() => triggerMenu('custom-pair')}>
                <PlusCircle size={20} weight="regular" /> Добавить пару
              </button>
              <button className="popover-item" onClick={() => triggerMenu('share')}>
                <Export size={20} weight="regular" /> Поделиться
              </button>
              <div className="sidebar-divider" style={{ margin: '5px 8px' }} />
              <button className="popover-item" onClick={() => triggerMenu('consultations')}>
                <Headset size={20} weight="regular" /> Консультации
              </button>
              <button className="popover-item" onClick={() => triggerMenu('sync')}>
                <ArrowsClockwise size={20} weight="regular" /> Синхронизация
              </button>
              <button className="popover-item" onClick={() => triggerMenu('detailed')}>
                <CalendarDots size={20} weight="regular" /> Подробное расписание
              </button>
              <button
                className="popover-item"
                onClick={() => {
                  setMenuOpen(false);
                  if (onOpenEval) {
                    onOpenEval(
                      timetable.feedbackUrl || 'cust.estimate_tt_form',
                      'Отзыв о расписании',
                      'Оценка составления расписания в ЕТИС',
                    );
                  } else {
                    triggerMenu('feedback');
                  }
                }}
              >
                <ChatCenteredText size={20} weight="regular" /> Оставить отзыв
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Режим «По дням» + выпадающий мини-календарь месяца (как ETIS-mobile MonthCalendar) */}
      {settings.scheduleViewMode === 'day' && enrichedDays.length > 0 && (() => {
        const selectedDayIso = enrichedDays[selectedDayIndex]?.isoDate ?? todayIso;
        const noteDatesSet = new Set(
          notes
            .filter((n) => !n.done && n.isoDate)
            .map((n) => n.isoDate as string),
        );
        const weekPairDatesSet = new Set<string>(
          enrichedDays.filter((d) => d.pairs.length > 0 && d.isoDate).map((d) => d.isoDate as string),
        );
        // Подтягиваем все закэшированные недели из localStorage, чтобы точки отображались на всём календаре
        try {
          for (let i = 0; i < localStorage.length; i += 1) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith('etis_evolved_cache_v1:week:')) continue;
            if (key.endsWith(':week:current') || key.endsWith(':week:latest')) continue;
            const raw = localStorage.getItem(key);
            if (!raw) continue;
            const parsed = JSON.parse(raw) as { data?: { timetable?: ITimeTable } };
            const cachedDays = parsed?.data?.timetable?.days;
            if (!Array.isArray(cachedDays)) continue;
            for (const cd of cachedDays) {
              if (cd?.isoDate && Array.isArray(cd.pairs) && cd.pairs.length > 0) {
                weekPairDatesSet.add(cd.isoDate);
              }
            }
          }
        } catch {
          // ignore localStorage parse issues
        }

        // Опорный понедельник текущей открытой недели для прыжка на любую дату месяца
        const firstIsoDay = enrichedDays.find((d) => d.isoDate);
        const WEEKDAY_OFFSET: Record<string, number> = {
          Понедельник: 0,
          Вторник: 1,
          Среда: 2,
          Четверг: 3,
          Пятница: 4,
          Суббота: 5,
          Воскресенье: 6,
        };
        const currentWeekMonday = (() => {
          if (firstIsoDay?.isoDate) {
            const m = firstIsoDay.isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
            if (m) {
              const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
              const off = WEEKDAY_OFFSET[firstIsoDay.weekday] ?? (d.getDay() + 6) % 7;
              return new Date(d.getFullYear(), d.getMonth(), d.getDate() - off);
            }
          }
          const d = new Date();
          return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
        })();

        const MONTHS_NOM = [
          'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
          'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
        ];
        const firstOfMonth = new Date(monthCalView.year, monthCalView.month, 1);
        const startOffset = (firstOfMonth.getDay() + 6) % 7;
        const daysInMonth = new Date(monthCalView.year, monthCalView.month + 1, 0).getDate();
        const calCells: Array<{ iso: string; dayNum: number } | null> = [
          ...Array.from({ length: startOffset }, () => null),
          ...Array.from({ length: daysInMonth }, (_, i) => {
            const dayNum = i + 1;
            const iso = `${monthCalView.year}-${String(monthCalView.month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
            return { iso, dayNum };
          }),
        ];

        const handlePickCalendarDate = (iso: string) => {
          const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
          if (!m) return;
          const targetDate = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
          const targetDow = (targetDate.getDay() + 6) % 7;
          const targetMon = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate() - targetDow);
          const diffWeeks = Math.round(
            (targetMon.getTime() - currentWeekMonday.getTime()) / (7 * 24 * 60 * 60 * 1000),
          );
          const nextWeek = Math.max(
            timetable.weekInfo.first,
            Math.min(timetable.weekInfo.last, timetable.week + diffWeeks),
          );
          setMonthCalOpen(false);
          if (nextWeek === timetable.week) {
            const idx = enrichedDays.findIndex((d) => d.isoDate === iso);
            setSelectedDayIndex(idx >= 0 ? idx : Math.min(targetDow, enrichedDays.length - 1));
          } else {
            pendingSelectIsoRef.current = iso;
            onSelectWeek(nextWeek);
          }
        };

        const SHORT_DAY_LABEL: Record<string, string> = {
          Понедельник: 'Пн',
          Вторник: 'Вт',
          Среда: 'Ср',
          Четверг: 'Чт',
          Пятница: 'Пт',
          Суббота: 'Сб',
          Воскресенье: 'Вс',
        };

        return (
          <>
            <div className="week-bar-unified day-bar-unified">
              <div className="week-capsule-inner day-capsule-inner" ref={dayTabsRef}>
                {enrichedDays.map((d, idx) => {
                  const shortName = SHORT_DAY_LABEL[d.weekday] ?? d.weekday.slice(0, 2);
                  const active = idx === selectedDayIndex;
                  const showSep = idx > 0 && idx !== selectedDayIndex && idx - 1 !== selectedDayIndex;
                  return (
                    <div key={d.weekday} style={{ display: 'contents' }}>
                      {showSep && <span className="week-sep" />}
                      <button
                        type="button"
                        className={`week-btn day-strip-btn ${active ? 'active' : ''}`}
                        onClick={() => setSelectedDayIndex(idx)}
                      >
                        <span>{shortName}</span>
                        {d.pairs.length > 0 && !active && (
                          <span className="day-mini-count">{d.pairs.length}</span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                className={`week-more-btn ${monthCalOpen ? 'is-active-cal' : ''}`}
                onClick={() => setMonthCalOpen((v) => !v)}
                title="Календарь месяца"
              >
                <CalendarDots size={19} weight={monthCalOpen ? 'fill' : 'regular'} />
              </button>
            </div>

            {monthCalOpen && (
              <div className="reborn-card month-cal-card">
                <div className="month-cal-head">
                  <button
                    type="button"
                    className="round-icon-btn"
                    onClick={() =>
                      setMonthCalView((prev) =>
                        prev.month === 0
                          ? { year: prev.year - 1, month: 11 }
                          : { year: prev.year, month: prev.month - 1 },
                      )
                    }
                    title="Предыдущий месяц"
                  >
                    <CaretLeft size={16} weight="bold" />
                  </button>
                  <strong>
                    {MONTHS_NOM[monthCalView.month]} {monthCalView.year}
                  </strong>
                  <button
                    type="button"
                    className="round-icon-btn"
                    onClick={() =>
                      setMonthCalView((prev) =>
                        prev.month === 11
                          ? { year: prev.year + 1, month: 0 }
                          : { year: prev.year, month: prev.month + 1 },
                      )
                    }
                    title="Следующий месяц"
                  >
                    <CaretRight size={16} weight="bold" />
                  </button>
                </div>
                <div className="month-cal-weekdays">
                  {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((w) => (
                    <span key={w}>{w}</span>
                  ))}
                </div>
                <div className="month-cal-grid">
                  {calCells.map((cell, i) =>
                    cell ? (
                      <button
                        key={cell.iso}
                        type="button"
                        className={`month-cal-cell ${cell.iso === selectedDayIso ? 'is-selected' : ''} ${cell.iso === todayIso ? 'is-today' : ''}`}
                        onClick={() => handlePickCalendarDate(cell.iso)}
                      >
                        <span>{cell.dayNum}</span>
                        {(weekPairDatesSet.has(cell.iso) || noteDatesSet.has(cell.iso)) && (
                          <span
                            className={`month-cal-dot ${noteDatesSet.has(cell.iso) ? 'is-deadline' : ''}`}
                          />
                        )}
                      </button>
                    ) : (
                      <span key={`empty-${i}`} />
                    ),
                  )}
                </div>
              </div>
            )}
          </>
        );
      })()}

      <div ref={daysContainerRef} className="tt-swipe-zone">
      <div key={`tt-week-${timetable.week}-${settings.scheduleViewMode}`} className="reborn-stagger tt-days-stack">
      {displayDays.length === 0 && (
        <RebornEmptyState
          icon={<Coffee size={44} weight="regular" />}
          title={
            timetable.weekInfo.holidayWeeks?.includes(timetable.week)
              ? 'Каникулы'
              : 'Свободная неделя'
          }
          subtitle={
            timetable.weekInfo.holidayWeeks?.includes(timetable.week)
              ? 'На этой неделе идут каникулы — учебных занятий нет.'
              : 'На этой неделе у вас нет запланированных занятий. Отличный повод немного отдохнуть!'
          }
        />
      )}
      {displayDays.map((day) => {
        const isTodayReal = day.isoDate
          ? day.isoDate === todayIso ||
            (Boolean(day.endIsoDate) && day.isoDate <= todayIso && todayIso <= day.endIsoDate!)
          : Boolean(day.isToday);
        const isLunchNow = isTodayReal && nowMins >= 13 * 60 + 5 && nowMins < 13 * 60 + 30;
        const dayOffLastIso = day.endIsoDate ?? day.isoDate;
        const isDayOffDimmed =
          settings.dimPastPairs &&
          day.isDaysOff &&
          Boolean(dayOffLastIso && dayOffLastIso < todayIso);

        // Последовательная нумерация учебных пар дня как в ЕТИС REBORN (1 пара, 2 пара, 3 пара...)
        let sequentialPairNum = 0;

        return (
          <article
            key={day.key}
            className="reborn-card day-card"
            data-day-weekday={day.weekday}
            data-merged-days={day.mergedWeekdays.join(',')}
            data-day-off={day.isDaysOff ? '1' : '0'}
          >
            <header className="day-header">
              <div className="day-title-group">
                <span>
                  {day.title
                    .split('–')
                    .map((w) => translateWeekday(w.trim()))
                    .join('–')}
                </span>
                {isTodayReal && (
                  <>
                    <span className="today-dot" title="Сегодня" />
                    <button
                      className="day-play-btn"
                      onClick={() => onOpenTimetableModal('summary')}
                      title="Сводка нагрузки"
                    >
                      <PlayCircle size={19} weight="regular" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="day-add-btn"
                  onClick={() => {
                    if (day.mergedWeekdays.length > 1) {
                      setChooseDayModal(day.mergedWeekdays);
                    } else {
                      onOpenTimetableModal('custom-pair', day.weekday);
                    }
                  }}
                  title="Добавить пару на этот день"
                >
                  <Plus size={16} weight="bold" />
                </button>
                {settings.datesOnLeft && (
                  <span className="day-date" style={{ fontWeight: 400 }}>{translateDateLabel(day.dateLabel)}</span>
                )}
              </div>
              <div className="day-header-right">
                {!settings.datesOnLeft && <span className="day-date">{translateDateLabel(day.dateLabel)}</span>}
                {!day.isDaysOff && (
                  <button
                    type="button"
                    className="day-share-btn"
                    onClick={() => onOpenTimetableModal('share', day.weekday)}
                    title="Поделиться днём (PNG / Текст)"
                  >
                    <ShareNetwork size={16} />
                  </button>
                )}
              </div>
            </header>

            <div className="day-body">
              {day.isDaysOff ? (
                <div className={`dayoff-row ${isDayOffDimmed ? 'is-past' : ''}`}>
                  <div className="dayoff-left">
                    <div className="dayoff-tag">
                      {timetable.weekInfo.holidayWeeks?.includes(timetable.week) ? 'КАН' : 'ВЫХ'}
                    </div>
                    <div className="pair-pos">0 пар</div>
                    <div className="pair-time">00:00</div>
                  </div>
                  <div className="dayoff-pill">
                    <Coffee size={19} weight="regular" />
                    <span>
                      {timetable.weekInfo.holidayWeeks?.includes(timetable.week)
                        ? 'Каникулы'
                        : day.daysCount > 1
                          ? 'Выходные'
                          : 'Выходной'}
                    </span>
                  </div>
                </div>
              ) : (
                day.pairs.map((pair, idx) => {
                  const isConsOrPersonal =
                    pair.type === 'consultation' || pair.type === 'external';
                  const displayPairNumber = isConsOrPersonal ? 0 : ++sequentialPairNum;

                  const prevPair = idx > 0 ? day.pairs[idx - 1] : null;
                  const windowCount =
                    settings.showWindows && prevPair
                      ? getWindowBetween(prevPair, pair, settings.showCustomPairWindows)
                      : 0;
                  const showLunch =
                    settings.showLunchBreak &&
                    windowCount === 0 &&
                    hasLunchBetween(prevPair, pair);

                  const startMins = toMins(pair.timeStart);
                  const endMins = toMins(pair.timeEnd);
                  const prevEndMins = prevPair ? toMins(prevPair.timeEnd) : -1;

                  const isNowActive =
                    isTodayReal && startMins > 0 && endMins > 0 && nowMins >= startMins && nowMins < endMins;
                  const isWindowActiveNow =
                    isTodayReal && prevEndMins > 0 && startMins > 0 && nowMins >= prevEndMins && nowMins < startMins;
                  const isUpcomingSoon =
                    isTodayReal &&
                    !isNowActive &&
                    startMins > 0 &&
                    nowMins < startMins &&
                    startMins - nowMins <= 20 &&
                    (prevEndMins < 0 || nowMins >= prevEndMins);

                  const liveState: 'active' | 'ending' | 'soon' | null = isNowActive
                    ? endMins - nowMins <= 15
                      ? 'ending'
                      : 'active'
                    : isUpcomingSoon
                      ? 'soon'
                      : null;
                  const livePrefix =
                    liveState === 'soon'
                      ? lang === 'en'
                        ? 'in'
                        : lang === 'es'
                          ? 'en'
                          : lang === 'zh'
                            ? '还有'
                            : lang === 'ar'
                              ? 'بعد'
                              : 'через'
                      : lang === 'en'
                        ? 'left'
                        : lang === 'es'
                          ? 'quedan'
                          : lang === 'zh'
                            ? '剩余'
                            : lang === 'ar'
                              ? 'بقي'
                              : 'ещё';
                  const liveRemainingMins =
                    liveState === 'soon' ? startMins - nowMins : endMins - nowMins;

                  const hasNote = notes.some(
                    (n) =>
                      !n.done &&
                      (n.pairId === pair.id ||
                        (n.carryOver && n.subject.toLowerCase() === pair.subject.toLowerCase())),
                  );
                  const isImportant = importantPairIds.includes(pair.id);
                  const pairHasPassed = !isNowActive && isPairPastLive(day, pair);
                  const isPastDimmed = settings.dimPastPairs && pairHasPassed;
                  const canEvaluate =
                    pairHasPassed &&
                    Boolean(pair.evalLink) &&
                    pair.source === 'etis' &&
                    pair.type !== 'consultation';
                  const isLast = idx === day.pairs.length - 1;

                  return (
                    <div key={pair.id} className="pair-block">
                      {windowCount > 0 && (
                        <>
                          <div className={`window-row ${settings.dimPastPairs && isTodayReal && startMins > 0 && nowMins >= startMins ? 'is-past' : ''}`}>
                            <div />
                            <div className="window-pill-wrap">
                              <span className="window-pill">
                                <Hourglass size={13} weight="regular" />
                                <span>
                                  Окно: {windowCount} {windowCount === 1 ? 'пара' : 'пары'}
                                  {isWindowActiveNow && settings.showPairTimer
                                    ? ` · через ${formatMinutesFull(startMins - nowMins)}`
                                    : ''}
                                </span>
                                {isWindowActiveNow && (
                                  <span
                                    className={`pair-live-dot ${startMins - nowMins <= 15 ? 'ending' : 'active'}`}
                                    title="Сейчас идёт окно"
                                  />
                                )}
                              </span>
                            </div>
                          </div>
                          <div className="pair-indented-divider" />
                        </>
                      )}

                      {showLunch && (
                        <>
                          <div className="window-row">
                            <div />
                            <div className="window-pill-wrap">
                              <span className="window-pill lunch-pill">
                                <ForkKnife size={13} weight="regular" />
                                <span>
                                  Большая перемена · 13:05–13:30
                                  {isLunchNow && settings.showPairTimer
                                    ? ` · ещё ${formatMinutesFull(13 * 60 + 30 - nowMins)}`
                                    : ''}
                                </span>
                                {isLunchNow && (
                                  <span
                                    className={`pair-live-dot ${13 * 60 + 30 - nowMins <= 10 ? 'ending' : 'active'}`}
                                    title="Сейчас большая перемена"
                                  />
                                )}
                              </span>
                            </div>
                          </div>
                          <div className="pair-indented-divider" />
                        </>
                      )}

                      <div
                        className={`pair-row ${isPastDimmed ? 'is-past' : ''} ${isImportant ? 'is-important' : ''} ${isNowActive ? 'is-live' : ''}`}
                        data-pair-id={pair.id}
                        data-pair-passed={pairHasPassed ? '1' : '0'}
                        data-pair-eval={canEvaluate ? '1' : '0'}
                      >
                        <div className="pair-left">
                          <div className="pair-tag-wrap">
                            {(!pairHasPassed || isImportant) && (
                              <button
                                type="button"
                                className={`pair-important-btn ${isImportant ? 'active' : ''}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleImportantPair(pair.id);
                                }}
                                title={isImportant ? 'Снять отметку «Важное»' : 'Пометить пару важной'}
                              >
                                {isImportant ? <BellRinging size={14} weight="fill" /> : <Bell size={14} />}
                              </button>
                            )}
                            <div className={`pair-type-tag ${pair.type}`}>
                              {translatePairShortType(pair.type, pair.shortType)}
                            </div>
                          </div>
                          {displayPairNumber > 0 && (
                            <div className="pair-pos" data-i18n-managed="1">
                              {lang === 'ru'
                                ? `${displayPairNumber} пара`
                                : `${displayPairNumber} ${t('tt.type.other').toLowerCase()}`}
                            </div>
                          )}
                          {liveState && settings.showPairTimer ? (
                            <div
                              className="pair-time pair-time-live"
                              data-i18n-managed="1"
                            >
                              <span>{livePrefix}</span>
                              <span className="pair-time-live-row">
                                <span>{formatDuration(liveRemainingMins)}</span>
                                <span
                                  className={`pair-live-dot ${liveState}`}
                                  title={
                                    liveState === 'soon'
                                      ? `Скоро начнётся (${formatDuration(liveRemainingMins)})`
                                      : liveState === 'ending'
                                        ? `Скоро закончится (${formatDuration(liveRemainingMins)})`
                                        : `Идёт сейчас (${formatDuration(liveRemainingMins)})`
                                  }
                                />
                              </span>
                            </div>
                          ) : liveState ? (
                            <>
                              <div className="pair-time pair-time-live-row">
                                <span>{pair.timeStart}</span>
                                <span
                                  className={`pair-live-dot ${liveState}`}
                                  title={
                                    liveState === 'soon'
                                      ? `Скоро начнётся (${formatDuration(liveRemainingMins)})`
                                      : liveState === 'ending'
                                        ? `Скоро закончится (${formatDuration(liveRemainingMins)})`
                                        : `Идёт сейчас (${formatDuration(liveRemainingMins)})`
                                  }
                                />
                              </div>
                              {displayPairNumber === 0 && pair.timeEnd && (
                                <div className="pair-time">{pair.timeEnd}</div>
                              )}
                            </>
                          ) : (
                            <>
                              <div className="pair-time">{pair.timeStart}</div>
                              {displayPairNumber === 0 && pair.timeEnd && (
                                <div className="pair-time">{pair.timeEnd}</div>
                              )}
                            </>
                          )}
                        </div>

                        <div style={{ minWidth: 0 }}>
                          <div className="pair-subject-line">
                            {pair.subjectLink ? (
                              <button
                                type="button"
                                className="pair-subject pair-subject-btn"
                                data-i18n-managed="1"
                                onClick={() => onOpenSubjectInfo(pair)}
                                title="Открыть описание дисциплины"
                              >
                                {getTranslated(pair.subject, { withOriginal: true })}
                              </button>
                            ) : (
                              <span className="pair-subject" data-i18n-managed="1">
                                {getTranslated(pair.subject, { withOriginal: true })}
                              </span>
                            )}
                          </div>
                          <div className="pair-meta-line">
                            {pair.audience && (() => {
                              const audLabel = `${pair.audience}${pair.building ? `/${pair.building}` : ''}`;
                              const isPhysicalRoom =
                                Boolean(onOpenAudienceTimetable) &&
                                /\d/.test(audLabel) &&
                                !/дистанц|онлайн|online|zoom|teams|telemost|bbb/i.test(audLabel);
                              return isPhysicalRoom ? (
                                <button
                                  type="button"
                                  className="pair-meta-item pair-teacher-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenAudienceTimetable?.(pair.audience, pair.building);
                                  }}
                                  title="Открыть расписание аудитории"
                                >
                                  <MapPin size={18} weight="regular" />
                                  {audLabel}
                                </button>
                              ) : (
                                <span className="pair-meta-item">
                                  <MapPin size={18} weight="regular" />
                                  {audLabel}
                                </span>
                              );
                            })()}
                            {pair.onlineLink && (() => {
                              const u = pair.onlineLink.toLowerCase();
                              const platform = u.includes('zoom')
                                ? { name: 'Zoom', color: '#2D8CFF' }
                                : u.includes('telemost')
                                  ? { name: 'Телемост', color: '#FF9500' }
                                  : u.includes('teams')
                                    ? { name: 'Teams', color: '#5856D6' }
                                    : u.includes('meet.google')
                                      ? { name: 'Meet', color: '#34C759' }
                                      : { name: 'Онлайн', color: '#AF52DE' };
                              return (
                                <a
                                  href={pair.onlineLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="pair-meta-item"
                                  style={{
                                    color: platform.color,
                                    fontWeight: 600,
                                    textDecoration: 'none',
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Globe size={18} weight="regular" color={platform.color} />
                                  {platform.name}
                                </a>
                              );
                            })()}
                            {pair.teacher &&
                              (onOpenTeacherTimetable ? (
                                <button
                                  type="button"
                                  className="pair-meta-item pair-teacher-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenTeacherTimetable(pair.teacher);
                                  }}
                                  title="Открыть расписание преподавателя"
                                >
                                  <User size={18} weight="regular" />
                                  {formatPersonName(pair.teacher)}
                                </button>
                              ) : (
                                <span className="pair-meta-item">
                                  <User size={18} weight="regular" />
                                  {formatPersonName(pair.teacher)}
                                </span>
                              ))}
                            <button
                              type="button"
                              className={`pair-edit-pencil-btn ${hasNote ? 'has-note' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPairModal(pair, day.isoDate);
                              }}
                              title={hasNote ? 'Редактировать заметку и настройки пары' : 'Добавить заметку или настроить пару'}
                            >
                              <PencilSimple size={14} weight={hasNote ? 'fill' : 'regular'} />
                            </button>
                            {canEvaluate && (
                              <button
                                type="button"
                                className="pair-eval-pill"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (onOpenEval) {
                                    onOpenEval(pair.evalLink!, pair.subject, pair.teacher);
                                  } else {
                                    window.open(resolveEvalUrl(pair.evalLink!), '_blank', 'noopener,noreferrer');
                                  }
                                }}
                                title="Оценить занятие"
                              >
                                Оценить
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {!isLast && <div className="pair-indented-divider" />}
                    </div>
                  );
                })
              )}
            </div>
          </article>
        );
      })}
      </div>
      </div>

      {chooseDayModal && (
        <div className="modal-backdrop" onClick={() => setChooseDayModal(null)}>
          <div
            className="modal-panel"
            style={{ maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 14 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drawer-handle modal-sheet-handle" />
            <div className="modal-header" style={{ marginBottom: 0 }}>
              <h3 className="modal-pane-title">Выберите день</h3>
              <button
                type="button"
                className="modal-sheet-close-btn"
                onClick={() => setChooseDayModal(null)}
                title="Закрыть"
              >
                <X size={20} />
              </button>
            </div>
            <div className="muted" style={{ fontSize: '0.86rem', lineHeight: 1.45 }}>
              Эта карточка объединяет несколько дней без занятий. Выберите день, в который нужно добавить пару:
            </div>
            <div className="modal-group-card">
              {chooseDayModal.map((wd) => (
                <button
                  key={wd}
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => {
                    setChooseDayModal(null);
                    onOpenTimetableModal('custom-pair', wd);
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <CalendarBlank size={19} color="var(--color-accent-primary)" />
                    <span className="modal-row-title">{wd}</span>
                  </div>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
