import * as cheerio from 'cheerio';
import type {
  ISubjectControlBlock,
  ISubjectDetailPage,
  ISubjectIndicatorItem,
  ISubjectSection,
  ISubjectThemeItem,
  ISubjectWorkloadItem,
} from '../models/index.ts';

function clean(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function isDownloadHref(href: string): boolean {
  const lower = href.toLowerCase();
  return (
    lower.includes('df_pkg') ||
    lower.includes('doc_get') ||
    lower.includes('file_download') ||
    lower.includes('download') ||
    /\.(pdf|docx?|xlsx?|pptx?|zip|rar)$/i.test(lower)
  );
}

function normalizeHref(href?: string): string | undefined {
  if (!href) return undefined;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('javascript:')) return undefined;
  return trimmed.replace(/^\/+/, '');
}

function parseIndicatorsTable(
  $: cheerio.CheerioAPI,
  table: cheerio.Cheerio<any>,
): ISubjectIndicatorItem[] {
  const rawItems: { score: string; desc: string }[] = [];
  table.find('tr').each((_, trEl) => {
    const tds = $(trEl).find('td');
    if (tds.length < 2) return;
    const score = clean(tds.eq(0).text());
    const desc = clean(tds.eq(tds.length - 1).text());
    if (score && desc) {
      rawItems.push({ score, desc });
    }
  });

  if (rawItems.length === 0) return [];

  const numericScores = rawItems
    .map((i) => Number.parseFloat(i.score.replace(',', '.')))
    .filter((n) => Number.isFinite(n));

  // Проверка на классическую 5-балльную шкалу (2, 3, 4, 5)
  const isFivePointScale =
    numericScores.length === rawItems.length &&
    numericScores.every((n) => n >= 2 && n <= 5 && Number.isInteger(n)) &&
    new Set(numericScores).size >= 2;

  const maxVal = numericScores.length > 0 ? Math.max(...numericScores) : null;
  const minVal = numericScores.length > 0 ? Math.min(...numericScores) : null;

  return rawItems.map((item) => {
    const s = item.score.toLowerCase();
    const numVal = Number.parseFloat(item.score.replace(',', '.'));
    let score = item.score;
    let tone: ISubjectIndicatorItem['tone'] = 'neutral';

    if (s.includes('неуд') || s.includes('незач') || (isFivePointScale && numVal === 2)) {
      score = s.includes('незач') ? 'Незачет' : '2';
      tone = 'red';
    } else if (s.includes('отлич') || (isFivePointScale && numVal === 5)) {
      score = '5';
      tone = 'green';
    } else if (s.includes('хор') || (isFivePointScale && numVal === 4)) {
      score = '4';
      tone = 'blue';
    } else if (s.includes('удовл') || (isFivePointScale && numVal === 3)) {
      score = '3';
      tone = 'orange';
    } else if (s.includes('зач')) {
      score = 'Зачет';
      tone = 'green';
    } else if (
      Number.isFinite(numVal) &&
      maxVal !== null &&
      minVal !== null &&
      maxVal !== minVal
    ) {
      score = String(numVal);
      if (numVal === maxVal) tone = 'gold';
      else if (numVal === minVal) tone = 'green';
      else tone = 'blue';
    } else if (Number.isFinite(numVal)) {
      score = String(numVal);
      tone = 'neutral';
    }

    return { score, tone, desc: item.desc };
  });
}

function splitBrLines(html: string): string[] {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n');
  const text = cheerio
    .load(`<div id="__split_root__">${withBreaks}</div>`)('#__split_root__')
    .text();
  return text
    .replace(/\u00A0/g, ' ')
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function classifyWorkloadKind(type: string): ISubjectWorkloadItem['kind'] {
  const low = type.toLowerCase();
  if (low.includes('лекц')) return 'lecture';
  if (low.includes('практ')) return 'practice';
  if (low.includes('лаб')) return 'lab';
  if (low.includes('самост')) return 'self';
  if (low.includes('контр') || low.includes('зачет') || low.includes('зачёт') || low.includes('экзам')) {
    return 'control';
  }
  return 'other';
}

function classifySectionIcon(titleLower: string): ISubjectSection['icon'] {
  if (titleLower.includes('трудоемкост') || titleLower.includes('трудоёмкост')) return 'workload';
  if (titleLower.includes('аннотац') || titleLower.includes('цел')) return 'annotation';
  if (titleLower.includes('контрол')) return 'control';
  if (titleLower.includes('вопрос') || titleLower.includes('аттестац')) return 'questions';
  if (titleLower.includes('показател') || titleLower.includes('шкал') || titleLower.includes('оцен')) {
    return 'indicators';
  }
  if (titleLower.includes('результат') || titleLower.includes('планируем')) return 'outcome';
  if (titleLower.includes('литератур')) return 'literature';
  return 'other';
}

/**
 * Специализированный парсер страниц УМК дисциплины (stu.tpr) и темы (stu.theme)
 * в точности повторяющий структуру ETIS Reborn (vite/src/pages/theme.js).
 */
export function parseSubjectOrThemePage(html: string, fallbackTitle = 'Дисциплина'): ISubjectDetailPage {
  const $ = cheerio.load(html);
  const root = $('.span9').last().length ? $('.span9').last() : $('body');

  // 1. Кнопка «Оставить отзыв» (cust.estimate_tpr_form / cust.estimate_tt_form)
  const estimateEl = root
    .find('a[href*="cust.estimate_tpr_form"], a[href*="cust.estimate_tt_form"]')
    .first();
  const estimateHref = normalizeHref(estimateEl.attr('href'));

  // 2. Заголовок h2 -> определяем УМК или Тема
  const h2 = root.find('h2').first();
  let kind: 'umk' | 'theme' = 'umk';
  let eyebrow = 'Учебно-методический комплекс по дисциплине';
  let title = fallbackTitle;

  if (h2.length) {
    const h2Html = h2.html() ?? '';
    const brParts = h2Html.split(/<br\s*\/?>/i);
    if (brParts.length > 1) {
      const part0 = clean(cheerio.load(`<div>${brParts[0]}</div>`)('div').text()).replace(/[«»]/g, '');
      const part1 = clean(cheerio.load(`<div>${brParts.slice(1).join(' ')}</div>`)('div').text()).replace(/[«»]/g, '');
      if (part0) eyebrow = part0;
      if (part1) title = part1;
      kind = part0.toLowerCase().startsWith('тем') ? 'theme' : 'umk';
    } else {
      const rawText = clean(h2.text());
      if (rawText.toLowerCase().startsWith('тема')) {
        kind = 'theme';
        eyebrow = 'Тема';
        title = rawText.replace(/^Тема\s*/i, '').replace(/[«»]/g, '').trim() || fallbackTitle;
      } else {
        kind = 'umk';
        eyebrow = 'Учебно-методический комплекс по дисциплине';
        title =
          rawText
            .replace(/^Учебно-методический\s+комплекс\s+по\s+дисциплине\s*/i, '')
            .replace(/[«»]/g, '')
            .trim() || fallbackTitle;
      }
    }
  }

  // 3. Блок тем (.themes) на странице УМК
  let themesTitle: string | undefined;
  const themes: ISubjectThemeItem[] = [];
  const themesContainer = root.find('.themes').first();

  if (themesContainer.length) {
    const prevH3 = themesContainer.prev('h3');
    if (prevH3.length) {
      const t = clean(prevH3.text());
      if (t) themesTitle = t;
    } else {
      themesTitle = 'Темы';
    }

    themesContainer.find('.theme').each((_, themeEl) => {
      const el = $(themeEl);
      // Клонируем и удаляем вложенные .theme, чтобы избежать дублирования текста!
      const own = el.clone();
      own.find('.theme').remove();

      const styleAttr = (el.attr('style') ?? '').replace(/\s+/g, '').toLowerCase();
      const linkEl = own.find('a').first();
      const href = normalizeHref(linkEl.attr('href'));
      const hourEl = own.find('.hour').first();
      const hours = hourEl.length ? clean(hourEl.text()) : undefined;
      const ctlEl = own.find('.badge.ctl, .ctl').first();
      const controlBadge = ctlEl.length ? clean(ctlEl.text()) : undefined;

      // Определяем название темы
      let itemTitle = '';
      if (linkEl.length) {
        itemTitle = clean(linkEl.text());
      } else {
        const textClone = own.clone();
        textClone.find('.hour, .badge, .ctl').remove();
        itemTitle = clean(textClone.text());
      }

      if (!itemTitle && !hours) return;

      const isModuleHeader =
        styleAttr.includes('padding-left:0') ||
        !href ||
        itemTitle.toLowerCase().startsWith('раздел') ||
        itemTitle.toLowerCase().startsWith('модуль');

      themes.push({
        title: itemTitle,
        href,
        hours,
        controlBadge,
        isModuleHeader,
      });
    });
  }

  // 4. Все остальные секции H3
  const sections: ISubjectSection[] = [];
  const h3Nodes = root.find('h3').toArray();

  for (const h3Node of h3Nodes) {
    const h3 = $(h3Node);
    const titleRaw = clean(h3.text());
    if (!titleRaw) continue;
    const titleLower = titleRaw.toLowerCase();

    // Пропускаем заголовок «Темы», если он уже обработан выше
    if (
      themes.length > 0 &&
      (titleLower.includes('тем') || titleLower.includes('содержан')) &&
      h3.next().is('.themes')
    ) {
      continue;
    }

    // Собираем элементы до следующего h3
    const siblings: any[] = [];
    let next = h3.next();
    while (next.length && next[0].tagName?.toLowerCase() !== 'h3') {
      if (!next.hasClass('themes')) {
        siblings.push(next[0]);
      }
      next = next.next();
    }

    if (siblings.length === 0) continue;

    // 4a. Планируемые результаты обучения (.tpr_part > div с таблицами)
    if (titleLower.includes('результат') || titleLower.includes('планируем')) {
      const containerNode = siblings.find(
        (n) => $(n).hasClass('tpr_part') || $(n).find('table').length > 0,
      );
      if (containerNode) {
        const outcomeDivs = $(containerNode)
          .children('div')
          .toArray()
          .filter((d) => $(d).find('table').length > 0);
        if (outcomeDivs.length > 0) {
          outcomeDivs.forEach((od, idx) => {
            const oEl = $(od);
            const firstDiv = oEl.children('div').first();
            const paragraphs = firstDiv.length ? splitBrLines(firstDiv.html() ?? '') : [];
            const tbl = oEl.find('table').first();
            const indicators = tbl.length ? parseIndicatorsTable($, tbl) : [];
            sections.push({
              title:
                outcomeDivs.length > 1
                  ? `Планируемый результат обучения ${idx + 1}`
                  : 'Планируемый результат обучения',
              icon: 'outcome',
              paragraphs,
              indicators,
              links: [],
            });
          });
          continue;
        }
      }
    }

    // Оборачиваем siblings во временный контейнер для удобного парсинга
    const wrap = $('<div></div>');
    for (const node of siblings) {
      wrap.append($(node).clone());
    }

    // 4b. Трудоемкость (stu.theme)
    if (titleLower.includes('трудоемкост') || titleLower.includes('трудоёмкост')) {
      const workload: ISubjectWorkloadItem[] = [];
      const seen = new Set<string>();
      const leafDivs = wrap
        .find('div, li, p')
        .toArray()
        .filter((d) => $(d).children('div, li, p').length === 0);

      const candidates = leafDivs.length > 0 ? leafDivs.map((d) => clean($(d).text())) : splitBrLines(wrap.html() ?? '');
      for (const line of candidates) {
        const m = line.match(/^(.+?)\s*[–—-]\s*(.+)$/);
        if (m) {
          const type = clean(m[1]);
          const hours = clean(m[2]);
          const key = `${type.toLowerCase()}|${hours.toLowerCase()}`;
          if (type && hours && !seen.has(key)) {
            seen.add(key);
            workload.push({
              type,
              hours,
              kind: classifyWorkloadKind(type),
            });
          }
        }
      }

      if (workload.length > 0) {
        sections.push({
          title: titleRaw,
          icon: 'workload',
          workload,
          paragraphs: [],
          links: [],
        });
        continue;
      }
    }

    // 4c. Контроль (stu.theme)
    if (titleLower === 'контроль' || (kind === 'theme' && titleLower.includes('контрол'))) {
      const control: ISubjectControlBlock = {
        controlledElements: [],
        criteria: [],
        files: [],
        paragraphs: [],
      };

      const ctlHoursEl = wrap.find('.ctl_hours').first();
      if (ctlHoursEl.length) {
        control.hours = clean(ctlHoursEl.text());
        ctlHoursEl.remove();
      }

      // Прикреплённые файлы
      wrap.find('.theme_file a, .tpr_file a, a[href*="file_download"], a[href*="df_pkg"]').each((_, aEl) => {
        const a = $(aEl);
        const href = normalizeHref(a.attr('href'));
        const name = clean(a.text());
        if (href && name) {
          control.files.push({ name, href });
        }
      });

      // Таблицы критериев начисления баллов
      wrap.find('table').each((_, tblEl) => {
        const parsed = parseIndicatorsTable($, $(tblEl));
        if (parsed.length > 0) {
          control.criteria.push(...parsed);
          $(tblEl).remove();
        }
      });

      // Ищем контролируемые элементы, название мероприятия и баллы
      const divs = wrap.find('div').toArray();
      for (const d of divs) {
        const dEl = $(d);
        const txt = clean(dEl.text());
        const low = txt.toLowerCase();
        if (!txt) continue;

        if (low.includes('контролируемые элементы') && dEl.children('div').length === 0) {
          const p = dEl.find('p').first();
          const lines = p.length
            ? splitBrLines(p.html() ?? '')
            : splitBrLines(dEl.html() ?? '').filter((l) => !l.toLowerCase().includes('контролируемые'));
          control.controlledElements.push(...lines);
          dEl.remove();
          continue;
        }

        if (dEl.children('div').length > 0) continue;

        if (low.includes('проходной балл')) {
          control.passScore = clean(txt.split(/[-–—:]/).slice(1).join(':'));
          dEl.remove();
        } else if (low.includes('максимальный балл')) {
          control.maxScore = clean(txt.split(/[-–—:]/).slice(1).join(':'));
          dEl.remove();
        } else if (low.includes('в рейтинг')) {
          control.ratingScore = clean(txt.split(/[-–—:]/).slice(1).join(':'));
          dEl.remove();
        } else if (
          !control.eventTitle &&
          (low.includes('мероприятие') || low.includes('контроль')) &&
          !low.includes('показатель оценивания')
        ) {
          const cleanRaw = txt.replace(/^[\s:]+|[\s:]+$/g, '').trim();
          const matchEvent = cleanRaw.match(/^(.*?)\s*[-–—:]\s*(.+)$/);
          if (matchEvent) {
            control.workType = clean(matchEvent[1]);
            control.eventTitle = clean(matchEvent[2]);
          } else {
            control.workType = 'Контроль';
            control.eventTitle = cleanRaw;
          }
          dEl.remove();
        } else if (low === 'показатель оценивания' || low === 'показатель оценивания:') {
          dEl.remove();
        }
      }

      // Остаточные строки (если что-то осталось)
      const leftoverLines = splitBrLines(wrap.html() ?? '').filter((l) => {
        const low = l.toLowerCase();
        if (low.startsWith('показатель оценивания')) return false;
        if (control.files.some((f) => l.includes(f.name))) return false;
        return l.length > 2;
      });
      control.paragraphs = leftoverLines;

      sections.push({
        title: titleRaw,
        icon: 'control',
        control,
        paragraphs: [],
        links: [],
      });
      continue;
    }

    // 4d. Показатели оценивания / Вопросы / Аннотация / Литература и прочие секции
    const indicators: ISubjectIndicatorItem[] = [];
    const tables: NonNullable<ISubjectSection['tables']> = [];
    const links: ISubjectSection['links'] = [];
    const metaLines: { label: string; value: string }[] = [];

    wrap.find('table').each((_, tblEl) => {
      const tbl = $(tblEl);
      const parsedInd = parseIndicatorsTable($, tbl);
      if (parsedInd.length > 0 && (titleLower.includes('показател') || titleLower.includes('оцен') || titleLower.includes('шкал'))) {
        indicators.push(...parsedInd);
      } else {
        const headers: string[] = [];
        const rows: { text: string; href?: string; isDownload?: boolean }[][] = [];
        tbl.find('tr').each((_, trEl) => {
          const ths = $(trEl).find('th');
          if (ths.length > 0 && headers.length === 0) {
            ths.each((__, th) => {
              headers.push(clean($(th).text()));
            });
            return;
          }
          const tds = $(trEl).find('td');
          if (tds.length === 0) return;
          const row: { text: string; href?: string; isDownload?: boolean }[] = [];
          tds.each((__, td) => {
            const tdEl = $(td);
            const a = tdEl.find('a').first();
            const href = normalizeHref(a.attr('href'));
            row.push({
              text: clean(tdEl.text()),
              href,
              isDownload: href ? isDownloadHref(href) : undefined,
            });
          });
          if (row.some((c) => c.text)) rows.push(row);
        });
        if (rows.length > 0) tables.push({ headers, rows });
      }
      tbl.remove();
    });

    wrap.find('a').each((_, aEl) => {
      const a = $(aEl);
      const href = normalizeHref(a.attr('href'));
      const text = clean(a.text());
      if (href && text && !href.includes('estimate_tpr_form') && !href.includes('estimate_tt_form')) {
        links.push({ text, href, isDownload: isDownloadHref(href) });
      }
    });

    const rawLines = splitBrLines(wrap.html() ?? '').filter((line) => {
      if (links.some((l) => l.text === line)) return false;
      if (line.toLowerCase() === 'оценить') return false;
      return true;
    });

    const paragraphs: string[] = [];
    const seenMeta = new Set<string>();
    for (const line of rawLines) {
      if (titleLower.includes('показател') || titleLower.includes('шкал')) {
        const metaMatch = line.match(
          /^(Промежуточный контроль|Способ проведения|Продолжительность[^:]*|Форма контроля|Вид контроля)\s*:\s*(.+)$/i,
        );
        if (metaMatch) {
          const label = clean(metaMatch[1]);
          const value = clean(metaMatch[2]);
          const metaKey = `${label.toLowerCase()}|${value.toLowerCase()}`;
          if (!seenMeta.has(metaKey)) {
            seenMeta.add(metaKey);
            metaLines.push({ label, value });
          }
          continue;
        }
      }
      paragraphs.push(line);
    }

    if (
      indicators.length === 0 &&
      tables.length === 0 &&
      links.length === 0 &&
      metaLines.length === 0 &&
      paragraphs.length === 0
    ) {
      continue;
    }

    sections.push({
      title: titleRaw,
      icon: classifySectionIcon(titleLower),
      indicators: indicators.length > 0 ? indicators : undefined,
      metaLines: metaLines.length > 0 ? metaLines : undefined,
      paragraphs,
      links,
      tables: tables.length > 0 ? tables : undefined,
    });
  }

  return {
    kind,
    eyebrow,
    title,
    estimateHref,
    themesTitle,
    themes,
    sections,
  };
}
