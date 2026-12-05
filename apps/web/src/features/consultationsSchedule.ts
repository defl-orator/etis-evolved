import type { IPair } from '@etis-pwa/core';
import type { ConsultationItem } from './store';

const WEEKDAY_MAP: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\b(понедельник|пн\.?)(?=\s|$|,|;|:|\d)/i, canonical: 'Понедельник' },
  { pattern: /\b(вторник|вт\.?)(?=\s|$|,|;|:|\d)/i, canonical: 'Вторник' },
  { pattern: /\b(среда|среду|ср\.?)(?=\s|$|,|;|:|\d)/i, canonical: 'Среда' },
  { pattern: /\b(четверг|чт\.?)(?=\s|$|,|;|:|\d)/i, canonical: 'Четверг' },
  { pattern: /\b(пятница|пятницу|пт\.?)(?=\s|$|,|;|:|\d)/i, canonical: 'Пятница' },
  { pattern: /\b(суббота|субботу|сб\.?)(?=\s|$|,|;|:|\d)/i, canonical: 'Суббота' },
  { pattern: /\b(воскресенье|вс\.?)(?=\s|$|,|;|:|\d)/i, canonical: 'Воскресенье' },
];

export interface ParsedConsultationSlot {
  weekday: string;
  timeStart: string;
  timeEnd: string;
  weekType: 'all' | 'even' | 'odd';
}

function normalizeTime(raw: string): string {
  const m = raw.trim().match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return raw.trim();
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

export function shortenTeacherName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 3) {
    return `${parts[0]} ${parts[1][0].toUpperCase()}.${parts[2][0].toUpperCase()}.`;
  }
  if (parts.length === 2) {
    return `${parts[0]} ${parts[1][0].toUpperCase()}.`;
  }
  return fullName.trim();
}

export function parseConsultationSchedule(schedule: string): ParsedConsultationSlot[] {
  if (!schedule || !schedule.trim()) return [];
  const chunks = schedule
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const slots: ParsedConsultationSlot[] = [];
  for (const chunk of chunks) {
    let weekType: 'all' | 'even' | 'odd' = 'all';
    if (/\(?\s*неч[её]т(?:н(?:ая|ой|ые)?)?\s*\)?/i.test(chunk)) {
      weekType = 'odd';
    } else if (/\(?\s*ч[её]т(?:н(?:ая|ой|ые)?)?\s*\)?/i.test(chunk)) {
      weekType = 'even';
    }

    let weekday = '';
    for (const entry of WEEKDAY_MAP) {
      if (entry.pattern.test(chunk)) {
        weekday = entry.canonical;
        break;
      }
    }
    if (!weekday) continue;

    const rangeMatch = chunk.match(/(\d{1,2}[:.]\d{2})\s*[-–—]\s*(\d{1,2}[:.]\d{2})/);
    const singleMatch = !rangeMatch ? chunk.match(/(\d{1,2}[:.]\d{2})/) : null;
    const timeStart = rangeMatch
      ? normalizeTime(rangeMatch[1])
      : singleMatch
        ? normalizeTime(singleMatch[1])
        : '';
    const timeEnd = rangeMatch ? normalizeTime(rangeMatch[2]) : '';
    if (!timeStart) continue;

    slots.push({ weekday, timeStart, timeEnd, weekType });
  }
  return slots;
}

export function getConsultationPairsForDay(
  consultations: ConsultationItem[],
  hiddenTabs: string[],
  weekNum: number,
  weekday: string,
): IPair[] {
  if (!consultations.length) return [];
  const hiddenSet = new Set(hiddenTabs);
  const isEvenWeek = weekNum % 2 === 0;
  const targetDayLower = weekday.trim().toLowerCase();
  const result: IPair[] = [];

  for (const item of consultations) {
    const tabName = item.tabName?.trim() || 'Мой список';
    if (hiddenSet.has(tabName)) continue;
    if (item.isActive !== true) continue;

    const slots = parseConsultationSchedule(item.schedule);
    const linkMatch = item.note?.match(/https?:\/\/\S+/i);
    const onlineLink = linkMatch ? linkMatch[0].replace(/[.,;)]+$/, '') : undefined;

    slots.forEach((slot, idx) => {
      if (slot.weekday.toLowerCase() !== targetDayLower) return;
      if (slot.weekType === 'even' && !isEvenWeek) return;
      if (slot.weekType === 'odd' && isEvenWeek) return;

      result.push({
        id: `cons-${item.id}-${idx}`,
        position: 0,
        timeStart: slot.timeStart,
        timeEnd: slot.timeEnd,
        subject: 'Консультация',
        type: 'consultation',
        typeLabel: 'Консультация',
        shortType: 'КОНС',
        audience: item.room?.trim() || '',
        building: '',
        teacher: shortenTeacherName(item.teacher),
        onlineLink,
        isDistance: Boolean(onlineLink && !item.room?.trim()),
        source: 'docx',
      });
    });
  }

  return result;
}
