/**
 * Умный парсер дат, времени и аудиторий в текстах объявлений и сообщений (аналог Reborn event-links.js).
 */
export interface ParsedEventMatch {
  rawText: string;
  isoDate: string; // YYYY-MM-DD
  dateLabel: string; // DD.MM.YYYY
  weekday: string; // Понедельник..Воскресенье
  timeStart: string; // HH:MM
  timeEnd: string; // HH:MM
  audience: string;
}

export type EventTextSegment =
  | { type: 'text'; text: string }
  | { type: 'event'; text: string; event: ParsedEventMatch };

const WEEKDAYS_RU = [
  'Воскресенье',
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
];

const MONTHS_GEN: Record<string, number> = {
  января: 0,
  февраля: 1,
  марта: 2,
  апреля: 3,
  мая: 4,
  июня: 5,
  июля: 6,
  августа: 7,
  сентября: 8,
  октября: 9,
  ноября: 10,
  декабря: 11,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function addMinutes(time: string, minsToAdd: number): string {
  const m = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '11:30';
  const total = Number(m[1]) * 60 + Number(m[2]) + minsToAdd;
  const h = Math.floor(total / 60) % 24;
  const min = total % 60;
  return `${pad2(h)}:${pad2(min)}`;
}

function buildDateInfo(d: Date, timeStart?: string, audience = ''): ParsedEventMatch {
  const isoDate = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const dateLabel = `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
  const weekday = WEEKDAYS_RU[d.getDay()] || 'Понедельник';
  const start = timeStart || '10:00';
  const end = addMinutes(start, 95);
  return {
    rawText: '',
    isoDate,
    dateLabel,
    weekday,
    timeStart: start,
    timeEnd: end,
    audience,
  };
}

function extractNearbyAudience(fullText: string, endIndex: number): string {
  const slice = fullText.slice(endIndex, endIndex + 65);
  const m = slice.match(
    /(?:ауд(?:\.|итории|итория)?|каб(?:\.|инете|инет)?)\s*№?\s*([0-9]+[а-яa-z]?(?:\s*\/\s*[0-9]+)?)/i,
  );
  if (m) return `ауд. ${m[1].replace(/\s+/g, '')}`;
  const corp = slice.match(/корп(?:\.|усе|ус)?\s*№?\s*([0-9]+)/i);
  if (corp) return `корп. ${corp[1]}`;
  return '';
}

const EVENT_REGEX =
  /\b(?:(сегодня|завтра|послезавтра)|(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+(20\d{2})\s*(?:г\.?|года)?)?|(\d{1,2})\.(\d{2})(?:\.(20\d{2}|\d{2}))?)(?:\s*(?:,|\s)?\s*(?:в|с)\s*(\d{1,2})[:.](\d{2}))?\b/gi;

/**
 * Разбивает текст на обычные фрагменты и кликабельные «умные даты».
 */
export function parseEventLinks(text: string, referenceDate = new Date()): EventTextSegment[] {
  if (!text || text.length < 4) return [{ type: 'text', text }];

  const segments: EventTextSegment[] = [];
  let lastIndex = 0;
  EVENT_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = EVENT_REGEX.exec(text)) !== null) {
    const raw = match[0];
    const startIdx = match.index;
    const endIdx = startIdx + raw.length;

    const relWord = match[1]?.toLowerCase();
    const rusDay = match[2] ? Number.parseInt(match[2], 10) : null;
    const rusMonth = match[3] ? MONTHS_GEN[match[3].toLowerCase()] : undefined;
    const rusYear = match[4] ? Number.parseInt(match[4], 10) : null;
    const dotDay = match[5] ? Number.parseInt(match[5], 10) : null;
    const dotMonth = match[6] ? Number.parseInt(match[6], 10) - 1 : null;
    const dotYearRaw = match[7];
    const timeH = match[8] ? Number.parseInt(match[8], 10) : null;
    const timeM = match[9] ? Number.parseInt(match[9], 10) : null;

    let dateObj: Date | null = null;

    if (relWord) {
      dateObj = new Date(referenceDate);
      dateObj.setHours(0, 0, 0, 0);
      if (relWord === 'завтра') dateObj.setDate(dateObj.getDate() + 1);
      else if (relWord === 'послезавтра') dateObj.setDate(dateObj.getDate() + 2);
    } else if (rusDay !== null && rusMonth !== undefined && rusDay >= 1 && rusDay <= 31) {
      const y = rusYear ?? referenceDate.getFullYear();
      dateObj = new Date(y, rusMonth, rusDay);
    } else if (
      dotDay !== null &&
      dotMonth !== null &&
      dotDay >= 1 &&
      dotDay <= 31 &&
      dotMonth >= 0 &&
      dotMonth <= 11
    ) {
      let y = referenceDate.getFullYear();
      if (dotYearRaw) {
        y = dotYearRaw.length === 2 ? 2000 + Number.parseInt(dotYearRaw, 10) : Number.parseInt(dotYearRaw, 10);
      }
      dateObj = new Date(y, dotMonth, dotDay);
    }

    if (!dateObj || Number.isNaN(dateObj.getTime())) continue;

    let timeStart: string | undefined;
    if (timeH !== null && timeM !== null && timeH >= 0 && timeH <= 23 && timeM >= 0 && timeM <= 59) {
      timeStart = `${pad2(timeH)}:${pad2(timeM)}`;
    }

    if (startIdx > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, startIdx) });
    }

    const audience = extractNearbyAudience(text, endIdx);
    const ev = buildDateInfo(dateObj, timeStart, audience);
    ev.rawText = raw;

    segments.push({
      type: 'event',
      text: raw,
      event: ev,
    });
    lastIndex = endIdx;
  }

  if (lastIndex === 0) return [{ type: 'text', text }];
  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }
  return segments;
}
