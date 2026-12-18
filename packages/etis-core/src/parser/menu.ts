import * as cheerio from 'cheerio';
import type { ExtraNavLink, StudentInfo } from '../models/index.ts';

const nameWithBirthDateRegex = /([а-яА-ЯёЁ\s-]+)\s*\(\d{2}\.\d{2}\.\d{4}\s*г\.р\.\)/i;

const KNOWN_ETIS_MENU_MAP: Record<string, string> = {
  'stu.timetable': 'timetable',
  'stu.signs': 'marks',
  'stu.teach_plan': 'teach-plan',
  'stu.fcl_choice': 'teach-plan',
  'ebl_stu.ebl_choice': 'teach-plan',
  'stu_ann.announces': 'announces',
  'stu.announce': 'announces',
  'stu.teacher_notes': 'messages',
  'stu.teachers': 'teachers',
  'est_pkg.show_list': 'feedback',
  'stu.absence': 'attendance',
  'stu_jour.group_tt': 'visits-journal',
  'stu_phs.show_slots': 'pe-slots',
  'stu.library': 'library',
  'stu.electr': 'resources',
  'stu_plus.advice': 'advice',
  'stu.ses': 'edu-standard',
  'stu.about': 'about',
  'stu.orders': 'orders',
  'cert_pkg.stu_certif': 'certificates',
  'stu_pay.contract_list': 'contracts',
  'stu_plus.blank_forms': 'blank-forms',
  'stu.sc_portfolio': 'portfolio',
  'stu.term_test': 'term-test',
  'stu.special_est_list': 'surveys',
  'stu.change_pass_form': 'change-password',
  'stu.change_pass': 'change-password',
  'stu_email_pkg.change_email': 'change-email',
  'stu_email_pkg.send_r_email': 'change-email',
  'stu_email_pkg.send_v_email': 'change-email',
  'stu.change_pr_page': 'personal-records',
  'stu.change_pr': 'personal-records',
  'stu.schedule_detail': 'schedule-detail',
};

const IGNORED_MENU_PATHS = new Set([
  'stu.logout',
  'stu.exit',
  'logout',
  'stu.help',
  'stu.index',
  'stu.main',
  'stu.login',
]);

function normalizeMenuHref(rawHref: string): string {
  return rawHref
    .split('?')[0]
    .split('#')[0]
    .replace(/^https?:\/\/student\.psu\.ru\/pls\/stu_cus_et\//i, '')
    .replace(/^\/pls\/stu_cus_et\//i, '')
    .replace(/^\/+/, '')
    .trim();
}

function cleanText(el: cheerio.Cheerio<any>): string {
  return el.text().replace(/\u00A0/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

/**
 * Парсер шапки и бокового меню student.psu.ru (из Damego/ETIS-mobile/src/parser/menu.ts).
 */
export function parseMenu(html: string): StudentInfo {
  const $ = cheerio.load(html);

  const rawData = $('.span12').first().text().replace(/\u00A0/g, ' ');
  const lines = rawData
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const [nameLine = '', speciality = '', educationForm = 'очная', year = ''] = lines;
  const nameMatch = nameWithBirthDateRegex.exec(nameLine);
  const name = (nameMatch ? nameMatch[1] : nameLine).trim() || 'Студент ПГНИУ';

  const yearNum = Number.parseInt(year.match(/\d{4}/)?.[0] ?? '', 10);
  const currentYear = new Date().getFullYear();
  const inferredCourse =
    Number.isFinite(yearNum) && yearNum > 2015
      ? Math.max(1, Math.min(6, currentYear - yearNum + 1))
      : 1;

  let announceCount = 0;
  let messageCount = 0;

  $('a').each((_, el) => {
    const href = $(el).attr('href') ?? '';
    const text = cleanText($(el));
    const badge = text.match(/\((\d+)\)\s*$/);
    const num = badge ? Number.parseInt(badge[1], 10) : 0;
    if (href.includes('stu_ann.announces') && num > 0) announceCount = num;
    if (href.includes('stu.teacher_notes') && num > 0) messageCount = num;
  });

  // Собираем список доступных и незнакомых вкладок из бокового меню ЕТИС (.span3)
  const availableSet = new Set<string>();
  const extraNavLinks: ExtraNavLink[] = [];
  const seenExtra = new Set<string>();
  const sidebarLinks = $('.span3 a').length > 0 ? $('.span3 a') : $('.nav a, .menu a');

  sidebarLinks.each((_, el) => {
    const rawHref = ($(el).attr('href') ?? '').trim();
    if (
      !rawHref ||
      rawHref.startsWith('#') ||
      /^javascript:/i.test(rawHref) ||
      /^mailto:/i.test(rawHref) ||
      /^tel:/i.test(rawHref)
    ) {
      return;
    }

    const cleanTitle = cleanText($(el))
      .replace(/\s*\(\d+\)\s*$/, '')
      .trim();
    if (!cleanTitle) return;

    const norm = normalizeMenuHref(rawHref);
    const normLower = norm.toLowerCase();
    if (!normLower || IGNORED_MENU_PATHS.has(normLower)) return;

    const knownPageId = KNOWN_ETIS_MENU_MAP[normLower];
    if (knownPageId) {
      availableSet.add(knownPageId);
      return;
    }

    // Игнорируем внешние ссылки не на student.psu.ru (напр., vk.com, psu.ru/about и т.п.)
    if (/^https?:\/\//i.test(norm) && !/student\.psu\.ru/i.test(norm)) return;

    if (!seenExtra.has(normLower)) {
      seenExtra.add(normLower);
      extraNavLinks.push({
        title: cleanTitle,
        href: norm,
        rawHref,
      });
    }
  });

  return {
    name,
    group: year ? `${year}` : 'ПГНИУ',
    faculty: speciality || 'ПГНИУ',
    educationForm: educationForm || 'очная',
    year: year || String(currentYear),
    course: inferredCourse,
    recordBook: '—',
    email: '',
    announceCount,
    messageCount,
    ...(availableSet.size > 0 ? { availablePages: Array.from(availableSet) } : {}),
    ...(extraNavLinks.length > 0 ? { extraNavLinks } : {}),
  };
}
