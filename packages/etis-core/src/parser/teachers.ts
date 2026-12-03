import * as cheerio from 'cheerio';
import type { ITeacherItem, ITeachersPage } from '../models/index.ts';

function clean(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

const ORDERED_TYPES = ['экзамен', 'зачет', 'зачёт', 'лек', 'практ', 'лаб'];

/**
 * Парсер страницы преподавателей (/pls/stu_cus_et/stu.teachers), портировано из ETIS Reborn teachers.js.
 */
export function parseTeachersPage(html: string): ITeachersPage {
  const $ = cheerio.load(html);
  const root = $('.span9').last().length ? $('.span9').last() : $('body');

  const statsEl = root.find('a[href*="stu.dis_stat"]').first();
  const statsHref = statsEl.attr('href')?.trim() || undefined;

  let pTyId = String(new Date().getFullYear());
  let pTerm = '1';
  const scriptMatch = html.match(/P_TY_ID=(\d+)&P_TERM=(\d+)/i);
  if (scriptMatch) {
    pTyId = scriptMatch[1];
    pTerm = scriptMatch[2];
  }

  const teachers: ITeacherItem[] = [];

  root.find('table.teacher_info').each((idx, tblEl) => {
    const tbl = $(tblEl);
    const imgSrc = tbl.find('.teacher_photo img').first().attr('src')?.trim() || undefined;
    const nameDiv = tbl.find('.teacher_name').first();
    const chairDiv = tbl.find('.chair').first();
    const disDiv = tbl.find('.dis').first();

    const rawName = clean(nameDiv.text()).replace(/Расписание преподавателя/gi, '').trim();
    const rawChair = clean(chairDiv.text()).replace(/Расписание кафедры/gi, '').trim();
    if (!rawName) return;

    let scheduleHref: string | undefined;
    let deptScheduleHref: string | undefined;

    const nameHtml = nameDiv.html() ?? '';
    const nameMatch = nameHtml.match(/get_tt\(\s*'?(\d+)'?\s*,/i);
    if (nameMatch) {
      scheduleHref = `tt_pkg.show_prep?P_TY_ID=${pTyId}&P_TERM=${pTerm}&P_PEO_ID=${nameMatch[1]}&P_SDIV_ID=&p_print=y`;
    }

    const chairHtml = chairDiv.html() ?? '';
    const chairMatch = chairHtml.match(/get_tt\(\s*'?\d*'?\s*,\s*'?(\d+)'?\s*\)/i);
    if (chairMatch) {
      deptScheduleHref = `tt_pkg.show_prep?P_TY_ID=${pTyId}&P_TERM=${pTerm}&P_PEO_ID=&P_SDIV_ID=${chairMatch[1]}&p_print=y`;
    }

    const subjects: string[] = [];
    const typesSet = new Set<string>();

    if (disDiv.length) {
      const disHtml = disDiv.html() ?? '';
      const lines = disHtml
        .split(/<br\s*\/?>/i)
        .map((chunk) => clean(cheerio.load(`<div>${chunk}</div>`)('div').text()))
        .filter(Boolean);

      for (const line of lines) {
        const match = line.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
        if (match) {
          const subj = clean(match[1]);
          if (subj) subjects.push(subj);
          match[2]
            .split(',')
            .map((t) => clean(t).toLowerCase())
            .filter(Boolean)
            .forEach((t) => typesSet.add(t));
        } else {
          subjects.push(line);
        }
      }
    }

    const types = Array.from(typesSet).sort((a, b) => {
      const ia = ORDERED_TYPES.indexOf(a);
      const ib = ORDERED_TYPES.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    teachers.push({
      id: `teacher-${idx}`,
      name: rawName,
      department: rawChair,
      photoUrl: imgSrc,
      subjects,
      types,
      scheduleHref,
      deptScheduleHref,
    });
  });

  return { teachers, statsHref };
}
