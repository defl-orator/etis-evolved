import * as cheerio from 'cheerio';
import type {
  IAvailableCertificate,
  ICertificateItem,
  ICertificatesPage,
  IPair,
  IPeSlotField,
  IPeSlotOption,
  IPeSlotsPage,
  IQuestionnaireForm,
  IQuestionnaireLink,
  IQuestionnaireQuestion,
  IQuestionnaireTheme,
  ITimeTable,
  ITimeTableDay,
} from '../models/index.ts';

function clean(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

const KNOWN_CERT_META: Record<string, { requiresPlace?: boolean; maxQuantity?: number }> = {
  '13': { requiresPlace: false, maxQuantity: 3 }, // справка об обучении
  '7': { requiresPlace: true, maxQuantity: 1 },   // справка-вызов
  '5': { requiresPlace: false, maxQuantity: 3 },  // Сбербанк
  '12': { requiresPlace: false, maxQuantity: 1 }, // карта МИР
};

/**
 * Парсер страницы заказа справок (/pls/stu_cus_et/cert_pkg.stu_certif), портировано из ETIS-mobile.
 */
export function parseCertificatesPage(html: string): ICertificatesPage {
  const $ = cheerio.load(html);
  const certificates: ICertificateItem[] = [];

  $('.ord').each((_, orderEl) => {
    const order = $(orderEl).find('.ord-name');
    const rawText = clean(order.text());
    const parsed =
      /(\d{2}\.\d{2}\.\d{4})\s+(.+?)\s*\(код запроса:\s*#(\d+),\s*статус:\s*([^)]+)\)/i.exec(
        rawText,
      );
    if (parsed) {
      certificates.push({
        id: parsed[3].trim(),
        date: parsed[1].trim(),
        name: clean(parsed[2]),
        status: clean(parsed[4]),
      });
    }
  });

  const available: IAvailableCertificate[] = [];
  $('.orders a').each((_, aEl) => {
    const a = $(aEl);
    const href = a.attr('href') ?? '';
    const qs = href.split('?')[1] ?? '';
    const params = new URLSearchParams(qs);
    const id = params.get('p_crtt_id') ?? '';
    const name = clean(a.text());
    if (!id || !name) return;
    const meta = KNOWN_CERT_META[id];
    available.push({
      id,
      name,
      requiresPlace: meta?.requiresPlace ?? name.toLowerCase().includes('вызов'),
      maxQuantity: meta?.maxQuantity ?? 3,
    });
  });

  const content = $('.span9').last().length ? $('.span9').last() : $('body');
  const fonts = content.children('font');
  let headerNotice: string | undefined;
  let footerNotice: string | undefined;
  if (fonts.length === 1) {
    footerNotice = clean(fonts.eq(0).text()) || undefined;
  } else if (fonts.length >= 2) {
    headerNotice = clean(fonts.eq(0).text()) || undefined;
    footerNotice = clean(fonts.eq(1).text()) || undefined;
  }

  return { certificates, available, headerNotice, footerNotice };
}

export function cutCertificateViewHtml(html: string): string {
  const $ = cheerio.load(html);
  const root = $('.bgprj').length ? $('.bgprj').first() : $('body');

  // Удаляем потенциально опасные теги (XSS-защита для проксируемого HTML справки)
  root.find('script, iframe, object, embed, link, style, meta, base, form, template, svg').remove();

  // Удаляем inline-обработчики событий (on*) и опасные схемы ссылок
  root.find('*').each((_, el) => {
    if (el.type !== 'tag' || !el.attribs) return;
    for (const [attr, val] of Object.entries(el.attribs)) {
      const lowerAttr = attr.toLowerCase();
      if (lowerAttr.startsWith('on') || lowerAttr === 'srcdoc') {
        $(el).removeAttr(attr);
        continue;
      }
      if (lowerAttr === 'href' || lowerAttr === 'src' || lowerAttr === 'xlink:href' || lowerAttr === 'action') {
        const trimmed = (val ?? '').replace(/[\u0000-\u0020]+/g, '').toLowerCase();
        if (
          trimmed.startsWith('javascript:') ||
          trimmed.startsWith('vbscript:') ||
          trimmed.startsWith('data:text/html') ||
          trimmed.startsWith('data:image/svg')
        ) {
          $(el).removeAttr(attr);
        }
      }
    }
  });

  const inner = root.html();
  return inner ? inner.trim() : '';
}

/**
 * Парсер страницы записи на физкультуру (/pls/stu_cus_et/stu_phs.show_slots), по структуре Reborn show-slots.js.
 */
export function parsePeSlotsPage(html: string): IPeSlotsPage {
  const $ = cheerio.load(html);
  const root = $('.span9').last().length ? $('.span9').last() : $('body');
  const title = clean(root.find('h2, h3').first().text()) || 'Запись на физкультуру';

  const tableHeaders: string[] = [];
  const tableRows: string[][] = [];
  const table = root.find('table.common').first();
  if (table.length) {
    table.find('tr').each((_, trEl) => {
      const tr = $(trEl);
      const ths = tr.find('th');
      if (ths.length > 0 && tableHeaders.length === 0) {
        ths.each((__, th) => {
          tableHeaders.push(clean($(th).text()));
        });
        return;
      }
      const tds = tr.find('td');
      if (tds.length === 0) return;
      const row: string[] = [];
      tds.each((__, td) => {
        row.push(clean($(td).text()));
      });
      if (row.some(Boolean)) tableRows.push(row);
    });
  }

  const rules: string[] = [];
  root.find('ul li').each((_, liEl) => {
    const txt = clean($(liEl).text());
    if (txt && txt.length > 5) rules.push(txt);
  });

  const form = root.find('form').first();
  const formAction = form.attr('action')?.trim() || 'stu_phs.save_slots';
  const formFields: IPeSlotField[] = [];
  let submitLabel: string | undefined;

  if (form.length) {
    form.find('input, select').each((_, el) => {
      const node = $(el);
      const name = node.attr('name')?.trim();
      if (!name) return;

      if (node.is('select')) {
        const id = node.attr('id');
        const label =
          (id ? clean(form.find(`label[for="${id}"]`).text()) : '') ||
          clean(node.closest('div, p, tr').clone().find('select, input, button').remove().end().text()) ||
          name;
        const options: IPeSlotOption[] = [];
        let selectedVal = '';
        node.find('option').each((__, optEl) => {
          const opt = $(optEl);
          const val = opt.attr('value') ?? clean(opt.text());
          const sel = opt.is('[selected]');
          if (sel) selectedVal = val;
          options.push({ value: val, label: clean(opt.text()), selected: sel });
        });
        if (!selectedVal && options.length > 0) selectedVal = options[0].value;
        formFields.push({
          name,
          label,
          kind: 'select',
          value: selectedVal,
          options,
        });
        return;
      }

      const type = (node.attr('type') || 'text').toLowerCase();
      if (type === 'submit' || type === 'button') {
        submitLabel = node.attr('value') || submitLabel;
        return;
      }
      if (type === 'hidden') {
        formFields.push({
          name,
          label: name,
          kind: 'hidden',
          value: node.attr('value') ?? '',
        });
        return;
      }

      const id = node.attr('id');
      const label =
        (id ? clean(form.find(`label[for="${id}"]`).text()) : '') ||
        clean(node.closest('label, div, p, tr').clone().find('input, select, button').remove().end().text()) ||
        name;

      formFields.push({
        name,
        label,
        kind: type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio' : 'text',
        value: node.attr('value') ?? '',
        checked: node.is('[checked]'),
      });
    });

    const btnText = clean(form.find('button[type="submit"], button').first().text());
    if (btnText) submitLabel = btnText;
  }

  const notice =
    clean(root.find('.error_message, .info_message, .warning').first().text()) || undefined;

  return {
    title,
    tableHeaders,
    tableRows,
    rules,
    formAction: form.length ? formAction : undefined,
    formFields,
    submitLabel: submitLabel || 'Сохранить',
    notice,
  };
}

/**
 * Парсер списка анкетирований (/pls/stu_cus_et/stu.term_test), 1-в-1 как в Reborn term-test.js.
 */
export function parseQuestionnaireList(html: string): IQuestionnaireLink[] {
  const $ = cheerio.load(html);
  const list = $('.list').first();
  const items: IQuestionnaireLink[] = [];

  const parseEntry = (idx: number, fullText: string, linkText: string, url?: string) => {
    const rawTeacher = clean(fullText.replace(linkText, '')).replace(/[()]/g, '').trim();
    let cleanTitle = clean(linkText || fullText);
    const types: string[] = [];

    const typesMatch = cleanTitle.match(/\(([^)]+)\)\s*$/);
    if (typesMatch) {
      cleanTitle = cleanTitle.slice(0, typesMatch.index).trim();
      typesMatch[1]
        .toLowerCase()
        .split(',')
        .map((t) => clean(t))
        .filter(Boolean)
        .forEach((t) => {
          if (t.includes('лек')) types.push('лек');
          else if (t.includes('практ')) types.push('практ');
          else if (t.includes('лаб')) types.push('лаб');
          else if (t.includes('зач') || t.includes('экз')) types.push('экз');
        });
    }

    // Если преподаватель остался в скобках в конце (когда linkText был пустой)
    let teacher = rawTeacher;
    if (!teacher) {
      const mTeacher = cleanTitle.match(/\(([А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*[А-ЯЁ]\.)\)\s*$/);
      if (mTeacher) {
        teacher = mTeacher[1];
        cleanTitle = cleanTitle.slice(0, mTeacher.index).trim();
      }
    }

    items.push({
      id: `q-${idx}`,
      name: clean(fullText),
      subject: cleanTitle,
      teacher: teacher || undefined,
      types: types.length > 0 ? types : undefined,
      url,
      completed: !url,
    });
  };

  if (list.length) {
    list.children('li').each((idx, el) => {
      const node = $(el);
      const fullText = clean(node.text());
      if (!fullText) return;
      const a = node.find('a').first();
      const linkText = a.length ? clean(a.text()) : '';
      const url = a.attr('href')?.trim();
      parseEntry(idx, fullText, linkText, url);
    });
  } else {
    const root = $('.span9').last().length ? $('.span9').last() : $('body');
    root.find('a[href*="term_test"], a[href*="estimate_"]').each((idx, aEl) => {
      const a = $(aEl);
      const name = clean(a.text());
      const url = a.attr('href')?.trim();
      if (name && url) {
        parseEntry(idx, name, name, url);
      }
    });
  }

  return items;
}

/**
 * Универсальный парсер анкет ЕТИС:
 * - stu.term_test?... (анкетирование по семестру)
 * - cust.estimate_tt_form?... (оценка занятия из расписания)
 * - cust.estimate_tpr_form?... (отзыв по дисциплине со страницы УМК)
 * Поддерживает современный формат `.question > ul > li > label > input[type="radio"]` и табличный fallback.
 */
export function parseQuestionnaireForm(html: string): IQuestionnaireForm {
  const $ = cheerio.load(html);
  const root = $('.span9').last().length ? $('.span9').last() : $('body');
  const form =
    root.find('form.que_form').first().length
      ? root.find('form.que_form').first()
      : root.find('form[name="estimate"]').first().length
        ? root.find('form[name="estimate"]').first()
        : root.find('form').first();

  const meta: Record<string, string> = {};
  const formAction = form.attr('action')?.trim() || undefined;
  let usesQueStr = false;
  let commentFieldName: string | undefined;

  form.find('input[type="hidden"]').each((_, el) => {
    const name = $(el).attr('name');
    if (name) {
      meta[name] = $(el).attr('value') ?? '';
      if (name === 'p_que_str') usesQueStr = true;
    }
  });
  if (form.find('#p_que_str').length > 0) usesQueStr = true;

  const textarea = form.find('textarea').first();
  if (textarea.length && textarea.attr('name')) {
    commentFieldName = textarea.attr('name')!;
  }

  // Извлекаем вводный текст анкеты (заголовок + абзацы до первого .question / формы)
  const headingEl = root.find('h2, h3').first();
  const headingHtml = headingEl.length ? headingEl.html() ?? '' : '';
  const introTitle =
    headingHtml
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\u00A0/g, ' ')
      .split(/\n+/)
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n') || 'Анкетирование';
  const introParagraphs: string[] = [];
  const introScope = root.find('.review').first().length ? root.find('.review').first() : root;
  introScope.find('p').each((_, pEl) => {
    const p = $(pEl);
    if (p.closest('.question').length > 0 || p.closest('form').length > 0) return;
    const txt = clean(p.text());
    if (txt && txt.length > 8 && !introParagraphs.includes(txt)) {
      introParagraphs.push(txt);
    }
  });
  // Иногда введение лежит прямо внутри формы до первого .question
  if (introParagraphs.length === 0) {
    form.find('p').each((_, pEl) => {
      const p = $(pEl);
      if (p.closest('.question').length > 0) return;
      const txt = clean(p.text());
      if (txt && txt.length > 15 && !introParagraphs.includes(txt)) {
        introParagraphs.push(txt);
      }
    });
  }

  const themes: IQuestionnaireTheme[] = [];

  // 1. Современный формат ЕТИС: блоки `.question` с `input[type="radio"]`
  const questionEls = form.find('.question');
  if (questionEls.length > 0) {
    const questions: IQuestionnaireQuestion[] = [];
    questionEls.each((_, qEl) => {
      const qNode = $(qEl);
      const radios = qNode.find('input[type="radio"]');
      if (radios.length === 0) return;

      // Текст вопроса — всё внутри .question кроме списка вариантов (ul/ol/table/label)
      const clone = qNode.clone();
      clone.find('ul, ol, table, label, input, select, textarea, script, style').remove();
      let qText = clean(clone.text());
      if (!qText) {
        qText = clean(qNode.find('b, strong, h4, h3, .q_text, .question_title').first().text());
      }

      const options: { name: string; value: string; label?: string }[] = [];
      radios.each((__, rEl) => {
        const r = $(rEl);
        const name = r.attr('name')?.trim();
        const value = r.attr('value') ?? '';
        if (!name) return;

        const labelNode = r.closest('label');
        let optLabel = '';
        if (labelNode.length) {
          const lClone = labelNode.clone();
          lClone.find('input, select').remove();
          optLabel = clean(lClone.text());
        }
        if (!optLabel) {
          const liNode = r.closest('li');
          if (liNode.length) {
            const liClone = liNode.clone();
            liClone.find('input, select').remove();
            optLabel = clean(liClone.text());
          }
        }
        if (!optLabel) {
          optLabel = value;
        }

        options.push({ name, value, label: optLabel });
      });

      if (options.length > 0) {
        questions.push({
          text: qText || 'Оцените утверждение',
          options,
        });
      }
    });

    if (questions.length > 0) {
      themes.push({
        title: '',
        answerTitles: [],
        questions,
      });
    }
  }

  // 2. Fallback: старый табличный формат `table.question_table`
  if (themes.length === 0) {
    let themeIdx = -1;
    form.children().each((_, el) => {
      const node = $(el);
      if (node.is('h3')) {
        themeIdx += 1;
        themes.push({
          title: clean(node.text()),
          answerTitles: [],
          questions: [],
        });
      }

      if (node.hasClass('question_table') || node.is('table')) {
        if (themeIdx < 0) {
          themeIdx = 0;
          themes.push({ title: 'Вопросы анкеты', answerTitles: [], questions: [] });
        }
        node.find('tr').each((trIdx, trEl) => {
          const tr = $(trEl);
          const cells = tr.children('td, th');
          if (trIdx === 0) {
            cells.each((cIdx, cell) => {
              if (cIdx === 0) return;
              themes[themeIdx]?.answerTitles.push(clean($(cell).text()));
            });
            return;
          }

          const q: IQuestionnaireQuestion = { text: '', options: [] };
          tr.find('td').each((cIdx, tdEl) => {
            const td = $(tdEl);
            if (td.hasClass('text') || (cIdx === 0 && !td.find('input').length)) {
              q.text = clean(td.text());
            } else {
              const inp = td.find('input').first();
              if (inp.length && inp.attr('name')) {
                q.options.push({
                  name: inp.attr('name')!,
                  value: inp.attr('value') ?? '',
                  label: themes[themeIdx]?.answerTitles[cIdx - 1] || inp.attr('value') || '',
                });
              }
            }
          });
          if (q.text && q.options.length > 0) {
            themes[themeIdx]?.questions.push(q);
          }
        });
      }
    });
  }

  return {
    meta,
    formAction,
    usesQueStr,
    introTitle,
    introParagraphs: introParagraphs.length > 0 ? introParagraphs : undefined,
    themes,
    commentFieldName,
  };
}

/* ==================== ПАРСЕР ПУБЛИЧНОГО ГОСТЕВОГО РАСПИСАНИЯ ПГНИУ ==================== */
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

const WEEKDAY_NAMES = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

function detectType(raw: string): { type: IPair['type']; label: string; shortType: string } {
  const lower = raw.toLowerCase();
  if (lower.includes('лек')) return { type: 'lecture', label: 'Лекция', shortType: 'ЛЕК' };
  if (lower.includes('практ') || lower.includes('сем')) return { type: 'practice', label: 'Практика', shortType: 'ПРАКТ' };
  if (lower.includes('лаб')) return { type: 'lab', label: 'Лабораторная', shortType: 'ЛАБ' };
  if (lower.includes('конс')) return { type: 'consultation', label: 'Консультация', shortType: 'КОНС' };
  return { type: 'other', label: 'Занятие', shortType: 'ПАРА' };
}

/**
 * Универсальный парсер публичного расписания ПГНИУ (tt_pkg.tt_show_for_stu и tt_pkg.show_prep)
 * для гостевого просмотра расписания любой группы или преподавателя без авторизации.
 */
export function parsePublicTimetableHtml(html: string, requestedWeek = 1): ITimeTable {
  const $ = cheerio.load(html);

  // 1. Формат матрицы преподавателей `tt_pkg.show_prep` (<table class="slimtab_nice">)
  const slimTable = $('table.slimtab_nice').first();
  if (slimTable.length) {
    const weekNums: number[] = [];
    $('span[onclick*="set_param"], a[href*="P_WEEK="]').each((_, el) => {
      const n = Number.parseInt(clean($(el).text()), 10);
      if (Number.isFinite(n) && n >= 1 && n <= 47 && !weekNums.includes(n)) {
        weekNums.push(n);
      }
    });
    weekNums.sort((a, b) => a - b);
    const first = weekNums[0] ?? 1;
    const last = weekNums[weekNums.length - 1] ?? Math.max(18, requestedWeek);

    const colDays = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
    const daysMap = new Map<string, ITimeTableDay>();
    for (const w of colDays) {
      daysMap.set(w, { weekday: w, dateLabel: '', pairs: [] });
    }

    const TIME_TO_POS: Record<string, number> = {
      '8:00': 1,
      '08:00': 1,
      '9:45': 2,
      '09:45': 2,
      '11:30': 3,
      '13:30': 4,
      '15:15': 5,
      '17:00': 6,
      '18:45': 7,
      '20:25': 8,
    };

    let pairCounter = 0;
    let firstDate = '';
    let lastDate = '';

    slimTable.find('tr').each((_, trEl) => {
      const tds = $(trEl).children('td');
      if (tds.length < 7) return;

      // Первая строка преподавателя имеет <td rowspan="16">ФИО</td> перед колонкой времени
      let timeColIdx = 0;
      const t0 = clean(tds.eq(0).text());
      const t1 = clean(tds.eq(1).text());
      if (!/^\d{1,2}:\d{2}$/.test(t0) && /^\d{1,2}:\d{2}$/.test(t1)) {
        timeColIdx = 1;
      }
      const timeText = clean(tds.eq(timeColIdx).text());
      if (!/^\d{1,2}:\d{2}$/.test(timeText)) return;

      const position = TIME_TO_POS[timeText] ?? 0;
      const [defStart, defEnd] = PAIR_TIMES[position] ?? [timeText.padStart(5, '0'), ''];

      for (let dIdx = 0; dIdx < 6; dIdx++) {
        const cell = tds.eq(timeColIdx + 1 + dIdx);
        if (!cell.length) continue;
        const cellText = clean(cell.text());
        if (!cellText || cellText.length < 3 || /^нет\s+занятий$/i.test(cellText)) continue;

        const dayObj = daysMap.get(colDays[dIdx]);
        if (!dayObj) continue;

        // Разбираем все блоки предметов в ячейке (по <div><font><b>Предмет</b></font></div> или <i>Предмет</i>)
        const boldTitles = cell.find('font > b, b, i').toArray();
        const groupsAll = cell
          .find('a[href*="p_fullname="], a[href*="diagram_list"]')
          .map((__, aEl) => clean($(aEl).text()))
          .get()
          .filter(Boolean);

        // Ищем аудиторию и дату на нужную неделю в tooltip или тексте .fp
        const fpText = clean(cell.find('.fp').text());
        const tooltipTitle = cell.find('.fp font.tooltip').attr('title') ?? '';

        // Проверяем, идёт ли пара на запрашиваемой неделе (если указаны номера недель)
        let audience = '';
        let building = '';
        let dateForWeek = '';
        if (tooltipTitle) {
          const lines = tooltipTitle.split(/<br\s*\/?>/i).map((l) => clean(l));
          for (const ln of lines) {
            const dm = ln.match(/(\d{2}\.\d{2})\.\d{4}\s*-\s*(.*)/);
            if (dm) {
              if (!firstDate) firstDate = dm[1];
              lastDate = dm[1];
            }
          }
        }

        // Парсим строки вида "2, 3, 4 - 5 к. ауд.302/5"
        const fpLines = (cell.find('.fp').html() ?? '')
          .split(/<br\s*\/?>/i)
          .map((l) => clean(cheerio.load(`<div>${l}</div>`)('div').text()));

        const sanitizeAud = (raw: string): string => {
          const cleaned = raw.replace(/^[.,;:\-–—]+|[.,;:\-–—]+$/g, '').trim();
          return /[0-9а-яa-z]/i.test(cleaned) ? cleaned : '';
        };

        let matchesWeek = fpLines.length === 0;
        for (const fl of fpLines) {
          const wm = fl.match(/^([\d,\s]+)\s*[-–—]\s*(.*)$/);
          if (wm) {
            const nums = wm[1]
              .split(',')
              .map((s) => Number.parseInt(s.trim(), 10))
              .filter(Number.isFinite);
            if (nums.length === 0 || nums.includes(requestedWeek)) {
              matchesWeek = true;
              const loc = wm[2];
              const am = loc.match(/ауд\.?\s*([^\s(,]+)/i);
              if (am) {
                const candidate = sanitizeAud(am[1]);
                if (candidate) {
                  audience = candidate;
                  const bm = audience.match(/\/(\d+[а-яa-z]?)$/i);
                  if (bm) {
                    building = bm[1];
                    audience = audience.replace(/\/\d+[а-яa-z]?$/i, '');
                  }
                }
              } else if (/online|дистанц/i.test(loc)) {
                audience = 'Дистанционно';
              }
              break;
            }
          } else if (fl) {
            matchesWeek = true;
            const am = fl.match(/ауд\.?\s*([^\s(,]+)/i);
            if (am) {
              const candidate = sanitizeAud(am[1]);
              if (candidate) audience = candidate;
            }
          }
        }
        if (!matchesWeek && requestedWeek > 0 && fpText) {
          // Если в ответе только одна неделя (например, P_WEEK уже отфильтрован на сервере), оставляем пару
          const allMentionedWeeks = [...fpText.matchAll(/\b(\d{1,2})\b/g)].map((m) => Number(m[1]));
          if (allMentionedWeeks.length > 0 && !allMentionedWeeks.includes(requestedWeek)) {
            continue;
          }
        }

        if (!audience) {
          const fallbackAud = cellText.match(/ауд\.?\s*([^\s(,]+)/i);
          if (fallbackAud) {
            const candidate = sanitizeAud(fallbackAud[1]);
            if (candidate) audience = candidate;
          }
        }

        const rawTitle = boldTitles.length > 0 ? clean($(boldTitles[0]).text()) : cellText.slice(0, 80);
        if (!rawTitle) continue;
        const { type, label, shortType } = detectType(rawTitle);
        const cleanSubject = rawTitle.replace(/\s*\((лек|практ|лаб|сем|конс|экз|зач)[^)]*\)\s*$/i, '').trim();

        if (dateForWeek && !dayObj.dateLabel) dayObj.dateLabel = dateForWeek;

        pairCounter += 1;
        dayObj.pairs.push({
          id: `prep-${requestedWeek}-${dIdx}-${position}-${pairCounter}`,
          position,
          timeStart: defStart,
          timeEnd: defEnd,
          subject: cleanSubject || rawTitle,
          type,
          typeLabel: label,
          shortType,
          teacher: groupsAll.join(', '),
          audience: audience || (/онлайн|online|дистанц/i.test(fpText) ? 'Дистанционно' : ''),
          building,
          source: 'etis',
        });
      }
    });

    const dateRange =
      firstDate && lastDate && firstDate !== lastDate
        ? `${firstDate} - ${lastDate}`
        : `Неделя ${requestedWeek}`;

    return {
      week: requestedWeek,
      dateRange,
      weekInfo: { first, last, selected: requestedWeek },
      days: Array.from(daysMap.values()),
    };
  }

  // 2. Стандартный построчный формат публичного расписания группы
  const scriptDates = [...$('script').text().matchAll(/(\d{2}\.\d{2})\.\d{4}/g)].map((m) => m[1]);
  const dateRange =
    scriptDates.length >= 2
      ? `${scriptDates[0]} - ${scriptDates[1]}`
      : `Неделя ${requestedWeek}`;

  const weekNums: number[] = [];
  $('a[href*="P_TW="], a[href*="p_week="], font b').each((_, el) => {
    const n = Number.parseInt(clean($(el).text()), 10);
    if (Number.isFinite(n) && n >= 1 && n <= 24 && !weekNums.includes(n)) {
      weekNums.push(n);
    }
  });
  weekNums.sort((a, b) => a - b);
  const first = weekNums[0] ?? 1;
  const last = weekNums[weekNums.length - 1] ?? Math.max(18, requestedWeek);

  const daysMap = new Map<string, ITimeTableDay>();
  for (const w of WEEKDAY_NAMES) {
    daysMap.set(w, { weekday: w, dateLabel: '', pairs: [] });
  }

  let currentWeekday = '';
  let pairCounter = 0;

  $('table tr').each((_, trEl) => {
    const tr = $(trEl);
    const tds = tr.children('td');
    if (tds.length === 0) return;

    const firstCellText = clean(tds.eq(0).text());
    const foundDay = WEEKDAY_NAMES.find((d) => firstCellText.toLowerCase().startsWith(d.toLowerCase()));
    if (foundDay) {
      currentWeekday = foundDay;
      const dateMatch = firstCellText.match(/(\d{1,2}\s+[а-яА-ЯёЁ]+|\d{2}\.\d{2}(?:\.\d{4})?)/);
      const dayObj = daysMap.get(foundDay);
      if (dayObj && dateMatch) dayObj.dateLabel = dateMatch[1];
    }

    if (!currentWeekday) return;
    const dayObj = daysMap.get(currentWeekday);
    if (!dayObj) return;

    const rowText = clean(tr.text());
    const posMatch = rowText.match(/\b([1-8])\s*пара\b/i) ?? clean(tds.eq(foundDay ? 1 : 0).text()).match(/^([1-8])$/);
    const position = posMatch ? Number.parseInt(posMatch[1], 10) : 0;
    const subjectCell = tds.last();
    const subjText = clean(subjectCell.text());
    if (!subjText || subjText.length < 4 || /^(нет\s+занятий|выходной|-)$/i.test(subjText)) return;
    if (WEEKDAY_NAMES.some((d) => subjText.toLowerCase() === d.toLowerCase())) return;

    const [tStart, tEnd] = PAIR_TIMES[position] ?? ['00:00', '00:00'];
    const audMatch = subjText.match(/ауд\.?\s*-?\s*([^\s,()]+(?:\s*\/\s*\d+)?)/i);
    const audience = audMatch ? audMatch[1].replace(/\s+/g, '') : '';
    const { type, label, shortType } = detectType(subjText);
    const cleanSubject = clean(
      subjText
        .replace(/ауд\.?\s*-?\s*[^\s,()]+(?:\s*\/\s*\d+)?/gi, '')
        .replace(/\([^)]*корпус[^)]*\)/gi, ''),
    );

    if (!cleanSubject) return;
    pairCounter += 1;
    dayObj.pairs.push({
      id: `pub-${requestedWeek}-${pairCounter}`,
      position,
      timeStart: tStart,
      timeEnd: tEnd,
      subject: cleanSubject,
      type,
      typeLabel: label,
      shortType,
      teacher: '',
      audience,
      building: '',
      source: 'etis',
    });
  });

  return {
    week: requestedWeek,
    dateRange,
    weekInfo: { first, last, selected: requestedWeek },
    days: Array.from(daysMap.values()),
  };
}
