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

const disciplineRegex = /(.*)\s\(([а-яА-ЯёЁ.,\s]+)\)\s*$/s;
const audienceRegex = /ауд\.?\s*([^/\s(]+)(?:\/[^\s(]*)?\s*\(([^)]*?)корпус/i;
const dateRegex = /(\d{2}\.\d{2})\.\d{4}/g;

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

/**
 * Полноценный парсер /pls/stu_cus_et/stu.timetable (по архитектуре Damego/ETIS-mobile).
 */
export function parseTimeTable(html: string): ITimeTable {
  const $ = cheerio.load(html);

  const weekEls = $('.week');
  const first = Number.parseInt(weekEls.first().text().trim(), 10) || 1;
  const last = Number.parseInt(weekEls.last().text().trim(), 10) || first;
  const selected = Number.parseInt($('.week.current').first().text().trim(), 10) || first;

  const sessionWeeks: number[] = [];
  weekEls.each((_, el) => {
    const w = $(el);
    if (w.hasClass('session')) {
      const n = Number.parseInt(w.text().trim(), 10);
      if (Number.isFinite(n)) sessionWeeks.push(n);
    }
  });

  const datesRaw = clean($('.week-select').children().last().text());
  const dateMatches = [...datesRaw.matchAll(dateRegex)].map((m) => m[1]);
  const dateRange =
    dateMatches.length >= 2
      ? `${dateMatches[0]} - ${dateMatches[1]}`
      : `Неделя ${selected}`;

  const todayRu = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }).toLowerCase();
  const days: ITimeTableDay[] = [];

  $('.day').each((dayIdx, dayEl) => {
    const daySel = $(dayEl);
    const header = clean(daySel.find('h3').first().text());
    if (!header) return;

    const commaIdx = header.indexOf(',');
    const weekday = capitalize(commaIdx >= 0 ? header.slice(0, commaIdx).trim() : header);
    const dateLabel = commaIdx >= 0 ? header.slice(commaIdx + 1).trim() : '';
    const isToday = Boolean(dateLabel) && dateLabel.toLowerCase().includes(todayRu);

    const pairs: IPair[] = [];

    if (!daySel.children().last().hasClass('no_pairs')) {
      daySel.find('tr').each((trIdx, trEl) => {
        const tr = $(trEl);
        const pairInfo = tr.find('.pair_info');
        if (!pairInfo.length) return;

        const pairTimeRaw = clean(tr.find('.pair_num .eval').text());
        const position = trIdx + 1;
        const [defStart, defEnd] = PAIR_TIMES[position] ?? ['00:00', '00:00'];
        const timeStart = pairTimeRaw || defStart;
        const timeEnd = defEnd;

        pairInfo.children().each((lessonIdx, lessonEl) => {
          const lesson = $(lessonEl);
          const disRaw = clean(lesson.find('.dis').text());
          if (!disRaw) return;

          const execArr = disciplineRegex.exec(disRaw);
          const subject = execArr ? clean(execArr[1]) : disRaw;
          const { type, label, shortType } = detectPairType(execArr?.[2] ?? '');

          const teacherAnchor = lesson.find('.teacher a').first();
          const teacher = clean(teacherAnchor.length ? teacherAnchor.text() : lesson.find('.teacher').text());

          const audEl = lesson.find('.aud');
          const platformLink = audEl.find('a').first();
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
            source: 'etis',
          });
        });
      });
    }

    days.push({ weekday, dateLabel, isToday, pairs });
  });

  return {
    week: selected,
    dateRange,
    weekInfo: { first, last, selected, sessionWeeks },
    days,
  };
}
