import * as cheerio from 'cheerio';

export interface UnknownTabSubTab {
  title: string;
  href: string;
}

export interface UnknownTabEntry {
  id: string;
  href: string;
  title: string;
  sampleRawHrefs: string[];
  count: number;
  firstSeen: number;
  lastSeen: number;
  platforms: string[];
  buildTime?: string;
  hasHtml: boolean;
  htmlSize?: number;
  truncated?: boolean;
  pageTitle?: string;
  headings?: string[];
  subTabs?: UnknownTabSubTab[];
  tablesCount?: number;
  formsCount?: number;
  capturedAt?: number;
  captureError?: string;
}

export interface SanitizedTabSnapshot {
  html: string;
  htmlSize: number;
  truncated: boolean;
  pageTitle?: string;
  headings: string[];
  subTabs: UnknownTabSubTab[];
  tablesCount: number;
  formsCount: number;
}

const MAX_STORED_HTML_CHARS = 150_000;
const NAME_WITH_BIRTHDATE_RE = /([а-яА-ЯёЁ\s-]+)\s*\(\d{2}\.\d{2}\.\d{4}\s*г\.р\.\)/i;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactQueryTokens(href: string): string {
  return href.replace(
    /((?:\?|&amp;|&)(?:token|key|pass|password|session|cookie|sid|p_session|p_pass)=)[^&\s#"']+/gi,
    '$1[redacted]',
  );
}

function redactPiiText(input: string, nameTokens: string[]): string {
  let out = input;

  // Заменяем точные ФИО-токены студента (фамилия / имя / отчество)
  for (const token of nameTokens) {
    if (token.length < 3) continue;
    const re = new RegExp(`(?<![а-яА-ЯёЁ])${escapeRegExp(token)}(?![а-яА-ЯёЁ])`, 'gi');
    out = out.replace(re, '[ФИО]');
  }

  // Даты рождения в формате ЕТИС: (01.02.2003 г.р.)
  out = out.replace(/\(\s*\d{2}\.\d{2}\.\d{4}\s*г\.?\s*р\.?\s*\)/gi, '([дата рождения])');

  // Email
  out = out.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]');

  // Телефоны (+7 / 8)
  out = out.replace(/(?:\+7|(?<!\d)8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/g, '[phone]');

  // Чувствительные query-параметры
  out = redactQueryTokens(out);

  return out;
}

function cleanText(s: string): string {
  return s.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Очищает и обезличивает HTML неизвестной вкладки ЕТИС,
 * сохраняя DOM-структуру (таблицы, формы, классы, подвкладки),
 * чтобы по этому слепку можно было реализовать парсер и UI.
 */
export function sanitizeUnknownTabHtml(rawHtml: string, knownStudentName?: string): SanitizedTabSnapshot {
  const $ = cheerio.load(rawHtml);

  // Определяем ФИО студента из шапки ЕТИС до её удаления, чтобы вычистить ФИО и из тела страницы
  const headerRaw = $('.span12').first().text().replace(/\u00A0/g, ' ');
  const headerFirstLine =
    headerRaw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)[0] ?? '';
  const nameMatch = NAME_WITH_BIRTHDATE_RE.exec(headerFirstLine);
  const detectedName = (knownStudentName || (nameMatch ? nameMatch[1] : '') || '').trim();
  const nameTokens = Array.from(
    new Set(
      detectedName
        .split(/[\s-]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && /^[а-яА-ЯёЁ]+$/.test(t)),
    ),
  );

  // Удаляем потенциально опасные и ненужные для парсинга теги
  $('script, style, noscript, iframe, object, embed, link[rel="stylesheet"]').remove();

  // Удаляем персональную шапку и боковое меню (оставляя маркеры)
  const $header = $('.span12').first();
  if ($header.length > 0 && (NAME_WITH_BIRTHDATE_RE.test($header.text()) || $header.find('a[href*="logout"]').length > 0)) {
    $header.replaceWith('<!-- [redacted: etis header] -->');
  }
  const $sidebar = $('.span3').first();
  if ($sidebar.length > 0) {
    $sidebar.replaceWith('<!-- [redacted: etis sidebar] -->');
  }

  // Обезличиваем чувствительные поля форм и убираем inline-обработчики событий
  $('*').each((_, el) => {
    const $el = $(el);
    const attribs = (el as { attribs?: Record<string, string> }).attribs;
    if (!attribs) return;
    for (const attrName of Object.keys(attribs)) {
      const lower = attrName.toLowerCase();
      if (lower.startsWith('on')) {
        $el.removeAttr(attrName);
        continue;
      }
      if ((lower === 'href' || lower === 'src' || lower === 'action') && /^\s*javascript:/i.test(attribs[attrName] ?? '')) {
        $el.attr(attrName, '#redacted');
      }
    }
  });

  $('input').each((_, el) => {
    const $input = $(el);
    const type = ($input.attr('type') ?? '').toLowerCase();
    const name = ($input.attr('name') ?? '').toLowerCase();
    const val = $input.attr('value') ?? '';
    if (
      type === 'password' ||
      /pass|token|csrf|sess|secret|key|phone|email|snils|inn|passport/i.test(name) ||
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(val)
    ) {
      $input.attr('value', '[redacted]');
    }
  });

  // Выбираем корневой контейнер контента (.span9 — стандартная область вкладки в ЕТИС)
  const hasSpan9 = $('.span9').length > 0;
  const $contentRoot: cheerio.Cheerio<any> = hasSpan9
    ? $('.span9').first()
    : $('body').length > 0
      ? $('body').first()
      : $.root();

  // Собираем структурную сводку
  const headingsSet = new Set<string>();
  $contentRoot.find('h1, h2, h3, h4').each((_, el) => {
    const txt = redactPiiText(cleanText($(el).text()), nameTokens);
    if (txt && txt.length <= 160) headingsSet.add(txt);
  });
  const headings = Array.from(headingsSet).slice(0, 10);

  const rawDocTitle = cleanText($('title').first().text());
  const pageTitle = headings[0] || (rawDocTitle ? redactPiiText(rawDocTitle, nameTokens).slice(0, 160) : undefined);

  const subTabs: UnknownTabSubTab[] = [];
  const seenSubTabs = new Set<string>();
  $contentRoot
    .find('.nav a, .nav-tabs a, .tabs a, .submenu a, .subnav a, a[href*="?p_"], a[href*=".stu_"], a[href^="stu."]')
    .each((_, el) => {
      const href = ($(el).attr('href') ?? '').trim();
      const title = redactPiiText(cleanText($(el).text()), nameTokens);
      if (!href || !title || href.startsWith('#') || /^javascript:/i.test(href)) return;
      const safeHref = redactQueryTokens(href).slice(0, 200);
      const dedupKey = `${title.toLowerCase()}|${safeHref.toLowerCase()}`;
      if (seenSubTabs.has(dedupKey)) return;
      seenSubTabs.add(dedupKey);
      subTabs.push({ title: title.slice(0, 100), href: safeHref });
    });

  const tablesCount = $contentRoot.find('table').length;
  const formsCount = $contentRoot.find('form').length;

  // Берём HTML основной области (или всего body), чистим PII и лишние пустые строки
  const targetHtml =
    $('.span9').length > 0
      ? `<!-- title: ${pageTitle ?? ''} -->\n${$.html($('.span9').first())}`
      : $.html($contentRoot);

  const piiCleaned = redactPiiText(targetHtml, nameTokens)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const htmlSize = piiCleaned.length;
  const truncated = htmlSize > MAX_STORED_HTML_CHARS;
  const html = truncated
    ? `${piiCleaned.slice(0, MAX_STORED_HTML_CHARS)}\n<!-- [truncated: ${htmlSize} chars total] -->`
    : piiCleaned;

  return {
    html,
    htmlSize,
    truncated,
    pageTitle,
    headings,
    subTabs: subTabs.slice(0, 20),
    tablesCount,
    formsCount,
  };
}
