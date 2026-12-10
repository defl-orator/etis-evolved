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

  const msgSig = (m: McpSnapshotMessage) =>
    `${m.date.trim()}|${m.author.trim()}|${m.subject.trim()}`.toLowerCase();

  const prevAnnSigs = new Set(prev.announces.map(msgSig));
  const newAnnounces =
    prev.announces.length === 0 && curr.announces.length > 5
      ? []
      : curr.announces.filter((a) => !prevAnnSigs.has(msgSig(a)));

  const prevMsgSigs = new Set(prev.messages.map(msgSig));
  const newMessages =
    prev.messages.length === 0 && curr.messages.length > 5
      ? []
      : curr.messages.filter((m) => !prevMsgSigs.has(msgSig(m)));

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
