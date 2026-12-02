import * as cheerio from 'cheerio';
import type { StudentInfo } from '../models/index.ts';

const nameWithBirthDateRegex = /([а-яА-ЯёЁ\s-]+)\s*\(\d{2}\.\d{2}\.\d{4}\s*г\.р\.\)/i;

function cleanText(el: cheerio.Cheerio<any>): string {
  return el.text().replace(/\u00A0/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

/**
 * Парсер шапки и бокового меню student.psu.ru (из Damego/ETIS-mobile/src/parser/menu.ts).
 */
export function parseMenu(html: string): StudentInfo {
  const $ = cheerio.load(html);

  const rawData = $('.span12').first().text().replace(/\u00A0/g, ' ');
  const lines = rawData
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const [nameLine = '', speciality = '', educationForm = 'очная', year = ''] = lines;
  const nameMatch = nameWithBirthDateRegex.exec(nameLine);
  const name = (nameMatch ? nameMatch[1] : nameLine).trim() || 'Студент ПГНИУ';

  const yearNum = Number.parseInt(year.match(/\d{4}/)?.[0] ?? '', 10);
  const currentYear = new Date().getFullYear();
  const inferredCourse =
    Number.isFinite(yearNum) && yearNum > 2015
      ? Math.max(1, Math.min(6, currentYear - yearNum + 1))
      : 1;

  let announceCount = 0;
  let messageCount = 0;

  $('a').each((_, el) => {
    const href = $(el).attr('href') ?? '';
    const text = cleanText($(el));
    const badge = text.match(/\((\d+)\)\s*$/);
    const num = badge ? Number.parseInt(badge[1], 10) : 0;
    if (href.includes('stu_ann.announces') && num > 0) announceCount = num;
    if (href.includes('stu.teacher_notes') && num > 0) messageCount = num;
  });

  return {
    name,
    group: year ? `${year}` : 'ПГНИУ',
    faculty: speciality || 'ПГНИУ',
    educationForm: educationForm || 'очная',
    year: year || String(currentYear),
    course: inferredCourse,
    recordBook: '—',
    email: '',
    announceCount,
    messageCount,
  };
}
