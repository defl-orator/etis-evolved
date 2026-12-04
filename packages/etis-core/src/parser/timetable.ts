import * as cheerio from 'cheerio';
import type { IPair, ITimeTable, ITimeTableDay } from '../models/index.ts';

const PAIR_TIMES: Record<number, [string, string]> = {
  1: ['08:00', '09:35'],
  2: ['09:45', '11:20'],
  3: ['11:30', '13:05'],
  4: ['13:30', '15:05'],
  5: ['15:15', '16:50'],
  6: ['17:00', '18:35'],
  7: ['18:45', '20:15'],
  8: ['20:25', '21:55'],
};

const RU_MONTHS: Record<string, number> = {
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

const disciplineRegex = /(.*)\s\(([а-яА-ЯёЁ.,\s]+)\)\s*$/s;
const audienceRegex = /ауд\.?\s*([^/\s(]+)(?:\/[^\s(]*)?\s*\(([^)]*?)корпус/i;
const dateRegex = /(\d{2})\.(\d{2})\.(\d{4})/g;

function clean(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function detectPairType(raw: string): { type: IPair['type']; label: string; shortType: string } {
  const lower = raw.toLowerCase();
  if (lower.includes('лек')) return { type: 'lecture', label: 'Лекция', shortType: 'ЛЕК' };
  if (lower.includes('практ') || lower.includes('сем')) {
    return { type: 'practice', label: 'Практика', shortType: 'ПРАКТ' };
  }
  if (lower.includes('лаб')) return { type: 'lab', label: 'Лабораторная', shortType: 'ЛАБ' };
  if (lower.includes('конс')) return { type: 'consultation', label: 'Консультация', shortType: 'КОНС' };
  return { type: 'other', label: raw.trim() || 'Занятие', shortType: 'ПАРА' };
}

function formatAudience(raw: string): { audience: string; building: string } {
  const trimmed = clean(raw);
  const m = audienceRegex.exec(trimmed);
  if (m) {
    const num = m[1].trim();
    const bld = m[2].replace(/[^\dа-яА-ЯёЁ]/g, '').trim();
    return { audience: bld ? `${num}/${bld}` : num, building: '' };
  }
  return { audience: trimmed, building: '' };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function normalizeHm(raw: string, fallback: string): string {
  const m = raw.match(/(\d{1,2}):(\d{2})/);
  if (!m) return fallback;
  return `${pad2(Number.parseInt(m[1], 10))}:${m[2]}`;
}

function parseIsoDateFromLabel(dateLabel: string, refYear: number, refMonth?: number): string | undefined {
  const mText = dateLabel.match(/(\d{1,2})\s+([а-яА-ЯёЁ]+)/i);
  if (mText) {
    const day = Number.parseInt(mText[1], 10);
    const month = RU_MONTHS[mText[2].toLowerCase()];
    if (month !== undefined) {
      let year = refYear;
      if (refMonth !== undefined) {
        if (refMonth === 11 && month === 0) year += 1;
        else if (refMonth === 0 && month === 11) year -= 1;
      }
      return `${year}-${pad2(month + 1)}-${pad2(day)}`;
    }
  }
  const mNum = dateLabel.match(/(\d{2})\.(\d{2})(?:\.(\d{4}))?/);
  if (mNum) {
    const day = Number.parseInt(mNum[1], 10);
    const month = Number.parseInt(mNum[2], 10);
    const year = mNum[3] ? Number.parseInt(mNum[3], 10) : refYear;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }
  return undefined;
}

function computeIsPast(isoDate: string | undefined, timeEnd: string): boolean {
  if (!isoDate) return false;
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  if (isoDate < todayIso) return true;
  if (isoDate > todayIso) return false;
  const [eh, em] = timeEnd.split(':').map(Number);
  if (!Number.isFinite(eh) || !Number.isFinite(em)) return false;
  return now.getHours() * 60 + now.getMinutes() >= eh * 60 + em;
}

/**
 * Полноценный парсер /pls/stu_cus_et/stu.timetable (по архитектуре Damego/ETIS-mobile + Reborn).
 */
export function parseTimeTable(html: string): ITimeTable {
  const $ = cheerio.load(html);

  const weekEls = $('.week');
  const first = Number.parseInt(weekEls.first().text().trim(), 10) || 1;
  const last = Number.parseInt(weekEls.last().text().trim(), 10) || first;
  const selected = Number.parseInt($('.week.current').first().text().trim(), 10) || first;

  const sessionWeeks: number[] = [];
  const holidayWeeks: number[] = [];
  weekEls.each((_, el) => {
    const w = $(el);
    const n = Number.parseInt(w.text().trim(), 10);
    if (!Number.isFinite(n)) return;
    const cls = (w.attr('class') ?? '').toLowerCase();
    const title = (w.attr('title') ?? w.find('a').attr('title') ?? '').toLowerCase();
    const style = (w.attr('style') ?? w.find('a').attr('style') ?? '').toLowerCase();

    const isHoliday =
      cls.includes('holiday') ||
      cls.includes('vac') ||
      title.includes('каникул') ||
      style.includes('green') ||
      style.includes('#008000') ||
      style.includes('0, 128, 0');
    const isSession =
      !isHoliday &&
      (cls.includes('session') ||
        cls.includes('exam') ||
        cls.includes('attest') ||
        /сесс|аттестац|экзам/.test(title) ||
        style.includes('red') ||
        style.includes('#ff0000'));

    if (isHoliday) holidayWeeks.push(n);
    else if (isSession) sessionWeeks.push(n);
  });

  const datesRaw = clean($('.week-select').children().last().text());
  const fullDates = [...datesRaw.matchAll(dateRegex)];
  const dateRange =
    fullDates.length >= 2
      ? `${fullDates[0][1]}.${fullDates[0][2]} - ${fullDates[1][1]}.${fullDates[1][2]}`
      : `Неделя ${selected}`;

  const refYear = fullDates[0] ? Number.parseInt(fullDates[0][3], 10) : new Date().getFullYear();
  const refMonth = fullDates[0] ? Number.parseInt(fullDates[0][2], 10) - 1 : undefined;

  const now = new Date();
  const todayIso = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const todayRu = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }).toLowerCase();
  const days: ITimeTableDay[] = [];

  $('.day').each((dayIdx, dayEl) => {
    const daySel = $(dayEl);
    const header = clean(daySel.find('h3').first().text());
    if (!header) return;

    const commaIdx = header.indexOf(',');
    const weekday = capitalize(commaIdx >= 0 ? header.slice(0, commaIdx).trim() : header);
    const dateLabel = commaIdx >= 0 ? header.slice(commaIdx + 1).trim() : '';
    const isoDate = parseIsoDateFromLabel(dateLabel, refYear, refMonth);
    const isToday = isoDate
      ? isoDate === todayIso
      : Boolean(dateLabel) && dateLabel.toLowerCase().includes(todayRu);

    const pairs: IPair[] = [];

    if (!daySel.children().last().hasClass('no_pairs')) {
      daySel.find('tr').each((trIdx, trEl) => {
        const tr = $(trEl);
        const pairInfo = tr.find('.pair_info');
        if (!pairInfo.length) return;

        const pairTimeRaw = clean(tr.find('.pair_num .eval').text());
        const numOnlyText = clean(tr.find('.pair_num').clone().find('.eval').remove().end().text());
        const parsedPos = Number.parseInt(numOnlyText.match(/\d+/)?.[0] ?? '', 10);
        const position =
          Number.isFinite(parsedPos) && parsedPos >= 1 && parsedPos <= 8
            ? parsedPos
            : trIdx + 1;
        const [defStart, defEnd] = PAIR_TIMES[position] ?? ['00:00', '00:00'];
        const timeStart = normalizeHm(pairTimeRaw, defStart);
        const timeEnd = defEnd;

        pairInfo.children().each((lessonIdx, lessonEl) => {
          const lesson = $(lessonEl);
          const disEl = lesson.find('.dis');
          const disRaw = clean(disEl.text());
          if (!disRaw) return;

          const subjectLink = disEl.find('a').first().attr('href')?.trim() || undefined;
          const execArr = disciplineRegex.exec(disRaw);
          const subject = execArr ? clean(execArr[1]) : disRaw;
          const { type, label, shortType } = detectPairType(execArr?.[2] ?? '');

          const teacherEl = lesson.find('.teacher');
          const teacherAnchor = teacherEl.find('a').first();
          const teacher = clean(teacherAnchor.length ? teacherAnchor.text() : teacherEl.text());

          const evalAnchor = lesson.find('a[href*="estimate"], .eval a').first();
          const evalLink = evalAnchor.attr('href') || undefined;

          const audEl = lesson.find('.aud');
          const platformLink = audEl.find('a').first();
          const platformHref = platformLink.attr('href') || undefined;
          const audText = clean(audEl.text());
          const isDistance =
            audText.toLowerCase().includes('дистанционно') ||
            audText.toLowerCase().includes('онлайн') ||
            Boolean(platformLink.length && !platformLink.attr('data-context'));

          const { audience, building } = isDistance
            ? { audience: audText || 'Дистанционно', building: '' }
            : formatAudience(audText);

          pairs.push({
            id: `${selected}-${dayIdx}-${position}-${lessonIdx}`,
            position,
            timeStart,
            timeEnd,
            subject,
            type,
            typeLabel: label,
            shortType,
            teacher,
            audience,
            building,
            isDistance,
            isPast: computeIsPast(isoDate, timeEnd),
            subjectLink,
            onlineLink: isDistance && platformHref ? platformHref : undefined,
            evalLink,
            source: 'etis',
          });
        });
      });
    }

    days.push({ weekday, dateLabel, isoDate, isToday, pairs });
  });

  const rawFeedbackUrl = $('a.estimate_tt, a[href*="estimate_tt_form"]').first().attr('href')?.trim();
  const feedbackUrl = rawFeedbackUrl ? rawFeedbackUrl.replace(/^\/+/, '') : undefined;

  const rawIcalUrl = $('#resources #textbox, #calendar input[type="text"], #textbox')
    .first()
    .attr('value')
    ?.trim();
  const icalUrl = rawIcalUrl && /^https?:\/\/|^webcal:\/\//i.test(rawIcalUrl) ? rawIcalUrl : undefined;

  return {
    week: selected,
    dateRange,
    ...(feedbackUrl ? { feedbackUrl } : {}),
    ...(icalUrl ? { icalUrl } : {}),
    weekInfo: { first, last, selected, sessionWeeks, holidayWeeks },
    days,
  };
}

/**
 * Вычисляет номер реальной текущей календарной недели на основе дат дней загруженного расписания.
 * Работает надёжно даже в воскресенье, на другой выбранной неделе и в оффлайн-кэше.
 */
export function inferActualWeekFromTimetable(
  tt: ITimeTable | undefined | null,
  referenceDate: Date = new Date(),
): number | undefined {
  if (!tt || !Array.isArray(tt.days)) return undefined;
  for (const day of tt.days) {
    if (!day.isoDate) continue;
    const m = day.isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) continue;
    const dUtc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
    if (Number.isNaN(dUtc.getTime())) continue;

    const ttOffset = (dUtc.getUTCDay() + 6) % 7;
    const ttMondayMs = dUtc.getTime() - ttOffset * 86_400_000;

    const nowUtc = new Date(
      Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 12, 0, 0),
    );
    const nowOffset = (nowUtc.getUTCDay() + 6) % 7;
    const nowMondayMs = nowUtc.getTime() - nowOffset * 86_400_000;

    const weekDiff = Math.round((nowMondayMs - ttMondayMs) / (7 * 86_400_000));
    const candidate = tt.week + weekDiff;
    if (candidate >= tt.weekInfo.first && candidate <= tt.weekInfo.last) {
      return candidate;
    }
    return undefined;
  }
  return undefined;
}
