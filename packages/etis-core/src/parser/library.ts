import * as cheerio from 'cheerio';
import type {
  ILibraryBookItem,
  ILibraryCategoryTable,
  ILibraryPage,
  ILibrarySubjectBlock,
} from '../models/index.ts';

function clean(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function splitPagesNote(fullText: string): { text: string; pagesNote?: string } {
  const m = fullText.match(/^(.*?)(Страницы\s+[\d\s\-–—]+)$/i);
  if (m) {
    return { text: clean(m[1]), pagesNote: clean(m[2]) };
  }
  return { text: fullText };
}

/**
 * Парсер библиотеки (/pls/stu_cus_et/stu.library и lib_search.get_books) с правильной обработкой rowspan
 * и разделением на «Обязательная литература» / «Дополнительная литература» (1-в-1 как в Reborn library.js).
 */
export function parseLibraryPage(
  html: string,
  requestedMode: 'recommend' | 'catalog' | 'history' = 'recommend',
): ILibraryPage {
  const $ = cheerio.load(html);
  const root = $('.span9').last().length ? $('.span9').last() : $('body');

  // Извлекаем информационный абзац про электронные издания (переносим вниз как в Reborn)
  let introText: string | undefined;
  const introLinks: { text: string; href: string }[] = [];
  root.find('p').each((_, pEl) => {
    const p = $(pEl);
    const txt = clean(p.text());
    if (txt.includes('Для чтения полных текстов')) {
      introText = txt;
      p.find('a').each((__, aEl) => {
        const a = $(aEl);
        const href = a.attr('href')?.trim();
        const text = clean(a.text());
        if (href && text) introLinks.push({ text, href });
      });
    }
  });

  if (requestedMode === 'recommend') {
    const subjects: ILibrarySubjectBlock[] = [];

    root.find('h3').each((_, h3El) => {
      const h3 = $(h3El);
      const subject = clean(h3.text());
      const table = h3.next('table');
      if (!subject || !table.length) return;

      const categories: ILibraryCategoryTable[] = [];
      let currentCat: ILibraryCategoryTable | null = null;
      let lastBook: ILibraryBookItem | null = null;
      let remainingRowspan = 0;

      const ensureCategory = (title: string) => {
        const existing = categories.find((c) => c.categoryTitle === title);
        if (existing) {
          currentCat = existing;
          return;
        }
        currentCat = { categoryTitle: title, books: [] };
        categories.push(currentCat);
      };

      table.find('tr').each((__, trEl) => {
        const tr = $(trEl);
        const subheader = tr.find('.subheader').first();
        if (subheader.length) {
          const catRaw = clean(subheader.text());
          const catTitle = /литератур/i.test(catRaw) ? catRaw : `${catRaw} литература`;
          ensureCategory(catTitle);
          lastBook = null;
          remainingRowspan = 0;
          return;
        }

        // Пропускаем главную шапку th
        if (tr.find('th').length > 0) return;

        const tds = tr.children('td');
        if (tds.length === 0) return;

        if (!currentCat) {
          ensureCategory('Рекомендуемая литература');
        }

        // Если предыдущая книга имела rowspan > 1, эта строка содержит только (Доступно, Место хранения)!
        if (remainingRowspan > 0 && lastBook && tds.length <= 2) {
          const available = clean(tds.eq(0).text());
          const location = clean(tds.eq(1).text());
          if (available || location) {
            lastBook.copies.push({ available, location });
          }
          remainingRowspan -= 1;
          return;
        }

        const firstTd = tds.eq(0);
        const rowspanAttr = Number.parseInt(firstTd.attr('rowspan') ?? '1', 10);
        const rowspan = Number.isFinite(rowspanAttr) && rowspanAttr > 1 ? rowspanAttr : 1;

        const link = firstTd.find('a').first();
        const href = link.attr('href')?.trim() || undefined;
        const fullText = clean(firstTd.text());
        if (!fullText) return;

        const { text, pagesNote } = splitPagesNote(fullText);
        const available = tds.length >= 2 ? clean(tds.eq(1).text()) : '';
        const location = tds.length >= 3 ? clean(tds.eq(2).text()) : '';

        const book: ILibraryBookItem = {
          text,
          pagesNote,
          href,
          copies: available || location ? [{ available, location }] : [],
        };

        currentCat!.books.push(book);
        lastBook = book;
        remainingRowspan = rowspan - 1;
      });

      if (categories.some((c) => c.books.length > 0)) {
        subjects.push({
          subject,
          categories: categories.filter((c) => c.books.length > 0),
        });
      }
    });

    return {
      mode: 'recommend',
      subjects,
      tableHeaders: [],
      tableRows: [],
      introText,
      introLinks,
    };
  }

  // catalog / history: парсим таблицу
  const tableHeaders: string[] = [];
  const tableRows: { text: string; href?: string }[][] = [];
  const table = root.find('table').first();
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
      const row: { text: string; href?: string }[] = [];
      tds.each((__, td) => {
        const tdEl = $(td);
        const href = tdEl.find('a').first().attr('href')?.trim() || undefined;
        row.push({ text: clean(tdEl.text()), href });
      });
      if (row.some((c) => c.text)) tableRows.push(row);
    });
  }

  return {
    mode: requestedMode,
    subjects: [],
    tableHeaders,
    tableRows,
    introText,
    introLinks,
  };
}
