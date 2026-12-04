export type AppRouteKind = 'page' | 'modal' | 'auth';

export interface AppRouteMeta {
  id: string;
  slug: string;
  title: string;
  kind: AppRouteKind;
  aliases?: string[];
}

export const APP_BRAND_TITLE = 'ЕТИС EVOLVED';

export const APP_ROUTES: AppRouteMeta[] = [
  // Основные разделы
  { id: 'timetable', slug: 'schedule', title: 'Расписание', kind: 'page', aliases: ['timetable'] },
  { id: 'marks', slug: 'marks', title: 'Мои оценки', kind: 'page', aliases: ['grades', 'signs'] },
  { id: 'teach-plan', slug: 'teach-plan', title: 'Учебный план', kind: 'page', aliases: ['plan'] },

  // Информация
  { id: 'announces', slug: 'announces', title: 'Объявления', kind: 'page' },
  { id: 'messages', slug: 'messages', title: 'Сообщения', kind: 'page' },
  { id: 'teachers', slug: 'teachers', title: 'Преподаватели', kind: 'page' },
  { id: 'feedback', slug: 'feedback', title: 'Обратная связь', kind: 'page' },

  // Учебный процесс
  { id: 'attendance', slug: 'attendance', title: 'Пропущенные занятия', kind: 'page', aliases: ['absence'] },
  { id: 'visits-journal', slug: 'visits', title: 'Журнал посещений', kind: 'page', aliases: ['visits-journal'] },
  { id: 'pe-slots', slug: 'pe', title: 'Запись на физкультуру', kind: 'page', aliases: ['pe-slots'] },

  // Ресурсы
  { id: 'library', slug: 'library', title: 'Библиотека', kind: 'page' },
  { id: 'resources', slug: 'resources', title: 'Электронные ресурсы', kind: 'page', aliases: ['electronic-resources'] },
  { id: 'advice', slug: 'advice', title: 'Рекомендации и советы', kind: 'page' },
  { id: 'edu-standard', slug: 'edu-standard', title: 'Образовательный стандарт', kind: 'page' },
  { id: 'about', slug: 'about', title: 'О ресурсе', kind: 'page' },

  // Документы
  { id: 'orders', slug: 'orders', title: 'Приказы', kind: 'page' },
  { id: 'certificates', slug: 'certificates', title: 'Заказ справок', kind: 'page' },
  { id: 'contracts', slug: 'contracts', title: 'Договоры', kind: 'page' },
  { id: 'blank-forms', slug: 'forms', title: 'Бланки документов', kind: 'page', aliases: ['blank-forms'] },
  { id: 'portfolio', slug: 'portfolio', title: 'Портфолио', kind: 'page' },

  // Опросы
  { id: 'term-test', slug: 'term-test', title: 'Анкетирование', kind: 'page' },
  { id: 'surveys', slug: 'surveys', title: 'Опросы', kind: 'page' },

  // Аккаунт
  { id: 'change-password', slug: 'password', title: 'Смена пароля', kind: 'page', aliases: ['change-password'] },
  { id: 'change-email', slug: 'email', title: 'Указать email', kind: 'page', aliases: ['change-email'] },
  { id: 'personal-records', slug: 'records', title: 'Личная запись', kind: 'page', aliases: ['personal-records'] },

  // Модальные окна
  { id: 'diary', slug: 'diary', title: 'Дневник', kind: 'modal' },
  { id: 'profile', slug: 'profile', title: 'Профиль', kind: 'modal' },
  { id: 'settings', slug: 'settings', title: 'Настройки', kind: 'modal' },
  { id: 'notifications', slug: 'notifications', title: 'Уведомления', kind: 'modal' },
  { id: 'search', slug: 'search', title: 'Поиск', kind: 'modal' },

  // Авторизация / гостевой доступ
  { id: 'login', slug: 'login', title: 'Вход', kind: 'auth' },
  { id: 'guest-search', slug: 'guest', title: 'Поиск расписания', kind: 'auth' },
];

const ROUTE_BY_ID = new Map<string, AppRouteMeta>();
const ROUTE_BY_SLUG = new Map<string, AppRouteMeta>();

for (const meta of APP_ROUTES) {
  ROUTE_BY_ID.set(meta.id, meta);
  ROUTE_BY_SLUG.set(meta.slug, meta);
  for (const alias of meta.aliases ?? []) {
    ROUTE_BY_SLUG.set(alias, meta);
  }
}

export function extractAppSlug(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '');
  if (!clean || clean === '/app') return '';
  if (clean.startsWith('/app/')) {
    return clean.slice('/app/'.length).split('/')[0].toLowerCase();
  }
  return '';
}

export function resolveAppRouteFromPath(pathname: string): AppRouteMeta | null {
  const slug = extractAppSlug(pathname);
  if (!slug) return null;
  return ROUTE_BY_SLUG.get(slug) ?? null;
}

export function getAppRouteMeta(id: string): AppRouteMeta | undefined {
  return ROUTE_BY_ID.get(id);
}

export function getAppRoutePath(id: string): string {
  const meta = ROUTE_BY_ID.get(id);
  return meta ? `/app/${meta.slug}` : '/app/schedule';
}

export function formatAppDocumentTitle(sectionTitle?: string | null): string {
  const clean = sectionTitle?.trim();
  return clean ? `${clean} — ${APP_BRAND_TITLE}` : APP_BRAND_TITLE;
}
