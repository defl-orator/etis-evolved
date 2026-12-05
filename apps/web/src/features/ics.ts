import type { IPair, ITimeTable } from '@etis-pwa/core';

export interface ImportedCalendarEvent {
  id: string;
  weekday: string;
  startDateIso?: string;
  endDateIso?: string;
  rrule?: string;
  exdates?: string[];
  pair: IPair;
}

const WEEKDAYS_RU = [
  'Воскресенье',
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
];

const BYDAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseIsoDate(iso: string): Date | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function unescapeIcalText(str: string): string {
  return str
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function escapeIcalText(str: string): string {
  if (!str) return '';
  return str
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function parseIcsDate(raw: string): { date: Date; allDay: boolean } | null {
  if (!raw) return null;
  const value = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw;
  const clean = value.replace(/[^0-9TZ]/gi, '').toUpperCase();

  if (clean.length === 8) {
    const y = Number.parseInt(clean.slice(0, 4), 10);
    const m = Number.parseInt(clean.slice(4, 6), 10) - 1;
    const d = Number.parseInt(clean.slice(6, 8), 10);
    return { date: new Date(y, m, d, 0, 0, 0), allDay: true };
  }

  const match = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!match) return null;
  const y = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10) - 1;
  const d = Number.parseInt(match[3], 10);
  const hh = Number.parseInt(match[4], 10);
  const mm = Number.parseInt(match[5], 10);
  const ss = match[6] ? Number.parseInt(match[6], 10) : 0;
  const isUtc = Boolean(match[7]);

  return {
    date: isUtc ? new Date(Date.UTC(y, m, d, hh, mm, ss)) : new Date(y, m, d, hh, mm, ss),
    allDay: false,
  };
}

function formatHm(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * Клиентский парсер .ics (iCalendar) из Google Calendar / Apple iCloud / Яндекс Календаря.
 * Поддерживает RRULE (DAILY / WEEKLY / MONTHLY, INTERVAL, BYDAY, UNTIL), EXDATE и STATUS:CANCELLED.
 */
export function parseIcsCalendar(icsText: string): ImportedCalendarEvent[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split('BEGIN:VEVENT').slice(1);
  const events: ImportedCalendarEvent[] = [];

  blocks.forEach((block, idx) => {
    const endIdx = block.indexOf('END:VEVENT');
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
    const lines = body.split(/\r?\n/);

    let summary = '';
    let location = '';
    let url = '';
    let dtStartRaw = '';
    let dtEndRaw = '';
    let rrule = '';
    let cancelled = false;
    const exdates: string[] = [];

    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx < 0) continue;
      const key = line.slice(0, colonIdx).split(';')[0].toUpperCase();
      const val = line.slice(colonIdx + 1).trim();

      if (key === 'SUMMARY') summary = unescapeIcalText(val);
      else if (key === 'LOCATION') location = unescapeIcalText(val);
      else if (key === 'URL') url = val;
      else if (key === 'DTSTART') dtStartRaw = line;
      else if (key === 'DTEND') dtEndRaw = line;
      else if (key === 'RRULE') rrule = val.toUpperCase();
      else if (key === 'EXDATE') {
        for (const part of val.split(',')) {
          const digits = part.replace(/[^0-9]/g, '').slice(0, 8);
          if (digits.length === 8) exdates.push(digits);
        }
      } else if (key === 'STATUS' && val.toUpperCase() === 'CANCELLED') {
        cancelled = true;
      }
    }

    if (cancelled) return;
    const parsedStart = parseIcsDate(dtStartRaw);
    if (!summary || !parsedStart) return;
    const parsedEnd = parseIcsDate(dtEndRaw);
    const start = parsedStart.date;
    const end = parsedEnd?.date ?? new Date(start.getTime() + 90 * 60000);

    const weekday = WEEKDAYS_RU[start.getDay()];
    const startDateIso = toIsoDate(start);
    const endDateIso = toIsoDate(end);

    events.push({
      id: `ics-${idx}-${start.getTime()}`,
      weekday,
      startDateIso,
      endDateIso,
      rrule: rrule || undefined,
      exdates: exdates.length > 0 ? exdates : undefined,
      pair: {
        id: `ics-${idx}-${start.getTime()}`,
        position: 0,
        timeStart: parsedStart.allDay ? '08:00' : formatHm(start),
        timeEnd: parsedStart.allDay ? '21:55' : formatHm(end),
        subject: summary,
        type: 'external',
        typeLabel: 'Календарь (.ics)',
        shortType: 'ICS',
        teacher: 'Внешний календарь',
        audience: location || 'Календарь',
        building: '',
        onlineLink: url && /^https?:\/\//i.test(url) ? url : undefined,
        source: 'ics',
      },
    });
  });

  return events;
}

/**
 * Проверяет, попадает ли событие внешнего .ics календаря на указанную дату дня расписания
 * с учётом RRULE (DAILY / WEEKLY / MONTHLY, INTERVAL, BYDAY, UNTIL) и EXDATE.
 */
export function icsEventOccursOnDate(
  ev: ImportedCalendarEvent,
  targetIso?: string,
  targetWeekday?: string,
): boolean {
  // Обратная совместимость со старыми событиями без startDateIso или днями без isoDate
  if (!ev.startDateIso || !targetIso) {
    return Boolean(targetWeekday && ev.weekday === targetWeekday);
  }

  const targetDate = parseIsoDate(targetIso);
  const startDate = parseIsoDate(ev.startDateIso);
  if (!targetDate || !startDate) {
    return Boolean(targetWeekday && ev.weekday === targetWeekday);
  }

  // Проверка исключённых дат (EXDATE)
  if (ev.exdates && ev.exdates.length > 0) {
    const compact = `${targetDate.getFullYear()}${pad2(targetDate.getMonth() + 1)}${pad2(targetDate.getDate())}`;
    if (ev.exdates.includes(compact)) return false;
  }

  if (!ev.rrule) {
    if (ev.startDateIso === targetIso) return true;
    if (ev.endDateIso && ev.endDateIso > ev.startDateIso) {
      return targetIso >= ev.startDateIso && targetIso < ev.endDateIso;
    }
    return false;
  }

  if (targetDate.getTime() < startDate.getTime()) return false;

  const untilMatch = ev.rrule.match(/UNTIL=([0-9TZ]+)/i);
  if (untilMatch) {
    const parsedUntil = parseIcsDate(untilMatch[1]);
    if (parsedUntil) {
      const untilEnd = new Date(
        parsedUntil.date.getFullYear(),
        parsedUntil.date.getMonth(),
        parsedUntil.date.getDate(),
        23,
        59,
        59,
        999,
      );
      if (targetDate.getTime() > untilEnd.getTime()) return false;
    }
  }

  const intervalMatch = ev.rrule.match(/INTERVAL=(\d+)/i);
  const interval = Math.max(1, intervalMatch ? Number.parseInt(intervalMatch[1], 10) : 1);

  if (ev.rrule.includes('FREQ=DAILY')) {
    const diffDays = Math.round((targetDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000));
    return diffDays % interval === 0;
  }

  if (ev.rrule.includes('FREQ=WEEKLY')) {
    const getMonMs = (d: Date) => {
      const nd = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      nd.setDate(nd.getDate() - ((nd.getDay() + 6) % 7));
      return nd.getTime();
    };
    const diffWeeks = Math.round((getMonMs(targetDate) - getMonMs(startDate)) / (7 * 24 * 60 * 60 * 1000));
    if (diffWeeks < 0 || diffWeeks % interval !== 0) return false;

    const byDayMatch = ev.rrule.match(/BYDAY=([^;]+)/i);
    if (byDayMatch) {
      const allowedDays = byDayMatch[1]
        .split(',')
        .map((code) => BYDAY_MAP[code.replace(/[^A-Z]/g, '').slice(-2)])
        .filter((d) => d !== undefined);
      if (allowedDays.length > 0) {
        return allowedDays.includes(targetDate.getDay());
      }
    }
    return targetDate.getDay() === startDate.getDay();
  }

  if (ev.rrule.includes('FREQ=MONTHLY')) {
    const diffMonths =
      (targetDate.getFullYear() - startDate.getFullYear()) * 12 +
      (targetDate.getMonth() - startDate.getMonth());
    if (diffMonths < 0 || diffMonths % interval !== 0) return false;
    return targetDate.getDate() === startDate.getDate();
  }

  return ev.startDateIso === targetIso;
}

/**
 * Генерация .ics файла из текущего расписания для экспорта в Google / Apple Calendar.
 * Использует реальные даты (isoDate) просматриваемой недели и экранирование RFC 5545.
 */
export function exportTimetableToIcs(timetable: ITimeTable): string {
  const now = new Date();
  const mondayOffset = (now.getDay() + 6) % 7;
  const fallbackMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset);

  const dayMap: Record<string, number> = {
    Понедельник: 0,
    Вторник: 1,
    Среда: 2,
    Четверг: 3,
    Пятница: 4,
    Суббота: 5,
    Воскресенье: 6,
  };

  const fmt = (d: Date, hm: string) => {
    const [hh = '09', mm = '00'] = hm.split(':');
    return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(Number(hh))}${pad2(Number(mm))}00`;
  };
  const dtStamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;

  // Вычисляем опорный понедельник из первого дня с isoDate (если он есть)
  let weekMonday = fallbackMonday;
  for (const day of timetable.days) {
    if (day.isoDate) {
      const parsed = parseIsoDate(day.isoDate);
      if (parsed) {
        const idx = dayMap[day.weekday] ?? (parsed.getDay() + 6) % 7;
        weekMonday = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate() - idx);
        break;
      }
    }
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ETIS EVOLVED//PWA//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcalText(`ЕТИС — Неделя ${timetable.week}`)}`,
  ];

  for (const day of timetable.days) {
    const parsedDay = day.isoDate ? parseIsoDate(day.isoDate) : null;
    const offset = dayMap[day.weekday] ?? 0;
    const date =
      parsedDay ??
      new Date(weekMonday.getFullYear(), weekMonday.getMonth(), weekMonday.getDate() + offset);

    for (const pair of day.pairs) {
      const location = pair.audience
        ? `${pair.audience}${pair.building && !pair.audience.includes('/') ? `/${pair.building}` : ''}`
        : '';
      const eventLines = [
        'BEGIN:VEVENT',
        `UID:etis-w${timetable.week}-${pair.id}@etisevolved.ru`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${fmt(date, pair.timeStart)}`,
        `DTEND:${fmt(date, pair.timeEnd || pair.timeStart)}`,
        `SUMMARY:${escapeIcalText(`${pair.subject} (${pair.shortType})`)}`,
        location ? `LOCATION:${escapeIcalText(location)}` : '',
        pair.teacher ? `ORGANIZER;CN=${escapeIcalText(pair.teacher)}:mailto:noreply@psu.ru` : '',
        `DESCRIPTION:${escapeIcalText(`${pair.typeLabel}${pair.teacher ? ` · ${pair.teacher}` : ''}`)}`,
        'END:VEVENT',
      ].filter(Boolean);
      lines.push(...eventLines);
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
