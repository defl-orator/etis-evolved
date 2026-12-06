import * as cheerio from 'cheerio';
import type {
  GenericTableCell,
  IBlankFormItem,
  IBlankFormSection,
  IBlankFormsPage,
  IEduCompetencyGroup,
  IEduStandardPage,
  IFeedbackComment,
  IFeedbackPage,
  IFeedbackRatingCell,
  IFeedbackRatingGroup,
  IFeedbackTab,
  IMarksDiplomaPage,
  IMarksDiplomaRow,
  IMarksRatingPage,
  IMarksRatingRow,
  IPortfolioPage,
  IPortfolioSection,
  IQuestionnaireAnswerOption,
  IQuestionnaireQuestion,
  ISpecialSurveyItem,
  ISpecialSurveysPage,
  ITeacherStatsPage,
  ITeachPlanCalendarEvent,
  ITeachPlanCalendarTerm,
  ITeachPlanExtraData,
  ITeachPlanFormField,
} from '../models/index.ts';
import { parseGenericEtisPage } from './extra.ts';

function clean(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function getRoot($: cheerio.CheerioAPI) {
  return $('.span9').last().length ? $('.span9').last() : $('body');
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

const MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

function formatEtisDate(raw: string): string {
  const m = raw.match(/(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}:\d{2}))?/);
  if (!m) return raw;
  const day = Number.parseInt(m[1], 10);
  const monthIdx = Number.parseInt(m[2], 10) - 1;
  const time = m[4] ? `, ${m[4]}` : '';
  return `${day} ${MONTHS_GEN[monthIdx] ?? m[2]}${time}`;
}

/* ==================== 1. ОБРАТНАЯ СВЯЗЬ (est_pkg.show_list) ==================== */
export function parseFeedbackPage(html: string): IFeedbackPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  const tabs: IFeedbackTab[] = [];
  const submenu = root.find('.submenu').first();
  let activeTabName = '';

  if (submenu.length) {
    const items = submenu.find('.submenu-item');
    if (items.length > 0) {
      items.each((_, el) => {
        const item = $(el);
        const a = item.find('a').first();
        const label = clean(a.length ? a.text() : item.text());
        if (!label) return;
        const active = a.length === 0;
        if (active) activeTabName = label.toLowerCase();
        tabs.push({
          label,
          href: a.length ? (a.attr('href')?.trim() ?? '') : '',
          active,
        });
      });
    } else {
      submenu.find('a, b, strong').each((_, el) => {
        const node = $(el);
        if (node.is('b, strong') && node.closest('a').length) return;
        const label = clean(node.text());
        if (!label) return;
        const active = !node.is('a');
        if (active) activeTabName = label.toLowerCase();
        tabs.push({
          label,
          href: node.is('a') ? (node.attr('href')?.trim() ?? '') : '',
          active,
        });
      });
    }
  }

  const ratingTable = $('#rating').length ? $('#rating').first() : root.find('table#rating').first();
  const feedbackMsgs = root.find('ul.nav.msg');

  const isRating =
    activeTabName.includes('рейтинг') || (ratingTable.length > 0 && !activeTabName);
  const isComments =
    activeTabName.includes('комментари') ||
    (!isRating && (feedbackMsgs.length > 0 || !activeTabName));

  const comments: IFeedbackComment[] = [];
  if (isComments) {
    feedbackMsgs.each((idx, ulEl) => {
      const li = $(ulEl).find('li').first();
      if (!li.length) return;
      const clone = li.clone();

      const dateNode = clone.find('font[color="#808080"], font[color="gray"]').first();
      const dateStr = dateNode.length ? formatEtisDate(clean(dateNode.text())) : '';
      dateNode.remove();

      const headerNode = clone.find('font[style*="bold"], font[style*="700"], b').first();
      const subject = headerNode.length ? clean(headerNode.text()) : '';
      headerNode.remove();

      let tableHeaders: string[] | undefined;
      let tableRows: string[][] | undefined;
      const tbl = clone.find('table').first();
      if (tbl.length) {
        const hdrs: string[] = [];
        const rws: string[][] = [];
        tbl.find('tr').each((_, trEl) => {
          const tr = $(trEl);
          const ths = tr.find('th');
          if (ths.length && hdrs.length === 0) {
            ths.each((__, th) => {
              hdrs.push(clean($(th).text()));
            });
            return;
          }
          const tds = tr.find('td');
          if (!tds.length) return;
          const row = tds.toArray().map((td) => clean($(td).text()));
          if (row.some(Boolean)) rws.push(row);
        });
        if (hdrs.length) tableHeaders = hdrs;
        if (rws.length) tableRows = rws;
        tbl.remove();
      }

      const rawBodyHtml = (clone.html() ?? '').replace(/<br\s*\/?>/gi, '\n');
      const body = cheerio
        .load(`<div>${rawBodyHtml}</div>`)('div')
        .text()
        .replace(/\u00a0/g, ' ')
        .split(/\n+/)
        .map((line) => line.replace(/[ \t]+/g, ' ').trim())
        .filter(Boolean)
        .join('\n');

      if (subject || body || (tableRows && tableRows.length > 0)) {
        comments.push({
          id: `fb-${idx}`,
          date: dateStr,
          subject,
          body,
          tableHeaders,
          tableRows,
        });
      }
    });
  }

  let ratingTitle: string | undefined;
  const ratingGroups: IFeedbackRatingGroup[] = [];

  if (isRating && ratingTable.length) {
    const h4 = root.find('h4').first();
    if (h4.length) ratingTitle = clean(h4.text());

    let headerCols: string[] = [];
    ratingTable.find('tr').each((_, trEl) => {
      if (headerCols.length > 0) return;
      const ths = $(trEl).find('th');
      if (ths.length > 5 && !ths.eq(0).attr('colspan')) {
        headerCols = ths.toArray().map((th) => clean($(th).text()));
      }
    });

    interface RawGroup {
      name: string;
      overall: IFeedbackRatingCell[];
      departments: { name: string; cells: IFeedbackRatingCell[] }[];
    }

    const extractCell = (tdEl: any): IFeedbackRatingCell => {
      const td = $(tdEl);
      const text = clean(td.text());
      const isLow =
        td.find('font[color="#d00"], font[style*="#d00"], font[color="red"]').length > 0 ||
        (Boolean(text) && !Number.isNaN(Number.parseFloat(text.replace(',', '.'))) && Number.parseFloat(text.replace(',', '.')) < 4.0);
      const tooltip = td.attr('title')?.trim() || undefined;
      return { text, isLow, tooltip };
    };

    const rawGroups: RawGroup[] = [];
    let current: RawGroup | null = null;
    ratingTable.find('tr.lvl1, tr.lvl2').each((_, trEl) => {
      const tr = $(trEl);
      const cells = tr.find('td').toArray();
      if (cells.length < 2) return;
      const name = clean($(cells[0]).text());
      const dataCells = cells.slice(1).map(extractCell);
      if (tr.hasClass('lvl1')) {
        current = { name, overall: dataCells, departments: [] };
        rawGroups.push(current);
      } else if (tr.hasClass('lvl2') && current) {
        current.departments.push({
          name: name.replace(/^[-—]\s*/, ''),
          cells: dataCells,
        });
      }
    });

    for (const grp of rawGroups) {
      const colNames = headerCols.length > 1 ? headerCols.slice(1) : headerCols;
      const maxCols = Math.max(
        colNames.length,
        grp.overall.length,
        ...grp.departments.map((d) => d.cells.length),
      );
      const activeIndices: number[] = [];
      for (let i = 0; i < maxCols; i += 1) {
        const hasOverall = Boolean(grp.overall[i]?.text);
        const hasDept = grp.departments.some((d) => Boolean(d.cells[i]?.text));
        if (hasOverall || hasDept) activeIndices.push(i);
      }
      if (activeIndices.length === 0) continue;

      ratingGroups.push({
        facultyName: grp.name,
        columns: activeIndices.map((i) => colNames[i] ?? `#${i + 1}`),
        overallCells: activeIndices.map((i) => grp.overall[i] ?? { text: '', isLow: false }),
        departments: grp.departments.map((d) => ({
          name: d.name,
          cells: activeIndices.map((i) => d.cells[i] ?? { text: '', isLow: false }),
        })),
      });
    }
  }

  return {
    activeTab: isRating ? 'rating' : isComments ? 'comments' : 'other',
    tabs,
    comments,
    ratingTitle,
    ratingGroups,
  };
}

/* ==================== 2. БЛАНКИ ФОРМ И ДОКУМЕНТОВ (stu_plus.blank_forms) ==================== */
export function parseBlankFormsPage(html: string): IBlankFormsPage {
  const $ = cheerio.load(html);
  const root = getRoot($);
  const sections: IBlankFormSection[] = [];

  root.find('h3').each((sIdx, h3El) => {
    const h3 = $(h3El);
    const title = clean(h3.text());
    if (!title) return;

    let next = h3.next();
    while (next.length && !next.is('ul') && !next.is('h3')) {
      next = next.next();
    }
    if (!next.length || !next.is('ul')) return;

    const items: IBlankFormItem[] = [];
    next.find('li').each((lIdx, liEl) => {
      const links = $(liEl).find('a').toArray();
      if (links.length === 0) return;

      const primary = $(links[0]);
      const primaryHref = primary.attr('href')?.trim() ?? '';
      const itemTitle = clean(primary.text());
      if (!primaryHref || !itemTitle) return;

      const lower = primaryHref.toLowerCase();
      const fileType: IBlankFormItem['fileType'] = lower.includes('.xls')
        ? 'excel'
        : lower.includes('.pdf')
          ? 'pdf'
          : 'word';

      const extensions = links
        .map((aEl) => {
          const href = $(aEl).attr('href')?.trim() ?? '';
          const lh = href.toLowerCase();
          const label = lh.includes('.pdf') ? 'PDF' : lh.includes('.xls') ? 'XLS' : 'DOC';
          return { label, href };
        })
        .filter((e) => Boolean(e.href));

      items.push({
        id: `bf-${sIdx}-${lIdx}`,
        title: itemTitle,
        href: primaryHref,
        fileType,
        extensions,
      });
    });

    if (items.length > 0) {
      sections.push({ id: `bf-sec-${sIdx}`, title, items });
    }
  });

  return { sections };
}

/* ==================== 3. ОБРАЗОВАТЕЛЬНЫЙ СТАНДАРТ (stu.ses) ==================== */
export function parseEduStandardPage(html: string): IEduStandardPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  const majorHeader = root.find('h2').first().length ? root.find('h2').first() : root.find('h3').first();
  const majorName = clean(majorHeader.text());

  let pdfLabel: string | undefined;
  let pdfHref: string | undefined;
  root.find('a').each((_, aEl) => {
    if (pdfHref) return;
    const a = $(aEl);
    const href = a.attr('href')?.trim() ?? '';
    const text = clean(a.text());
    const parentText = clean(a.parent().text()).toLowerCase();
    if (
      href &&
      (parentText.includes('текст стандарта') ||
        text.toLowerCase().includes('стандарт') ||
        href.toLowerCase().includes('.pdf'))
    ) {
      pdfHref = href;
      pdfLabel = text || 'Текст образовательного стандарта (PDF)';
    }
  });

  const groups: IEduCompetencyGroup[] = [];
  root.find('h3').each((gIdx, hEl) => {
    const h = $(hEl);
    const title = clean(h.text());
    if (!title || !title.toLowerCase().includes('компетенц') || title === 'Компетенции выпускника') {
      return;
    }

    const items: string[] = [];
    const paragraphs: string[] = [];
    let next = h.next();
    while (next.length && !next.is('h3')) {
      if (next.is('ul, ol')) {
        next.find('li').each((_, liEl) => {
          const t = clean($(liEl).text());
          if (t) items.push(t);
        });
      } else {
        const lis = next.find('li');
        if (lis.length > 0) {
          lis.each((_, liEl) => {
            const t = clean($(liEl).text());
            if (t) items.push(t);
          });
        } else {
          const t = clean(next.text());
          if (t) paragraphs.push(t);
        }
      }
      next = next.next();
    }

    if (items.length > 0 || paragraphs.length > 0) {
      groups.push({ id: `edu-grp-${gIdx}`, title, items, paragraphs });
    }
  });

  return { majorName, pdfLabel, pdfHref, groups };
}

/* ==================== 4. ПОРТФОЛИО (stu.sc_portfolio) ==================== */
export function parsePortfolioPage(html: string): IPortfolioPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  let heading = 'Портфолио';
  root.find('h3, h2').each((_, el) => {
    const node = $(el);
    if (!node.find('a.dashed').length) {
      const t = clean(node.text());
      if (t && heading === 'Портфолио') heading = t;
    }
  });

  const knownIds = ['pub', 'pis', 'agr', 'ooo', 'saw', 'vkr'];
  const sections: IPortfolioSection[] = [];

  root.find('h3 > a.dashed').each((idx, aEl) => {
    const a = $(aEl);
    const h3 = a.parent();
    const cntSpan = a.find('span[id$="_cnt"]').first();
    const cntRaw = cntSpan.length ? clean(cntSpan.text()).replace(/[()]/g, '') : '';
    const countNum = Number.parseInt(cntRaw, 10) || 0;

    const onclick = a.attr('onclick') ?? '';
    const idMatch = onclick.match(/['"]([a-z0-9_]+)['"]/i);
    let key = idMatch?.[1] ?? knownIds[idx] ?? `sec_${idx}`;
    if (cntSpan.attr('id')) {
      key = cntSpan.attr('id')!.replace(/_cnt$/, '');
    }

    const cloneA = a.clone();
    cloneA.find('span[id$="_cnt"]').remove();
    const title = clean(cloneA.text()).replace(/\s*\(\d+\)\s*$/, '').trim() || `Раздел ${idx + 1}`;

    let contentDiv = root.find(`div#${key}`).first();
    if (!contentDiv.length) {
      const nextDiv = h3.next('div');
      if (nextDiv.length) contentDiv = nextDiv;
    }

    const headers: string[] = [];
    const rows: { text: string; href?: string; isDownload?: boolean }[][] = [];
    let emptyText: string | undefined;

    if (contentDiv.length) {
      const table = contentDiv.find('table').first();
      if (table.length) {
        table.find('tr').each((_, trEl) => {
          const tr = $(trEl);
          const ths = tr.find('th');
          if (ths.length && headers.length === 0) {
            ths.each((__, th) => {
              headers.push(clean($(th).text()));
            });
            return;
          }
          const tds = tr.find('td');
          if (!tds.length) return;
          const row = tds.toArray().map((tdEl) => {
            const td = $(tdEl);
            const link = td.find('a').first();
            const href = link.attr('href')?.trim();
            const text = clean(td.text());
            return {
              text,
              href: href && !href.startsWith('javascript:') ? href : undefined,
              isDownload: href ? isDownloadHref(href) : false,
            };
          });
          if (row.some((c) => c.text)) rows.push(row);
        });
      }
      if (rows.length === 0) {
        const divTxt = clean(contentDiv.text());
        if (divTxt) emptyText = divTxt;
      }
    }

    sections.push({
      id: `port-${key}-${idx}`,
      key,
      title,
      count: countNum || rows.length,
      headers,
      rows,
      emptyText,
    });
  });

  return { heading, sections };
}

/* ==================== 5. СПЕЦИАЛЬНЫЕ ОПРОСЫ (stu.special_est_list) ==================== */
export function parseSpecialSurveysPage(html: string): ISpecialSurveysPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  const warnings: string[] = [];
  $('.warning').each((_, el) => {
    const t = clean($(el).text());
    if (t && !warnings.includes(t)) warnings.push(t);
  });

  let introTitle: string | undefined;
  let introBody: string | undefined;
  root.contents().each((_, node) => {
    if (node.type === 'text') {
      const t = clean($(node).text());
      if (
        !introTitle &&
        (t.includes('Уважаемый студент') ||
          (t.length > 15 && !t.includes('function') && !t.includes('FUNCTION')))
      ) {
        introTitle = t;
      }
    }
  });
  root.find('p').each((_, pEl) => {
    if (introBody) return;
    const t = clean($(pEl).text());
    if (t.includes('мнение о преподавателях') || t.includes('конфиденциальн') || t.length > 40) {
      if (!$(pEl).closest('ul.nav').length) introBody = t;
    }
  });

  const surveys: ISpecialSurveyItem[] = [];
  const surveyBlocks = root.find('ul.nav.answ, ul.nav.msg, ul.survey-card');

  surveyBlocks.each((sIdx, ulEl) => {
    const ul = $(ulEl);
    const lis = ul.children('li');
    const headerLi = lis.eq(0);
    const contentLi = lis.eq(1);
    const title = clean(headerLi.text()) || `Опрос #${sIdx + 1}`;

    if (!contentLi.length) return;

    const activeForm = contentLi.find('form[name^="estimate_"]').first();
    if (activeForm.length) {
      const formName = activeForm.attr('name') ?? '';
      const sendForm =
        $(`form#send_form_${formName}`).first().length
          ? $(`form#send_form_${formName}`).first()
          : $(`form[name="send_form_${formName}"]`).first();

      const formAction =
        sendForm.attr('action')?.trim() ||
        activeForm.attr('action')?.trim() ||
        'stu.special_est_action';

      const meta: Record<string, string> = {};
      let usesQueStr = false;
      activeForm.find('input[type="hidden"], select').each((_, inEl) => {
        const inp = $(inEl);
        const name = inp.attr('name');
        if (!name || name.startsWith('q')) return;
        if (name === 'p_que_str') usesQueStr = true;
        meta[name] = inp.val()?.toString() ?? inp.attr('value') ?? '';
      });

      let commentFieldName: string | undefined;
      activeForm.find('textarea').each((_, taEl) => {
        const name = $(taEl).attr('name');
        if (name && !name.startsWith('q')) commentFieldName = name;
      });

      const questions: IQuestionnaireQuestion[] = [];
      activeForm.find('.question').each((_, qEl) => {
        const qBox = $(qEl);
        const clone = qBox.clone();
        clone.find('input, label, table').remove();
        const qText = clean(clone.text()) || clean(qBox.find('b, strong, .q_text, p').first().text());

        const options: IQuestionnaireAnswerOption[] = [];
        qBox.find('input[type="radio"]').each((__, rEl) => {
          const r = $(rEl);
          const name = r.attr('name') ?? '';
          const value = r.attr('value') ?? '';
          if (!name) return;
          const id = r.attr('id');
          let label = id ? clean(qBox.find(`label[for="${id}"]`).text()) : '';
          if (!label) label = clean(r.parent().text());
          options.push({ name, value, label: label || value });
        });

        if (options.length > 0) {
          questions.push({ text: qText || `Вопрос ${questions.length + 1}`, options });
        }
      });

      const canReject = contentLi.find('button[id^="reject_send_btn_"]').length > 0;
      const submitLabel =
        clean(contentLi.find('button[id^="send_btn_"]').first().text()) || 'Отправить';

      surveys.push({
        id: `spec-survey-${sIdx}`,
        title,
        status: 'active_radio',
        formAction,
        meta,
        usesQueStr,
        canReject,
        questions,
        commentFieldName,
        submitLabel,
      });
      return;
    }

    const textForm = contentLi.find('form').first();
    const textarea = contentLi.find('textarea').first();
    if (textForm.length && textarea.length) {
      const meta: Record<string, string> = {};
      textForm.find('input[type="hidden"]').each((_, inEl) => {
        const name = $(inEl).attr('name');
        if (name) meta[name] = $(inEl).attr('value') ?? '';
      });
      surveys.push({
        id: `spec-survey-${sIdx}`,
        title,
        status: 'active_text',
        formAction: textForm.attr('action')?.trim() || 'stu.special_est_action',
        meta,
        textareaName: textarea.attr('name') || 'p_answer',
        textareaLabel: clean(contentLi.find('div[id$="_short"]').text()) || 'Ваш ответ',
        submitLabel: clean(textForm.find('button, input[type="submit"]').first().text()) || 'Отправить',
      });
      return;
    }

    // Пройденный опрос
    const rawHtml = contentLi.html() ?? '';
    const dateMatch = rawHtml.match(/\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2}(?::\d{2})?/);
    const completedDate = dateMatch ? dateMatch[0] : undefined;

    const clone = contentLi.clone();
    clone.find('span[style*="color:#808080"], font[color="#808080"]').remove();

    const results: { question: string; answer: string }[] = [];
    clone.find('b').each((_, bEl) => {
      const b = $(bEl);
      const q = clean(b.text()).replace(/:$/, '').trim();
      let a = '';
      let next = bEl.nextSibling;
      while (next && !(next.type === 'tag' && next.name.toLowerCase() === 'b')) {
        const chunk = clean($(next as any).text());
        if (chunk.length > 0) a += `${chunk} `;
        next = next.nextSibling;
      }
      if (q) results.push({ question: q, answer: a.trim() });
    });

    surveys.push({
      id: `spec-survey-${sIdx}`,
      title,
      status: 'completed',
      completedDate,
      results,
    });
  });

  return { warnings, introTitle, introBody, surveys };
}

/* ==================== 6. СТАТИСТИКА ПРЕПОДАВАТЕЛЕЙ (teacher-stats) ==================== */
export function parseTeacherStatsPage(html: string): ITeacherStatsPage {
  const $ = cheerio.load(html);
  const root = getRoot($);
  const title = clean(root.find('h2, h3').first().text()) || 'Статистика сдачи экзаменов и зачетов';

  const table = root.find('table.common').first();
  const headers: string[] = [];
  const rows: string[][] = [];
  const footnotes: string[] = [];

  if (table.length) {
    table.find('tr').each((_, trEl) => {
      const tr = $(trEl);
      const ths = tr.find('th');
      if (ths.length && headers.length === 0) {
        ths.each((__, th) => {
          headers.push(clean($(th).text()));
        });
        return;
      }
      const tds = tr.find('td');
      if (!tds.length) return;
      const row = tds.toArray().map((td) => clean($(td).text()));
      if (row.some(Boolean)) rows.push(row);
    });

    const htmlAfterTable = (root.html() ?? '').split(/<\/table>/i).slice(1).join('');
    if (htmlAfterTable) {
      const cleaned = cheerio
        .load(`<div>${htmlAfterTable.replace(/<br\s*\/?>/gi, '\n')}</div>`)('div')
        .text()
        .replace(/\u00a0/g, ' ')
        .split(/\n+/)
        .map((s) => s.replace(/[ \t]+/g, ' ').trim())
        .filter((s) => s.length > 3);
      footnotes.push(...cleaned);
    }
  }

  return { title, headers, rows, footnotes };
}

/* ==================== 7. ДОП. ВКЛАДКИ УЧЕБНОГО ПЛАНА (advanced / fcl / ebl / choose_dis) ==================== */
export function parseTeachPlanDetails(html: string, mode: string): ITeachPlanExtraData {
  const $ = cheerio.load(html);
  const root = getRoot($);

  // Ссылка «Оценить учебный план» (cust.est_plan_form_stu)
  let evalPlanHref: string | undefined;
  const evalLink = root
    .find('a[href*="cust.est_plan_form_stu"], a[onclick*="cust.est_plan_form_stu"]')
    .first();
  if (evalLink.length) {
    const href = evalLink.attr('href')?.trim();
    if (href && href !== '#' && !href.startsWith('javascript:')) {
      evalPlanHref = href;
    } else {
      const oc = evalLink.attr('onclick') ?? '';
      const m = oc.match(/['"]([^'"]*cust\.est_plan_form_stu[^'"]*)['"]/i);
      evalPlanHref = m?.[1];
    }
  }

  // Универсальный сбор таблиц + интерактивных форм
  const tables: { title?: string; headers: string[]; rows: GenericTableCell[][] }[] = [];
  root.find('table.teach_plan, table.common').each((_, tEl) => {
    const tbl = $(tEl);
    const prevHeading = tbl.prevAll('h3, h4').first();
    const title = prevHeading.length ? clean(prevHeading.text()) : undefined;
    const headers: string[] = [];
    const rows: GenericTableCell[][] = [];

    tbl.find('tr').each((__, trEl) => {
      const tr = $(trEl);
      const ths = tr.find('th');
      if (ths.length && headers.length === 0) {
        ths.each((___, th) => {
          headers.push(clean($(th).text()));
        });
        return;
      }
      const tds = tr.find('td');
      if (!tds.length) return;
      const row = tds.toArray().map((tdEl) => {
        const td = $(tdEl);
        const a = td.find('a').first();
        const href = a.attr('href')?.trim();
        return {
          text: clean(td.text()),
          href: href && !href.startsWith('javascript:') ? href : undefined,
          isDownload: href ? isDownloadHref(href) : false,
        };
      });
      if (row.some((c) => c.text)) rows.push(row);
    });

    if (headers.length > 0 || rows.length > 0) {
      tables.push({ title, headers, rows });
    }
  });

  // Формы выбора (для fcl, ebl, choose_dis)
  let formAction: string | undefined;
  const formFields: ITeachPlanFormField[] = [];
  let submitLabel: string | undefined;
  const form = root.find('form').first();
  if (form.length) {
    formAction = form.attr('action')?.trim() || undefined;
    form.find('input, select').each((_, el) => {
      const node = $(el);
      const name = node.attr('name');
      if (!name) return;
      if (node.is('select')) {
        const options = node
          .find('option')
          .toArray()
          .map((o) => ({
            value: $(o).attr('value') ?? clean($(o).text()),
            label: clean($(o).text()),
            selected: $(o).is(':selected'),
          }));
        const selected = options.find((o) => o.selected)?.value ?? options[0]?.value ?? '';
        formFields.push({
          name,
          type: 'select',
          value: selected,
          label: clean(node.closest('tr').find('td').first().text()) || name,
          options,
        });
        return;
      }
      const type = (node.attr('type') ?? 'text').toLowerCase();
      if (type === 'submit' || type === 'button') {
        submitLabel = node.attr('value')?.trim() || clean(node.text()) || submitLabel;
        return;
      }
      if (type === 'hidden') {
        formFields.push({ name, type: 'hidden', value: node.attr('value') ?? '' });
      } else if (type === 'checkbox' || type === 'radio') {
        const label =
          clean(node.closest('label').text()) ||
          clean(node.closest('tr').find('td').eq(1).text()) ||
          clean(node.closest('tr').text());
        formFields.push({
          name,
          type,
          value: node.attr('value') ?? '1',
          checked: node.is(':checked'),
          label: label || name,
        });
      }
    });
    const btnSubmit = form.find('button[type="submit"], button').first();
    if (!submitLabel && btnSubmit.length) submitLabel = clean(btnSubmit.text());
  }

  const result: ITeachPlanExtraData = {
    mode,
    evalPlanHref,
    tables,
    formAction,
    formFields: formFields.length > 0 ? formFields : undefined,
    submitLabel,
  };

  if (mode === 'advanced') {
    const calendarTerms: ITeachPlanCalendarTerm[] = [];
    root.find('b').each((_, bEl) => {
      const b = $(bEl);
      const title = clean(b.text());
      if (!/семестр|триместр/i.test(title) || title.length > 60) return;

      const events: ITeachPlanCalendarEvent[] = [];
      let cur = b.parent().is('p') ? b.parent().next() : b.next();
      while (
        cur.length &&
        !cur.is('table') &&
        !cur.is('h3') &&
        !(cur.find('b').length && /семестр|триместр/i.test(cur.find('b').first().text()))
      ) {
        if (cur.is('div, p')) {
          const txt = clean(cur.text());
          const m = txt.match(/^(\d{2}\.\d{2}\.\d{4}\s*[-–]\s*\d{2}\.\d{2}\.\d{4})(.*)/);
          if (m) {
            events.push({ dateRange: m[1].trim(), desc: m[2].trim() });
          } else if (txt.length > 5) {
            events.push({ desc: txt });
          }
        }
        cur = cur.next();
      }
      if (events.length > 0) {
        calendarTerms.push({ title: title.toUpperCase(), events });
      }
    });
    result.calendarTerms = calendarTerms;
  }

  if (mode === 'fcl') {
    let fclTitle = 'Факультативы';
    let fclVotingStatus = '';
    root.find('h3').each((_, hEl) => {
      const t = clean($(hEl).text());
      if (t.toLowerCase().includes('факультатив')) fclTitle = t;
      else if (t.toLowerCase().includes('голосован')) fclVotingStatus = t;
    });
    const pdfLink = root.find('a[href*="polozh-fakultativ"], a[href*=".pdf"]').first();
    const fclRules: string[] = [];
    root.find('ul:not(.nav) li').each((_, liEl) => {
      const t = clean($(liEl).text());
      if (t) fclRules.push(t);
    });
    result.fclTitle = fclTitle;
    result.fclPdfHref = pdfLink.attr('href')?.trim() || undefined;
    result.fclRules = fclRules;
    result.fclVotingStatus = fclVotingStatus || undefined;
    result.fclVotingClosed = fclVotingStatus.toLowerCase().includes('закрыт');
  }

  if (mode === 'ebl') {
    let eblNotice = '';
    root.find('b, strong, p').each((_, el) => {
      if (eblNotice) return;
      const t = clean($(el).text());
      if (
        (t.toLowerCase().includes('элективн') || t.toLowerCase().includes('учебным планом')) &&
        t.length < 300
      ) {
        eblNotice = t;
      }
    });
    result.eblNotice = eblNotice || undefined;
  }

  if (mode === 'choose_dis') {
    root.find('div, p, h3').each((_, el) => {
      if (result.planNumber) return;
      const t = clean($(el).text());
      const m = t.match(/учебный\s+план\s*№?\s*([0-9а-яёa-z/-]+)/i);
      if (m && t.length < 40) {
        result.planNumber = m[1];
      }
    });
  }

  return result;
}

/* ==================== 8. ОЦЕНКИ: ИТОГОВЫЙ РЕЙТИНГ (stu.signs?p_mode=rating) ==================== */
export function parseMarksRatingPage(html: string): IMarksRatingPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  const terms: { label: string; term?: string; active: boolean }[] = [];
  const submenus = root.find('.submenu');
  if (submenus.length > 1) {
    const targetSub = submenus.last();
    const items = targetSub.find('.submenu-item');
    if (items.length > 0) {
      items.each((_, el) => {
        const item = $(el);
        const a = item.find('a').first();
        const label = clean(a.length ? a.text() : item.text());
        if (!label) return;
        if (a.length) {
          const href = a.attr('href') ?? '';
          const m = href.match(/p_term=([^&]+)/i);
          terms.push({
            label,
            term: m ? decodeURIComponent(m[1]) : undefined,
            active: false,
          });
        } else {
          terms.push({ label, active: true });
        }
      });
    } else {
      targetSub.find('a, b, strong').each((_, el) => {
        const node = $(el);
        if (node.is('b, strong') && node.closest('a').length) return;
        const label = clean(node.text());
        if (!label) return;
        if (node.is('a')) {
          const href = node.attr('href') ?? '';
          const m = href.match(/p_term=([^&]+)/i);
          terms.push({
            label,
            term: m ? decodeURIComponent(m[1]) : undefined,
            active: false,
          });
        } else {
          terms.push({ label, active: true });
        }
      });
    }
  }

  let ratingTable: cheerio.Cheerio<any> | null = null;
  root.find('table.common').each((_, tEl) => {
    const t = $(tEl);
    if (t.text().includes('Совокупность студентов')) ratingTable = t;
  });
  if (!ratingTable) {
    const first = root.find('table.common').first();
    if (first.length) ratingTable = first;
  }

  const rows: IMarksRatingRow[] = [];
  if (ratingTable) {
    ratingTable.find('tr').each((_, trEl) => {
      const tds = $(trEl).find('td');
      if (tds.length < 2) return;
      const group = clean(tds.eq(0).text());
      const valueText = clean(tds.last().text());
      if (!group) return;
      const m = valueText.match(/(\d+)\s+из\s+(\d+)/i);
      let currentRank: number | undefined;
      let totalCount: number | undefined;
      let percentile: number | undefined;
      if (m) {
        currentRank = Number.parseInt(m[1], 10);
        totalCount = Number.parseInt(m[2], 10);
        if (currentRank > 0 && totalCount > 0) {
          percentile = totalCount > 1 ? ((totalCount - currentRank) / (totalCount - 1)) * 100 : 100;
        }
      }
      rows.push({
        group,
        valueText: valueText || 'Неизвестно',
        currentRank,
        totalCount,
        percentile,
      });
    });
  }

  const noticeLines: string[] = [];
  root.find('p').each((_, pEl) => {
    const p = $(pEl);
    if (p.text().includes('Показанные здесь оценки')) {
      const raw = (p.html() ?? '').replace(/&nbsp;/g, ' ').replace(/<br\s*\/?>/gi, '\n');
      const lines = cheerio
        .load(`<div>${raw}</div>`)('div')
        .text()
        .split(/\n+/)
        .map((s) => clean(s))
        .filter(Boolean);
      noticeLines.push(...lines);
    }
  });

  const generic = parseGenericEtisPage(html, 'Итоговый рейтинг за семестр');
  return { terms, rows, noticeLines, blocks: generic.blocks };
}

/* ==================== 9. ОЦЕНКИ В ДИПЛОМ (stu.signs?p_mode=diplom) ==================== */
export function parseMarksDiplomaPage(html: string): IMarksDiplomaPage {
  const $ = cheerio.load(html);
  const root = getRoot($);
  const table = root.find('table.common').first();

  const rows: IMarksDiplomaRow[] = [];
  let sum = 0;
  let gradedCount = 0;
  let fiveCount = 0;
  let fourCount = 0;
  let threeCount = 0;
  let passCount = 0;
  let hasDebts = false;

  if (table.length) {
    table.find('tr').each((_, trEl) => {
      const tds = $(trEl).find('td');
      if (tds.length < 2) return;
      const subject = clean(tds.eq(0).text());
      const rawGrade = clean(tds.eq(1).text());
      const hours = tds.length >= 3 ? clean(tds.eq(2).text()) || undefined : undefined;
      if (!subject) return;

      const lower = rawGrade.toLowerCase();
      let tone: IMarksDiplomaRow['tone'] = 'unknown';
      let displayGrade = rawGrade;

      if (!lower || lower.includes('нет итоговой') || lower === '-' || lower === '—') {
        displayGrade = 'Неизвестно';
        tone = 'unknown';
      } else if (lower.includes('незач') || lower.includes('неудовл') || lower === '2') {
        tone = 'g2';
        hasDebts = true;
      } else if (lower.includes('отлично') || lower === '5') {
        tone = 'g5';
        sum += 5;
        gradedCount += 1;
        fiveCount += 1;
      } else if (lower.includes('хорошо') || lower === '4') {
        tone = 'g4';
        sum += 4;
        gradedCount += 1;
        fourCount += 1;
      } else if (lower.includes('удовл') || lower === '3') {
        tone = 'g3';
        sum += 3;
        gradedCount += 1;
        threeCount += 1;
      } else if (lower.includes('зачет') || lower.includes('зачёт')) {
        tone = 'pass';
        passCount += 1;
      }

      rows.push({ subject, grade: displayGrade, hours, tone });
    });
  }

  const gpa = gradedCount > 0 ? Math.round((sum / gradedCount) * 100) / 100 : 0;
  const fivePercent = gradedCount > 0 ? Math.round((fiveCount / gradedCount) * 100) : 0;
  const redDiplomaEligible = gradedCount > 0 && !hasDebts && threeCount === 0 && fivePercent >= 75;

  const noticeLines: string[] = [];
  root.find('p').each((_, pEl) => {
    const p = $(pEl);
    if (p.text().includes('Итоговая оценка по дисциплине')) {
      const raw = (p.html() ?? '')
        .replace(/&nbsp;/g, ' ')
        .replace(/<sup>\*<\/sup>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n');
      const lines = cheerio
        .load(`<div>${raw}</div>`)('div')
        .text()
        .split(/\n+/)
        .map((s) => clean(s))
        .filter(Boolean);
      noticeLines.push(...lines);
    }
  });

  const generic = parseGenericEtisPage(html, 'Оценки в диплом');
  return {
    rows,
    gpa,
    hasDebts,
    gradedCount,
    fiveCount,
    fourCount,
    threeCount,
    passCount,
    fivePercent,
    redDiplomaEligible,
    noticeLines,
    blocks: generic.blocks,
  };
}
