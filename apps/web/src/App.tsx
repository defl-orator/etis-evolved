import { type ComponentType, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alarm,
  ArrowsClockwise,
  Bell,
  CalendarCheck,
  ChartLineUp,
  CheckCircle,
  Megaphone,
  Sparkle,
  WarningCircle,
  WifiSlash,
} from '@phosphor-icons/react';
import {
  formatAppDocumentTitle,
  getAppRouteMeta,
  getAppRoutePath,
  getAppSubRouteMeta,
  resolveAppRouteFromPath,
  resolveAppSubRouteFromPath,
} from '@etis-pwa/core/routes';
import { inferActualWeekFromTimetable } from '@etis-pwa/core/week';
import type {
  DiaryNote,
  IMessage,
  IMessagesPage,
  IPair,
  ISemesterHistory,
  ISessionMarks,
  ITimeTable,
  StudentInfo,
} from '@etis-pwa/core';
import {
  checkAuth,
  fetchExternalIcs,
  fetchLiveAnnounces,
  fetchLiveMarks,
  fetchLiveMarksHistory,
  fetchLiveMessagesPage,
  fetchLiveTimeTable,
  fetchPublicAppConfig,
  fetchTelegramBotStatus,
  getLastApiActivityAt,
  keepAliveSession,
  login,
  logout,
  syncTelegramConsultations,
  syncTelegramReminders,
  type TelegramConsultationPayload,
  type TelegramReminderPayload,
  onUnauthorized,
  type AppPublicConfig,
} from './api/client';
import { applyVisualSettings } from './features/theme';
import { I18nProvider } from './features/i18n';
import {
  DEFAULT_SYNC_PREFS,
  generateRecoveryKey,
  loadLocalData,
  saveLocalData,
  type ConsultationItem,
  type CustomPairItem,
  type ExternalCalendarSource,
  type PairOverride,
  type RebornLocalData,
  type RebornSettings,
  type SyncPreferences,
} from './features/store';
import { parseIcsCalendar, type ImportedCalendarEvent } from './features/ics';
import {
  clearAllOfflineCache,
  clearWeekOfflineCache,
  compactTimetableForCache,
  readOfflineCache,
  writeOfflineCache,
} from './features/offlineCache';
import {
  buildDemoTimetable,
  DEMO_ANNOUNCES,
  DEMO_HISTORY,
  DEMO_MARKS,
  DEMO_MESSAGES_PAGE,
  DEMO_STUDENT,
} from './features/demoData';
import { emitPush, subscribePush, type PushToast } from './features/push';
import { reportUnknownNavLinks, tryRecoverFromChunkError } from './features/crashTelemetry';
import {
  dedupeNotifications,
  getLastCloudSyncTs,
  mergeNotifications,
  pullCloudSync,
  pushCloudSync,
} from './features/cloudSync';
import { LoginPage } from './components/LoginPage';
import type { GlobalSearchItem } from './components/GlobalSearchModal';
import { Sidebar, type PageId } from './components/Sidebar';
import { TimetableView, type TimetableModalType } from './components/TimetableView';
import { MarksSkeletonList, TimetableSkeletonList } from './components/Skeletons';

// Безопасная обёртка для lazy-импортов: при vite:preloadError + preventDefault() Vite может вернуть undefined
// в момент перезагрузки вкладки после деплоя — не падаем с TypeError, а тихо ждём reload.
function lazyNamed<C extends ComponentType<any>, M extends Record<string, unknown>>(
  loader: () => Promise<M | undefined>,
  pick: (mod: M) => C | undefined,
) {
  return lazy<C>(async () => {
    const mod = await loader();
    const Component = mod ? pick(mod) : undefined;
    if (!Component) {
      tryRecoverFromChunkError();
      return new Promise<{ default: C }>(() => {});
    }
    return { default: Component };
  });
}

// Code-splitting: тяжёлые разделы и модалки загружаются по требованию
const DocumentReaderModal = lazyNamed(
  () => import('./components/DocumentReaderModal'),
  (m) => m.DocumentReaderModal,
);
const GlobalSearchModal = lazyNamed(
  () => import('./components/GlobalSearchModal'),
  (m) => m.GlobalSearchModal,
);
const ScheduleDetailPage = lazyNamed(
  () => import('./components/ScheduleDetailPage'),
  (m) => m.ScheduleDetailPage,
);
const MarksView = lazyNamed(
  () => import('./components/MarksView'),
  (m) => m.MarksView,
);
const SectionsView = lazyNamed(
  () => import('./components/SectionsView'),
  (m) => m.SectionsView,
);
const CustomPairModal = lazyNamed(
  () => import('./components/Modals'),
  (m) => m.CustomPairModal,
);
const NotificationsModal = lazyNamed(
  () => import('./components/Modals'),
  (m) => m.NotificationsModal,
);
const PairModal = lazyNamed(
  () => import('./components/Modals'),
  (m) => m.PairModal,
);
const SettingsModal = lazyNamed(
  () => import('./components/Modals'),
  (m) => m.SettingsModal,
);
const BellScheduleModal = lazyNamed(
  () => import('./components/TimetableModals'),
  (m) => m.BellScheduleModal,
);
const CalendarSyncModal = lazyNamed(
  () => import('./components/TimetableModals'),
  (m) => m.CalendarSyncModal,
);
const ConsultationsModal = lazyNamed(
  () => import('./components/TimetableModals'),
  (m) => m.ConsultationsModal,
);
const DetailedScheduleModal = lazyNamed(
  () => import('./components/TimetableModals'),
  (m) => m.DetailedScheduleModal,
);
const FeedbackModal = lazyNamed(
  () => import('./components/TimetableModals'),
  (m) => m.FeedbackModal,
);
const ShareScheduleModal = lazyNamed(
  () => import('./components/TimetableModals'),
  (m) => m.ShareScheduleModal,
);
const WeeklySummaryModal = lazyNamed(
  () => import('./components/TimetableModals'),
  (m) => m.WeeklySummaryModal,
);
const SubjectPageView = lazyNamed(
  () => import('./components/SubjectPageView'),
  (m) => m.SubjectPageView,
);
const QuestionnaireFormView = lazyNamed(
  () => import('./components/RecordsSections'),
  (m) => m.QuestionnaireFormView,
);
const TeacherTimetableModal = lazyNamed(
  () => import('./components/TeacherTimetableModal'),
  (m) => m.TeacherTimetableModal,
);
const AudienceTimetableModal = lazyNamed(
  () => import('./components/AudienceTimetableModal'),
  (m) => m.AudienceTimetableModal,
);
const DiaryModal = lazyNamed(
  () => import('./components/ProfileDiaryModals'),
  (m) => m.DiaryModal,
);
const ReauthModal = lazyNamed(
  () => import('./components/ReauthModal'),
  (m) => m.ReauthModal,
);

const DEFAULT_STUDENT: StudentInfo = {
  name: 'Студент ПГНИУ',
  group: 'ПГНИУ',
  faculty: 'ПГНИУ',
  educationForm: 'очная',
  year: String(new Date().getFullYear()),
  course: 1,
  recordBook: '—',
  email: '',
};

const SEARCHABLE_SECTIONS: { id: PageId; title: string; subtitle: string }[] = [
  { id: 'timetable', title: 'Моё расписание', subtitle: 'Занятия, окна, экспорт PNG и .ics' },
  { id: 'marks', title: 'Мои оценки', subtitle: 'КТ в семестре, сессии, рейтинг, диплом' },
  { id: 'teach-plan', title: 'Мой учебный план', subtitle: 'Дисциплины, часы, элективы' },
  { id: 'announces', title: 'Объявления', subtitle: 'Новости деканата и ПГНИУ' },
  { id: 'messages', title: 'Сообщения от преподавателей', subtitle: 'Диалоги и ответы' },
  { id: 'teachers', title: 'Преподаватели', subtitle: 'Список преподавателей' },
  { id: 'attendance', title: 'Пропущенные занятия', subtitle: 'Статистика пропусков' },
  { id: 'visits-journal', title: 'Журнал посещений', subtitle: 'Учёт посещаемости' },
  { id: 'pe-slots', title: 'Запись на физкультуру', subtitle: 'Слоты по физкультуре' },
  { id: 'certificates', title: 'Заказ справок', subtitle: 'Справки об обучении и доходах' },
  { id: 'orders', title: 'Приказы', subtitle: 'Приказы по студенту' },
  { id: 'contracts', title: 'Договоры', subtitle: 'Оплата и договоры' },
  { id: 'library', title: 'Библиотека', subtitle: 'Электронный каталог ПГНИУ' },
  { id: 'portfolio', title: 'Портфолио', subtitle: 'Достижения и документы' },
  { id: 'personal-records', title: 'Смена личной записи', subtitle: 'Переключение профиля обучения' },
  { id: 'change-password', title: 'Смена пароля', subtitle: 'Безопасность аккаунта ЕТИС' },
  { id: 'change-email', title: 'Указать email', subtitle: 'Привязка электронной почты' },
];

const LOADING_PHRASES = [
  'Загрузка...',
  'Проверка данных...',
  'Подготовка расписания...',
  'Загружаем кабинет...',
  'Обновление данных...',
  'Почти готово...',
];

export function App() {
  const [loadingPhrase] = useState(
    () => LOADING_PHRASES[Math.floor(Math.random() * LOADING_PHRASES.length)],
  );
  const queryClient = useQueryClient();

  const [authStatus, setAuthStatus] = useState<'checking' | 'authenticated' | 'unauthenticated'>('checking');
  const [demoMode, setDemoMode] = useState(false);
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);
  const [etisUnavailable, setEtisUnavailable] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthReason, setReauthReason] = useState<string | null>(null);
  const [student, setStudent] = useState<StudentInfo>(DEFAULT_STUDENT);

  const initialRoute = useMemo(
    () =>
      typeof window !== 'undefined'
        ? resolveAppRouteFromPath(window.location.pathname)
        : null,
    [],
  );

  const [activePage, setActivePage] = useState<PageId>(() =>
    initialRoute?.kind === 'page' ? (initialRoute.id as PageId) : 'timetable',
  );
  const DEFAULT_SUB_TAB: Partial<Record<PageId, string>> = {
    marks: 'semester',
    'teach-plan': 'short',
    library: 'recommend',
  };
  const [activeSubTab, setActiveSubTab] = useState<string | null>(() => {
    const initialPage: PageId =
      initialRoute?.kind === 'page' ? (initialRoute.id as PageId) : 'timetable';
    const fromPath =
      typeof window !== 'undefined'
        ? resolveAppSubRouteFromPath(window.location.pathname)?.id ?? null
        : null;
    return fromPath ?? DEFAULT_SUB_TAB[initialPage] ?? null;
  });

  // При смене раздела приводим activeSubTab к валидной подвкладке этого раздела
  useEffect(() => {
    const valid = getAppSubRouteMeta(activePage, activeSubTab);
    if (!valid) {
      const def = DEFAULT_SUB_TAB[activePage] ?? null;
      if (activeSubTab !== def) setActiveSubTab(def);
    }
  }, [activePage, activeSubTab]);
  const [selectedWeek, setSelectedWeek] = useState<number | undefined>(undefined);
  const [actualCurrentWeek, setActualCurrentWeek] = useState<number | undefined>(() => {
    try {
      const raw = localStorage?.getItem('etis_actual_week');
      const parsed = raw ? Number.parseInt(raw, 10) : NaN;
      return Number.isFinite(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  });
  const [selectedTerm, setSelectedTerm] = useState<number | undefined>(undefined);
  const [messagesPageNum, setMessagesPageNum] = useState(1);
  const [localData, setLocalData] = useState<RebornLocalData>(loadLocalData);
  const [toasts, setToasts] = useState<PushToast[]>([]);

  // Modals & mobile drawer
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(() => initialRoute?.id === 'menu');
  const [mobileFolderId, setMobileFolderId] = useState<string | null>(() =>
    initialRoute?.id === 'menu'
      ? (resolveAppSubRouteFromPath(window.location.pathname)?.id ?? null)
      : null,
  );
  const [settingsOpen, setSettingsOpen] = useState(
    () => initialRoute?.id === 'settings' || initialRoute?.id === 'profile',
  );
  const [diaryOpen, setDiaryOpen] = useState(() => initialRoute?.id === 'diary');
  const [modalSubTab, setModalSubTab] = useState<string | null>(() => {
    if (initialRoute?.id === 'profile') {
      return resolveAppSubRouteFromPath(window.location.pathname)?.id ?? 'profile';
    }
    if (initialRoute?.id === 'settings' || initialRoute?.id === 'diary') {
      return resolveAppSubRouteFromPath(window.location.pathname)?.id ?? null;
    }
    return null;
  });
  const [searchOpen, setSearchOpen] = useState(() => initialRoute?.id === 'search');
  const [searchFromDrawer, setSearchFromDrawer] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(
    () => initialRoute?.id === 'notifications',
  );
  const [guestSearchOpen, setGuestSearchOpen] = useState(
    () => initialRoute?.id === 'guest-search',
  );
  const [timetableModal, setTimetableModal] = useState<TimetableModalType | null>(null);
  const [shareScope, setShareScope] = useState<string | undefined>(undefined);
  const [activePair, setActivePair] = useState<{ pair: IPair; dayIso?: string } | null>(null);
  const [activeSubjectPair, setActiveSubjectPair] = useState<IPair | null>(null);
  const [activeThemeRef, setActiveThemeRef] = useState<{ href: string; title: string } | null>(null);
  const [activeSectionSubjectRef, setActiveSectionSubjectRef] = useState<{ href: string; title: string } | null>(null);
  const [activeUmkTheme, setActiveUmkTheme] = useState<{ href: string; title: string } | null>(null);
  const [umkPopSignal, setUmkPopSignal] = useState(0);
  const [activeEvalRef, setActiveEvalRef] = useState<{ url: string; title: string; subtitle?: string } | null>(null);
  const [modalFromDrawer, setModalFromDrawer] = useState(false);
  const [teacherTtName, setTeacherTtName] = useState<string | null>(null);
  const [audienceTt, setAudienceTt] = useState<{ audience: string; building?: string } | null>(null);
  const [appConfig, setAppConfig] = useState<AppPublicConfig | null>(null);

  const prevMarksMapRef = useRef<Map<number, Record<string, number | string>>>(new Map());
  const prevMarksTotalsRef = useRef<Map<number, Record<string, number>>>(new Map());
  const gradesSnapshotRef = useRef<Record<string, number | string> | undefined>(localData.gradesSnapshot);
  gradesSnapshotRef.current = localData.gradesSnapshot;
  const prevAnnounceIdsRef = useRef<Set<string> | null>(null);
  const prevMessageIdsRef = useRef<Set<string> | null>(null);
  const skipNextAutoPushRef = useRef(true);
  const initialCloudPulledRef = useRef(false);
  const urlInitializedRef = useRef(false);
  const isPopstateNavRef = useRef(false);

  // Синхронизация URL (/app/schedule, /app/marks, ...) и заголовка вкладки браузера
  useEffect(() => {
    const MODAL_TIMETABLE_TITLES: Record<TimetableModalType, string> = {
      consultations: 'Консультации',
      sync: 'Календари',
      summary: 'Сводка недели',
      share: 'Поделиться расписанием',
      detailed: 'Подробное расписание',
      'custom-pair': 'Своя пара',
      bells: 'Расписание звонков',
      feedback: 'Обратная связь',
    };

    if (authStatus === 'checking') {
      document.title = formatAppDocumentTitle(loadingPhrase.replace(/\.\.\.$/, '…'));
      return;
    }

    let nextPath = '/app/schedule';
    let titleSection = 'Расписание';

    if (authStatus === 'unauthenticated') {
      if (guestSearchOpen) {
        nextPath = getAppRoutePath('guest-search');
        titleSection = 'Поиск расписания';
      } else {
        nextPath = getAppRoutePath('login');
        titleSection = 'Вход';
      }
    } else if (settingsOpen) {
      const subMeta = getAppSubRouteMeta('settings', modalSubTab);
      nextPath = getAppRoutePath('settings', subMeta?.id ?? null);
      titleSection = subMeta?.title ?? 'Настройки';
    } else if (diaryOpen) {
      const subMeta = getAppSubRouteMeta('diary', modalSubTab);
      nextPath = getAppRoutePath('diary', subMeta?.id ?? null);
      titleSection = subMeta?.title ?? 'Дневник';
    } else if (notificationsOpen) {
      nextPath = getAppRoutePath('notifications');
      titleSection = 'Уведомления';
    } else if (searchOpen) {
      nextPath = getAppRoutePath('search');
      titleSection = 'Поиск';
    } else if (mobileDrawerOpen) {
      const folderMeta = getAppSubRouteMeta('menu', mobileFolderId);
      nextPath = getAppRoutePath('menu', folderMeta?.id ?? null);
      titleSection = folderMeta?.title ?? 'Меню';
    } else {
      const subMeta = getAppSubRouteMeta(activePage, activeSubTab);
      nextPath = getAppRoutePath(activePage, subMeta?.id ?? null);
      titleSection = subMeta?.title ?? getAppRouteMeta(activePage)?.title ?? 'Личный кабинет';

      if (timetableModal) {
        titleSection = MODAL_TIMETABLE_TITLES[timetableModal] ?? titleSection;
      } else if (teacherTtName) {
        titleSection = `${teacherTtName} — Расписание`;
      } else if (activeEvalRef) {
        nextPath = getAppRoutePath('umk', 'review');
        titleSection = activeEvalRef.title ? `Отзыв — ${activeEvalRef.title}` : 'Отзыв по УМК';
      } else if (activePage === 'marks' && activeThemeRef) {
        nextPath = getAppRoutePath('marks', 'theme');
        titleSection = activeUmkTheme?.title || activeThemeRef.title;
      } else if (activeSectionSubjectRef) {
        nextPath = activeUmkTheme
          ? getAppRoutePath('umk', 'theme')
          : getAppRoutePath('umk');
        titleSection = activeUmkTheme?.title || activeSectionSubjectRef.title;
      } else if (activeSubjectPair) {
        nextPath = activeUmkTheme
          ? getAppRoutePath('umk', 'theme')
          : getAppRoutePath('umk');
        titleSection = activeUmkTheme?.title || activeSubjectPair.subject;
      }
    }

    document.title = formatAppDocumentTitle(titleSection);

    const historyState = {
      activePage,
      activeSubTab,
      activeEvalRef,
      activeThemeRef,
      activeSectionSubjectRef,
      activeSubjectPair,
    };

    if (window.location.pathname !== nextPath) {
      if (!urlInitializedRef.current || isPopstateNavRef.current) {
        window.history.replaceState(historyState, '', nextPath);
      } else {
        window.history.pushState(historyState, '', nextPath);
      }
    } else if (!urlInitializedRef.current) {
      window.history.replaceState(historyState, '', nextPath);
    }
    urlInitializedRef.current = true;
    isPopstateNavRef.current = false;
  }, [
    authStatus,
    loadingPhrase,
    guestSearchOpen,
    settingsOpen,
    diaryOpen,
    modalSubTab,
    notificationsOpen,
    searchOpen,
    mobileDrawerOpen,
    mobileFolderId,
    activePage,
    activeSubTab,
    timetableModal,
    teacherTtName,
    activeEvalRef,
    activeThemeRef,
    activeSectionSubjectRef,
    activeSubjectPair,
    activeUmkTheme,
  ]);

  // Навигация браузера «Назад / Вперёд» по разделам и окнам
  useEffect(() => {
    const onPopState = (ev: PopStateEvent) => {
      const route = resolveAppRouteFromPath(window.location.pathname);
      const subRoute = resolveAppSubRouteFromPath(window.location.pathname);
      const st = (ev.state ?? null) as {
        activePage?: PageId;
        activeSubTab?: string | null;
        activeEvalRef?: { url: string; title: string; subtitle?: string } | null;
        activeThemeRef?: { href: string; title: string } | null;
        activeSectionSubjectRef?: { href: string; title: string } | null;
        activeSubjectPair?: IPair | null;
      } | null;
      isPopstateNavRef.current = true;

      if (authStatus === 'unauthenticated') {
        setGuestSearchOpen(route?.id === 'guest-search');
        return;
      }

      setSettingsOpen(route?.id === 'settings' || route?.id === 'profile');
      setDiaryOpen(route?.id === 'diary');
      setNotificationsOpen(route?.id === 'notifications');
      setSearchOpen(route?.id === 'search');
      if (route?.id === 'menu') {
        setMobileDrawerOpen(true);
        setMobileFolderId(subRoute?.id ?? null);
      } else {
        setMobileDrawerOpen(false);
        setMobileFolderId(null);
      }
      if (route?.id === 'profile') {
        setModalSubTab(subRoute?.id ?? 'profile');
      } else if (route?.id === 'settings' || route?.id === 'diary') {
        setModalSubTab(subRoute?.id ?? null);
      } else {
        setModalSubTab(null);
      }

      if (route?.id === 'umk') {
        if (st?.activePage) setActivePage(st.activePage);
        if (st?.activeSubTab !== undefined) setActiveSubTab(st.activeSubTab);
        setActiveSubjectPair(st?.activeSubjectPair ?? null);
        setActiveSectionSubjectRef(st?.activeSectionSubjectRef ?? null);
        setActiveThemeRef(st?.activeThemeRef ?? null);
        setActiveEvalRef(subRoute?.id === 'review' ? (st?.activeEvalRef ?? null) : null);
        if (subRoute?.id !== 'theme') {
          setActiveUmkTheme(null);
          setUmkPopSignal((n) => n + 1);
        }
      } else if (route?.id === 'marks' && subRoute?.id === 'theme') {
        setActivePage('marks');
        setActiveEvalRef(null);
        setActiveSubjectPair(null);
        setActiveSectionSubjectRef(null);
        setActiveUmkTheme(null);
        setActiveThemeRef(st?.activeThemeRef ?? null);
        if (st?.activeSubTab) setActiveSubTab(st.activeSubTab);
      } else if (route?.kind === 'page') {
        const nextPage = route.id as PageId;
        const nextSub =
          subRoute?.id ??
          DEFAULT_SUB_TAB[nextPage] ??
          null;
        setActiveSubjectPair(null);
        setActiveThemeRef(null);
        setActiveSectionSubjectRef(null);
        setActiveUmkTheme(null);
        setActiveEvalRef(null);
        setActivePage(nextPage);
        setActiveSubTab(nextSub);
      } else if (!route || route.kind === 'auth') {
        setActiveSubjectPair(null);
        setActiveThemeRef(null);
        setActiveSectionSubjectRef(null);
        setActiveEvalRef(null);
        setActivePage('timetable');
        setActiveSubTab(null);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [authStatus]);

  // Онлайн/оффлайн индикатор
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => {
      setIsOffline(true);
      emitPush('Нет сети', 'Показываем сохранённые данные из оффлайн-кэша', 'warning');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Подписка на псевдо-пуши (учитывает settings.notificationsEnabled!)
  useEffect(() => {
    return subscribePush((toast) => {
      if (!localData.settings.notificationsEnabled) return;
      setToasts((prev) => [...prev.slice(-2), toast]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== toast.id));
      }, 6500);
    });
  }, [localData.settings.notificationsEnabled]);

  // Загрузка глобального конфига версий и рассылок из Cloudflare KV (админ-панель)
  useEffect(() => {
    let active = true;
    const SEEN_KEY = 'etis_evolved_seen_broadcasts_v1';
    fetchPublicAppConfig()
      .then((cfg) => {
        if (!active || !cfg) return;
        setAppConfig(cfg);
        let seenIds: string[] = [];
        try {
          seenIds = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]') as string[];
        } catch {
          seenIds = [];
        }
        const seenSet = new Set(seenIds);
        const fresh = (cfg.notifications ?? []).filter(
          (n) => n && n.active !== false && n.id && !seenSet.has(n.id),
        );
        if (fresh.length > 0) {
          const nextSeen = [...seenIds, ...fresh.map((n) => n.id)].slice(-100);
          try {
            localStorage.setItem(SEEN_KEY, JSON.stringify(nextSeen));
          } catch {
            // ignore
          }
          setLocalData((cur) => {
            const existingIds = new Set((cur.notificationsHistory ?? []).map((x) => x.id));
            const additions = fresh
              .filter((n) => !existingIds.has(n.id))
              .map((n) => ({
                id: n.id,
                title: n.title,
                subject: n.subject,
                body: n.body,
                subtitle: n.body,
                type: n.type,
                icon: n.icon || 'campaign',
                targetUrl: n.targetUrl,
                timestamp: n.createdAt || Date.now(),
                read: false,
              }));
            if (additions.length === 0) return cur;
            return {
              ...cur,
              notificationsHistory: dedupeNotifications([
                ...additions,
                ...(cur.notificationsHistory ?? []),
              ]),
            };
          });
          // Показываем верхнюю всплывающую карточку для последнего глобального уведомления
          const latest = fresh[0];
          emitPush(latest.subject || latest.title, latest.body, latest.type, {
            eyebrow: latest.title,
            icon: latest.icon || 'campaign',
            system: true,
            tag: latest.id,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    checkAuth()
      .then((res) => {
        if (!active) return;
        if (res?.student) {
          setStudent(res.student);
          setEtisUnavailable(false);
          setAuthStatus('authenticated');
        } else {
          setAuthStatus('unauthenticated');
        }
      })
      .catch(() => {
        if (!active) return;
        // Если нет интернета ИЛИ сам student.psu.ru временно недоступен (502/таймаут),
        // но есть кэшированный профиль — открываем оффлайн-просмотр вместо экрана входа (как ETIS-mobile)
        const cachedStudent = readOfflineCache<StudentInfo>('student')?.data;
        if (cachedStudent) {
          setStudent(cachedStudent);
          if (navigator.onLine) setEtisUnavailable(true);
          setAuthStatus('authenticated');
        } else {
          setAuthStatus('unauthenticated');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const {
      theme,
      themeSwitchMode,
      oledNight,
      manualTheme,
      themeScheduleStart,
      themeScheduleEnd,
      accent,
      glassmorphism,
    } = localData.settings;
    const themeOpts = {
      themeSwitchMode,
      oledNight,
      manualTheme,
      scheduleStart: themeScheduleStart,
      scheduleEnd: themeScheduleEnd,
    };
    applyVisualSettings(theme, accent, glassmorphism, themeOpts);
    document.documentElement.setAttribute(
      'data-compact',
      localData.settings.compactMode ? 'on' : 'off',
    );
    saveLocalData(localData);

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemThemeChange = () => {
      if (themeSwitchMode === 'system' || theme === 'auto') {
        applyVisualSettings(theme, accent, glassmorphism, themeOpts);
      }
    };
    media.addEventListener('change', onSystemThemeChange);
    return () => media.removeEventListener('change', onSystemThemeChange);
  }, [localData]);

  // Авто-подгрузка более свежих зашифрованных данных из облака при старте
  useEffect(() => {
    if (
      authStatus !== 'authenticated' ||
      demoMode ||
      !localData.syncEnabled ||
      !localData.recoveryKey.trim() ||
      initialCloudPulledRef.current
    ) {
      return;
    }
    initialCloudPulledRef.current = true;
    const LOCAL_MUT_KEY = 'etis_last_local_mutation_ts';
    const lastLocalMutTs = Number(localStorage.getItem(LOCAL_MUT_KEY) || '0') || 0;
    const lastLocalTs = Math.max(getLastCloudSyncTs(), lastLocalMutTs);
    pullCloudSync(localData.recoveryKey, localData)
      .then((res) => {
        if (res.exists && res.payload && (res.updatedAt ?? 0) > lastLocalTs) {
          skipNextAutoPushRef.current = true;
          setLocalData((prev) => ({
            ...prev,
            ...res.payload!,
            notificationsHistory: mergeNotifications(
              prev.notificationsHistory ?? [],
              res.payload!.notificationsHistory ?? [],
            ),
            usedEncryption: true,
          }));
        } else if (lastLocalMutTs > (res.updatedAt ?? 0) && navigator.onLine) {
          const mergedLocal =
            res.exists && res.payload?.notificationsHistory
              ? {
                  ...localData,
                  notificationsHistory: mergeNotifications(
                    localData.notificationsHistory ?? [],
                    res.payload.notificationsHistory,
                  ),
                }
              : localData;
          void pushCloudSync(mergedLocal)
            .then((pushRes) => {
              try {
                localStorage.removeItem(LOCAL_MUT_KEY);
              } catch {
                // ignore
              }
              skipNextAutoPushRef.current = true;
              setLocalData((prev) => ({
                ...prev,
                syncMeta: pushRes.syncMeta,
                cloudCounts: pushRes.cloudCounts,
                notificationsHistory: mergeNotifications(
                  prev.notificationsHistory ?? [],
                  pushRes.notificationsHistory ?? [],
                ),
              }));
            })
            .catch(() => {});
        } else if (res.exists && res.payload?.notificationsHistory?.length) {
          // Даже если timestamp облака не новее, всё равно сливаем историю уведомлений и статусы прочтения
          skipNextAutoPushRef.current = true;
          setLocalData((prev) => ({
            ...prev,
            notificationsHistory: mergeNotifications(
              prev.notificationsHistory ?? [],
              res.payload!.notificationsHistory ?? [],
            ),
          }));
        }
      })
      .catch(() => {
        // silent offline fallback
      });
  }, [authStatus, demoMode, localData.syncEnabled, localData.recoveryKey]);

  // Фоновая тихая E2EE-выгрузка с дебаунсом 0.9 сек при изменении данных
  useEffect(() => {
    if (
      authStatus !== 'authenticated' ||
      demoMode ||
      !localData.syncEnabled ||
      !localData.recoveryKey.trim() ||
      !navigator.onLine
    ) {
      return;
    }
    if (skipNextAutoPushRef.current) {
      skipNextAutoPushRef.current = false;
      return;
    }
    try {
      localStorage.setItem('etis_last_local_mutation_ts', String(Date.now()));
    } catch {
      // ignore
    }
    const timer = window.setTimeout(() => {
      void pushCloudSync(localData)
        .then((res) => {
          try {
            localStorage.removeItem('etis_last_local_mutation_ts');
          } catch {
            // ignore
          }
          skipNextAutoPushRef.current = true;
          setLocalData((prev) => ({
            ...prev,
            syncMeta: res.syncMeta,
            cloudCounts: res.cloudCounts,
            notificationsHistory: mergeNotifications(
              prev.notificationsHistory ?? [],
              res.notificationsHistory ?? [],
            ),
          }));
        })
        .catch(() => {});
    }, 900);
    return () => window.clearTimeout(timer);
  }, [authStatus, demoMode, localData]);

  // Тихая подтяжка уведомлений из облака при возвращении на вкладку (не чаще раза в 60 сек)
  const lastNotifPullAtRef = useRef(0);
  useEffect(() => {
    if (
      authStatus !== 'authenticated' ||
      demoMode ||
      !localData.syncEnabled ||
      !localData.recoveryKey.trim()
    ) {
      return;
    }
    const syncNotifsFromCloud = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastNotifPullAtRef.current < 60_000) return;
      lastNotifPullAtRef.current = now;
      void pullCloudSync(localData.recoveryKey, localData)
        .then((res) => {
          if (!res.exists || !res.payload?.notificationsHistory?.length) return;
          skipNextAutoPushRef.current = true;
          setLocalData((prev) => ({
            ...prev,
            notificationsHistory: mergeNotifications(
              prev.notificationsHistory ?? [],
              res.payload!.notificationsHistory ?? [],
            ),
          }));
        })
        .catch(() => {});
    };
    document.addEventListener('visibilitychange', syncNotifsFromCloud);
    return () => document.removeEventListener('visibilitychange', syncNotifsFromCloud);
  }, [authStatus, demoMode, localData.syncEnabled, localData.recoveryKey]);

  // Трекер времени использования (копим в ref, сбрасываем в state/storage раз в 5 мин или при скрытии вкладки)
  useEffect(() => {
    if (authStatus !== 'authenticated' || demoMode) return;
    let pendingSec = 0;
    const flushTimeSpent = () => {
      if (pendingSec <= 0) return;
      const delta = pendingSec;
      pendingSec = 0;
      skipNextAutoPushRef.current = true;
      setLocalData((prev) => ({
        ...prev,
        timeSpentSec: (prev.timeSpentSec ?? 0) + delta,
      }));
    };
    const tickId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      pendingSec += 30;
      if (pendingSec >= 300) {
        flushTimeSpent();
      }
    }, 30_000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushTimeSpent();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flushTimeSpent);
    return () => {
      window.clearInterval(tickId);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flushTimeSpent);
      flushTimeSpent();
    };
  }, [authStatus, demoMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (authStatus !== 'authenticated') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const code = e.code;
        if (code === 'Digit1' || (e.shiftKey && code === 'KeyT')) {
          e.preventDefault();
          setActivePage('timetable');
        } else if (code === 'Digit2') {
          e.preventDefault();
          setActivePage('marks');
        } else if (code === 'Digit3' || (e.shiftKey && code === 'KeyD')) {
          e.preventDefault();
          setDiaryOpen((prev) => !prev);
        } else if (code === 'Digit4' || (e.shiftKey && code === 'KeyC')) {
          e.preventDefault();
          setTimetableModal((prev) => (prev === 'consultations' ? null : 'consultations'));
        } else if (code === 'Digit6' || (e.shiftKey && code === 'KeyP')) {
          e.preventDefault();
          setModalSubTab('profile');
          setSettingsOpen(true);
        } else if (code === 'Digit7' || (e.shiftKey && code === 'KeyN')) {
          e.preventDefault();
          setNotificationsOpen((prev) => !prev);
        } else if (code === 'Digit8' || (e.shiftKey && code === 'KeyS')) {
          e.preventDefault();
          setSettingsOpen((prev) => !prev);
        }
      }
      if (e.key === 'Escape') {
        setReauthOpen(false);
        setSearchOpen(false);
        setSettingsOpen(false);
        setDiaryOpen(false);
        setNotificationsOpen(false);
        setGuestSearchOpen(false);
        setTimetableModal(null);
        setMobileDrawerOpen(false);
        setActivePair(null);
        setActiveSubjectPair(null);
        setActiveThemeRef(null);
        setActiveEvalRef(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authStatus]);

  const isAuth = authStatus === 'authenticated';

  // Кэшированное расписание (реальное + оффлайн-кэш + демо-режим)
  const timetableQuery = useQuery({
    queryKey: ['live-timetable', demoMode ? 'demo' : 'live', selectedWeek],
    queryFn: async () => {
      if (demoMode) return buildDemoTimetable(selectedWeek ?? 12);
      try {
        const res = await fetchLiveTimeTable(selectedWeek);
        setEtisUnavailable(false);
        const compact = compactTimetableForCache(res);
        writeOfflineCache(`week:${res.timetable.week}`, compact);
        if (selectedWeek === undefined) {
          writeOfflineCache('week:current', compact);
        }
        writeOfflineCache('student', res.student);
        return res;
      } catch (err) {
        if (navigator.onLine && readOfflineCache(`week:${selectedWeek ?? 'current'}`)) {
          setEtisUnavailable(true);
        }
        throw err;
      }
    },
    initialData: () => {
      if (demoMode) return buildDemoTimetable(selectedWeek ?? 12);
      if (selectedWeek !== undefined) {
        return readOfflineCache<{ timetable: ITimeTable; student: StudentInfo }>(`week:${selectedWeek}`)?.data;
      }
      const cachedCur =
        readOfflineCache<{ timetable: ITimeTable; student: StudentInfo }>('week:current') ??
        readOfflineCache<{ timetable: ITimeTable; student: StudentInfo }>('week:latest');
      if (!cachedCur?.data?.timetable) return undefined;

      // Проверяем, не устарел ли кэш week:current (например, началась новая неделя) —
      // иначе в первую секунду мигнут пары и консультации с прошлой недели
      const inferredWeek = inferActualWeekFromTimetable(cachedCur.data.timetable);
      if (inferredWeek !== undefined && inferredWeek !== cachedCur.data.timetable.week) {
        const actualCached = readOfflineCache<{ timetable: ITimeTable; student: StudentInfo }>(
          `week:${inferredWeek}`,
        );
        if (actualCached?.data) return actualCached.data;
        if (typeof navigator !== 'undefined' && navigator.onLine) return undefined;
      }
      if (
        inferredWeek === undefined &&
        Date.now() - cachedCur.updatedAt > 6 * 24 * 60 * 60 * 1000 &&
        typeof navigator !== 'undefined' &&
        navigator.onLine
      ) {
        return undefined;
      }
      return cachedCur.data;
    },
    initialDataUpdatedAt: () => {
      if (demoMode) return Date.now();
      if (selectedWeek === undefined) return 0;
      return readOfflineCache(`week:${selectedWeek}`)?.updatedAt ?? 0;
    },
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 15,
    enabled: isAuth,
  });

  const readBestMarksCache = (term: number | undefined) => {
    const direct = readOfflineCache<ISessionMarks>(`marks:${term ?? 'cur'}`);
    if (term === undefined) return direct;
    const cur = readOfflineCache<ISessionMarks>('marks:cur');
    if (cur && cur.data.currentSession === term && (!direct || cur.updatedAt > direct.updatedAt)) {
      return cur;
    }
    return direct;
  };

  const marksQuery = useQuery({
    queryKey: ['live-marks', demoMode ? 'demo' : 'live', selectedTerm],
    queryFn: async () => {
      if (demoMode) return DEMO_MARKS;
      const res = await fetchLiveMarks(selectedTerm);
      writeOfflineCache(`marks:${selectedTerm ?? 'cur'}`, res);
      if (res.currentSession > 0) {
        writeOfflineCache(`marks:${res.currentSession}`, res);
        if (selectedTerm !== undefined && res.currentSession === res.latestSession) {
          writeOfflineCache('marks:cur', res);
        }
      }
      return res;
    },
    initialData: () => (demoMode ? DEMO_MARKS : readBestMarksCache(selectedTerm)?.data),
    initialDataUpdatedAt: () =>
      demoMode ? Date.now() : (readBestMarksCache(selectedTerm)?.updatedAt ?? 0),
    placeholderData: keepPreviousData,
    enabled: isAuth && (activePage === 'marks' || searchOpen),
  });

  const historyQuery = useQuery({
    queryKey: ['live-history', demoMode ? 'demo' : 'live'],
    queryFn: async () => {
      if (demoMode) return DEMO_HISTORY;
      const res = await fetchLiveMarksHistory();
      writeOfflineCache('marks-history', res);
      return res;
    },
    initialData: () =>
      demoMode ? DEMO_HISTORY : readOfflineCache<ISemesterHistory[]>('marks-history')?.data,
    initialDataUpdatedAt: () =>
      demoMode ? Date.now() : (readOfflineCache('marks-history')?.updatedAt ?? 0),
    enabled: isAuth && (activePage === 'marks' || settingsOpen || searchOpen),
  });

  const messagesQuery = useQuery({
    queryKey: ['live-messages', demoMode ? 'demo' : 'live', messagesPageNum],
    queryFn: async () => {
      if (demoMode) return DEMO_MESSAGES_PAGE;
      const res = await fetchLiveMessagesPage(messagesPageNum);
      writeOfflineCache(`messages:${messagesPageNum}`, res);
      return res;
    },
    initialData: () =>
      demoMode
        ? DEMO_MESSAGES_PAGE
        : readOfflineCache<IMessagesPage>(`messages:${messagesPageNum}`)?.data,
    enabled: isAuth && (activePage === 'messages' || localData.settings.notifyAnnounces),
  });

  const announcesQuery = useQuery({
    queryKey: ['live-announces', demoMode ? 'demo' : 'live'],
    queryFn: async () => {
      if (demoMode) return DEMO_ANNOUNCES;
      const res = await fetchLiveAnnounces();
      writeOfflineCache('announces', res);
      return res;
    },
    initialData: () =>
      demoMode ? DEMO_ANNOUNCES : readOfflineCache<IMessage[]>('announces')?.data,
    enabled: isAuth && (activePage === 'announces' || localData.settings.notifyAnnounces),
  });

  // Детектор новых объявлений и сообщений от преподавателей (notifyAnnounces)
  const feedMessageSig = (m: IMessage): string =>
    `${(m.date || '').trim()}|${(m.author || '').trim()}|${(m.subject || '').trim()}|${(m.text || '').trim().slice(0, 100)}`.toLowerCase();

  useEffect(() => {
    if (!announcesQuery.data || demoMode) return;
    const sigs = new Set(announcesQuery.data.map(feedMessageSig));
    if (prevAnnounceIdsRef.current) {
      const prev = prevAnnounceIdsRef.current;
      const fresh =
        prev.size === 0 && announcesQuery.data.length > 5
          ? []
          : announcesQuery.data.filter((a) => !prev.has(feedMessageSig(a)));
      if (fresh.length > 0 && localData.settings.notifyAnnounces) {
        const first = fresh[0];
        const title = fresh.length === 1 ? 'Новое объявление в ЕТИС' : `Новые объявления (${fresh.length})`;
        const firstHeadline =
          first.subject?.trim() ||
          first.paragraphs?.[0]?.trim().slice(0, 90) ||
          first.text?.trim().slice(0, 90) ||
          first.author;
        emitPush(title, firstHeadline, 'info', { system: true, tag: `ann-${first.id}` });
        setLocalData((cur) => ({
          ...cur,
          notificationsHistory: dedupeNotifications([
            {
              id: `ann-${first.id}`,
              title: 'Объявление',
              subject: firstHeadline || title,
              body: first.author ? `От: ${first.author}` : firstHeadline,
              subtitle: firstHeadline,
              type: 'info' as const,
              icon: 'campaign',
              targetUrl: '#announces',
              timestamp: Date.now(),
              read: false,
            },
            ...(cur.notificationsHistory ?? []),
          ]),
        }));
      }
    }
    prevAnnounceIdsRef.current = sigs;
  }, [announcesQuery.data, demoMode, localData.settings.notifyAnnounces]);

  useEffect(() => {
    if (!messagesQuery.data || demoMode || messagesPageNum !== 1) return;
    const msgs = messagesQuery.data.items;
    const sigs = new Set(msgs.map(feedMessageSig));
    if (prevMessageIdsRef.current) {
      const prev = prevMessageIdsRef.current;
      const fresh =
        prev.size === 0 && msgs.length > 5
          ? []
          : msgs.filter((m) => !prev.has(feedMessageSig(m)));
      if (fresh.length > 0 && localData.settings.notifyAnnounces) {
        const first = fresh[0];
        const title = fresh.length === 1 ? `Новое сообщение от ${first.author}` : `Новые сообщения (${fresh.length})`;
        const sub = first.subject || first.text.slice(0, 70);
        emitPush(title, sub, 'info', { system: true, tag: `msg-${first.id}` });
        setLocalData((cur) => ({
          ...cur,
          notificationsHistory: dedupeNotifications([
            {
              id: `msg-${first.id}`,
              title: 'Сообщение',
              subject: first.author,
              body: sub,
              subtitle: sub,
              type: 'info' as const,
              icon: 'mail',
              targetUrl: '#messages',
              timestamp: Date.now(),
              read: false,
            },
            ...(cur.notificationsHistory ?? []),
          ]),
        }));
      }
    }
    prevMessageIdsRef.current = sigs;
  }, [messagesQuery.data, messagesPageNum, demoMode, localData.settings.notifyAnnounces]);

  // Автоматическая синхронизация напоминаний о парах/дедлайнах с Telegram-ботом
  const tgBotConnectedRef = useRef(false);
  const lastTgRemindersSigRef = useRef<string>('');
  useEffect(() => {
    if (authStatus !== 'authenticated' || demoMode) {
      tgBotConnectedRef.current = false;
      return;
    }
    let active = true;
    const nowMs = Date.now();
    const upcoming: TelegramReminderPayload[] = [];
    for (const note of localData.notes) {
      if (note.done || !note.dueDate || note.dueDate === 'Без срока' || !note.reminder) continue;
      const m = note.dueDate.match(/(\d{4})-(\d{2})-(\d{2})(?:[\sT]+(\d{2}):(\d{2}))?/);
      if (!m) continue;
      const due = new Date(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        m[4] ? Number(m[4]) : 9,
        m[5] ? Number(m[5]) : 0,
      );
      const leadMins =
        note.reminder === '0m'
          ? 0
          : note.reminder === '10m'
            ? 10
            : note.reminder === '15m'
              ? 15
              : note.reminder === '30m'
                ? 30
                : note.reminder === '1d'
                  ? 1440
                  : 60;
      const fireAt = due.getTime() - leadMins * 60_000;
      if (fireAt <= nowMs - 60_000) continue;
      const dueLabel = `${m[3]}.${m[2]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}`;
      upcoming.push({
        id: note.id,
        fireAt,
        dueLabel,
        subject: note.subject,
        text: note.text,
        isPairReminder: Boolean(note.pairId),
      });
    }

    const sig = JSON.stringify(upcoming);
    const timer = window.setTimeout(() => {
      if (!active) return;
      if (sig === lastTgRemindersSigRef.current && tgBotConnectedRef.current) return;
      void fetchTelegramBotStatus().then((st) => {
        if (!active) return;
        tgBotConnectedRef.current = st.connected;
        if (!st.connected) return;
        if (sig === lastTgRemindersSigRef.current) return;
        lastTgRemindersSigRef.current = sig;
        void syncTelegramReminders(upcoming);
      });
    }, 900);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authStatus, demoMode, localData.notes]);

  // Автоматическая синхронизация загруженных файлов консультаций с Telegram-ботом
  const lastTgConsultationsSigRef = useRef<string>('');
  useEffect(() => {
    if (authStatus !== 'authenticated' || demoMode) return;
    let active = true;
    const payload: TelegramConsultationPayload[] = (localData.consultations ?? [])
      .filter((c) => Boolean(c.teacher?.trim() || c.schedule?.trim()))
      .map((c) => ({
        teacher: c.teacher,
        department: c.department,
        schedule: c.schedule,
        room: c.room,
        ...(c.tabName ? { tabName: c.tabName } : {}),
        ...(c.note ? { note: c.note } : {}),
      }));
    const sig = JSON.stringify(payload);
    const timer = window.setTimeout(() => {
      if (!active) return;
      if (sig === lastTgConsultationsSigRef.current && tgBotConnectedRef.current) return;
      void fetchTelegramBotStatus().then((st) => {
        if (!active) return;
        tgBotConnectedRef.current = st.connected;
        if (!st.connected) return;
        if (sig === lastTgConsultationsSigRef.current) return;
        lastTgConsultationsSigRef.current = sig;
        void syncTelegramConsultations(payload);
      });
    }, 1200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authStatus, demoMode, localData.consultations]);

  // Активный таймер напоминаний о дедлайнах дневника (аналог Reborn diary-reminders.js)
  useEffect(() => {
    if (!isAuth || !localData.settings.notifyReminders || !localData.settings.notificationsEnabled) {
      return;
    }
    const FIRED_KEY = 'etis_evolved_fired_reminders_v1';
    const checkDeadlines = () => {
      let fired: Record<string, number> = {};
      try {
        fired = JSON.parse(localStorage.getItem(FIRED_KEY) || '{}') as Record<string, number>;
      } catch {
        fired = {};
      }
      const nowMs = Date.now();
      let changed = false;

      for (const note of localData.notes) {
        if (note.done || !note.dueDate || note.dueDate === 'Без срока') continue;
        const m = note.dueDate.match(/(\d{4})-(\d{2})-(\d{2})(?:[\sT]+(\d{2}):(\d{2}))?/);
        if (!m) continue;
        const due = new Date(
          Number(m[1]),
          Number(m[2]) - 1,
          Number(m[3]),
          m[4] ? Number(m[4]) : 9,
          m[5] ? Number(m[5]) : 0,
        );
        const leadMins =
          note.reminder === '0m'
            ? 0
            : note.reminder === '10m'
              ? 10
              : note.reminder === '15m'
                ? 15
                : note.reminder === '30m'
                  ? 30
                  : note.reminder === '1d'
                    ? 1440
                    : 60;
        const diffMins = (due.getTime() - nowMs) / 60_000;
        if (diffMins <= leadMins && diffMins >= -15 && !fired[note.id]) {
          fired[note.id] = nowMs;
          changed = true;
          const isPairReminder = Boolean(note.pairId);
          const pushTitle = isPairReminder ? 'Напоминание о паре' : 'Напоминание о дедлайне';
          const sub = `${note.subject}: ${note.text}`;
          emitPush(pushTitle, sub, 'warning', {
            eyebrow: isPairReminder ? 'РАСПИСАНИЕ' : 'ДНЕВНИК',
            system: !tgBotConnectedRef.current,
            tag: `diary-${note.id}`,
          });
          setLocalData((cur) => ({
            ...cur,
            notificationsHistory: dedupeNotifications([
              {
                id: `rem-${note.id}`,
                title: pushTitle,
                subject: note.subject,
                body: note.text,
                subtitle: sub,
                type: 'warning' as const,
                icon: 'alarm',
                targetUrl: isPairReminder ? '#timetable' : '#diary',
                timestamp: Date.now(),
                read: false,
              },
              ...(cur.notificationsHistory ?? []),
            ]),
          }));
        }
      }

      if (changed) {
        try {
          localStorage.setItem(FIRED_KEY, JSON.stringify(fired));
        } catch {
          // ignore
        }
      }
    };

    checkDeadlines();
    const id = window.setInterval(checkDeadlines, 30_000);
    return () => window.clearInterval(id);
  }, [
    isAuth,
    localData.notes,
    localData.settings.notifyReminders,
    localData.settings.notificationsEnabled,
  ]);

  // Детектор обновления баллов КТ → псевдо-пуш с предметом и дельтой + обновление gradesSnapshot
  useEffect(() => {
    if (!marksQuery.data || marksQuery.isPlaceholderData || demoMode) return;
    const semKey = marksQuery.data.currentSession;
    const semPrefix = `${semKey}:`;

    const fmtNum = (n: number) =>
      Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
    const fmtDelta = (d: number) => (d > 0 ? `+${fmtNum(d)}` : fmtNum(d));

    // Собираем текущий снимок баллов КТ и итогов по предметам
    const nextSnap: Record<string, number | string> = {};
    const nextTotals: Record<string, number> = {};
    const cpMeta = new Map<string, { subject: string; theme: string; maxScore: number }>();

    for (const s of marksQuery.data.subjects) {
      nextTotals[s.name] = s.totalPoints;
      const seenThemes = new Map<string, number>();
      for (const cp of s.checkpoints) {
        const themeKey = cp.theme || '';
        const dupIdx = seenThemes.get(themeKey) ?? 0;
        seenThemes.set(themeKey, dupIdx + 1);
        const snapKey =
          dupIdx === 0 ? `${semPrefix}${s.name}:${themeKey}` : `${semPrefix}${s.name}:${themeKey}#${dupIdx}`;
        cpMeta.set(snapKey, { subject: s.name, theme: cp.theme, maxScore: cp.maxScore });
        if (!cp.isUnknown) {
          nextSnap[snapKey] = cp.isAbsent ? 'н' : cp.points;
        }
      }
    }

    // Берём предыдущий снимок из ref, а при первом заходе — из сохранённого localData.gradesSnapshot
    let prevSnap = prevMarksMapRef.current.get(semKey);
    if (prevSnap === undefined && gradesSnapshotRef.current) {
      const savedForSem: Record<string, number | string> = {};
      for (const [k, v] of Object.entries(gradesSnapshotRef.current)) {
        if (k.startsWith(semPrefix)) savedForSem[k] = v;
      }
      if (Object.keys(savedForSem).length > 0) {
        prevSnap = savedForSem;
      }
    }
    const prevTotals = prevMarksTotalsRef.current.get(semKey);

    if (prevSnap !== undefined) {
      interface GradeChangeItem {
        key: string;
        subject: string;
        shortDetail: string;
        fullLine: string;
        delta: number | null;
      }
      const changes: GradeChangeItem[] = [];
      const changedSubjects = new Set<string>();

      for (const [snapKey, currVal] of Object.entries(nextSnap)) {
        const prevVal = prevSnap[snapKey];
        if (prevVal === currVal) continue;
        const meta = cpMeta.get(snapKey);
        if (!meta) continue;
        const themePrefix = meta.theme ? `${meta.theme}: ` : '';
        const subjectTheme = meta.theme ? `${meta.subject} · ${meta.theme}` : meta.subject;

        if (prevVal === undefined) {
          if (currVal === 'н') {
            changes.push({
              key: snapKey,
              subject: meta.subject,
              shortDetail: `${themePrefix}н (неявка)`,
              fullLine: `${subjectTheme}: н`,
              delta: -1,
            });
          } else if (typeof currVal === 'number') {
            const maxPart = meta.maxScore > 0 ? ` (${fmtNum(currVal)}/${fmtNum(meta.maxScore)})` : '';
            const ptsPart = currVal > 0 ? `+${fmtNum(currVal)} б.` : `${fmtNum(currVal)} б.`;
            changes.push({
              key: snapKey,
              subject: meta.subject,
              shortDetail: `${themePrefix}${ptsPart}${maxPart}`,
              fullLine: `${subjectTheme}: ${ptsPart}${maxPart}`,
              delta: currVal,
            });
          }
          changedSubjects.add(meta.subject);
        } else if (typeof prevVal === 'number' && typeof currVal === 'number') {
          const delta = Math.round((currVal - prevVal) * 10) / 10;
          if (delta === 0) continue;
          const detail = `${fmtNum(prevVal)} → ${fmtNum(currVal)} (${fmtDelta(delta)} б.)`;
          changes.push({
            key: snapKey,
            subject: meta.subject,
            shortDetail: `${themePrefix}${detail}`,
            fullLine: `${subjectTheme}: ${detail}`,
            delta,
          });
          changedSubjects.add(meta.subject);
        } else {
          const detail = `${prevVal} → ${currVal}`;
          changes.push({
            key: snapKey,
            subject: meta.subject,
            shortDetail: `${themePrefix}${detail}`,
            fullLine: `${subjectTheme}: ${detail}`,
            delta: currVal === 'н' ? -1 : typeof currVal === 'number' ? currVal : null,
          });
          changedSubjects.add(meta.subject);
        }
      }

      // Фолбэк: если итоговый балл по предмету изменился без изменения отдельных КТ
      if (prevTotals) {
        for (const [subj, currTotal] of Object.entries(nextTotals)) {
          if (changedSubjects.has(subj)) continue;
          const prevTotal = prevTotals[subj];
          if (typeof prevTotal === 'number' && prevTotal !== currTotal) {
            const delta = Math.round((currTotal - prevTotal) * 10) / 10;
            const detail = `Итого: ${fmtNum(prevTotal)} → ${fmtNum(currTotal)} (${fmtDelta(delta)} б.)`;
            changes.push({
              key: `${semPrefix}total:${subj}`,
              subject: subj,
              shortDetail: detail,
              fullLine: `${subj} · ${detail}`,
              delta,
            });
          }
        }
      }

      if (changes.length > 0 && localData.settings.notifyMarks) {
        const diffSig = changes.map((c) => `${c.key}=${c.fullLine}`).join('|');
        let sigHash = 0x811c9dc5;
        for (let i = 0; i < diffSig.length; i += 1) {
          sigHash ^= diffSig.charCodeAt(i);
          sigHash = Math.imul(sigHash, 0x01000193);
        }
        const marksNotifId = `marks-${semKey}-${(sigHash >>> 0).toString(36)}`;
        const uniqueSubjects = Array.from(new Set(changes.map((c) => c.subject)));
        const hasPositive = changes.some((c) => c.delta !== null && c.delta > 0);
        const hasNegative = changes.some((c) => c.delta !== null && c.delta < 0);
        const notifKind: 'info' | 'success' | 'warning' =
          hasPositive && !hasNegative ? 'success' : hasNegative && !hasPositive ? 'warning' : 'info';

        let notifTitle = 'Обновились баллы';
        let notifSubject: string;
        let notifBody: string;
        let pushTitle: string;
        let pushEyebrow: string;

        if (changes.length === 1) {
          notifSubject = changes[0].subject;
          notifBody = changes[0].shortDetail;
          pushTitle = changes[0].subject;
          pushEyebrow = 'Обновились баллы';
        } else if (uniqueSubjects.length === 1) {
          notifTitle = `Обновились баллы (${changes.length})`;
          notifSubject = uniqueSubjects[0];
          const shown = changes.slice(0, 3).map((c) => c.shortDetail);
          const rest = changes.length - shown.length;
          notifBody = rest > 0 ? `${shown.join('; ')}; и ещё ${rest}` : shown.join('; ');
          pushTitle = uniqueSubjects[0];
          pushEyebrow = notifTitle;
        } else {
          notifTitle = `Обновились баллы (${changes.length})`;
          notifSubject =
            uniqueSubjects.length === 2
              ? `${uniqueSubjects[0]}, ${uniqueSubjects[1]}`
              : `${uniqueSubjects[0]} и ещё ${uniqueSubjects.length - 1}`;
          const shown = changes.slice(0, 3).map((c) => c.fullLine);
          const rest = changes.length - shown.length;
          notifBody = rest > 0 ? `${shown.join('; ')}; и ещё ${rest}` : shown.join('; ');
          pushTitle = notifTitle;
          pushEyebrow = `Семестр ${semKey}`;
        }

        emitPush(pushTitle, notifBody, notifKind, {
          eyebrow: pushEyebrow,
          icon: 'grade',
          system: true,
          tag: `marks-${semKey}`,
        });
        setLocalData((cur) => ({
          ...cur,
          notificationsHistory: dedupeNotifications([
            {
              id: marksNotifId,
              title: notifTitle,
              subject: notifSubject,
              body: notifBody,
              subtitle: notifBody,
              type: notifKind,
              icon: 'grade',
              targetUrl: '#marks',
              timestamp: Date.now(),
              read: false,
            },
            ...(cur.notificationsHistory ?? []),
          ]),
        }));
      }
    }

    prevMarksMapRef.current.set(semKey, nextSnap);
    prevMarksTotalsRef.current.set(semKey, nextTotals);

    // Сохраняем снимок баллов КТ в localData.gradesSnapshot
    if (Object.keys(nextSnap).length > 0) {
      setLocalData((cur) => {
        const merged = { ...(cur.gradesSnapshot ?? {}), ...nextSnap };
        if (Object.keys(merged).length === Object.keys(cur.gradesSnapshot ?? {}).length) {
          const same = Object.entries(nextSnap).every(([k, v]) => cur.gradesSnapshot?.[k] === v);
          if (same) return cur;
        }
        return { ...cur, gradesSnapshot: merged };
      });
    }
  }, [marksQuery.data, marksQuery.isPlaceholderData, demoMode, localData.settings.notifyMarks]);

  useEffect(() => {
    if (!demoMode && student.extraNavLinks && student.extraNavLinks.length > 0) {
      reportUnknownNavLinks(student.extraNavLinks);
    }
  }, [demoMode, student.extraNavLinks]);

  useEffect(() => {
    if (timetableQuery.data?.student) {
      setStudent(timetableQuery.data.student);
    }
    const tt = timetableQuery.data?.timetable;
    if (tt) {
      // Обновляем историю нагрузки по неделям (weeklyPairsHistory для «Мои данные» и облачной синхронизации)
      if (!demoMode) {
        const weekCount = tt.days.reduce((acc, d) => acc + d.pairs.length, 0);
        const wKey = String(tt.week);
        setLocalData((cur) => {
          if (cur.weeklyPairsHistory?.[wKey] === weekCount) return cur;
          return {
            ...cur,
            weeklyPairsHistory: { ...(cur.weeklyPairsHistory ?? {}), [wKey]: weekCount },
          };
        });
      }

      // Определяем реальную актуальную неделю: по датам недели в расписании, либо напрямую от ответа ЕТИС по умолчанию
      const inferred = demoMode ? 12 : inferActualWeekFromTimetable(tt);
      const resolvedActual =
        inferred ??
        (selectedWeek === undefined && !timetableQuery.isFetching ? tt.week : undefined);
      if (resolvedActual !== undefined) {
        setActualCurrentWeek(resolvedActual);
        if (!demoMode) {
          try {
            localStorage.setItem('etis_actual_week', String(resolvedActual));
          } catch {
            // ignore
          }
        }
      }
    }
  }, [timetableQuery.data, timetableQuery.isFetching, selectedWeek, demoMode]);

  // Глобальный перехват 401: бесшовное окно продления сессии поверх вкладки
  useEffect(() => {
    if (authStatus !== 'authenticated' || demoMode) return;
    return onUnauthorized((reason) => {
      setSessionExpired(true);
      setReauthReason(reason);
      setReauthOpen(true);
    });
  }, [authStatus, demoMode]);

  // Умное фоновое продление сессии ЕТИС (keep-alive раз в 10 минут)
  useEffect(() => {
    if (authStatus !== 'authenticated' || sessionExpired || demoMode) return;

    const pingIfIdle = async (idleMs: number) => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (Date.now() - getLastApiActivityAt() < idleMs) return;
      const alive = await keepAliveSession();
      if (!alive) {
        setSessionExpired(true);
        setReauthReason('Сессия ЕТИС истекла');
      }
    };

    const interval = window.setInterval(() => {
      void pingIfIdle(8 * 60 * 1000);
    }, 10 * 60 * 1000);

    const onReturn = () => {
      if (document.visibilityState === 'visible') {
        void pingIfIdle(5 * 60 * 1000);
      }
    };

    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [authStatus, sessionExpired, demoMode]);

  // Фоновая предзагрузка соседних недель, оценок и объявлений для надёжного оффлайн-режима (как ETIS-mobile prefetch)
  const prefetchedOnceRef = useRef(false);
  const prefetchedAllOnceRef = useRef(false);
  useEffect(() => {
    const needFullSync = Boolean(localData.autoPrefetchAll) && !prefetchedAllOnceRef.current;
    if (
      authStatus !== 'authenticated' ||
      demoMode ||
      sessionExpired ||
      !navigator.onLine ||
      (prefetchedOnceRef.current && !needFullSync)
    ) {
      return;
    }
    const tt = timetableQuery.data?.timetable;
    if (!tt || timetableQuery.isFetching) return;
    prefetchedOnceRef.current = true;
    if (localData.autoPrefetchAll) prefetchedAllOnceRef.current = true;

    const firstWeek = tt.weekInfo.first;
    const lastWeek = tt.weekInfo.last;
    const curWeek = tt.week;

    // Если начался новый семестр (изменился firstWeek), чистим устаревший кэш прошлых недель
    const prevFirst = readOfflineCache<number>('semester:firstWeek')?.data;
    if (prevFirst !== undefined && prevFirst !== firstWeek && timetableQuery.data) {
      clearWeekOfflineCache();
      const compactCur = compactTimetableForCache(timetableQuery.data);
      writeOfflineCache(`week:${curWeek}`, compactCur);
      writeOfflineCache('week:current', compactCur);
    }
    writeOfflineCache('semester:firstWeek', firstWeek);

    const timer = window.setTimeout(() => {
      const weeksToCheck: number[] = localData.autoPrefetchAll
        ? Array.from({ length: Math.max(0, lastWeek - firstWeek + 1) }, (_, idx) => firstWeek + idx)
        : [curWeek - 1, curWeek + 1].filter((w) => w >= firstWeek && w <= lastWeek);

      void (async () => {
        for (const w of weeksToCheck) {
          const cached = readOfflineCache(`week:${w}`);
          if (localData.autoPrefetchAll) {
            // При включённом полном кэше догружаем недостающие недели (и свежие соседние)
            const isAdjacent = Math.abs(w - curWeek) <= 1;
            if (cached && (!isAdjacent || Date.now() - cached.updatedAt < 15 * 60 * 1000)) {
              continue;
            }
          } else if (cached && Date.now() - cached.updatedAt < 15 * 60 * 1000) {
            continue;
          }
          try {
            const res = await fetchLiveTimeTable(w);
            writeOfflineCache(`week:${w}`, compactTimetableForCache(res));
            queryClient.setQueryData(['live-timetable', 'live', w], res);
            if (localData.autoPrefetchAll) {
              await new Promise((r) => window.setTimeout(r, 150));
            }
          } catch {
            // silent prefetch error
          }
        }
        const marksCached = readOfflineCache('marks:cur');
        if (!marksCached || Date.now() - marksCached.updatedAt > 15 * 60 * 1000) {
          fetchLiveMarks()
            .then((m) => {
              writeOfflineCache('marks:cur', m);
              queryClient.setQueryData(['live-marks', 'live', undefined], m);
            })
            .catch(() => {});
        }
        const annCached = readOfflineCache('announces');
        if (!annCached || Date.now() - annCached.updatedAt > 15 * 60 * 1000) {
          fetchLiveAnnounces()
            .then((a) => {
              writeOfflineCache('announces', a);
              queryClient.setQueryData(['live-announces', 'live'], a);
            })
            .catch(() => {});
        }
      })();
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [authStatus, demoMode, sessionExpired, timetableQuery.data, timetableQuery.isFetching, localData.autoPrefetchAll, queryClient]);

  // Автообновление подключённых внешних .ics календарей (Google / Apple / Яндекс) раз за сессию
  const extCalsRefreshedRef = useRef(false);
  useEffect(() => {
    const sources = localData.externalCalendars ?? [];
    if (
      authStatus !== 'authenticated' ||
      demoMode ||
      !navigator.onLine ||
      sources.length === 0 ||
      extCalsRefreshedRef.current
    ) {
      return;
    }
    extCalsRefreshedRef.current = true;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      void (async () => {
        for (const src of sources) {
          if (cancelled || !src.url) continue;
          try {
            const rawIcs = await fetchExternalIcs(src.url);
            if (cancelled || !rawIcs) continue;
            const parsed = parseIcsCalendar(rawIcs);
            const tagged = parsed.map((ev) => ({ ...ev, id: `${src.id}:${ev.id}` }));
            setLocalData((prev) => ({
              ...prev,
              externalCalendars: (prev.externalCalendars ?? []).map((c) =>
                c.id === src.id ? { ...c, count: parsed.length } : c,
              ),
              icsEvents: [
                ...prev.icsEvents.filter((ev) => !ev.id.startsWith(`${src.id}:`)),
                ...tagged,
              ],
            }));
          } catch {
            // silent background refresh error
          }
        }
      })();
    }, 2200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authStatus, demoMode, localData.externalCalendars]);

  const updateSettings = (patch: Partial<RebornSettings>) => {
    setLocalData((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleEnterDemo = () => {
    setDemoMode(true);
    setStudent(DEMO_STUDENT);
    setSelectedWeek(12);
    setSelectedTerm(3);
    setActivePage('timetable');
    setAuthStatus('authenticated');
    emitPush('Демо-режим активирован', 'Показаны демонстрационные данные ПГНИУ', 'info');
  };

  const handleLogin = async (username: string, password: string) => {
    const res = await login(username, password, localData.settings.stayLoggedIn !== false);
    setDemoMode(false);
    if (res.student) setStudent(res.student);
    setSessionNotice(null);
    setSessionExpired(false);
    setReauthOpen(false);
    setReauthReason(null);
    setSelectedWeek(undefined);
    setSelectedTerm(undefined);
    const prevStudentName = readOfflineCache<StudentInfo>('student')?.data?.name?.trim();
    const nextStudentName = res.student?.name?.trim();
    if (!prevStudentName || !nextStudentName || prevStudentName !== nextStudentName) {
      clearAllOfflineCache();
    }
    queryClient.clear();
    setAuthStatus('authenticated');
  };

  const handleReauth = async (username: string, password: string) => {
    const res = await login(username, password, localData.settings.stayLoggedIn !== false);
    if (res.student) setStudent(res.student);
    setSessionExpired(false);
    setReauthOpen(false);
    setReauthReason(null);
    await queryClient.refetchQueries({ type: 'active' });
  };

  const handleLogout = async () => {
    if (!demoMode) await logout();
    setDemoMode(false);
    clearAllOfflineCache();
    queryClient.clear();
    setStudent(DEFAULT_STUDENT);
    setSelectedWeek(undefined);
    setSelectedTerm(undefined);
    setSessionExpired(false);
    setReauthOpen(false);
    setReauthReason(null);
    setAuthStatus('unauthenticated');
  };

  const addNote = (note: Omit<DiaryNote, 'id' | 'done' | 'createdAt'>) => {
    setLocalData((prev) => ({
      ...prev,
      notes: [
        {
          ...note,
          id: crypto.randomUUID(),
          done: false,
          createdAt: new Date().toISOString(),
        },
        ...prev.notes,
      ],
    }));
  };

  const updateNote = (id: string, patch: Partial<Omit<DiaryNote, 'id' | 'createdAt'>>) => {
    setLocalData((prev) => ({
      ...prev,
      notes: prev.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    }));
  };

  const upsertPairNote = (
    pair: IPair,
    dayIso: string | undefined,
    text: string,
    dueDate: string,
    details?: string,
    carryOver?: boolean,
    reminder?: string,
  ) => {
    const dayIdx = dayIso ? (new Date(`${dayIso}T12:00:00`).getDay() + 6) % 7 : undefined;
    setLocalData((prev) => {
      const existing = prev.notes.find(
        (n) => !n.done && (n.pairId === pair.id || (n.carryOver && n.subject === pair.subject)),
      );
      if (existing) {
        try {
          const FIRED_KEY = 'etis_evolved_fired_reminders_v1';
          const fired = JSON.parse(localStorage.getItem(FIRED_KEY) || '{}') as Record<string, number>;
          if (fired[existing.id]) {
            delete fired[existing.id];
            localStorage.setItem(FIRED_KEY, JSON.stringify(fired));
          }
        } catch {
          // ignore
        }
        return {
          ...prev,
          notes: prev.notes.map((n) =>
            n.id === existing.id ? { ...n, text, dueDate, details, carryOver, reminder } : n,
          ),
        };
      }
      return {
        ...prev,
        notes: [
          {
            id: crypto.randomUUID(),
            subject: pair.subject,
            pairId: pair.id,
            text,
            details,
            carryOver,
            dueDate,
            reminder,
            week: selectedWeek ?? timetableQuery.data?.timetable.week,
            dayIdx,
            isoDate: dayIso,
            done: false,
            createdAt: new Date().toISOString(),
          },
          ...prev.notes,
        ],
      };
    });
  };

  const toggleNote = (id: string) => {
    setLocalData((prev) => ({
      ...prev,
      notes: prev.notes.map((n) => (n.id === id ? { ...n, done: !n.done } : n)),
    }));
  };

  const deleteNote = (id: string) => {
    setLocalData((prev) => ({
      ...prev,
      notes: prev.notes.filter((n) => n.id !== id),
    }));
  };

  const toggleImportantPair = (pairId: string) => {
    try {
      localStorage.setItem('etis_last_local_mutation_ts', String(Date.now()));
    } catch {
      // ignore
    }
    skipNextAutoPushRef.current = false;
    setLocalData((prev) => {
      const exists = prev.importantPairIds.includes(pairId);
      return {
        ...prev,
        importantPairIds: exists
          ? prev.importantPairIds.filter((id) => id !== pairId)
          : [...prev.importantPairIds, pairId],
      };
    });
  };

  const savePairOverride = (pairId: string, override: PairOverride) => {
    setLocalData((prev) => ({
      ...prev,
      pairOverrides: { ...prev.pairOverrides, [pairId]: override },
    }));
  };

  const resetPairOverride = (pairId: string) => {
    setLocalData((prev) => {
      const next = { ...prev.pairOverrides };
      delete next[pairId];
      return { ...prev, pairOverrides: next };
    });
  };

  const addCustomPair = (item: CustomPairItem) => {
    const withWeek: CustomPairItem = {
      ...item,
      addedWeek: item.addedWeek ?? timetable?.week ?? selectedWeek ?? actualCurrentWeek,
    };
    setLocalData((prev) => ({
      ...prev,
      customPairs: [...prev.customPairs, withWeek],
    }));
  };

  const addConsultation = (item: Omit<ConsultationItem, 'id'>) => {
    setLocalData((prev) => ({
      ...prev,
      consultations: [
        { ...item, isActive: item.isActive ?? true, id: crypto.randomUUID() },
        ...prev.consultations,
      ],
    }));
  };

  const addConsultationsMany = (items: Omit<ConsultationItem, 'id'>[]) => {
    setLocalData((prev) => {
      const existingTabs = new Set(
        prev.consultations.map((c) => c.tabName?.trim() || 'Мой список'),
      );
      const nextHidden = new Set(prev.consultationTabsHidden ?? []);
      for (const item of items) {
        const tab = item.tabName?.trim() || 'Мой список';
        if (!existingTabs.has(tab)) {
          nextHidden.add(tab);
        }
      }
      return {
        ...prev,
        consultations: [
          ...items.map((item) => ({
            ...item,
            isActive: item.isActive ?? false,
            id: crypto.randomUUID(),
          })),
          ...prev.consultations,
        ],
        consultationTabsHidden: Array.from(nextHidden),
      };
    });
  };

  const updateConsultation = (id: string, patch: Partial<Omit<ConsultationItem, 'id'>>) => {
    setLocalData((prev) => ({
      ...prev,
      consultations: prev.consultations.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const deleteConsultation = (id: string) => {
    setLocalData((prev) => ({
      ...prev,
      consultations: prev.consultations.filter((c) => c.id !== id),
    }));
  };

  const renameConsultationTab = (oldName: string, newName: string) => {
    setLocalData((prev) => ({
      ...prev,
      consultations: prev.consultations.map((c) =>
        (c.tabName?.trim() || 'Мой список') === oldName ? { ...c, tabName: newName } : c,
      ),
      consultationTabsHidden: (prev.consultationTabsHidden ?? []).map((t) =>
        t === oldName ? newName : t,
      ),
    }));
  };

  const deleteConsultationTab = (tabName: string) => {
    setLocalData((prev) => ({
      ...prev,
      consultations: prev.consultations.filter(
        (c) => (c.tabName?.trim() || 'Мой список') !== tabName,
      ),
      consultationTabsHidden: (prev.consultationTabsHidden ?? []).filter((t) => t !== tabName),
    }));
  };

  const toggleConsultationTabVisible = (tabName: string, visible: boolean) => {
    setLocalData((prev) => {
      const hidden = prev.consultationTabsHidden ?? [];
      const next = visible
        ? hidden.filter((t) => t !== tabName)
        : Array.from(new Set([...hidden, tabName]));
      return { ...prev, consultationTabsHidden: next };
    });
  };

  const importIcs = (events: ImportedCalendarEvent[]) => {
    setLocalData((prev) => ({
      ...prev,
      icsEvents: [...prev.icsEvents, ...events],
    }));
  };

  const addExternalCalendar = (
    source: ExternalCalendarSource,
    events: ImportedCalendarEvent[],
  ) => {
    const tagged = events.map((ev) => ({
      ...ev,
      id: `${source.id}:${ev.id}`,
    }));
    setLocalData((prev) => ({
      ...prev,
      externalCalendars: [
        ...(prev.externalCalendars ?? []).filter((c) => c.url !== source.url),
        source,
      ],
      icsEvents: [...prev.icsEvents, ...tagged],
    }));
  };

  const removeExternalCalendar = (sourceId: string) => {
    setLocalData((prev) => ({
      ...prev,
      externalCalendars: (prev.externalCalendars ?? []).filter((c) => c.id !== sourceId),
      icsEvents: prev.icsEvents.filter((ev) => !ev.id.startsWith(`${sourceId}:`)),
    }));
  };

  const clearIcs = () => {
    setLocalData((prev) => ({ ...prev, icsEvents: [], externalCalendars: [] }));
  };

  const updateSyncPrefs = (patch: Partial<SyncPreferences>) => {
    setLocalData((prev) => ({
      ...prev,
      syncPreferences: { ...(prev.syncPreferences ?? DEFAULT_SYNC_PREFS), ...patch },
    }));
  };

  const timetable = timetableQuery.data?.timetable;

  const availableSubjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const day of timetable?.days ?? []) {
      for (const p of day.pairs) {
        const clean = p.subject.trim();
        if (clean) map.set(clean.toLowerCase(), clean);
      }
    }
    for (const s of marksQuery.data?.subjects ?? []) {
      const clean = s.name.trim();
      if (clean && !map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
    }
    for (const cp of localData.customPairs) {
      const clean = cp.pair.subject.trim();
      if (clean && !map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
    }
    for (const n of localData.notes) {
      const clean = n.subject.trim();
      if (clean && clean !== 'Общее задание' && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [timetable, marksQuery.data, localData.customPairs, localData.notes]);

  const overallGpa = useMemo(() => {
    const nums = (historyQuery.data ?? []).flatMap((s) =>
      s.grades.map((g) => g.numericValue).filter((v): v is number => typeof v === 'number'),
    );
    if (nums.length === 0) return 0;
    return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
  }, [historyQuery.data]);

  const searchItems = useMemo(() => {
    const list: GlobalSearchItem[] = [];

    for (const sec of SEARCHABLE_SECTIONS) {
      list.push({
        id: `sec:${sec.id}`,
        iconKey: sec.id,
        kind: 'Раздел',
        title: sec.title,
        subtitle: sec.subtitle,
        onSelect: () => setActivePage(sec.id),
      });
    }

    list.push(
      {
        id: 'tool:settings',
        iconKey: 'settings',
        kind: 'Инструмент',
        title: 'Настройки ЕТИС EVOLVED',
        subtitle: 'Тема, акцентные цвета, окна, скрытие дней, оценки',
        onSelect: () => setSettingsOpen(true),
      },
      {
        id: 'tool:diary',
        iconKey: 'diary',
        kind: 'Инструмент',
        title: 'Дневник и дедлайны',
        subtitle: 'Домашние задания, заметки и напоминания по парам',
        onSelect: () => setDiaryOpen(true),
      },
      {
        id: 'tool:bells',
        iconKey: 'bells',
        kind: 'Инструмент',
        title: 'Расписание звонков ПГНИУ',
        subtitle: 'Университет, Лицей, Лыжная база',
        onSelect: () => setTimetableModal('bells'),
      },
      {
        id: 'tool:consultations',
        iconKey: 'consultations',
        kind: 'Инструмент',
        title: 'Консультации кафедр',
        subtitle: 'Импорт DOCX и личный список',
        onSelect: () => setTimetableModal('consultations'),
      },
    );

    for (const day of timetable?.days ?? []) {
      for (const pair of day.pairs) {
        list.push({
          id: `pair:${day.weekday}:${pair.id}`,
          kind: 'Пара',
          title: pair.subject,
          subtitle: `${day.weekday}, ${pair.timeStart} · ${pair.teacher}`,
          onSelect: () => setActivePage('timetable'),
        });
      }
    }

    for (const subj of marksQuery.data?.subjects ?? []) {
      list.push({
        id: `subj:${subj.id}`,
        iconKey: 'marks',
        kind: 'Предмет',
        title: subj.name,
        subtitle: `Оценки в семестре · ${subj.totalPoints} / ${subj.maxPoints > 0 ? subj.maxPoints : 100}`,
        onSelect: () => setActivePage('marks'),
      });
    }

    for (const sem of historyQuery.data ?? []) {
      for (const g of sem.grades) {
        list.push({
          id: `grade:${sem.id}:${g.id}`,
          kind: 'Оценка',
          title: g.subject,
          subtitle: `${sem.title} · ${g.grade}`,
          onSelect: () => setActivePage('marks'),
        });
      }
    }

    for (const note of localData.notes) {
      list.push({
        id: `note:${note.id}`,
        kind: 'Дневник',
        title: note.text,
        subtitle: `${note.subject} · ${note.dueDate}`,
        onSelect: () => setDiaryOpen(true),
      });
    }

    return list;
  }, [timetable, marksQuery.data, historyQuery.data, localData.notes]);

  if (authStatus === 'checking') {
    return (
      <I18nProvider
        lang={localData.settings.language ?? 'ru'}
        showOriginalInParens={localData.settings.showOriginalInParens !== false}
        onChangeLang={(language) => updateSettings({ language })}
        onChangeShowOriginal={(showOriginalInParens) => updateSettings({ showOriginalInParens })}
      >
        <div className="auth-loading-screen">
          <img
            src="/bear-logo.png"
            alt="ETIS EVOLVED"
            className="bear-logo-img"
            style={{ width: 52, height: 52 }}
          />
          <div className="muted">{loadingPhrase}</div>
        </div>
      </I18nProvider>
    );
  }

  if (authStatus === 'unauthenticated') {
    return (
      <I18nProvider
        lang={localData.settings.language ?? 'ru'}
        showOriginalInParens={localData.settings.showOriginalInParens !== false}
        onChangeLang={(language) => updateSettings({ language })}
        onChangeShowOriginal={(showOriginalInParens) => updateSettings({ showOriginalInParens })}
      >
        <LoginPage
          onLogin={handleLogin}
          onEnterDemo={handleEnterDemo}
          onOpenGuestSearch={() => setGuestSearchOpen(true)}
          sessionNotice={sessionNotice}
        />
        {guestSearchOpen && (
          <Suspense fallback={null}>
            <GlobalSearchModal
              items={[]}
              guestOnly
              onClose={() => setGuestSearchOpen(false)}
            />
          </Suspense>
        )}
      </I18nProvider>
    );
  }

  const dedupedNotificationsHistory = dedupeNotifications(localData.notificationsHistory ?? []);
  // Красная точка у колокольчика НЕ должна загораться от новых объявлений и оценок
  const unreadHistoryCount = dedupedNotificationsHistory.filter((n) => {
    if (n.read) return false;
    const isAnnounceOrMarks =
      n.id.startsWith('ann-') ||
      n.id.startsWith('marks-') ||
      n.targetUrl === '#announces' ||
      n.targetUrl === '#marks' ||
      n.title === 'Объявление' ||
      n.title === 'Обновились баллы в семестре';
    return !isAnnounceOrMarks;
  }).length;
  const unreadCount = unreadHistoryCount;

  const activePairNote = activePair
    ? localData.notes.find(
        (n) =>
          !n.done &&
          (n.pairId === activePair.pair.id ||
            (n.carryOver && n.subject === activePair.pair.subject)),
      )
    : undefined;

  const messagesLoading =
    activePage === 'announces' ? announcesQuery.isLoading : messagesQuery.isLoading;

  return (
    <I18nProvider
      lang={localData.settings.language ?? 'ru'}
      showOriginalInParens={localData.settings.showOriginalInParens !== false}
      onChangeLang={(language) => updateSettings({ language })}
      onChangeShowOriginal={(showOriginalInParens) => updateSettings({ showOriginalInParens })}
    >
    <div className="reborn-layout">
      <Sidebar
        activePage={activePage}
        onSelectPage={(page) => {
          setActiveSubjectPair(null);
          setActiveThemeRef(null);
          setActiveSectionSubjectRef(null);
          setActiveEvalRef(null);
          setActivePage(page);
        }}
        onOpenSearch={(fromDrawer) => {
          setSearchFromDrawer(Boolean(fromDrawer));
          setSearchOpen(true);
        }}
        onOpenNotifications={(fromDrawer) => {
          setModalFromDrawer(Boolean(fromDrawer));
          setNotificationsOpen(true);
        }}
        onOpenSettings={(fromDrawer) => {
          setModalFromDrawer(Boolean(fromDrawer));
          setModalSubTab(null);
          setDiaryOpen(false);
          setSettingsOpen(true);
        }}
        onOpenProfile={(fromDrawer) => {
          setModalFromDrawer(Boolean(fromDrawer));
          setModalSubTab('profile');
          setDiaryOpen(false);
          setSettingsOpen(true);
        }}
        onOpenDiary={(fromDrawer) => {
          setModalFromDrawer(Boolean(fromDrawer));
          setModalSubTab(null);
          setSettingsOpen(false);
          setDiaryOpen(true);
        }}
        onOpenLogin={() => {
          setDemoMode(false);
          setAuthStatus('unauthenticated');
        }}
        onLogout={handleLogout}
        demoMode={demoMode}
        student={student}
        unreadCount={unreadCount}
        mobileDrawerOpen={mobileDrawerOpen}
        onToggleMobileDrawer={(open) => {
          setMobileDrawerOpen(open);
          if (!open) setMobileFolderId(null);
        }}
        mobileFolderId={mobileFolderId}
        onChangeMobileFolder={setMobileFolderId}
        activeModal={
          settingsOpen ? 'settings' : diaryOpen ? 'diary' : null
        }
        onCloseActiveModal={() => {
          setSettingsOpen(false);
          setDiaryOpen(false);
          setModalSubTab(null);
          setModalFromDrawer(false);
        }}
      />

      <main className="reborn-main">
        {(isOffline || etisUnavailable) && (
          <div className="offline-banner">
            <WifiSlash size={17} weight="bold" />
            <span>
              {isOffline
                ? 'Нет подключения к интернету — отображаются данные из оффлайн-кэша'
                : 'ЕТИС временно недоступен — показаны сохранённые данные из кэша'}
            </span>
            {!isOffline && etisUnavailable && (
              <button
                type="button"
                className="btn-soft-accent"
                style={{ padding: '4px 12px', fontSize: '0.8rem', marginLeft: 'auto' }}
                onClick={() => {
                  setEtisUnavailable(false);
                  void queryClient.invalidateQueries();
                }}
              >
                Повторить
              </button>
            )}
          </div>
        )}

        {demoMode && (
          <div className="demo-banner">
            <span>Демо-режим ЕТИС EVOLVED (тестовые данные ПГНИУ)</span>
            <button
              type="button"
              className="demo-exit-btn"
              onClick={() => {
                setDemoMode(false);
                setAuthStatus('unauthenticated');
              }}
            >
              Войти в свой ЕТИС
            </button>
          </div>
        )}

        <Suspense fallback={<MarksSkeletonList />}>
        {activeEvalRef && (
          <QuestionnaireFormView
            url={activeEvalRef.url}
            title={activeEvalRef.title}
            subtitle={activeEvalRef.subtitle}
            demoMode={demoMode}
            onBack={() => setActiveEvalRef(null)}
          />
        )}

        {!activeEvalRef && activePage === 'timetable' && activeSubjectPair && (
          <SubjectPageView
            pair={activeSubjectPair}
            timetable={timetable}
            demoMode={demoMode}
            onOpenEval={(url, title, subtitle) => setActiveEvalRef({ url, title, subtitle })}
            onThemeChange={setActiveUmkTheme}
            popThemeSignal={umkPopSignal}
            onBack={() => {
              setActiveUmkTheme(null);
              setActiveSubjectPair(null);
            }}
          />
        )}

        {!activeEvalRef && activePage === 'timetable' && activeSubTab === 'detail' && (
          <ScheduleDetailPage
            initialWeek={selectedWeek ?? timetable?.week ?? actualCurrentWeek ?? 1}
            firstWeek={timetable?.weekInfo.first ?? 1}
            lastWeek={timetable?.weekInfo.last ?? 47}
            timetable={timetable}
            demoMode={demoMode}
            onBack={() => setActiveSubTab(null)}
          />
        )}

        {!activeEvalRef && activePage === 'timetable' && activeSubTab !== 'detail' && !activeSubjectPair && (
          <>
            {!timetable && timetableQuery.isLoading && <TimetableSkeletonList />}
            {!timetable && timetableQuery.error && (
              <div className="reborn-card">
                Не удалось загрузить расписание: {(timetableQuery.error as Error).message}
              </div>
            )}
            {timetable && (
              <TimetableView
                timetable={timetable}
                selectedWeek={selectedWeek ?? timetable.week}
                actualCurrentWeek={
                  demoMode
                    ? 12
                    : (inferActualWeekFromTimetable(timetable) ?? actualCurrentWeek)
                }
                onSelectWeek={setSelectedWeek}
                isWeekFetching={timetableQuery.isFetching}
                settings={localData.settings}
                onUpdateSettings={updateSettings}
                notes={localData.notes}
                customPairs={localData.customPairs}
                icsEvents={localData.icsEvents}
                consultations={localData.consultations}
                consultationTabsHidden={localData.consultationTabsHidden ?? []}
                pairOverrides={localData.pairOverrides}
                importantPairIds={localData.importantPairIds}
                onToggleImportantPair={toggleImportantPair}
                onOpenTimetableModal={(modal, weekday) => {
                  if (modal === 'detailed') {
                    setActiveSubTab('detail');
                    return;
                  }
                  setShareScope(weekday);
                  setTimetableModal(modal);
                }}
                onOpenPairModal={(pair, dayIso) => setActivePair({ pair, dayIso })}
                onOpenSubjectInfo={(pair) => setActiveSubjectPair(pair)}
                onOpenTeacherTimetable={(name) => setTeacherTtName(name)}
                onOpenAudienceTimetable={(aud, bld) =>
                  setAudienceTt({ audience: aud, building: bld })
                }
                onOpenEval={(url, title, subtitle) => setActiveEvalRef({ url, title, subtitle })}
              />
            )}
          </>
        )}

        {!activeEvalRef && activePage === 'marks' && activeThemeRef && (
          <SubjectPageView
            initialHref={activeThemeRef.href}
            initialTitle={activeThemeRef.title}
            timetable={timetable}
            demoMode={demoMode}
            onOpenEval={(url, title, subtitle) => setActiveEvalRef({ url, title, subtitle })}
            onBack={() => setActiveThemeRef(null)}
          />
        )}

        {!activeEvalRef && activePage === 'marks' && !activeThemeRef && (
          <>
            {!marksQuery.data && marksQuery.isLoading && <MarksSkeletonList />}
            {!marksQuery.data && marksQuery.error && (
              <div className="reborn-card">
                Не удалось загрузить оценки: {(marksQuery.error as Error).message}
              </div>
            )}
            {marksQuery.data && (
              <MarksView
                marks={marksQuery.data}
                history={historyQuery.data ?? []}
                historyLoading={historyQuery.isLoading}
                semesterLoading={marksQuery.isFetching && marksQuery.isPlaceholderData}
                selectedTerm={selectedTerm ?? marksQuery.data.currentSession}
                onSelectTerm={setSelectedTerm}
                activeSubTab={
                  activeSubTab === 'sessions' ||
                  activeSubTab === 'semester' ||
                  activeSubTab === 'rating' ||
                  activeSubTab === 'diploma'
                    ? activeSubTab
                    : 'semester'
                }
                onSubTabChange={(tab) => setActiveSubTab(tab)}
                onOpenTheme={(href, title) => setActiveThemeRef({ href, title })}
                onDiplomaGpaLoaded={(val) =>
                  setLocalData((prev) => (prev.diplomaGpa === val ? prev : { ...prev, diplomaGpa: val }))
                }
                settings={localData.settings}
                demoMode={demoMode}
              />
            )}
          </>
        )}

        {!activeEvalRef && activePage !== 'timetable' && activePage !== 'marks' && activeSectionSubjectRef && (
          <SubjectPageView
            initialHref={activeSectionSubjectRef.href}
            initialTitle={activeSectionSubjectRef.title}
            timetable={timetable}
            demoMode={demoMode}
            onOpenEval={(url, title, subtitle) => setActiveEvalRef({ url, title, subtitle })}
            onThemeChange={setActiveUmkTheme}
            popThemeSignal={umkPopSignal}
            onBack={() => {
              setActiveUmkTheme(null);
              setActiveSectionSubjectRef(null);
            }}
          />
        )}

        {!activeEvalRef && activePage !== 'timetable' && activePage !== 'marks' && !activeSectionSubjectRef && (
          <SectionsView
            key={activePage}
            page={activePage}
            activeSubTab={activeSubTab}
            onSubTabChange={(sub) => setActiveSubTab(sub)}
            messagesPage={messagesQuery.data}
            announces={announcesQuery.data ?? []}
            messagesLoading={messagesLoading}
            messagesPageNum={messagesPageNum}
            onSelectMessagesPage={setMessagesPageNum}
            onRefreshMessages={() => {
              void messagesQuery.refetch();
            }}
            onPersonalRecordSwitched={(nextStudent) => {
              if (nextStudent) setStudent(nextStudent);
            }}
            onOpenSubject={(href, title) => setActiveSectionSubjectRef({ href, title })}
            onOpenEval={(url, title, subtitle) => setActiveEvalRef({ url, title, subtitle })}
            onOpenTeacherTimetable={(name) => setTeacherTtName(name)}
            onAddCustomPair={addCustomPair}
            onAddNote={addNote}
            settings={localData.settings}
            consultations={localData.consultations}
            onImportConsultations={(items) => addConsultationsMany(items)}
            demoMode={demoMode}
          />
        )}
        </Suspense>
      </main>

      <Suspense fallback={null}>
      {activePair && (
        <PairModal
          pair={activePair.pair}
          dayIso={activePair.dayIso}
          isImportant={localData.importantPairIds.includes(activePair.pair.id)}
          onToggleImportant={() => toggleImportantPair(activePair.pair.id)}
          existingNote={activePairNote}
          existingOverride={localData.pairOverrides[activePair.pair.id]}
          onSaveNote={(text, dueDate, details, carryOver, reminder) =>
            upsertPairNote(activePair.pair, activePair.dayIso, text, dueDate, details, carryOver, reminder)
          }
          onDeleteNote={deleteNote}
          onSaveOverride={(ov) => savePairOverride(activePair.pair.id, ov)}
          onResetOverride={() => resetPairOverride(activePair.pair.id)}
          onDeleteCustomPair={
            localData.customPairs.some((c) => c.pair.id === activePair.pair.id)
              ? () => {
                  const idToDelete = activePair.pair.id;
                  setLocalData((prev) => {
                    const nextOverrides = { ...prev.pairOverrides };
                    delete nextOverrides[idToDelete];
                    return {
                      ...prev,
                      customPairs: prev.customPairs.filter((c) => c.pair.id !== idToDelete),
                      pairOverrides: nextOverrides,
                      importantPairIds: prev.importantPairIds.filter((pid) => pid !== idToDelete),
                    };
                  });
                  setActivePair(null);
                  emitPush('Своя пара удалена');
                }
              : undefined
          }
          onClose={() => setActivePair(null)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          localData={localData}
          appConfig={appConfig}
          profileProps={{
            student,
            localData,
            marksCount: (historyQuery.data ?? []).reduce((acc, s) => acc + s.grades.length, 0),
            overallGpa,
            appConfig,
            demoMode,
            weekRange: timetable
              ? { first: timetable.weekInfo.first, last: timetable.weekInfo.last }
              : undefined,
            onAppConfigUpdated: setAppConfig,
            onClearNotes: () => setLocalData((prev) => ({ ...prev, notes: [] })),
            onClearCustomPairs: () => setLocalData((prev) => ({ ...prev, customPairs: [] })),
            onToggleSync: (enabled) =>
              setLocalData((prev) => ({
                ...prev,
                syncEnabled: enabled,
                recoveryKey: enabled ? prev.recoveryKey || generateRecoveryKey() : '',
                cloudCounts: enabled ? prev.cloudCounts : {},
              })),
            onUpdateSyncPrefs: updateSyncPrefs,
            onRegenerateKey: () =>
              setLocalData((prev) => ({ ...prev, recoveryKey: generateRecoveryKey() })),
            onMarkEncrypted: () =>
              setLocalData((prev) => ({ ...prev, usedEncryption: true })),
            onRestoreData: (restored) => setLocalData(restored),
          }}
          initialSection={
            activePage === 'timetable'
              ? 'timetable'
              : activePage === 'marks'
                ? 'marks'
                : 'general'
          }
          activeSubTab={modalSubTab}
          onSubTabChange={setModalSubTab}
          onUpdateSettings={updateSettings}
          onRestoreData={setLocalData}
          onOpenFeedback={() => {
            setSettingsOpen(false);
            setTimetableModal('feedback');
          }}
          onBackToDrawer={
            modalFromDrawer
              ? () => {
                  setSettingsOpen(false);
                  setModalFromDrawer(false);
                  setMobileDrawerOpen(true);
                }
              : undefined
          }
          onClose={() => {
            setSettingsOpen(false);
            setModalFromDrawer(false);
          }}
        />
      )}

      {diaryOpen && (
        <DiaryModal
          notes={localData.notes}
          currentWeek={
            (demoMode ? 12 : inferActualWeekFromTimetable(timetable)) ??
            actualCurrentWeek ??
            selectedWeek ??
            timetable?.week ??
            1
          }
          firstWeek={timetable?.weekInfo.first ?? 1}
          lastWeek={timetable?.weekInfo.last ?? 18}
          dateRange={timetable?.dateRange ?? ''}
          availableSubjects={availableSubjects}
          onAddNote={addNote}
          onUpdateNote={updateNote}
          onToggleNote={toggleNote}
          onDeleteNote={deleteNote}
          activeSubTab={modalSubTab}
          onSubTabChange={setModalSubTab}
          onBackToDrawer={
            modalFromDrawer
              ? () => {
                  setDiaryOpen(false);
                  setModalFromDrawer(false);
                  setMobileDrawerOpen(true);
                }
              : undefined
          }
          onClose={() => {
            setDiaryOpen(false);
            setModalFromDrawer(false);
          }}
        />
      )}

      {searchOpen && (
        <GlobalSearchModal
          items={searchItems}
          currentWeek={actualCurrentWeek ?? selectedWeek}
          onBack={
            searchFromDrawer
              ? () => {
                  setSearchOpen(false);
                  setSearchFromDrawer(false);
                  setMobileDrawerOpen(true);
                }
              : undefined
          }
          onClose={() => {
            setSearchOpen(false);
            setSearchFromDrawer(false);
          }}
        />
      )}

      {notificationsOpen && (
        <NotificationsModal
          notifications={dedupedNotificationsHistory}
          onMarkAllRead={() =>
            setLocalData((cur) => ({
              ...cur,
              notificationsHistory: dedupeNotifications(cur.notificationsHistory ?? []).map((n) => ({
                ...n,
                read: true,
              })),
            }))
          }
          onSelectNotification={(item) => {
            const target = item.targetUrl ?? '';
            if (target === '#diary') {
              setDiaryOpen(true);
            } else if (target === '#settings' || target === '#guide') {
              setSettingsOpen(true);
            } else if (target === '#announces' || target.includes('announces')) {
              setActivePage('announces');
            } else if (target === '#messages' || target.includes('messages')) {
              setActivePage('messages');
            } else if (target.includes('signs') || target.includes('marks')) {
              setActivePage('marks');
            } else if (target.includes('timetable')) {
              setActivePage('timetable');
            }
          }}
          onBackToDrawer={
            modalFromDrawer
              ? () => {
                  setNotificationsOpen(false);
                  setModalFromDrawer(false);
                  setMobileDrawerOpen(true);
                }
              : undefined
          }
          onClose={() => {
            setNotificationsOpen(false);
            setModalFromDrawer(false);
          }}
        />
      )}

      {timetableModal === 'custom-pair' && (
        <CustomPairModal
          initialWeekday={shareScope}
          onAdd={addCustomPair}
          onClose={() => setTimetableModal(null)}
        />
      )}

      {timetableModal === 'consultations' && (
        <ConsultationsModal
          timetable={timetable}
          consultations={localData.consultations}
          hiddenTabs={localData.consultationTabsHidden ?? []}
          onAdd={addConsultation}
          onAddMany={addConsultationsMany}
          onUpdate={updateConsultation}
          onDelete={deleteConsultation}
          onRenameTab={renameConsultationTab}
          onDeleteTab={deleteConsultationTab}
          onToggleTabVisible={toggleConsultationTabVisible}
          onOpenAnnounces={() => {
            setTimetableModal(null);
            setActivePage('announces');
          }}
          onClose={() => setTimetableModal(null)}
        />
      )}

      {timetableModal === 'sync' && timetable && (
        <CalendarSyncModal
          timetable={timetable}
          existingCount={localData.icsEvents.length}
          externalCalendars={localData.externalCalendars ?? []}
          onImport={importIcs}
          onAddCalendarUrl={addExternalCalendar}
          onRemoveCalendarUrl={removeExternalCalendar}
          onClear={clearIcs}
          onClose={() => setTimetableModal(null)}
        />
      )}

      {timetableModal === 'summary' && timetable && (
        <WeeklySummaryModal timetable={timetable} onClose={() => setTimetableModal(null)} />
      )}

      {timetableModal === 'share' && timetable && (
        <ShareScheduleModal
          timetable={timetable}
          initialScope={shareScope}
          settings={localData.settings}
          customPairs={localData.customPairs}
          icsEvents={localData.icsEvents}
          consultations={localData.consultations}
          consultationTabsHidden={localData.consultationTabsHidden ?? []}
          pairOverrides={localData.pairOverrides}
          onClose={() => setTimetableModal(null)}
        />
      )}

      {timetableModal === 'detailed' && timetable && (
        <DetailedScheduleModal timetable={timetable} onClose={() => setTimetableModal(null)} />
      )}

      {timetableModal === 'bells' && (
        <BellScheduleModal onClose={() => setTimetableModal(null)} />
      )}

      {timetableModal === 'feedback' && (
        <FeedbackModal onClose={() => setTimetableModal(null)} />
      )}

      {teacherTtName && (
        <TeacherTimetableModal
          teacherName={teacherTtName}
          initialWeek={selectedWeek ?? timetable?.week ?? 1}
          settings={localData.settings}
          onClose={() => setTeacherTtName(null)}
        />
      )}

      {audienceTt && (
        <AudienceTimetableModal
          audience={audienceTt.audience}
          building={audienceTt.building}
          initialWeek={selectedWeek ?? timetable?.week ?? 1}
          settings={localData.settings}
          onClose={() => setAudienceTt(null)}
        />
      )}

      {/* Всплывающие псевдо-пуши сверху 1-в-1 с ЕТИС REBORN */}
      {toasts.length > 0 && (
        <div className="reborn-toast-stack" aria-live="polite">
          {toasts.map((t) => {
            const defaultEyebrow =
              t.kind === 'success'
                ? 'УСПЕШНО'
                : t.kind === 'warning'
                  ? 'ВНИМАНИЕ'
                  : t.kind === 'error'
                    ? 'ОШИБКА'
                    : 'УВЕДОМЛЕНИЕ';
            const renderToastIcon = () => {
              switch (t.icon) {
                case 'calendar':
                  return <CalendarCheck size={23} weight="duotone" />;
                case 'campaign':
                case 'announcement':
                  return <Megaphone size={23} weight="duotone" />;
                case 'auto_awesome':
                  return <Sparkle size={23} weight="duotone" />;
                case 'school':
                case 'grade':
                  return <ChartLineUp size={23} weight="duotone" />;
                case 'alarm':
                  return <Alarm size={23} weight="duotone" />;
                case 'sync':
                  return <ArrowsClockwise size={23} weight="duotone" />;
                default:
                  if (t.kind === 'success') return <CheckCircle size={23} weight="duotone" />;
                  if (t.kind === 'warning') return <Alarm size={23} weight="duotone" />;
                  if (t.kind === 'error') return <WarningCircle size={23} weight="duotone" />;
                  return <Bell size={23} weight="duotone" />;
              }
            };
            return (
              <div
                key={t.id}
                className={`reborn-toast ${t.kind}`}
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                title="Нажмите, чтобы скрыть"
              >
                <span className="reborn-toast-icon-box">{renderToastIcon()}</span>
                <div className="reborn-toast-body">
                  <div className="reborn-toast-eyebrow">{t.eyebrow || defaultEyebrow}</div>
                  <div className="reborn-toast-title">{t.title}</div>
                  {t.subtitle && <div className="reborn-toast-sub">{t.subtitle}</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {sessionExpired && !reauthOpen && !demoMode && (
        <div className="reauth-floating-bar">
          <span>Сессия ЕТИС истекла</span>
          <button
            type="button"
            className="reauth-floating-btn"
            onClick={() => setReauthOpen(true)}
          >
            Войти
          </button>
        </div>
      )}

      {reauthOpen && (
        <ReauthModal
          open={reauthOpen}
          reason={reauthReason}
          onReauth={handleReauth}
          onLogout={handleLogout}
          onClose={() => setReauthOpen(false)}
        />
      )}

      <DocumentReaderModal />
      </Suspense>
    </div>
    </I18nProvider>
  );
}
