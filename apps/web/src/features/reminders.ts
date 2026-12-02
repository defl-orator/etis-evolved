import type { IPair } from '@etis-pwa/core';

export type CalendarProvider = 'apple_ics' | 'google' | 'yandex';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function buildDateTime(isoDate: string, hm: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  const [hh, mm] = hm.split(':').map(Number);
  if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
    return new Date(y, m - 1, d, hh || 9, mm || 0, 0);
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh || 9, mm || 0, 0);
}

function formatUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}00Z`
  );
}

function formatLocalStamp(date: Date): string {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `T${pad(date.getHours())}${pad(date.getMinutes())}00`
  );
}

/**
 * Экспорт напоминания о паре в Apple (.ics), Google Calendar или Яндекс Календарь
 * (портировано из ETIS Reborn pair-modal.js).
 */
export function openExternalPairReminder(options: {
  provider: CalendarProvider;
  pair: IPair;
  isoDate: string;
  title: string;
  description: string;
  alarmMinutesBefore?: number;
}): void {
  const { provider, pair, isoDate, title, description, alarmMinutesBefore = 30 } = options;
  const start = buildDateTime(isoDate, pair.timeStart || '09:00');
  const end = buildDateTime(isoDate, pair.timeEnd || '10:35');
  const location = pair.audience ? `${pair.audience}${pair.building ? '/' + pair.building : ''}` : '';
  const details = [description, pair.teacher ? `Преподаватель: ${pair.teacher}` : '']
    .filter(Boolean)
    .join('\n');

  if (provider === 'google') {
    const url = new URL('https://calendar.google.com/calendar/render');
    url.searchParams.set('action', 'TEMPLATE');
    url.searchParams.set('text', title);
    url.searchParams.set('dates', `${formatUtcStamp(start)}/${formatUtcStamp(end)}`);
    if (details) url.searchParams.set('details', details);
    if (location) url.searchParams.set('location', location);
    window.open(url.toString(), '_blank', 'noopener,noreferrer');
    return;
  }

  if (provider === 'yandex') {
    const url = new URL('https://calendar.yandex.ru/event');
    url.searchParams.set('name', title);
    url.searchParams.set('startTs', start.toISOString());
    url.searchParams.set('endTs', end.toISOString());
    if (details) url.searchParams.set('description', details);
    if (location) url.searchParams.set('location', location);
    window.open(url.toString(), '_blank', 'noopener,noreferrer');
    return;
  }

  // Apple / .ics файл с будильником VALARM
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ETIS EVOLVED//Reminder//RU',
    'BEGIN:VEVENT',
    `UID:rem-${pair.id}-${Date.now()}@etis-evolved`,
    `DTSTART:${formatLocalStamp(start)}`,
    `DTEND:${formatLocalStamp(end)}`,
    `SUMMARY:${title.replace(/\r?\n/g, ' ')}`,
    location ? `LOCATION:${location.replace(/\r?\n/g, ' ')}` : '',
    details ? `DESCRIPTION:${details.replace(/\r?\n/g, '\\n')}` : '',
    'BEGIN:VALARM',
    `TRIGGER:-PT${Math.max(5, alarmMinutesBefore)}M`,
    'ACTION:DISPLAY',
    `DESCRIPTION:${title.replace(/\r?\n/g, ' ')}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = `etis-reminder-${isoDate || 'pair'}.ics`;
  a.click();
  URL.revokeObjectURL(href);
}
