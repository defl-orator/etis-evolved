import * as cheerio from 'cheerio';
import type {
  GenericEtisPage,
  GenericPageBlock,
  GenericPageLink,
  GenericTableCell,
  IAbsenceItem,
  IAttachment,
  IMessage,
  IMessageReply,
  IMessagesPage,
  IPersonalRecord,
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
  clone.find('a, script, style, form, input, button').remove();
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

function stableShortHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function makeUniqueStableId(prefix: string, seed: string, used: Map<string, number>): string {
  const base = `${prefix}-${stableShortHash(seed.toLowerCase())}`;
  const seen = used.get(base) ?? 0;
  used.set(base, seen + 1);
  return seen === 0 ? base : `${base}-${seen + 1}`;
}

/**
 * Парсер объявлений (/pls/stu_cus_et/stu.announce и stu_ann.announces) — точно как в ETIS Reborn announce.js.
 */
export function parseAnnounces(html: string): IMessage[] {
  const $ = cheerio.load(html);
  const announces: IMessage[] = [];
  const usedIds = new Map<string, number>();
  const root = $('.span9').last().length ? $('.span9').last() : $('body');

  const items = root.children('ul');
  const targets = items.length ? items : root.find('.msg, .announce');

  targets.each((_, el) => {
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

    const clone = box.clone();
    // Удаляем блоки с прикреплёнными файлами
    clone.find('li').each((_, liEl) => {
      const li = $(liEl);
      const low = clean(li.text()).toLowerCase();
      if (low.startsWith('прикрепл') && low.includes('файл')) {
        li.remove();
      }
    });

    // 1. Извлекаем дату (font[color="#808080"] или регекс)
    let rawDateStr = '';
    const dateNode = clone.find('font[color="#808080"], font[color="gray"]').first();
    if (dateNode.length) {
      rawDateStr = clean(dateNode.text());
      dateNode.remove();
    }
    const dateMatch = (rawDateStr || rawAllText).match(/(\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2})(?::\d{2})?/);
    const formattedDate = dateMatch ? formatRuDate(dateMatch[1]) : rawDateStr;

    // 2. Извлекаем жирный заголовок (в ЕТИС это font[style*="bold"] или b/strong/h3/h4)
    let subject = '';
    let author = '';
    const firstLi = clone.children('li').first();
    const titleScope = firstLi.length ? firstLi : clone;
    const titleNode = titleScope
      .find('font[style*="bold"], font[style*="700"], b, strong, h3, h4')
      .first();
    if (titleNode.length) {
      const t = clean(titleNode.text());
      if (t && !t.toLowerCase().includes('прикрепл')) {
        subject = t;
        titleNode.remove();
      }
    }

    const paragraphs = extractParagraphs($, clone).filter(
      (p) =>
        !p.toLowerCase().startsWith('прикреплённые файлы') &&
        !p.toLowerCase().startsWith('прикрепленные файлы'),
    );

    if (paragraphs.length > 0 && dateMatch) {
      paragraphs[0] = paragraphs[0].replace(dateMatch[0], '').trim();
      if (subject && paragraphs[0].startsWith(subject)) {
        paragraphs[0] = paragraphs[0].slice(subject.length).trim();
      }
      if (!paragraphs[0]) paragraphs.shift();
    }

    // Если заголовок не был выделен тегом, но первый абзац короткий и похож на заголовок
    if (!subject && paragraphs.length > 1 && paragraphs[0].length <= 140) {
      subject = paragraphs.shift() ?? '';
    }

    // Извлекаем ФИО автора из последней строки (как в Reborn announce.js)
    if (!author && paragraphs.length > 0) {
      const lastP = paragraphs[paragraphs.length - 1];
      const exactFio = lastP.match(/^([А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*[А-ЯЁ]\.)$/);
      if (exactFio) {
        author = exactFio[1].replace(/\s+/g, ' ').trim();
        paragraphs.pop();
      } else {
        const authorMatch = lastP.match(/([А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*[А-ЯЁ]\.)\s*$/);
        if (authorMatch) {
          author = authorMatch[1].replace(/\s+/g, ' ').trim();
        }
      }
    }

    const finalAuthor = author || 'Администрация / Деканат';
    const finalSubject = subject || '';
    const finalText = paragraphs.join('\n\n') || rawAllText;
    const stableId = makeUniqueStableId(
      'ann',
      `${formattedDate}|${finalAuthor}|${finalSubject}|${finalText.slice(0, 140)}`,
      usedIds,
    );

    announces.push({
      id: stableId,
      author: finalAuthor,
      role: 'Деканат / Администрация',
      date: formattedDate,
      subject: finalSubject,
      paragraphs: paragraphs.length > 0 ? paragraphs : [rawAllText],
      text: finalText,
      attachments: attachments.length > 0 ? attachments : undefined,
      unread: box.hasClass('unread'),
    });
  });

  return announces;
}

/**
 * Полноценный парсер сообщений преподавателей с поддержкой веток ответов (repl_t / repl_s),
 * answerID (для отправки ответа в stu.send_reply) и пагинации (как в Damego/ETIS-mobile/src/parser/messages.ts).
 */
export function parseMessagesPage(html: string): IMessagesPage {
  const $ = cheerio.load(html);
  const page = Number.parseInt(clean($('.week.current').first().text()), 10) || 1;
  const lastPage = Number.parseInt(clean($('.week').last().text()), 10) || page;

  const navMsgs = $('.nav.msg');
  const items: IMessage[] = [];
  const usedMsgIds = new Map<string, number>();

  if (navMsgs.length > 0) {
    navMsgs.each((idx, el) => {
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

      const fonts = box.find('font');
      const rawDate = clean(fonts.eq(0).text());
      const date = rawDate ? formatRuDate(rawDate) : '';
      const author = clean(box.find('b').first().text());

      if ((box.hasClass('repl_t') || box.hasClass('repl_s')) && items.length > 0) {
        const isTeacher = box.hasClass('repl_t');
        const paragraphs = extractParagraphs($, box)
          .map((p) => p.replace(author, '').replace(rawDate, '').trim())
          .filter(Boolean);
        const reply: IMessageReply = {
          id: `reply-${idx}`,
          sender: isTeacher ? 'teacher' : 'student',
          author: isTeacher ? author || 'Преподаватель' : 'Вы',
          date,
          text: paragraphs.join('\n\n'),
          attachments: attachments.length > 0 ? attachments : undefined,
        };
        const parent = items[items.length - 1];
        parent.replies = [...(parent.replies ?? []), reply];
        return;
      }

      const subject = clean(fonts.eq(1).text());
      const themeFont = fonts.eq(2);
      const theme = themeFont.length && !themeFont.parent().is('form') ? clean(themeFont.text()) : undefined;

      let answerID: string | undefined;
      let messageID: string | undefined;
      box.find('input').each((_, inEl) => {
        const inp = $(inEl);
        const type = inp.attr('type');
        if (type === 'hidden' && inp.attr('value')) {
          answerID = inp.attr('value');
        } else if (type === 'button' && inp.attr('id')) {
          messageID = inp.attr('id')?.split('_')[1];
        }
      });

      const paragraphs = extractParagraphs($, box)
        .map((p) =>
          p
            .replace(author, '')
            .replace(rawDate, '')
            .replace(subject, '')
            .replace(theme ?? '', '')
            .trim(),
        )
        .filter(Boolean);

      const text = paragraphs.join('\n\n');
      const finalAuthor = author || 'Преподаватель';
      const finalSubject = subject || (author ? `Сообщение от ${author}` : 'Сообщение');
      const stableMsgId = messageID
        ? `msg-${messageID}`
        : makeUniqueStableId(
            'msg',
            `${date}|${finalAuthor}|${finalSubject}|${text.slice(0, 140)}`,
            usedMsgIds,
          );
      items.push({
        id: stableMsgId,
        author: finalAuthor,
        role: 'Сообщение преподавателя',
        date,
        subject: finalSubject,
        theme,
        paragraphs: paragraphs.length > 0 ? paragraphs : [text],
        text,
        attachments: attachments.length > 0 ? attachments : undefined,
        unread: box.hasClass('unread'),
        answerID,
        messageID,
        replies: [],
      });
    });

    return { items, page, lastPage };
  }

  // Fallback для альтернативной разметки
  const root = $('.span9').last().length ? $('.span9').last() : $('body');
  const blocks = root.find('.msg, .message, ul');
  const targets = blocks.length ? blocks : root.find('table.common tr');

  targets.each((_, el) => {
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
    const paragraphs = extractParagraphs($, row)
      .map((p) => p.replace(author, '').replace(rawDate, '').trim())
      .filter(Boolean);

    const text = paragraphs.join('\n\n');
    if (!text && !author) return;

    const finalAuthor = author || 'Преподаватель';
    const finalSubject =
      clean(row.find('h4, .theme').first().text()) ||
      (author ? `Сообщение от ${author}` : 'Сообщение');
    const stableMsgId = makeUniqueStableId(
      'msg',
      `${date}|${finalAuthor}|${finalSubject}|${text.slice(0, 140)}`,
      usedMsgIds,
    );

    items.push({
      id: stableMsgId,
      author: finalAuthor,
      role: 'Сообщение преподавателя',
      date,
      subject: finalSubject,
      paragraphs: paragraphs.length > 0 ? paragraphs : [text],
      text,
      attachments: attachments.length > 0 ? attachments : undefined,
      unread: row.hasClass('unread'),
    });
  });

  return { items, page, lastPage };
}

export function parseMessages(html: string): IMessage[] {
  return parseMessagesPage(html).items;
}

/**
 * Парсер личных записей студента (/pls/stu_cus_et/stu.change_pr_page, из ETIS-mobile).
 */
export function parsePersonalRecords(html: string): IPersonalRecord[] {
  const $ = cheerio.load(html);
  const data: IPersonalRecord[] = [];
  const table = $('table.common').first();

  table.find('tr').each((index, trEl) => {
    if (index === 0) return;
    const tr = $(trEl);
    const tds = tr.find('td');
    if (tds.length < 5) return;

    const year = clean(tds.eq(0).text());
    const speciality = clean(tds.eq(1).text());
    const faculty = clean(tds.eq(2).text());
    const educationForm = clean(tds.eq(3).text());
    const status = clean(tds.eq(4).text());
    const noteCell = tds.eq(5);
    const note = clean(noteCell.text()).toLowerCase();

    const href = noteCell.find('a').first().attr('href') ?? '';
    const idMatch = href.match(/p_pr_id=([^&]+)/i) ?? href.split('=');
    const id = Array.isArray(idMatch) ? idMatch[1] : undefined;

    if (!speciality && !faculty) return;

    data.push({
      id,
      index: index - 1,
      year,
      speciality,
      faculty,
      educationForm,
      status,
      isCurrent: note.includes('выбрана') || !id,
    });
  });

  return data;
}

/**
 * Реальный парсер учебного плана (/pls/stu_cus_et/stu.teach_plan?p_mode=short|advanced).
 */
export function parseTeachPlan(html: string): ITeachPlanSemester[] {
  const $ = cheerio.load(html);
  const root = $('.span9').last().length ? $('.span9').last() : $('body');
  const semesters: ITeachPlanSemester[] = [];
  let currentSem: ITeachPlanSemester | null = null;

  root.find('h3, table.teach_plan, table.common').each((elIdx, el) => {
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

      const allTrs = node.find('tr').toArray();
      if (allTrs.length === 0) return;

      const firstTh = clean($(allTrs[0]).find('th').first().text());
      const defaultSectionTitle =
        firstTh &&
        !/^(дисциплина|наименование|название|предмет|отчетность|трудоемкость)$/i.test(firstTh)
          ? firstTh
          : 'Программы дисциплин';

      const tableSections: { title: string; rows: ITeachPlanRow[] }[] = [];
      let currentSec: { title: string; rows: ITeachPlanRow[] } | null = null;

      const pushCategory = (rawTitle: string) => {
        if (!rawTitle || rawTitle.toLowerCase().startsWith('итого')) return;
        if (currentSec && currentSec.rows.length === 0) {
          const prevLower = currentSec.title.toLowerCase();
          const nextLower = rawTitle.toLowerCase();
          const prevStem = prevLower.slice(0, Math.min(prevLower.length, 6));
          if (prevStem && nextLower.includes(prevStem)) {
            currentSec.title = rawTitle;
          } else {
            currentSec.title = `${currentSec.title} • ${rawTitle}`;
          }
        } else {
          currentSec = { title: rawTitle, rows: [] };
          tableSections.push(currentSec);
        }
      };

      allTrs.forEach((trEl, rIdx) => {
        const tr = $(trEl);
        const ths = tr.find('th');
        const tds = tr.find('td');

        // 1. Заголовочные строки таблицы (th)
        if (ths.length > 0 && tds.length === 0) {
          if (ths.length === 1) {
            const cs = Number.parseInt(ths.eq(0).attr('colspan') ?? '0', 10);
            const rawTitle = clean(ths.eq(0).text());
            const lower = rawTitle.toLowerCase();
            if (
              cs >= 3 &&
              rawTitle &&
              !lower.includes('трудоемкост') &&
              !lower.includes('отчетност') &&
              !lower.includes('дисциплина') &&
              !lower.includes('наименован')
            ) {
              pushCategory(rawTitle);
            }
          }
          return;
        }

        // 2. Строки-категории внутри таблицы семестра (Программы дисциплин, Практики, Производственные практики и т.д.)
        const singleColspan =
          tds.length === 1 ? Number.parseInt(tds.eq(0).attr('colspan') ?? '0', 10) : 0;
        const secondColspan =
          tds.length === 2 ? Number.parseInt(tds.eq(1).attr('colspan') ?? '0', 10) : 0;
        const isCategoryRow =
          (tds.length === 1 && (singleColspan >= 3 || clean(tds.eq(0).text()).length > 0)) ||
          (tds.length === 2 && clean(tds.eq(0).text()) === '' && secondColspan >= 3);

        if (isCategoryRow) {
          pushCategory(clean(tr.text()));
          return;
        }

        if (tds.length < 2) return;

        // 3. Строка дисциплины: пропускаем возможную ячейку фигурной скобки "{" или пустой rowspan-отступ
        let offset = 0;
        while (
          offset < tds.length - 1 &&
          (clean(tds.eq(offset).text()) === '{' || clean(tds.eq(offset).text()) === '')
        ) {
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

        const anchor = subjectCell.find('a').first();
        let href = anchor.attr('href')?.trim();
        if (!href || href === '#' || href.startsWith('javascript:')) {
          const onclick = anchor.attr('onclick') ?? '';
          const m = onclick.match(/['"]([^'"]*(?:stu\.|cust\.|ebl_)[^'"]*)['"]/i);
          href = m?.[1];
        }

        if (!currentSec) {
          currentSec = { title: defaultSectionTitle, rows: [] };
          tableSections.push(currentSec);
        }

        currentSec.rows.push({
          id: `tp-row-${elIdx}-${rIdx}`,
          subject,
          reporting,
          classWorkHours,
          soloWorkHours,
          totalHours,
          href,
        });
      });

      tableSections.forEach((sec, sIdx) => {
        if (sec.rows.length > 0) {
          const section: ITeachPlanSection = {
            id: `tp-sec-${elIdx}-${sIdx}`,
            sectionTitle: sec.title.toUpperCase(),
            rows: sec.rows,
          };
          currentSem!.sections.push(section);
        }
      });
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
 * Универсальный парсер для ЛЮБОЙ страницы student.psu.ru (.span9).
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
