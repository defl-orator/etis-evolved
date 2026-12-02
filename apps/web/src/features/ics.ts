import type { IPair, ITimeTable } from '@etis-pwa/core';

export interface ImportedCalendarEvent {
  id: string;
  weekday: string;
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

function parseIcsDate(raw: string): Date | null {
  const clean = raw.replace(/^.*:/, '').trim();
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})?(\d{2})?/);
  if (!match) return null;
  const [, y, m, d, hh = '09', mm = '00'] = match;
  return new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm));
}

function formatHm(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * Клиентский парсер .ics (iCalendar) из Google Calendar / Apple iCloud.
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
    let dtStart = '';
    let dtEnd = '';

    for (const line of lines) {
      if (line.startsWith('SUMMARY')) summary = line.replace(/^SUMMARY[^:]*:/, '').trim();
      else if (line.startsWith('LOCATION')) location = line.replace(/^LOCATION[^:]*:/, '').trim();
      else if (line.startsWith('DTSTART')) dtStart = line;
      else if (line.startsWith('DTEND')) dtEnd = line;
    }

    const start = parseIcsDate(dtStart);
    const end = parseIcsDate(dtEnd) ?? (start ? new Date(start.getTime() + 90 * 60000) : null);
    if (!summary || !start || !end) return;

    const weekday = WEEKDAYS_RU[start.getDay()];
    events.push({
      id: `ics-${idx}-${start.getTime()}`,
      weekday,
      pair: {
        id: `ics-${idx}-${start.getTime()}`,
        position: 0,
        timeStart: formatHm(start),
        timeEnd: formatHm(end),
        subject: summary,
        type: 'external',
        typeLabel: 'Календарь (.ics)',
        shortType: 'ICS',
        teacher: 'Внешний календарь',
        audience: location || 'Календарь',
        building: '',
        source: 'ics',
      },
    });
  });

  return events;
}

/**
 * Генерация .ics файла из текущего расписания для экспорта в Google / Apple Calendar.
 */
export function exportTimetableToIcs(timetable: ITimeTable): string {
  const now = new Date();
  const mondayOffset = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset);

  const dayMap: Record<string, number> = {
    Понедельник: 0,
    Вторник: 1,
    Среда: 2,
    Четверг: 3,
    Пятница: 4,
    Суббота: 5,
    Воскресенье: 6,
  };

  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date, hm: string) => {
    const [hh = '09', mm = '00'] = hm.split(':');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${hh}${mm}00`;
  };

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ETIS EVOLVED//PWA//RU',
    `X-WR-CALNAME:ЕТИС — Неделя ${timetable.week}`,
  ];

  for (const day of timetable.days) {
    const offset = dayMap[day.weekday] ?? 0;
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + offset);
    for (const pair of day.pairs) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:${pair.id}@etis-evolved`,
        `DTSTART:${fmt(date, pair.timeStart)}`,
        `DTEND:${fmt(date, pair.timeEnd)}`,
        `SUMMARY:${pair.subject} (${pair.typeLabel})`,
        `LOCATION:${pair.audience}${pair.building ? '/' + pair.building : ''}`,
        `DESCRIPTION:Преподаватель: ${pair.teacher}`,
        'END:VEVENT',
      );
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
