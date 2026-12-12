import * as cheerio from 'cheerio';
import type {
  GenericPageBlock,
  ICheckpoint,
  IHistoryGrade,
  IPointUpdate,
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
 * Парсит все 9 колонок ЕТИС (как в Damego/ETIS-mobile/src/parser/sessionPoints.ts):
 * Тема, Вид работы, Вид контроля, Оценка, Проходной, Текущий макс, Макс, Дата, Преподаватель + data-url истории баллов.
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
      if (!theme || /^(всего|итого)(?:[\s:–—-]|$)/i.test(theme)) return;
      const rawThemeLink = tds.eq(0).find('a').attr('href')?.trim();
      const themeLink = rawThemeLink && !rawThemeLink.startsWith('#') && !rawThemeLink.startsWith('javascript:')
        ? rawThemeLink.replace(/^\/+/, '')
        : undefined;

      const typeWork = clean(tds.eq(1).text());
      const controlType = clean(tds.eq(2).text()) || undefined;
      const rawPoints = clean(tds.eq(3).text());
      const passScore = parseNumber(tds.eq(4).text());
      const currentScoreRaw = clean(tds.eq(5).text());
      const currentScore = currentScoreRaw ? parseNumber(currentScoreRaw) : 0;
      const maxScore = parseNumber(tds.eq(6).text()) || 0;
      const date = clean(tds.eq(7).text()) || undefined;
      const teacher = clean(tds.eq(8).text()) || undefined;
      const rawDataUrl = tds.eq(3).attr('data-url')?.trim();
      const updatesUrl = rawDataUrl ? rawDataUrl.replace(/^\/+/, '') : undefined;

      const isAbsent = rawPoints.toLowerCase() === 'н';
      const isUnknown = rawPoints === '' || rawPoints === '-' || rawPoints === '—';
      const points = isUnknown || isAbsent ? 0 : parseNumber(rawPoints);
      const isFailed = Boolean(tr.attr('style'));
      const isEntranceTest =
        /входн/i.test(theme) || /входн/i.test(controlType ?? '');

      if (!isUnknown && !isEntranceTest && maxScore > 0) {
        currentMaxSum += maxScore;
      }

      checkpoints.push({
        theme,
        themeLink,
        type: typeWork || 'КТ',
        controlType,
        points,
        passScore,
        currentScore: !isUnknown && currentScoreRaw ? currentScore : undefined,
        maxScore,
        date,
        teacher,
        updatesUrl,
        isPassed: !isUnknown && !isAbsent && points >= passScore,
        isUnknown,
        isAbsent,
        isFailed,
      });
    });

    const lastRow = trs.last();
    const lastRowFirstText = clean(lastRow.find('td').eq(0).text());
    const hasSummaryRow = /^(всего|итого)(?:[\s:–—-]|$)/i.test(lastRowFirstText);
    const totalFromLastRow = hasSummaryRow ? parseNumber(lastRow.find('td').eq(1).text()) : 0;
    const sumPoints = checkpoints.reduce((acc, c) => {
      if (c.isUnknown || c.isAbsent || c.maxScore <= 0) return acc;
      if (/входн/i.test(c.theme) || /входн/i.test(c.controlType ?? '')) return acc;
      return acc + c.points;
    }, 0);
    const totalPoints = totalFromLastRow > 0 ? totalFromLastRow : Math.round(sumPoints * 10) / 10;

    // Динамический максимум — сумма maxScore только по выставленным КТ (как в ЕТИС REBORN!)
    const maxPoints = Math.round(currentMaxSum * 10) / 10;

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
 * Парсер истории изменений балла КТ (data-url ячейки оценки, как в ETIS-mobile/pointUpdates.ts).
 * ЕТИС отдаёт либо таблицу, либо набор строк/блоков вида:
 * `"21" (21.11.2026) поставил(а): Назукина М.В. 21.11.2026 14:33:09`
 */
export function parsePointUpdates(html: string): IPointUpdate[] {
  const $ = cheerio.load(html);
  const updates: IPointUpdate[] = [];

  $('table tr').each((_, trEl) => {
    const tr = $(trEl);
    if (tr.find('th').length > 0) return;
    const tds = tr.find('td');
    if (tds.length < 2) return;

    const date = clean(tds.eq(0).text());
    const points = clean(tds.eq(1).text());
    const teacher = clean(tds.eq(2).text()) || undefined;
    const comment = clean(tds.eq(3).text()) || undefined;
    if (!date && !points) return;

    updates.push({ date, points, teacher, comment });
  });

  if (updates.length > 0) return updates;

  // Разбираем нетабличный формат ЕТИС (<br>, <div>, <p>, <li> или склеенные записи `"21"(...)`)
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const decoded = cheerio.load(`<div>${withBreaks}</div>`)('div').text();

  // Иногда ЕТИС склеивает несколько записей без пробелов: `...14:33:09" 5 "(21.11.2026)...`
  const splitLines = decoded
    .replace(/(?<=[^\n])(?="\s*[^"\n]{1,16}\s*"\s*\()/g, '\n')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // Склеиваем оторванную строку с датой/временем (`21.11.2026 14:33:48`) с предыдущей строкой записи
  const rawChunks: string[] = [];
  const standaloneTsRe = /^\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?)?$|^\d{2}:\d{2}(?::\d{2})?$/;
  for (const line of splitLines) {
    if (rawChunks.length > 0 && standaloneTsRe.test(line)) {
      rawChunks[rawChunks.length - 1] = `${rawChunks[rawChunks.length - 1]} ${line}`;
    } else {
      rawChunks.push(line);
    }
  }

  for (const chunk of rawChunks) {
    // Формат ЕТИС: `" 22 "(21.11.2026) поставил(а): Назукина М.В. 21.11.2026 14:33:48`
    // или `" н "(07.11.2026) поставил(а): Назукина М.В. 15.11.2026 16:39:16`
    const m = chunk.match(
      /^(?:"\s*([^"()]{1,16}?)\s*"|([^\s"()]{1,10}))\s*(?:\((\d{2}\.\d{2}\.\d{4})\))?\s*([а-яёa-z()]+(?:\s+[а-яёa-z()]+)?)?\s*:?\s*(.*)$/i,
    );

    const rawScore = (m?.[1] ?? m?.[2] ?? '').trim();
    const isDateLike = /^\d{2}\.\d{2}\.\d{4}$/.test(rawScore) || /^\d{2}:\d{2}/.test(rawScore);

    if (m && rawScore && !isDateLike && /^[\d.,+\-н/]+$/i.test(rawScore)) {
      const score = rawScore;
      const parenDate = m[3]?.trim() || '';
      const actionRaw = m[4]?.trim() || '';
      let rest = m[5]?.trim() || '';

      // Вытаскиваем точную дату и время в конце строки (даже если приклеена к фамилии без пробела!)
      let timestamp = '';
      const tsMatch = rest.match(/(\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?)?)\s*$/);
      if (tsMatch) {
        timestamp = tsMatch[1].trim();
        rest = rest.slice(0, tsMatch.index).trim();
      }

      const teacher = rest || undefined;
      const actionLabel = actionRaw
        ? actionRaw.charAt(0).toUpperCase() + actionRaw.slice(1)
        : undefined;
      const dateStr = timestamp || parenDate;

      updates.push({
        date: dateStr,
        points: score,
        teacher: teacher || actionLabel,
        comment: parenDate && timestamp && !timestamp.startsWith(parenDate) ? `За ${parenDate}` : undefined,
      });
    } else {
      updates.push({
        date: '',
        points: '',
        comment: chunk,
      });
    }
  }

  return updates;
}

/**
 * Реальный парсер /pls/stu_cus_et/stu.signs?p_mode=session (оценки за сессии).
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
