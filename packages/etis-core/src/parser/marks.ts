import * as cheerio from 'cheerio';
import type {
  GenericPageBlock,
  ICheckpoint,
  IHistoryGrade,
  ISemesterHistory,
  ISessionMarks,
  ISubjectMarks,
} from '../models/index.ts';

function clean(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseNumber(text: string): number {
  const normalized = text.replace(',', '.').replace(/[^\d.-]/g, '');
  const value = Number.parseFloat(normalized);
  return Number.isFinite(value) ? value : 0;
}

export function estimateGrade(points: number, isCredit: boolean): string {
  if (isCredit) return points >= 41 ? 'Зачёт' : 'Незачёт';
  if (points >= 81) return 'Отлично (5)';
  if (points >= 61) return 'Хорошо (4)';
  if (points >= 41) return 'Удовл. (3)';
  return 'Неуд. (2)';
}

/**
 * Реальный парсер /pls/stu_cus_et/stu.signs?p_mode=current (оценки в семестре / КТ).
 */
export function parseSessionMarks(html: string): ISessionMarks {
  const $ = cheerio.load(html);
  const subjects: ISubjectMarks[] = [];

  const subMenu = $('.submenu').last();
  const subItems = subMenu.find('.submenu-item');
  let currentSession = 1;
  subItems.each((i, el) => {
    if (!clean($(el).find('a').text())) {
      currentSession = i + 1;
      return false;
    }
  });
  const latestSession = Math.max(1, subItems.length || currentSession);

  const headings: string[] = [];
  $('.span9 h3, h3').each((_, el) => {
    const t = clean($(el).text());
    if (t && !headings.includes(t)) headings.push(t);
  });

  $('table.common').each((tableIdx, tableEl) => {
    const table = $(tableEl);
    const trs = table.find('tr');
    const checkpoints: ICheckpoint[] = [];
    let currentMaxSum = 0;

    trs.each((_, trEl) => {
      const tr = $(trEl);
      if (tr.find('th').length > 0) return;
      const tds = tr.find('td');
      if (tds.length < 4) return;

      const theme = clean(tds.eq(0).text());
      if (!theme || theme.toLowerCase().includes('итого')) return;

      const typeWork = clean(tds.eq(1).text());
      const rawPoints = clean(tds.eq(3).text());
      const passScore = parseNumber(tds.eq(4).text());
      const currentScore = parseNumber(tds.eq(5).text());
      const maxScore = parseNumber(tds.eq(6).text()) || currentScore || 100;

      const isUnknown = rawPoints === '' || rawPoints === '-';
      const points = isUnknown || rawPoints.toLowerCase() === 'н' ? 0 : parseNumber(rawPoints);

      if (currentScore > 0) currentMaxSum += currentScore;
      else if (!isUnknown && maxScore > 0) currentMaxSum += maxScore;

      checkpoints.push({
        theme,
        type: typeWork || 'КТ',
        points,
        passScore,
        maxScore,
        isPassed: !isUnknown && points >= passScore,
        isUnknown,
      });
    });

    const lastRow = trs.last();
    const totalFromLastRow = parseNumber(lastRow.find('td').eq(1).text());
    const sumPoints = checkpoints.reduce((acc, c) => acc + c.points, 0);
    const totalPoints = totalFromLastRow > 0 ? totalFromLastRow : Math.round(sumPoints * 10) / 10;

    const totalMaxFromLast =
      parseNumber(lastRow.find('td').eq(3).text()) || parseNumber(lastRow.find('td').eq(2).text());
    const maxPoints =
      totalMaxFromLast > 0
        ? totalMaxFromLast
        : currentMaxSum > 0
          ? Math.round(currentMaxSum)
          : 100;

    const prevH3 = clean(table.prevAll('h3').first().text());
    const name = prevH3 || headings[tableIdx] || `Дисциплина ${tableIdx + 1}`;
    const isCredit = name.toLowerCase().includes('зачет') || name.toLowerCase().includes('зачёт');

    subjects.push({
      id: `subj-${tableIdx}`,
      name,
      totalPoints,
      maxPoints,
      currentGrade: estimateGrade(totalPoints, isCredit),
      isCredit,
      checkpoints,
    });
  });

  return {
    sessionName: `${currentSession} семестр`,
    currentSession,
    latestSession,
    subjects,
  };
}

/**
 * Реальный парсер /pls/stu_cus_et/stu.signs?p_mode=session (оценки за сессии).
 * Поддерживает как одну общую таблицу, так и несколько таблиц по семестрам.
 */
export function parseSessionHistory(html: string): ISemesterHistory[] {
  const $ = cheerio.load(html);
  const result: ISemesterHistory[] = [];
  let current: ISemesterHistory | null = null;

  $('table.common').each((tIdx, tableEl) => {
    const table = $(tableEl);
    const prevHeading = clean(table.prevAll('h3').first().text());

    table.find('tr').each((idx, trEl) => {
      const tr = $(trEl);
      const ths = tr.find('th');

      if (ths.length === 1) {
        const rawTitle = clean(ths.first().text());
        const m = rawTitle.match(/(\d+)\s+[а-яА-ЯёЁ]+\s*\((\d+)\s+курс/i);
        const semester = m ? Number.parseInt(m[1], 10) : result.length + 1;
        const course = m ? Number.parseInt(m[2], 10) : Math.ceil(semester / 2);

        current = {
          id: `sem-${semester}-${tIdx}-${idx}`,
          title: m ? `${semester} СЕМЕСТР, ${course} КУРС` : rawTitle.toUpperCase(),
          semester,
          course,
          gpa: 0,
          grades: [],
        };
        result.push(current);
        return;
      }

      if (ths.length > 1) return;

      const tds = tr.find('td');
      if (tds.length < 2) return;

      if (!current) {
        current = {
          id: `sem-fallback-${tIdx}`,
          title: (prevHeading || `СЕМЕСТР ${result.length + 1}`).toUpperCase(),
          semester: result.length + 1,
          course: Math.ceil((result.length + 1) / 2),
          gpa: 0,
          grades: [],
        };
        result.push(current);
      }

      const subject = clean(tds.eq(0).text());
      const markRaw = clean(tds.eq(1).text());
      if (!subject) return;

      const numMatch = markRaw.match(/^[2-5]$/);
      const numericValue = numMatch
        ? Number.parseInt(markRaw, 10)
        : markRaw.toLowerCase().includes('отл')
          ? 5
          : markRaw.toLowerCase().includes('хор')
            ? 4
            : markRaw.toLowerCase().includes('удовл')
              ? 3
              : undefined;

      const normalizedGrade = numericValue
        ? String(numericValue)
        : markRaw.toLowerCase().includes('зач')
          ? 'зачет'
          : markRaw;

      const gradeItem: IHistoryGrade = {
        id: `hg-${current.semester}-${tIdx}-${idx}`,
        subject,
        grade: normalizedGrade,
        numericValue,
        date: clean(tds.eq(2).text()) || undefined,
        teacher: clean(tds.eq(3).text()) || undefined,
      };

      current.grades.push(gradeItem);
    });
  });

  for (const sem of result) {
    const nums = sem.grades
      .map((g) => g.numericValue)
      .filter((v): v is number => typeof v === 'number');
    sem.gpa =
      nums.length > 0
        ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100
        : 0;
  }

  return result.filter((s) => s.grades.length > 0);
}

/**
 * Парсер /pls/stu_cus_et/stu.signs?p_mode=rating и p_mode=diplom.
 */
export function parseMarksTablePage(html: string): {
  blocks: GenericPageBlock[];
  semestersCount: number;
  currentSession: number;
} {
  const $ = cheerio.load(html);
  const blocks: GenericPageBlock[] = [];

  const subMenu = $('.submenu').last();
  const subItems = subMenu.find('.submenu-item');
  let currentSession = 1;
  subItems.each((i, el) => {
    if (!clean($(el).find('a').text())) {
      currentSession = i + 1;
      return false;
    }
  });

  const container = $('.span9').last().length ? $('.span9').last() : $('body');

  container.find('h3, table.common, table.slimtab_nice, .error_message, .info_message, p').each((_, el) => {
    const node = $(el);
    if (node.closest('table').length > 0 && !node.is('table')) return;

    if (node.is('h3')) {
      const text = clean(node.text());
      if (text) blocks.push({ type: 'heading', text });
      return;
    }

    if (node.is('table')) {
      const headers: string[] = [];
      const rows: { text: string; href?: string }[][] = [];
      node.find('tr').each((rIdx, trEl) => {
        const tr = $(trEl);
        const ths = tr.find('th');
        if (ths.length > 0 && headers.length === 0) {
          ths.each((_, th) => {
            headers.push(clean($(th).text()));
          });
          return;
        }
        const tds = tr.find('td');
        if (tds.length === 0) return;
        const row: { text: string; href?: string }[] = [];
        tds.each((_, td) => {
          const tdSel = $(td);
          row.push({
            text: clean(tdSel.text()),
            href: tdSel.find('a').first().attr('href'),
          });
        });
        if (row.some((c) => c.text)) rows.push(row);
        void rIdx;
      });
      if (rows.length > 0 || headers.length > 0) {
        blocks.push({ type: 'table', headers, rows });
      }
      return;
    }

    const txt = clean(node.text());
    if (txt && txt.length > 6 && !txt.startsWith('Для получения оповещений')) {
      blocks.push({ type: 'notice', text: txt });
    }
  });

  return {
    blocks,
    semestersCount: Math.max(1, subItems.length || currentSession),
    currentSession,
  };
}
