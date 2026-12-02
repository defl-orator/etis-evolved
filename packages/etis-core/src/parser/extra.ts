import * as cheerio from 'cheerio';
import type {
  GenericEtisPage,
  GenericPageBlock,
  GenericPageLink,
  GenericTableCell,
  IAbsenceItem,
  IAttachment,
  IMessage,
  ITeachPlanRow,
  ITeachPlanSection,
  ITeachPlanSemester,
} from '../models/index.ts';

function clean(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

const MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

function formatRuDate(raw: string): string {
  const m = raw.match(/(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}:\d{2}))?/);
  if (!m) return raw;
  const day = Number.parseInt(m[1], 10);
  const monthIdx = Number.parseInt(m[2], 10) - 1;
  const time = m[4] ? `, ${m[4]}` : '';
  return `${day} ${MONTHS_GEN[monthIdx] ?? m[2]}${time}`;
}

function isDownloadHref(href: string): boolean {
  const lower = href.toLowerCase();
  return (
    lower.includes('df_pkg') ||
    lower.includes('doc_get') ||
    lower.includes('download') ||
    /\.(pdf|docx?|xlsx?|pptx?|zip|rar)$/i.test(lower)
  );
}

function extractParagraphs($: cheerio.CheerioAPI, el: cheerio.Cheerio<any>): string[] {
  const clone = el.clone();
  clone.find('a, script, style').remove();
  const html = clone.html() ?? '';
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/li>/gi, '\n');
  const text = cheerio.load(`<div>${withBreaks}</div>`)('div').text();
  return text
    .replace(/\u00A0/g, ' ')
    .split(/\n+/)
    .map((p) => p.replace(/[ \t]+/g, ' ').trim())
    .filter((p) => p.length > 0);
}

/**
 * Парсер объявлений (/pls/stu_cus_et/stu.announce и stu_ann.announces).
 * Разбирает автора, дату (в формате «1 декабря, 10:42»), тему, абзацы и прикреплённые файлы!
 */
export function parseAnnounces(html: string): IMessage[] {
  const $ = cheerio.load(html);
  const announces: IMessage[] = [];
  const root = $('.span9').last().length ? $('.span9').last() : $('body');

  // В ЕТИС объявления — это <ul> внутри .span9 (иногда .msg / .announce)
  const items = root.children('ul');
  const targets = items.length ? items : root.find('.msg, .announce');

  targets.each((idx, el) => {
    const box = $(el);
    const attachments: IAttachment[] = [];
    box.find('a').each((_, aEl) => {
      const a = $(aEl);
      const href = a.attr('href') ?? '';
      const name = clean(a.text());
      if (href && name && !href.startsWith('#') && !href.startsWith('javascript:')) {
        attachments.push({ name, url: href });
      }
    });

    const rawAllText = box.text().replace(/\u00A0/g, ' ').trim();
    if (!rawAllText || rawAllText.length < 5) return;

    // Дата вида 01.12.2026 10:42:08
    const dateMatch = rawAllText.match(/(\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2})(?::\d{2})?/);
    const formattedDate = dateMatch ? formatRuDate(dateMatch[1]) : '';

    // Заголовок обычно в <b> или <strong> или первой строке после даты
    const boldEls = box.find('b, strong, h3, h4');
    let subject = '';
    let author = '';

    boldEls.each((_, bEl) => {
      const t = clean($(bEl).text());
      if (!t || t.toLowerCase().includes('прикрепл')) return;
      if (!subject) subject = t;
      else if (!author && t.length < 48) author = t;
    });

    // Подпись автора часто стоит в конце вида «Грабевник М. В.» или «Мельникова Е. И.»
    const paragraphs = extractParagraphs($, box).filter(
      (p) => !p.toLowerCase().startsWith('прикреплённые файлы') && !p.toLowerCase().startsWith('прикрепленные файлы'),
    );

    if (paragraphs.length > 0 && dateMatch) {
      paragraphs[0] = paragraphs[0].replace(dateMatch[0], '').trim();
      if (subject && paragraphs[0].startsWith(subject)) {
        paragraphs[0] = paragraphs[0].slice(subject.length).trim();
      }
      if (!paragraphs[0]) paragraphs.shift();
    }

    if (!author && paragraphs.length > 0) {
      const lastP = paragraphs[paragraphs.length - 1];
      const authorMatch = lastP.match(/([А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*[А-ЯЁ]\.)/);
      if (authorMatch) {
        author = authorMatch[1];
      }
    }

    announces.push({
      id: `ann-${idx}`,
      author: author || 'Объявление ПГНИУ',
      role: 'Деканат / Администрация',
      date: formattedDate,
      subject: subject || 'Объявление',
      paragraphs: paragraphs.length > 0 ? paragraphs : [rawAllText],
      text: paragraphs.join('\n\n') || rawAllText,
      attachments: attachments.length > 0 ? attachments : undefined,
      unread: box.hasClass('answ') || box.hasClass('unread'),
    });
  });

  return announces;
}

/**
 * Парсер сообщений от преподавателей (/pls/stu_cus_et/stu.teacher_notes).
 */
export function parseMessages(html: string): IMessage[] {
  const $ = cheerio.load(html);
  const messages: IMessage[] = [];
  const root = $('.span9').last().length ? $('.span9').last() : $('body');

  const blocks = root.find('.msg, .message, ul');
  const targets = blocks.length ? blocks : root.find('table.common tr');

  targets.each((idx, el) => {
    const row = $(el);
    if (row.find('th').length > 0) return;

    const attachments: IAttachment[] = [];
    row.find('a').each((_, aEl) => {
      const a = $(aEl);
      const href = a.attr('href') ?? '';
      const name = clean(a.text());
      if (href && name && isDownloadHref(href)) {
        attachments.push({ name, url: href });
      }
    });

    const author = clean(row.find('b, .author').first().text());
    const rawDate = clean(row.find('font, .date').first().text());
    const date = rawDate ? formatRuDate(rawDate) : '';
    const paragraphs = extractParagraphs($, row).map((p) =>
      p.replace(author, '').replace(rawDate, '').trim(),
    ).filter(Boolean);

    const text = paragraphs.join('\n\n');
    if (!text && !author) return;

    messages.push({
      id: `msg-${idx}`,
      author: author || 'Преподаватель',
      role: 'Сообщение преподавателя',
      date,
      subject: clean(row.find('h4, .theme').first().text()) || (author ? `Сообщение от ${author}` : 'Сообщение'),
      paragraphs: paragraphs.length > 0 ? paragraphs : [text],
      text,
      attachments: attachments.length > 0 ? attachments : undefined,
      unread: row.hasClass('unread') || row.hasClass('answ'),
    });
  });

  return messages;
}

/**
 * Реальный парсер учебного плана (/pls/stu_cus_et/stu.teach_plan?p_mode=short|advanced).
 * Точно повторяет структуру 5 колонок и группировку по семестрам и секциям (Image 6!).
 */
export function parseTeachPlan(html: string): ITeachPlanSemester[] {
  const $ = cheerio.load(html);
  const root = $('.span9').last().length ? $('.span9').last() : $('body');
  const semesters: ITeachPlanSemester[] = [];
  let currentSem: ITeachPlanSemester | null = null;

  root.find('h3, table.common').each((elIdx, el) => {
    const node = $(el);
    if (node.is('h3')) {
      const title = clean(node.text());
      if (!title) return;
      currentSem = {
        id: `tp-sem-${elIdx}`,
        title,
        sections: [],
      };
      semesters.push(currentSem);
      return;
    }

    if (node.is('table')) {
      if (!currentSem) {
        currentSem = {
          id: `tp-sem-auto-${elIdx}`,
          title: `${semesters.length + 1} семестр`,
          sections: [],
        };
        semesters.push(currentSem);
      }

      const firstTh = clean(node.find('tr').first().find('th').first().text()) || 'ПРОГРАММЫ ДИСЦИПЛИН';
      const rows: ITeachPlanRow[] = [];

      const dataTrs = node.find('tr.cgrldatarow').length
        ? node.find('tr.cgrldatarow')
        : node.find('tr');

      dataTrs.each((rIdx, trEl) => {
        const tr = $(trEl);
        if (tr.find('th').length > 0) return;
        const tds = tr.find('td');
        if (tds.length < 2) return;

        // Пропускаем скобку «{» у дисциплин по выбору (как в ETIS-mobile/src/parser/teachPlan.ts)
        let offset = 0;
        while (offset < tds.length && clean(tds.eq(offset).text()) === '{') {
          offset += 1;
        }

        const subjectCell = tds.eq(offset);
        const subject = clean(subjectCell.text());
        if (!subject || subject.toLowerCase().startsWith('итого')) return;

        const reporting = clean(tds.eq(offset + 1).text()) || '—';
        const classWorkHours = Number.parseInt(clean(tds.eq(offset + 2).text()), 10) || 0;
        const soloWorkHours = Number.parseInt(clean(tds.eq(offset + 3).text()), 10) || 0;
        const totalRaw = Number.parseInt(clean(tds.eq(offset + 4).text()), 10);
        const totalHours = Number.isFinite(totalRaw) ? totalRaw : classWorkHours + soloWorkHours;
        const href = subjectCell.find('a').first().attr('href');

        rows.push({
          id: `tp-row-${elIdx}-${rIdx}`,
          subject,
          reporting,
          classWorkHours,
          soloWorkHours,
          totalHours,
          href,
        });
      });

      if (rows.length > 0) {
        const section: ITeachPlanSection = {
          id: `tp-sec-${elIdx}`,
          sectionTitle: firstTh.toUpperCase(),
          rows,
        };
        currentSem.sections.push(section);
      }
    }
  });

  return semesters.filter((s) => s.sections.length > 0);
}

/**
 * Парсер пропущенных занятий (/pls/stu_cus_et/stu.absence).
 */
export function parseAbsences(html: string): IAbsenceItem[] {
  const $ = cheerio.load(html);
  const items: IAbsenceItem[] = [];

  $('table.common tr').each((idx, trEl) => {
    const tr = $(trEl);
    if (tr.find('th').length > 0) return;
    const tds = tr.find('td');
    if (tds.length < 3) return;

    const date = clean(tds.eq(0).text());
    const subject = clean(tds.eq(1).text());
    const type = clean(tds.eq(2).text()) || 'Занятие';
    const reason = clean(tds.eq(3).text()) || undefined;
    if (!subject) return;

    items.push({
      id: `abs-${idx}`,
      date,
      subject,
      pairNumber: Number.parseInt(tds.eq(2).text().match(/\d+/)?.[0] ?? '1', 10) || 1,
      type,
      reason,
    });
  });

  return items;
}

/**
 * Универсальный парсер для ЛЮБОЙ страницы student.psu.ru (.span9):
 * вытаскивает подменю, заголовки, таблицы, карточки, ссылки и файлы.
 */
export function parseGenericEtisPage(html: string, fallbackTitle: string): GenericEtisPage {
  const $ = cheerio.load(html);
  const root = $('.span9').last().length ? $('.span9').last() : $('body');

  const submenu: { label: string; href: string; active: boolean }[] = [];
  root.find('.submenu .submenu-item').each((_, el) => {
    const item = $(el);
    const a = item.find('a').first();
    const label = clean(item.text());
    if (!label) return;
    submenu.push({
      label,
      href: a.attr('href') ?? '',
      active: !a.length,
    });
  });

  const blocks: GenericPageBlock[] = [];
  const pageTitle = clean(root.find('h2, h3').first().text()) || fallbackTitle;

  root.children().each((_, child) => {
    const node = $(child);
    if (node.hasClass('submenu') || node.is('script, style')) return;

    if (node.is('h2, h3, h4')) {
      const text = clean(node.text());
      if (text) blocks.push({ type: 'heading', text });
      return;
    }

    if (node.is('table') || node.find('table').length > 0) {
      const tables = node.is('table') ? node : node.find('table');
      tables.each((__, tEl) => {
        const table = $(tEl);
        const headers: string[] = [];
        const rows: GenericTableCell[][] = [];

        table.find('tr').each((___, trEl) => {
          const tr = $(trEl);
          const ths = tr.find('th');
          if (ths.length > 0 && headers.length === 0) {
            ths.each((____, th) => {
              headers.push(clean($(th).text()));
            });
            return;
          }
          const tds = tr.find('td');
          if (tds.length === 0) return;
          const row: GenericTableCell[] = [];
          tds.each((____, td) => {
            const tdSel = $(td);
            const a = tdSel.find('a').first();
            const href = a.attr('href');
            row.push({
              text: clean(tdSel.text()),
              href,
              isDownload: href ? isDownloadHref(href) : false,
            });
          });
          if (row.some((c) => c.text)) rows.push(row);
        });

        if (headers.length > 0 || rows.length > 0) {
          blocks.push({ type: 'table', headers, rows });
        }
      });
      return;
    }

    const links: GenericPageLink[] = [];
    node.find('a').each((__, aEl) => {
      const a = $(aEl);
      const href = a.attr('href') ?? '';
      const text = clean(a.text());
      if (href && text && !href.startsWith('#') && !href.startsWith('javascript:')) {
        links.push({ text, href, isDownload: isDownloadHref(href) });
      }
    });

    const paragraphs = extractParagraphs($, node);
    if (paragraphs.length > 0 || links.length > 0) {
      const title = clean(node.find('b, strong, h4').first().text()) || undefined;
      blocks.push({ type: 'card', title, paragraphs, links });
    }
  });

  if (blocks.length === 0) {
    const text = clean(root.text());
    if (text) blocks.push({ type: 'notice', text });
  }

  return { title: pageTitle, submenu, blocks };
}
