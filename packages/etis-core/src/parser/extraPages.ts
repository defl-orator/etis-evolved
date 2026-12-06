import * as cheerio from 'cheerio';
import type {
  IAboutBlock,
  IAboutPage,
  IAbsenceDatePill,
  IAbsenceRow,
  IAbsencesPage,
  IAbsenceTermTab,
  IAdviceItem,
  IContractDetailPage,
  IContractDetailTable,
  IContractItem,
  IContractsPage,
  IElectronicResourceGroup,
  IElectronicResourceRow,
  IElectronicResourcesPage,
  IOrderItem,
  IVisitsJournalItem,
  IVisitsJournalPage,
  IVisitsPairPage,
} from '../models/index.ts';

function clean(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function getRoot($: cheerio.CheerioAPI) {
  return $('.span9').last().length ? $('.span9').last() : $('body');
}

function isCopyableCredential(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  const lower = t.toLowerCase();
  if (
    lower.includes('от личного кабинета') ||
    lower.includes('код доступа') ||
    lower === 'логин' ||
    lower === 'пароль' ||
    t === '—' ||
    t === '-'
  ) {
    return false;
  }
  return true;
}

/* ==================== 1. ПРОПУЩЕННЫЕ ЗАНЯТИЯ (stu.absence) ==================== */
export function parseAbsencesPage(html: string): IAbsencesPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  const terms: IAbsenceTermTab[] = [];
  const submenu = root.find('.submenu').first();
  if (submenu.length) {
    const items = submenu.find('.submenu-item');
    if (items.length > 0) {
      items.each((_, el) => {
        const item = $(el);
        const a = item.find('a').first();
        const label = clean(a.length ? a.text() : item.text());
        if (!label) return;
        if (a.length) {
          const href = a.attr('href') ?? '';
          const termMatch = href.match(/p_term=([^&]+)/i);
          terms.push({
            label,
            term: termMatch ? decodeURIComponent(termMatch[1]) : undefined,
            active: false,
          });
        } else {
          terms.push({ label, active: true });
        }
      });
    } else {
      submenu.find('a, b, strong').each((_, el) => {
        const node = $(el);
        if (node.is('b, strong') && node.closest('a').length) return;
        const label = clean(node.text());
        if (!label) return;
        if (node.is('a')) {
          const href = node.attr('href') ?? '';
          const termMatch = href.match(/p_term=([^&]+)/i);
          terms.push({
            label,
            term: termMatch ? decodeURIComponent(termMatch[1]) : undefined,
            active: false,
          });
        } else {
          terms.push({ label, active: true });
        }
      });
    }
  }

  const table = root.find('table.slimtab_nice').first().length
    ? root.find('table.slimtab_nice').first()
    : root.find('table.common').first();

  const rows: IAbsenceRow[] = [];
  if (table.length) {
    table.find('tr').each((idx, trEl) => {
      const tr = $(trEl);
      if (tr.find('th').length > 0 && tr.find('td').length === 0) return;
      const tds = tr.find('td');
      if (tds.length < 3) return;

      // Формат ЕТИС: № | Дата занятия (<font color="green|red">) | Дисциплина | Вид работы | Преподаватель
      let colOffset = 0;
      const firstText = clean(tds.eq(0).text());
      let indexStr = String(rows.length + 1);
      if (/^\d+\.?$/.test(firstText) && tds.length >= 4) {
        indexStr = firstText.replace(/\.$/, '');
        colOffset = 1;
      }

      const dateCell = tds.eq(colOffset);
      const dates: IAbsenceDatePill[] = [];
      const fonts = dateCell.find('font');
      if (fonts.length > 0) {
        fonts.each((_, fEl) => {
          const f = $(fEl);
          const text = clean(f.text());
          if (!text) return;
          const color = (f.attr('color') ?? '').toLowerCase();
          const title = f.attr('title')?.trim();
          dates.push({
            date: text,
            valid: color === 'green',
            title: title || undefined,
          });
        });
      } else {
        const rawDates = clean(dateCell.text());
        const matches = rawDates.match(/\d{2}\.\d{2}\.\d{4}/g);
        if (matches && matches.length > 0) {
          matches.forEach((d) => dates.push({ date: d, valid: false }));
        } else if (rawDates) {
          dates.push({ date: rawDates, valid: false });
        }
      }

      const subject = clean(tds.eq(colOffset + 1).text());
      const workType = clean(tds.eq(colOffset + 2).text());
      const teacher = clean(tds.eq(colOffset + 3).text());

      if (!subject && dates.length === 0) return;

      rows.push({
        id: `abs-row-${idx}`,
        index: indexStr,
        dates,
        subject: subject || 'Дисциплина',
        workType: workType || '—',
        teacher: teacher || '—',
      });
    });
  }

  const fullText = root.text();
  const totalMatch = fullText.match(/Всего пропущено занятий:\s*(\d+)/i);
  const validMatch = fullText.match(/Из них по уважительной причине:\s*(\d+)/i);
  const invalidMatch = fullText.match(/По неуважительной причине:\s*(\d+)/i);

  const fallbackTotal = rows.reduce((sum, r) => sum + Math.max(1, r.dates.length), 0);
  const fallbackValid = rows.reduce(
    (sum, r) => sum + r.dates.filter((d) => d.valid).length,
    0,
  );
  const total = totalMatch ? Number.parseInt(totalMatch[1], 10) : fallbackTotal;
  const valid = validMatch ? Number.parseInt(validMatch[1], 10) : fallbackValid;
  const invalid = invalidMatch ? Number.parseInt(invalidMatch[1], 10) : 0;

  return {
    terms,
    rows,
    total: Number.isFinite(total) ? total : 0,
    valid: Number.isFinite(valid) ? valid : 0,
    invalid: Number.isFinite(invalid) ? invalid : 0,
  };
}

/* ==================== 2. ЖУРНАЛ ПОСЕЩЕНИЙ (stu_jour.group_tt / tt_pair) ==================== */
export function parseVisitsJournalPage(html: string): IVisitsJournalPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  const groupTitle = clean(root.find('h3').first().text()) || 'Журнал посещений';
  const items: IVisitsJournalItem[] = [];

  const links = root.find('li > a[href*="stu_jour.tt_pair"]').length
    ? root.find('li > a[href*="stu_jour.tt_pair"]')
    : root.find('a[href*="stu_jour.tt_pair"]');

  links.each((idx, el) => {
    const a = $(el);
    const rawText = clean(a.text());
    const href = a.attr('href')?.trim();
    if (!rawText || !href) return;

    let title = rawText;
    let badge = '';
    let type: IVisitsJournalItem['type'] = 'other';

    const m = rawText.match(/^(.*?)\s*\((лек|практ|лаб)\)$/i);
    if (m) {
      title = clean(m[1]);
      const rawBadge = m[2].toLowerCase();
      if (rawBadge === 'лек') {
        type = 'lek';
        badge = 'ЛЕК';
      } else if (rawBadge === 'практ') {
        type = 'pract';
        badge = 'ПРАКТ';
      } else if (rawBadge === 'лаб') {
        type = 'lab';
        badge = 'ЛАБ';
      }
    }

    items.push({
      id: `jour-${idx}`,
      title,
      type,
      badge,
      href,
    });
  });

  return { groupTitle, items };
}

export function parseVisitsPairPage(html: string): IVisitsPairPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  let group = '';
  let subject = 'Журнал посещений';
  let teacher: string | undefined;
  let department: string | undefined;

  const h4 = root.find('h4').first();
  if (h4.length) {
    const rawHtml = h4.html() ?? '';
    const lines = rawHtml
      .split(/<br\s*\/?>/i)
      .map((part) => clean(cheerio.load(`<div>${part}</div>`).text()))
      .filter(Boolean);

    if (lines.length >= 2) {
      group = lines[0];
      subject = lines[1];
      teacher = lines[2];
      department = lines[3];
    } else if (lines.length === 1) {
      subject = lines[0];
    }
  }

  const headers: string[] = [];
  const rows: string[][] = [];
  const table = root.find('table.common').first().length
    ? root.find('table.common').first()
    : root.find('table').first();

  if (table.length) {
    table.find('tr').each((_, trEl) => {
      const tr = $(trEl);
      const ths = tr.find('th');
      if (ths.length > 0 && headers.length === 0) {
        ths.each((__, th) => {
          headers.push(clean($(th).text()));
        });
        return;
      }
      const tds = tr.find('td');
      if (tds.length === 0) return;
      const row: string[] = [];
      tds.each((__, tdEl) => {
        const td = $(tdEl);
        const checkbox = td.find('input[type="checkbox"]').first();
        if (checkbox.length) {
          const checked = checkbox.is('[checked]');
          row.push(checked ? '✓' : '—');
          return;
        }
        row.push(clean(td.text()));
      });
      if (row.some(Boolean)) rows.push(row);
    });
  }

  return { group, subject, teacher, department, headers, rows };
}

/* ==================== 3. ЭЛЕКТРОННЫЕ РЕСУРСЫ (stu.electr) ==================== */
export function parseElectronicResourcesPage(html: string): IElectronicResourcesPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  const groups: IElectronicResourceGroup[] = [];
  const resTable = root.find('#resources').first().length
    ? root.find('#resources').first()
    : root.find('table.common, table').first();

  if (resTable.length) {
    let currentGroup: IElectronicResourceGroup | null = null;
    let skipUntilNextCategory = false;

    resTable.find('tr').each((idx, trEl) => {
      const tr = $(trEl);
      const rowTextLower = clean(tr.text()).toLowerCase();
      const catHeader = tr.find('th[colspan="3"]').first().length
        ? tr.find('th[colspan="3"]').first()
        : tr.find('th').length === 1 && Number.parseInt(tr.find('th').first().attr('colspan') ?? '0', 10) >= 2
          ? tr.find('th').first()
          : null;

      if (catHeader && rowTextLower.includes('ldap/campus')) {
        skipUntilNextCategory = true;
        return;
      }
      if (
        rowTextLower.includes('логин / пароль') &&
        rowTextLower.includes('личного кабинета') &&
        !rowTextLower.includes('bbb')
      ) {
        return;
      }

      if (catHeader) {
        skipUntilNextCategory = false;
        let titleText = clean(catHeader.text());
        if (titleText.toLowerCase() === 'видеоресурс') {
          titleText = 'ВИДЕОРЕСУРС И LDAP/CAMPUS';
        }
        currentGroup = {
          id: `eres-grp-${idx}`,
          title: titleText.toUpperCase(),
          items: [],
        };
        groups.push(currentGroup);
        return;
      }

      if (skipUntilNextCategory) return;
      if (tr.find('th').length > 0) return;
      if (rowTextLower.includes('логин') && rowTextLower.includes('пароль') && tr.find('a').length === 0) {
        return;
      }

      const tds = tr.find('td');
      if (tds.length < 2) return;

      const nameCell = tds.eq(0);
      const name = clean(nameCell.text());
      if (!name) return;
      const href = nameCell.find('a').first().attr('href')?.trim();

      if (!currentGroup) {
        currentGroup = {
          id: `eres-grp-default`,
          title: 'ЭЛЕКТРОННЫЕ РЕСУРСЫ',
          items: [],
        };
        groups.push(currentGroup);
      }

      const item: IElectronicResourceRow = {
        id: `eres-row-${idx}`,
        name,
        href,
      };

      if (tds.length >= 3) {
        const login = clean(tds.eq(1).text());
        const password = clean(tds.eq(2).text());
        item.login = login || undefined;
        item.password = password || undefined;
        item.copyableLogin = isCopyableCredential(login);
        item.copyablePassword = isCopyableCredential(password);
      } else {
        const note = clean(tds.eq(1).text());
        item.mergedNote = note || undefined;
        item.copyableLogin = isCopyableCredential(note);
      }

      currentGroup.items.push(item);
    });
  }

  // Информационный блок «Научная библиотека» (как в Reborn)
  let libraryInfo: IElectronicResourcesPage['libraryInfo'];
  const introP = root
    .find('p')
    .filter((_, el) => {
      const style = ($(el).attr('style') ?? '').toLowerCase();
      const t = clean($(el).text()).toLowerCase();
      return style.includes('font-size:11pt') || t.includes('полный перечень доступных пгниу');
    })
    .first();

  if (introP.length) {
    const link = introP.find('a').first();
    const linkText = clean(link.text());
    const linkHref = link.attr('href')?.trim();
    const fullText = clean(introP.text());
    if (fullText) {
      libraryInfo = {
        text: fullText,
        linkText: linkText || undefined,
        linkHref: linkHref || undefined,
      };
    }
  }

  return {
    groups: groups.filter((g) => g.items.length > 0),
    libraryInfo,
  };
}

/* ==================== 4. ПРИКАЗЫ (stu.orders) ==================== */
export function parseOrdersPage(html: string): IOrderItem[] {
  const $ = cheerio.load(html);
  const root = getRoot($);
  const items: IOrderItem[] = [];

  const links = root.find('ul.orders li.ord a').length
    ? root.find('ul.orders li.ord a')
    : root.find('ul li a');

  links.each((idx, el) => {
    const a = $(el);
    const fullText = clean(a.text());
    const href = a.attr('href')?.trim();
    if (!fullText || !href) return;

    const match = fullText.match(/(№.*?от\s+\d{2}\.\d{2}\.\d{4})(?:[.\s]*)(.*)/i);
    const meta = match ? clean(match[1]) : '';
    const title = match && clean(match[2]) ? clean(match[2]) : fullText;

    const lower = fullText.toLowerCase();
    let kind: IOrderItem['kind'] = 'default';
    if (lower.includes('благодарность')) kind = 'gratitude';
    else if (lower.includes('зачислить')) kind = 'enroll';
    else if (lower.includes('перевести')) kind = 'transfer';
    else if (lower.includes('академический отпуск')) kind = 'academic_leave';
    else if (lower.includes('вышедшим из')) kind = 'return';
    else if (lower.includes('командиров')) kind = 'trip';
    else if (lower.includes('руководителя')) kind = 'advisor';
    else if (lower.includes('дубликат')) kind = 'duplicate';

    items.push({
      id: `order-${idx}`,
      meta,
      title,
      href,
      kind,
    });
  });

  return items;
}

/* ==================== 5. ДОГОВОРЫ (stu_pay.contract_list и детализация) ==================== */
export function parseContractsPage(html: string): IContractsPage {
  const $ = cheerio.load(html);
  const root = getRoot($);
  const items: IContractItem[] = [];
  let instruction: IContractsPage['instruction'];

  root.find('a').each((idx, el) => {
    const a = $(el);
    if (a.closest('.submenu').length) return;
    const text = clean(a.text());
    const href = a.attr('href')?.trim();
    if (!text || !href || href === '#' || href.startsWith('javascript:')) return;

    if (text.toLowerCase().includes('инструкция')) {
      instruction = { title: text, href };
      return;
    }

    const statusMatch = text.match(/\[(.*?)\]/);
    const status = statusMatch ? clean(statusMatch[1]) : undefined;
    const cleanText = clean(text.replace(/\[.*?\]/, ''));

    const splitIdx = cleanText.indexOf('№');
    let title = cleanText;
    let meta = '';
    if (splitIdx !== -1) {
      title = clean(cleanText.substring(0, splitIdx));
      meta = clean(cleanText.substring(splitIdx));
    }

    const stLower = (status ?? '').toLowerCase();
    let statusKind: IContractItem['statusKind'] = 'other';
    if (stLower.includes('действует')) statusKind = 'active';
    else if (stLower.includes('расторгнут')) statusKind = 'terminated';
    else if (stLower.includes('завершен')) statusKind = 'completed';

    items.push({
      id: `contract-${idx}`,
      title: title || text,
      meta,
      status,
      statusKind,
      href,
    });
  });

  return { items, instruction };
}

export function parseContractDetailPage(html: string, etisHref: string): IContractDetailPage {
  const $ = cheerio.load(html);
  const root = getRoot($);

  const h3s = root.find('h3');
  const title = clean(h3s.eq(0).text()) || clean(root.find('h2').first().text()) || 'Договор с ПГНИУ';
  const balance = clean(h3s.eq(1).text()) || undefined;
  const notice = clean(root.find('font[color="green"]').first().text()) || undefined;

  const tables: IContractDetailTable[] = [];
  root.find('table.slimtab_nice, table.common').each((_, tblEl) => {
    const tbl = $(tblEl);
    const headers: string[] = [];
    const rows: { text: string; href?: string; isReceipt?: boolean }[][] = [];

    tbl.find('tr').each((__, trEl) => {
      const tr = $(trEl);
      const ths = tr.find('th');
      if (ths.length > 0 && headers.length === 0) {
        ths.each((___, th) => {
          headers.push(clean($(th).text()));
        });
        return;
      }
      const tds = tr.find('td');
      if (tds.length === 0) return;
      const row: { text: string; href?: string; isReceipt?: boolean }[] = [];
      tds.each((___, tdEl) => {
        const td = $(tdEl);
        const a = td.find('a').first();
        const text = clean(td.text());
        const href = a.attr('href')?.trim();
        const isReceipt = Boolean(href && text.toUpperCase().includes('ЧЕК'));
        row.push({ text: isReceipt ? 'Чек' : text, href, isReceipt });
      });
      if (row.some((c) => c.text)) rows.push(row);
    });

    if (rows.length > 0) {
      const prevB = tbl.prevAll('b').first();
      const tblTitle = clean(prevB.text()) || undefined;
      tables.push({ title: tblTitle, headers, rows });
    }
  });

  const pdfA = root.find('a[href*="SberPay.pdf"], a[href*=".pdf"]').first();
  const pdfInstruction = pdfA.length
    ? { title: clean(pdfA.text()) || 'Инструкция по оплате (PDF)', href: pdfA.attr('href')?.trim() ?? '' }
    : undefined;

  return {
    title,
    balance,
    notice,
    tables,
    pdfInstruction: pdfInstruction?.href ? pdfInstruction : undefined,
    etisHref,
  };
}

/* ==================== 6. РЕКОМЕНДАЦИИ И СОВЕТЫ (stu_plus.advice) ==================== */
export function parseAdvicePage(html: string): IAdviceItem[] {
  const $ = cheerio.load(html);
  const root = getRoot($);
  const items: IAdviceItem[] = [];

  const links = root.find('ul a').length ? root.find('ul a') : root.find('a');
  links.each((idx, el) => {
    const a = $(el);
    if (a.closest('.submenu').length) return;
    const title = clean(a.text());
    const href = a.attr('href')?.trim();
    if (!title || !href || href === '#' || href.startsWith('javascript:')) return;

    const lower = href.toLowerCase();
    let fileKind: IAdviceItem['fileKind'] = 'article';
    if (lower.includes('.pdf') || lower.includes('download') || lower.includes('get_file')) {
      fileKind = 'pdf';
    } else if (lower.includes('.mp4') || lower.includes('.avi') || lower.includes('.mov')) {
      fileKind = 'video';
    }

    items.push({
      id: `advice-${idx}`,
      title,
      href,
      fileKind,
    });
  });

  return items;
}

/* ==================== 7. О РЕСУРСЕ (stu.about) ==================== */
export function parseAboutPage(html: string): IAboutPage {
  const $ = cheerio.load(html);
  const root = getRoot($);
  const container = root.find('.text').first().length ? root.find('.text').first() : root;

  const blocks: IAboutBlock[] = [];
  const elements = container.find('h2, h4, p');

  if (elements.length > 0) {
    elements.each((_, el) => {
      const node = $(el);
      const text = clean(node.text());
      if (!text) return;
      blocks.push({
        type: node.is('h2, h4') ? 'heading' : 'paragraph',
        text,
      });
    });
  } else {
    const raw = container.html() ?? '';
    raw
      .split(/<br\s*\/?>\s*<br\s*\/?>/i)
      .map((chunk) => clean(cheerio.load(`<div>${chunk}</div>`).text()))
      .filter(Boolean)
      .forEach((text) => blocks.push({ type: 'paragraph', text }));
  }

  return { blocks };
}
