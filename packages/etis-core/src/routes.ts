export type AppRouteKind = 'page' | 'modal' | 'auth';

export interface AppSubRouteMeta {
  id: string;
  slug: string;
  title: string;
  aliases?: string[];
}

export interface AppRouteMeta {
  id: string;
  slug: string;
  title: string;
  kind: AppRouteKind;
  aliases?: string[];
  subRoutes?: AppSubRouteMeta[];
}

export const APP_BRAND_TITLE = 'ЕТИС EVOLVED';

export const APP_ROUTES: AppRouteMeta[] = [
  // Основные разделы
  {
    id: 'timetable',
    slug: 'schedule',
    title: 'Расписание',
    kind: 'page',
    aliases: ['timetable'],
    subRoutes: [
      { id: 'detail', slug: 'detail', title: 'Подробное расписание' },
    ],
  },
  {
    id: 'marks',
    slug: 'marks',
    title: 'Мои оценки',
    kind: 'page',
    aliases: ['grades', 'signs'],
    subRoutes: [
      { id: 'semester', slug: 'semester', title: 'Оценки в семестре', aliases: ['current'] },
      { id: 'sessions', slug: 'sessions', title: 'Оценки за сессии', aliases: ['session'] },
      { id: 'rating', slug: 'rating', title: 'Итоговый рейтинг' },
      { id: 'diploma', slug: 'diploma', title: 'Оценки в диплом', aliases: ['diplom'] },
      { id: 'theme', slug: 'theme', title: 'Тема — Мои оценки' },
    ],
  },
  {
    id: 'teach-plan',
    slug: 'teach-plan',
    title: 'Учебный план',
    kind: 'page',
    aliases: ['plan'],
    subRoutes: [
      { id: 'short', slug: 'short', title: 'Учебный план — Кратко' },
      { id: 'advanced', slug: 'advanced', title: 'Учебный план — Подробно', aliases: ['detailed'] },
      { id: 'fcl', slug: 'fcl', title: 'Факультативы — Учебный план', aliases: ['facultatives'] },
      { id: 'ebl', slug: 'ebl', title: 'Элективы — Учебный план', aliases: ['electives'] },
      { id: 'choose_dis', slug: 'choose-dis', title: 'Дисциплины по выбору — Учебный план', aliases: ['choose_dis'] },
    ],
  },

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
  {
    id: 'library',
    slug: 'library',
    title: 'Библиотека',
    kind: 'page',
    subRoutes: [
      { id: 'recommend', slug: 'recommend', title: 'Рекомендуемая литература — Библиотека' },
      { id: 'catalog', slug: 'catalog', title: 'Поиск по каталогу — Библиотека' },
      { id: 'history', slug: 'history', title: 'История выдач — Библиотека' },
    ],
  },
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

  // Модальные окна и мобильное меню
  {
    id: 'menu',
    slug: 'menu',
    title: 'Меню',
    kind: 'modal',
    subRoutes: [
      { id: 'info', slug: 'info', title: 'Информация — Меню' },
      { id: 'study', slug: 'study', title: 'Учебный процесс — Меню' },
      { id: 'resources', slug: 'resources', title: 'Ресурсы — Меню' },
      { id: 'docs', slug: 'docs', title: 'Документы — Меню' },
      { id: 'surveys', slug: 'surveys', title: 'Опросы — Меню' },
      { id: 'account', slug: 'account', title: 'Аккаунт — Меню' },
    ],
  },
  {
    id: 'diary',
    slug: 'diary',
    title: 'Дневник',
    kind: 'modal',
    subRoutes: [
      { id: 'tasks', slug: 'tasks', title: 'Задачи — Дневник' },
      { id: 'deadlines', slug: 'deadlines', title: 'Дедлайны — Дневник' },
    ],
  },
  {
    id: 'profile',
    slug: 'profile',
    title: 'Профиль',
    kind: 'modal',
    subRoutes: [
      { id: 'profile', slug: 'me', title: 'Мой профиль — Профиль', aliases: ['profile'] },
      { id: 'data', slug: 'data', title: 'Данные — Профиль' },
      { id: 'mcp', slug: 'mcp', title: 'MCP-сервер — Профиль' },
      { id: 'admin', slug: 'admin', title: 'Админ-панель — Профиль' },
    ],
  },
  {
    id: 'settings',
    slug: 'settings',
    title: 'Настройки',
    kind: 'modal',
    subRoutes: [
      { id: 'profile', slug: 'profile', title: 'Мой профиль — Настройки', aliases: ['me'] },
      { id: 'data', slug: 'data', title: 'Мои данные — Настройки' },
      { id: 'mcp', slug: 'mcp', title: 'Внешние сервисы — Настройки' },
      { id: 'admin', slug: 'admin', title: 'Админ-панель — Настройки' },
      { id: 'general', slug: 'general', title: 'Общие — Настройки' },
      { id: 'timetable', slug: 'timetable', title: 'Расписание — Настройки', aliases: ['schedule'] },
      { id: 'marks', slug: 'marks', title: 'Оценки — Настройки' },
      { id: 'appearance', slug: 'appearance', title: 'Внешний вид — Настройки' },
      { id: 'study', slug: 'study', title: 'Обучение — Настройки' },
      { id: 'version', slug: 'version', title: 'Версия — Настройки' },
    ],
  },
  { id: 'notifications', slug: 'notifications', title: 'Уведомления', kind: 'modal' },
  { id: 'search', slug: 'search', title: 'Поиск', kind: 'modal' },
  {
    id: 'umk',
    slug: 'umk',
    title: 'Учебно-методический комплекс',
    kind: 'modal',
    aliases: ['subject'],
    subRoutes: [
      { id: 'theme', slug: 'theme', title: 'Тема — УМК' },
      { id: 'review', slug: 'review', title: 'Отзыв по УМК' },
    ],
  },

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

export function extractAppSubSlug(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '');
  if (!clean.startsWith('/app/')) return '';
  const parts = clean.slice('/app/'.length).split('/');
  return (parts[1] ?? '').toLowerCase();
}

export function resolveAppRouteFromPath(pathname: string): AppRouteMeta | null {
  const slug = extractAppSlug(pathname);
  if (!slug) return null;
  return ROUTE_BY_SLUG.get(slug) ?? null;
}

export function resolveAppSubRouteFromPath(pathname: string): AppSubRouteMeta | null {
  const route = resolveAppRouteFromPath(pathname);
  if (!route?.subRoutes?.length) return null;
  const subSlug = extractAppSubSlug(pathname);
  if (!subSlug) return null;
  return (
    route.subRoutes.find(
      (s) => s.slug === subSlug || s.id === subSlug || Boolean(s.aliases?.includes(subSlug)),
    ) ?? null
  );
}

export function getAppRouteMeta(id: string): AppRouteMeta | undefined {
  return ROUTE_BY_ID.get(id);
}

export function getAppSubRouteMeta(routeId: string, subId?: string | null): AppSubRouteMeta | undefined {
  if (!subId) return undefined;
  const route = ROUTE_BY_ID.get(routeId);
  if (!route?.subRoutes?.length) return undefined;
  return route.subRoutes.find(
    (s) => s.id === subId || s.slug === subId || Boolean(s.aliases?.includes(subId)),
  );
}

export function getAppRoutePath(id: string, subId?: string | null): string {
  const meta = ROUTE_BY_ID.get(id);
  if (!meta) return '/app/schedule';
  const sub = getAppSubRouteMeta(id, subId);
  return sub ? `/app/${meta.slug}/${sub.slug}` : `/app/${meta.slug}`;
}

export function formatAppDocumentTitle(sectionTitle?: string | null): string {
  const clean = sectionTitle?.trim();
  return clean ? `${clean} — ${APP_BRAND_TITLE}` : APP_BRAND_TITLE;
}
