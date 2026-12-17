import type { IMessage, ISessionMarks, ITimeTable } from './models/index.ts';

export interface McpSnapshotCheckpoint {
  theme: string;
  points: number;
  maxScore: number;
}

export interface McpSnapshotSubject {
  name: string;
  totalPoints: number;
  maxPoints: number;
  currentGrade: string;
  checkpoints: McpSnapshotCheckpoint[];
}

export interface McpSnapshotPair {
  position: number;
  timeStart: string;
  subject: string;
  shortType: string;
  audience: string;
  teacher: string;
}

export interface McpSnapshotDay {
  weekday: string;
  dateLabel: string;
  pairs: McpSnapshotPair[];
}

export interface McpSnapshotMessage {
  id: string;
  subject: string;
  author: string;
  date: string;
}

export interface EtisMcpSnapshot {
  capturedAt: string;
  term: number;
  sessionName: string;
  subjects: McpSnapshotSubject[];
  week: number;
  dateRange: string;
  days: McpSnapshotDay[];
  announces: McpSnapshotMessage[];
  messages: McpSnapshotMessage[];
}

export interface McpMarkChange {
  subject: string;
  checkpoint?: string;
  prevPoints: number;
  currPoints: number;
  delta: number;
  currGrade: string;
}

export interface McpScheduleChange {
  weekday: string;
  dateLabel: string;
  kind: 'added' | 'removed' | 'updated';
  subject: string;
  timeStart: string;
  details: string;
}

export interface EtisMcpDiffResult {
  isFirstBaseline: boolean;
  hasAnyChanges: boolean;
  checkedAt: string;
  previousCheckedAt?: string;
  weekChanged: boolean;
  termChanged: boolean;
  marksChanges: McpMarkChange[];
  scheduleChanges: McpScheduleChange[];
  newAnnounces: McpSnapshotMessage[];
  newMessages: McpSnapshotMessage[];
}

/** Строит компактный снимок состояния ЕТИС (оценки, расписание, объявления, сообщения) для отслеживания изменений. */
export function buildEtisMcpSnapshot(input: {
  marks: ISessionMarks;
  timetable: ITimeTable;
  announces: IMessage[];
  messages: IMessage[];
  capturedAt?: string;
}): EtisMcpSnapshot {
  return {
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    term: input.marks.currentSession,
    sessionName: input.marks.sessionName,
    subjects: input.marks.subjects.map((s) => ({
      name: s.name,
      totalPoints: s.totalPoints,
      maxPoints: s.maxPoints,
      currentGrade: s.currentGrade,
      checkpoints: s.checkpoints.map((cp) => ({
        theme: cp.theme,
        points: cp.points,
        maxScore: cp.maxScore,
      })),
    })),
    week: input.timetable.week,
    dateRange: input.timetable.dateRange,
    days: input.timetable.days.map((d) => ({
      weekday: d.weekday,
      dateLabel: d.dateLabel,
      pairs: d.pairs.map((p) => ({
        position: p.position,
        timeStart: p.timeStart,
        subject: p.subject,
        shortType: p.shortType,
        audience: p.audience,
        teacher: p.teacher,
      })),
    })),
    announces: input.announces.slice(0, 40).map((a) => ({
      id: a.id || `${a.date}:${a.subject}`,
      subject: a.subject || a.theme || a.text.slice(0, 80),
      author: a.author,
      date: a.date,
    })),
    messages: input.messages.slice(0, 40).map((m) => ({
      id: m.id || `${m.date}:${m.author}:${m.subject}`,
      subject: m.subject || m.theme || m.text.slice(0, 80),
      author: m.author,
      date: m.date,
    })),
  };
}

function pairSignature(p: McpSnapshotPair): string {
  return `${p.position}|${p.timeStart}|${p.subject}`;
}

/** Сравнивает два снимка ЕТИС и возвращает структурированный список изменений. */
export function diffEtisMcpSnapshots(
  prev: EtisMcpSnapshot | null,
  curr: EtisMcpSnapshot,
): EtisMcpDiffResult {
  if (!prev) {
    return {
      isFirstBaseline: true,
      hasAnyChanges: false,
      checkedAt: curr.capturedAt,
      weekChanged: false,
      termChanged: false,
      marksChanges: [],
      scheduleChanges: [],
      newAnnounces: [],
      newMessages: [],
    };
  }

  const termChanged = prev.term !== curr.term;
  const marksChanges: McpMarkChange[] = [];

  if (!termChanged) {
    const prevSubMap = new Map(prev.subjects.map((s) => [s.name, s]));
    for (const sub of curr.subjects) {
      const oldSub = prevSubMap.get(sub.name);
      if (!oldSub) {
        marksChanges.push({
          subject: sub.name,
          prevPoints: 0,
          currPoints: sub.totalPoints,
          delta: sub.totalPoints,
          currGrade: sub.currentGrade,
        });
        continue;
      }

      // Ключ учитывает theme + maxScore + порядковый номер дубликата,
      // чтобы входное тестирование (maxScore=0) с той же темой не перезаписывало 1-ю КТ (maxScore>0)
      const makeCpKeyMap = (cps: McpSnapshotCheckpoint[]) => {
        const map = new Map<string, McpSnapshotCheckpoint>();
        const counts = new Map<string, number>();
        for (const cp of cps) {
          const base = `${cp.theme}|${cp.maxScore}`;
          const idx = counts.get(base) ?? 0;
          counts.set(base, idx + 1);
          map.set(`${base}|${idx}`, cp);
        }
        return map;
      };

      const oldCpMap = makeCpKeyMap(oldSub.checkpoints);
      const currCounts = new Map<string, number>();
      let cpDiffFound = false;
      for (const cp of sub.checkpoints) {
        const base = `${cp.theme}|${cp.maxScore}`;
        const idx = currCounts.get(base) ?? 0;
        currCounts.set(base, idx + 1);
        const oldCp = oldCpMap.get(`${base}|${idx}`);
        const oldPts = oldCp ? oldCp.points : 0;
        if (!oldCp || Math.abs(cp.points - oldPts) > 0.001) {
          cpDiffFound = true;
          marksChanges.push({
            subject: sub.name,
            checkpoint: cp.maxScore <= 0 ? `${cp.theme} (входн.)` : cp.theme,
            prevPoints: oldPts,
            currPoints: cp.points,
            delta: Number((cp.points - oldPts).toFixed(2)),
            currGrade: sub.currentGrade,
          });
        }
      }

      if (!cpDiffFound && Math.abs(sub.totalPoints - oldSub.totalPoints) > 0.001) {
        marksChanges.push({
          subject: sub.name,
          prevPoints: oldSub.totalPoints,
          currPoints: sub.totalPoints,
          delta: Number((sub.totalPoints - oldSub.totalPoints).toFixed(2)),
          currGrade: sub.currentGrade,
        });
      }
    }
  }

  const weekChanged = prev.week !== curr.week;
  const scheduleChanges: McpScheduleChange[] = [];

  if (!weekChanged) {
    const prevDayMap = new Map(prev.days.map((d) => [d.weekday, d]));
    for (const day of curr.days) {
      const oldDay = prevDayMap.get(day.weekday);
      if (!oldDay) {
        for (const p of day.pairs) {
          scheduleChanges.push({
            weekday: day.weekday,
            dateLabel: day.dateLabel,
            kind: 'added',
            subject: p.subject,
            timeStart: p.timeStart,
            details: `${p.timeStart} · ${p.subject} (${p.audience || 'без ауд.'})`,
          });
        }
        continue;
      }

      const oldByKey = new Map(oldDay.pairs.map((p) => [pairSignature(p), p]));
      const currKeys = new Set<string>();

      for (const p of day.pairs) {
        const key = pairSignature(p);
        currKeys.add(key);
        const oldP = oldByKey.get(key);
        if (!oldP) {
          scheduleChanges.push({
            weekday: day.weekday,
            dateLabel: day.dateLabel,
            kind: 'added',
            subject: p.subject,
            timeStart: p.timeStart,
            details: `Добавлена пара ${p.timeStart}: ${p.subject} (${p.audience || 'без ауд.'})`,
          });
        } else if (oldP.audience !== p.audience || oldP.teacher !== p.teacher || oldP.shortType !== p.shortType) {
          const diffs: string[] = [];
          if (oldP.audience !== p.audience) diffs.push(`аудитория ${oldP.audience || '—'} → ${p.audience || '—'}`);
          if (oldP.teacher !== p.teacher) diffs.push(`преподаватель ${oldP.teacher || '—'} → ${p.teacher || '—'}`);
          if (oldP.shortType !== p.shortType) diffs.push(`тип ${oldP.shortType} → ${p.shortType}`);
          scheduleChanges.push({
            weekday: day.weekday,
            dateLabel: day.dateLabel,
            kind: 'updated',
            subject: p.subject,
            timeStart: p.timeStart,
            details: diffs.join(', '),
          });
        }
      }

      for (const oldP of oldDay.pairs) {
        if (!currKeys.has(pairSignature(oldP))) {
          scheduleChanges.push({
            weekday: day.weekday,
            dateLabel: day.dateLabel,
            kind: 'removed',
            subject: oldP.subject,
            timeStart: oldP.timeStart,
            details: `Отменена/перенесена пара ${oldP.timeStart}: ${oldP.subject}`,
          });
        }
      }
    }
  }

  const RU_MONTHS: Record<string, number> = {
    январ: 0,
    феврал: 1,
    март: 2,
    апрел: 3,
    ма: 4, // май / мая
    июн: 5,
    июл: 6,
    август: 7,
    сентябр: 8,
    октябр: 9,
    ноябр: 10,
    декабр: 11,
  };

  const parseEtisDateMs = (raw: string, refMs: number): number | null => {
    const s = (raw || '').trim().toLowerCase();
    if (!s) return null;
    const ref = new Date(Number.isFinite(refMs) ? refMs : Date.now());
    const refYear = ref.getUTCFullYear();
    const resolveYear = (month: number, day: number, explicitYear?: number) => {
      if (explicitYear !== undefined) return explicitYear < 100 ? 2000 + explicitYear : explicitYear;
      const candidate = Date.UTC(refYear, month, day);
      // Если дата без года оказывается > 60 дней в будущем (напр. декабрь при проверке в январе), берём прошлый год
      if (candidate - ref.getTime() > 60 * 24 * 60 * 60 * 1000) return refYear - 1;
      return refYear;
    };

    if (s.startsWith('сегодня')) return Date.UTC(refYear, ref.getUTCMonth(), ref.getUTCDate());
    if (s.startsWith('вчера')) return Date.UTC(refYear, ref.getUTCMonth(), ref.getUTCDate() - 1);

    // 14.10.2026 [12:41] или 14.10
    const numMatch = s.match(/(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?:[,\s]+(\d{1,2}):(\d{2}))?/);
    if (numMatch) {
      const day = Number(numMatch[1]);
      const month = Number(numMatch[2]) - 1;
      const year = resolveYear(month, day, numMatch[3] ? Number(numMatch[3]) : undefined);
      const hh = numMatch[4] ? Number(numMatch[4]) : 0;
      const mm = numMatch[5] ? Number(numMatch[5]) : 0;
      if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
        return Date.UTC(year, month, day, hh, mm);
      }
    }

    // 14 октября [2026], 12:41
    const ruMatch = s.match(/(\d{1,2})\s+([а-яё]+)(?:\s+(\d{4}))?(?:[,\s]+(\d{1,2}):(\d{2}))?/i);
    if (ruMatch) {
      const day = Number(ruMatch[1]);
      const word = ruMatch[2].replace(/ё/g, 'е');
      const monthEntry = Object.entries(RU_MONTHS).find(([prefix]) =>
        prefix === 'ма' ? word === 'май' || word === 'мая' || word === 'мае' : word.startsWith(prefix),
      );
      if (monthEntry && day >= 1 && day <= 31) {
        const month = monthEntry[1];
        const year = resolveYear(month, day, ruMatch[3] ? Number(ruMatch[3]) : undefined);
        const hh = ruMatch[4] ? Number(ruMatch[4]) : 0;
        const mm = ruMatch[5] ? Number(ruMatch[5]) : 0;
        return Date.UTC(year, month, day, hh, mm);
      }
    }
    return null;
  };

  const msgSig = (m: McpSnapshotMessage) =>
    `${m.date.trim()}|${m.author.trim()}|${m.subject.trim()}`.toLowerCase();

  const prevCheckedMs = Date.parse(prev.capturedAt);
  const currCheckedMs = Date.parse(curr.capturedAt);
  const refMs = Number.isFinite(currCheckedMs) ? currCheckedMs : Date.now();
  const STALE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

  const filterTrulyNewItems = (
    prevList: McpSnapshotMessage[],
    currList: McpSnapshotMessage[],
  ): McpSnapshotMessage[] => {
    if (prevList.length === 0 && currList.length > 5) return [];
    const prevSigs = new Set(prevList.map(msgSig));
    const prevDates = prevList
      .map((m) => parseEtisDateMs(m.date, refMs))
      .filter((t): t is number => t !== null);
    const prevOldestMs = prevDates.length > 0 ? Math.min(...prevDates) : null;

    let lastMatchedCurrIdx = -1;
    for (let i = 0; i < currList.length; i += 1) {
      if (prevSigs.has(msgSig(currList[i]))) lastMatchedCurrIdx = i;
    }

    return currList.filter((item, idx) => {
      if (prevSigs.has(msgSig(item))) return false;
      const itemMs = parseEtisDateMs(item.date, refMs);
      // Игнорируем записи, которые заметно старше предыдущей проверки (напр. всплывшие из архива при удалении свежих)
      if (itemMs !== null && Number.isFinite(prevCheckedMs) && itemMs < prevCheckedMs - STALE_GRACE_MS) {
        return false;
      }
      // Игнорируем записи в хвосте списка (после последнего известного элемента), если они старше самой старой известной
      if (prevList.length > 0 && lastMatchedCurrIdx >= 0 && idx > lastMatchedCurrIdx) {
        if (itemMs !== null && prevOldestMs !== null && itemMs <= prevOldestMs) return false;
        if (itemMs === null && prevList.length >= 5) return false;
      }
      return true;
    });
  };

  const newAnnounces = filterTrulyNewItems(prev.announces, curr.announces);
  const newMessages = filterTrulyNewItems(prev.messages, curr.messages);

  const hasAnyChanges =
    marksChanges.length > 0 ||
    scheduleChanges.length > 0 ||
    newAnnounces.length > 0 ||
    newMessages.length > 0 ||
    termChanged;

  return {
    isFirstBaseline: false,
    hasAnyChanges,
    checkedAt: curr.capturedAt,
    previousCheckedAt: prev.capturedAt,
    weekChanged,
    termChanged,
    marksChanges,
    scheduleChanges,
    newAnnounces,
    newMessages,
  };
}
