import type { IPair } from '@etis-pwa/core';
import type { ConsultationItem } from './store';

const WEEKDAY_PATTERNS: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /(?:^|[^а-яёa-z])(понедельник|пн\.?)(?=$|[^а-яёa-z])/i, canonical: 'Понедельник' },
  { pattern: /(?:^|[^а-яёa-z])(вторник|вт\.?)(?=$|[^а-яёa-z])/i, canonical: 'Вторник' },
  { pattern: /(?:^|[^а-яёa-z])(среда|среду|ср\.?)(?=$|[^а-яёa-z])/i, canonical: 'Среда' },
  { pattern: /(?:^|[^а-яёa-z])(четверг|чт\.?)(?=$|[^а-яёa-z])/i, canonical: 'Четверг' },
  { pattern: /(?:^|[^а-яёa-z])(пятница|пятницу|пт\.?)(?=$|[^а-яёa-z])/i, canonical: 'Пятница' },
  { pattern: /(?:^|[^а-яёa-z])(суббота|субботу|сб\.?)(?=$|[^а-яёa-z])/i, canonical: 'Суббота' },
  { pattern: /(?:^|[^а-яёa-z])(воскресенье|вс\.?)(?=$|[^а-яёa-z])/i, canonical: 'Воскресенье' },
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

function extractWeekdays(text: string): string[] {
  const found: Array<{ idx: number; canonical: string }> = [];
  for (const entry of WEEKDAY_PATTERNS) {
    const m = entry.pattern.exec(text);
    if (m) {
      found.push({ idx: m.index, canonical: entry.canonical });
    }
  }
  found.sort((a, b) => a.idx - b.idx);
  return found.map((f) => f.canonical);
}

function extractWeekType(text: string): 'all' | 'even' | 'odd' | null {
  if (/\(?\s*неч[её]т(?:н(?:ая|ой|ые|ую)?)?\s*\)?/i.test(text)) return 'odd';
  if (/\(?\s*ч[её]т(?:н(?:ая|ой|ые|ую)?)?\s*\)?/i.test(text)) return 'even';
  return null;
}

function extractTimes(text: string): Array<{ timeStart: string; timeEnd: string }> {
  const times: Array<{ timeStart: string; timeEnd: string }> = [];
  // Диапазоны: "13:30-15:05", "13.30 – 15.05", "с 13:30 до 15:05"
  const rangeRe = /(?:с\s*)?(\d{1,2}[:.]\d{2})\s*(?:[-–—]|до)\s*(\d{1,2}[:.]\d{2})/gi;
  let stripped = text;
  let m: RegExpExecArray | null;
  while ((m = rangeRe.exec(text)) !== null) {
    times.push({
      timeStart: normalizeTime(m[1]),
      timeEnd: normalizeTime(m[2]),
    });
    stripped = stripped.replace(m[0], ' ');
  }

  // Одиночные времена: "13:30" (если не попали в диапазон)
  const singleRe = /(\d{1,2}[:.]\d{2})/g;
  while ((m = singleRe.exec(stripped)) !== null) {
    times.push({
      timeStart: normalizeTime(m[1]),
      timeEnd: '',
    });
  }
  return times;
}

export function parseConsultationSchedule(schedule: string): ParsedConsultationSlot[] {
  if (!schedule || !schedule.trim()) return [];
  const chunks = schedule
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const slots: ParsedConsultationSlot[] = [];
  let carriedWeekdays: string[] = [];
  let carriedWeekType: 'all' | 'even' | 'odd' = 'all';

  for (const chunk of chunks) {
    const chunkWeekType = extractWeekType(chunk);
    const chunkDays = extractWeekdays(chunk);
    const chunkTimes = extractTimes(chunk);

    if (chunkDays.length > 0) {
      carriedWeekdays = chunkDays;
      carriedWeekType = chunkWeekType ?? 'all';
    } else if (chunkWeekType) {
      carriedWeekType = chunkWeekType;
    }

    const activeDays = chunkDays.length > 0 ? chunkDays : carriedWeekdays;
    const activeWeekType = chunkWeekType ?? carriedWeekType;

    if (activeDays.length > 0 && chunkTimes.length > 0) {
      for (const wd of activeDays) {
        for (const t of chunkTimes) {
          slots.push({
            weekday: wd,
            timeStart: t.timeStart,
            timeEnd: t.timeEnd,
            weekType: activeWeekType,
          });
        }
      }
    }
  }
  return slots;
}

export function parseConsultationRoom(raw: string): { audience: string; building: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { audience: '', building: '' };
  const slashMatch = trimmed.match(/(\d+[а-яa-z]*)\s*[/\\]\s*(\d+[а-яa-z]*)/i);
  if (slashMatch) {
    return { audience: slashMatch[1], building: slashMatch[2] };
  }
  const cleaned = trimmed
    .replace(/^(?:ауд(?:\.|итория)?|каб(?:\.|инет)?)\s*№?\s*/i, '')
    .trim();
  return { audience: cleaned, building: '' };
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
    const rawRoom = item.room?.trim() || '';
    const isOnlineOnlyRoom = Boolean(onlineLink && /^(онлайн|дистанционно|online)$/i.test(rawRoom));
    const parsedRoom = isOnlineOnlyRoom
      ? { audience: '', building: '' }
      : parseConsultationRoom(rawRoom);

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
        audience: parsedRoom.audience,
        building: parsedRoom.building,
        teacher: shortenTeacherName(item.teacher),
        onlineLink,
        isDistance: Boolean(onlineLink && !parsedRoom.audience),
        source: 'docx',
      });
    });
  }

  return result;
}
