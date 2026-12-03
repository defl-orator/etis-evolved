import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, WifiSlash } from '@phosphor-icons/react';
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
  fetchLiveAnnounces,
  fetchLiveMarks,
  fetchLiveMarksHistory,
  fetchLiveMessagesPage,
  fetchLiveTimeTable,
  getLastApiActivityAt,
  keepAliveSession,
  login,
  logout,
  onUnauthorized,
} from './api/client';
import { applyVisualSettings } from './features/theme';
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
import type { ImportedCalendarEvent } from './features/ics';
import {
  clearAllOfflineCache,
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
import { getLastCloudSyncTs, pullCloudSync, pushCloudSync } from './features/cloudSync';
import { LoginPage } from './components/LoginPage';
import { GlobalSearchModal, type GlobalSearchItem } from './components/GlobalSearchModal';
import { Sidebar, type PageId } from './components/Sidebar';
import { TimetableView, type TimetableModalType } from './components/TimetableView';
import { MarksView } from './components/MarksView';
import { SectionsView } from './components/SectionsView';
import {
  CustomPairModal,
  NotificationsModal,
  PairModal,
  SettingsModal,
} from './components/Modals';
import {
  BellScheduleModal,
  CalendarSyncModal,
  ConsultationsModal,
  DetailedScheduleModal,
  FeedbackModal,
  ShareScheduleModal,
  WeeklySummaryModal,
} from './components/TimetableModals';
import { SubjectPageView } from './components/SubjectPageView';
import { QuestionnaireFormView } from './components/RecordsSections';
import { DiaryModal, ProfileModal } from './components/ProfileDiaryModals';
import { ReauthModal } from './components/ReauthModal';
import { MarksSkeletonList, TimetableSkeletonList } from './components/Skeletons';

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

export function App() {
  const queryClient = useQueryClient();

  const [authStatus, setAuthStatus] = useState<'checking' | 'authenticated' | 'unauthenticated'>('checking');
  const [demoMode, setDemoMode] = useState(false);
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthReason, setReauthReason] = useState<string | null>(null);
  const [student, setStudent] = useState<StudentInfo>(DEFAULT_STUDENT);

  const [activePage, setActivePage] = useState<PageId>('timetable');
  const [selectedWeek, setSelectedWeek] = useState<number | undefined>(undefined);
  const [actualCurrentWeek, setActualCurrentWeek] = useState<number | undefined>(() => {
    const raw = localStorage.getItem('etis_actual_week');
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    return Number.isFinite(parsed) ? parsed : undefined;
  });
  const [selectedTerm, setSelectedTerm] = useState<number | undefined>(undefined);
  const [messagesPageNum, setMessagesPageNum] = useState(1);
  const [localData, setLocalData] = useState<RebornLocalData>(loadLocalData);
  const [toasts, setToasts] = useState<PushToast[]>([]);

  // Modals & mobile drawer
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [diaryOpen, setDiaryOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFromDrawer, setSearchFromDrawer] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [guestSearchOpen, setGuestSearchOpen] = useState(false);
  const [timetableModal, setTimetableModal] = useState<TimetableModalType | null>(null);
  const [shareScope, setShareScope] = useState<string | undefined>(undefined);
  const [activePair, setActivePair] = useState<{ pair: IPair; dayIso?: string } | null>(null);
  const [activeSubjectPair, setActiveSubjectPair] = useState<IPair | null>(null);
  const [activeThemeRef, setActiveThemeRef] = useState<{ href: string; title: string } | null>(null);
  const [activeSectionSubjectRef, setActiveSectionSubjectRef] = useState<{ href: string; title: string } | null>(null);
  const [activeEvalRef, setActiveEvalRef] = useState<{ url: string; title: string; subtitle?: string } | null>(null);
  const [modalFromDrawer, setModalFromDrawer] = useState(false);

  const prevMarksSignatureRef = useRef<Map<number, string>>(new Map());
  const skipNextAutoPushRef = useRef(true);
  const initialCloudPulledRef = useRef(false);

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
      }, 3800);
    });
  }, [localData.settings.notificationsEnabled]);

  useEffect(() => {
    let active = true;
    checkAuth()
      .then((res) => {
        if (!active) return;
        if (res?.student) {
          setStudent(res.student);
          setAuthStatus('authenticated');
        } else {
          setAuthStatus('unauthenticated');
        }
      })
      .catch(() => {
        if (!active) return;
        // Если нет интернета, но есть кэшированное расписание — даём войти в оффлайн-просмотр
        const cachedStudent = readOfflineCache<StudentInfo>('student')?.data;
        if (!navigator.onLine && cachedStudent) {
          setStudent(cachedStudent);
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

  // Авто-подгрузка более свежих зашифрованных данных из Cloudflare KV при старте
  useEffect(() => {
    if (authStatus !== 'authenticated' || demoMode || !localData.syncEnabled || initialCloudPulledRef.current) {
      return;
    }
    initialCloudPulledRef.current = true;
    const lastLocalTs = getLastCloudSyncTs();
    pullCloudSync(localData.recoveryKey, localData)
      .then((res) => {
        if (res.exists && res.payload && (res.updatedAt ?? 0) > lastLocalTs) {
          skipNextAutoPushRef.current = true;
          setLocalData((prev) => ({
            ...prev,
            ...res.payload!,
            usedEncryption: true,
          }));
        }
      })
      .catch(() => {
        // silent offline fallback
      });
  }, [authStatus, demoMode, localData.syncEnabled, localData.recoveryKey]);

  // Фоновая тихая E2EE-выгрузка в Cloudflare KV с дебаунсом 3.5 сек при изменении данных
  useEffect(() => {
    if (authStatus !== 'authenticated' || demoMode || !localData.syncEnabled || !navigator.onLine) {
      return;
    }
    if (skipNextAutoPushRef.current) {
      skipNextAutoPushRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void pushCloudSync(localData).catch(() => {});
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [authStatus, demoMode, localData]);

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
          setProfileOpen((prev) => !prev);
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
        setProfileOpen(false);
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
      const res = await fetchLiveTimeTable(selectedWeek);
      writeOfflineCache(`week:${res.timetable.week}`, res);
      writeOfflineCache('week:latest', res);
      writeOfflineCache('student', res.student);
      return res;
    },
    initialData: () => {
      if (demoMode) return buildDemoTimetable(selectedWeek ?? 12);
      const key = selectedWeek !== undefined ? `week:${selectedWeek}` : 'week:latest';
      return readOfflineCache<{ timetable: ITimeTable; student: StudentInfo }>(key)?.data;
    },
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 15,
    enabled: isAuth,
  });

  const marksQuery = useQuery({
    queryKey: ['live-marks', demoMode ? 'demo' : 'live', selectedTerm],
    queryFn: async () => {
      if (demoMode) return DEMO_MARKS;
      const res = await fetchLiveMarks(selectedTerm);
      writeOfflineCache(`marks:${selectedTerm ?? 'cur'}`, res);
      return res;
    },
    initialData: () =>
      demoMode
        ? DEMO_MARKS
        : readOfflineCache<ISessionMarks>(`marks:${selectedTerm ?? 'cur'}`)?.data,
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
    enabled: isAuth && (activePage === 'marks' || profileOpen || searchOpen),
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
    enabled: isAuth && activePage === 'messages',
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
    enabled: isAuth && activePage === 'announces',
  });

  // Детектор обновления баллов КТ → псевдо-пуш (сравниваем только внутри ОДНОГО и того же семестра!)
  useEffect(() => {
    if (!marksQuery.data || marksQuery.isPlaceholderData || demoMode) return;
    const semKey = marksQuery.data.currentSession;
    const sig = marksQuery.data.subjects
      .map((s) => `${s.name}:${s.totalPoints}:${s.checkpoints.map((c) => `${c.theme}=${c.isUnknown ? '?' : c.points}`).join(',')}`)
      .join('|');
    const prev = prevMarksSignatureRef.current.get(semKey);
    if (prev !== undefined && prev !== sig) {
      if (localData.settings.notifyMarks) {
        emitPush('Обновились баллы в семестре', 'Проверьте вкладку «Мои оценки»', 'info');
      }
    }
    prevMarksSignatureRef.current.set(semKey, sig);
  }, [marksQuery.data, marksQuery.isPlaceholderData, demoMode, localData.settings.notifyMarks]);

  useEffect(() => {
    if (timetableQuery.data?.student) {
      setStudent(timetableQuery.data.student);
    }
    const tt = timetableQuery.data?.timetable;
    if (tt) {
      if (selectedWeek === undefined) {
        setSelectedWeek(tt.week);
        setActualCurrentWeek(tt.week);
        try {
          localStorage.setItem('etis_actual_week', String(tt.week));
        } catch {
          // ignore
        }
      } else if (tt.days.some((d) => d.isToday)) {
        setActualCurrentWeek(tt.week);
        try {
          localStorage.setItem('etis_actual_week', String(tt.week));
        } catch {
          // ignore
        }
      }
    }
  }, [timetableQuery.data, selectedWeek]);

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
    const res = await login(username, password);
    setDemoMode(false);
    if (res.student) setStudent(res.student);
    setSessionNotice(null);
    setSessionExpired(false);
    setReauthOpen(false);
    setReauthReason(null);
    setSelectedWeek(undefined);
    setSelectedTerm(undefined);
    clearAllOfflineCache();
    queryClient.clear();
    setAuthStatus('authenticated');
  };

  const handleReauth = async (username: string, password: string) => {
    const res = await login(username, password);
    if (res.student) setStudent(res.student);
    setSessionExpired(false);
    setReauthOpen(false);
    setReauthReason(null);
    await queryClient.refetchQueries({ type: 'active' });
    emitPush('Сессия продлена', 'Данные обновлены без перезагрузки', 'success');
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
  ) => {
    const dayIdx = dayIso ? (new Date(`${dayIso}T12:00:00`).getDay() + 6) % 7 : undefined;
    setLocalData((prev) => {
      const existing = prev.notes.find(
        (n) => !n.done && (n.pairId === pair.id || (n.carryOver && n.subject === pair.subject)),
      );
      if (existing) {
        return {
          ...prev,
          notes: prev.notes.map((n) =>
            n.id === existing.id ? { ...n, text, dueDate, details, carryOver } : n,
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
    setLocalData((prev) => {
      const exists = prev.importantPairIds.includes(pairId);
      emitPush(
        exists ? 'Отметка «Важное» снята' : 'Пара отмечена важной',
        undefined,
        'info',
      );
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
    setLocalData((prev) => ({
      ...prev,
      customPairs: [...prev.customPairs, item],
    }));
  };

  const addConsultation = (item: Omit<ConsultationItem, 'id'>) => {
    setLocalData((prev) => ({
      ...prev,
      consultations: [{ ...item, id: crypto.randomUUID() }, ...prev.consultations],
    }));
  };

  const addConsultationsMany = (items: Omit<ConsultationItem, 'id'>[]) => {
    setLocalData((prev) => ({
      ...prev,
      consultations: [
        ...items.map((item) => ({ ...item, id: crypto.randomUUID() })),
        ...prev.consultations,
      ],
    }));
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
      <div className="auth-loading-screen">
        <img
          src="/bear-logo.png"
          alt="ЕТИС EVOLVED"
          className="bear-logo-img"
          style={{ width: 52, height: 52 }}
        />
        <div className="muted">Проверка сессии ЕТИС…</div>
      </div>
    );
  }

  if (authStatus === 'unauthenticated') {
    return (
      <>
        <LoginPage
          onLogin={handleLogin}
          onEnterDemo={handleEnterDemo}
          onOpenGuestSearch={() => setGuestSearchOpen(true)}
          sessionNotice={sessionNotice}
        />
        {guestSearchOpen && (
          <GlobalSearchModal
            items={[]}
            guestOnly
            onClose={() => setGuestSearchOpen(false)}
          />
        )}
      </>
    );
  }

  const unreadCount = (student.messageCount ?? 0) + (student.announceCount ?? 0);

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
          setSettingsOpen(true);
        }}
        onOpenProfile={(fromDrawer) => {
          setModalFromDrawer(Boolean(fromDrawer));
          setProfileOpen(true);
        }}
        onOpenDiary={(fromDrawer) => {
          setModalFromDrawer(Boolean(fromDrawer));
          setDiaryOpen(true);
        }}
        onOpenLogin={() => {
          setDemoMode(false);
          setAuthStatus('unauthenticated');
        }}
        onLogout={handleLogout}
        demoMode={demoMode}
        student={student}
        unreadCount={localData.settings.notifyAnnounces ? unreadCount : 0}
        mobileDrawerOpen={mobileDrawerOpen}
        onToggleMobileDrawer={setMobileDrawerOpen}
      />

      <main className="reborn-main">
        {isOffline && (
          <div className="offline-banner">
            <WifiSlash size={17} weight="bold" />
            <span>Нет подключения к интернету — отображаются данные из оффлайн-кэша</span>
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
            onBack={() => setActiveSubjectPair(null)}
          />
        )}

        {!activeEvalRef && activePage === 'timetable' && !activeSubjectPair && (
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
                actualCurrentWeek={actualCurrentWeek}
                onSelectWeek={setSelectedWeek}
                isWeekFetching={timetableQuery.isFetching}
                settings={localData.settings}
                onUpdateSettings={updateSettings}
                notes={localData.notes}
                customPairs={localData.customPairs}
                icsEvents={localData.icsEvents}
                pairOverrides={localData.pairOverrides}
                importantPairIds={localData.importantPairIds}
                onToggleImportantPair={toggleImportantPair}
                onOpenTimetableModal={(modal, weekday) => {
                  setShareScope(weekday);
                  setTimetableModal(modal);
                }}
                onOpenPairModal={(pair, dayIso) => setActivePair({ pair, dayIso })}
                onOpenSubjectInfo={(pair) => setActiveSubjectPair(pair)}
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
                onOpenTheme={(href, title) => setActiveThemeRef({ href, title })}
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
            onBack={() => setActiveSectionSubjectRef(null)}
          />
        )}

        {!activeEvalRef && activePage !== 'timetable' && activePage !== 'marks' && !activeSectionSubjectRef && (
          <SectionsView
            key={activePage}
            page={activePage}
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
            consultations={localData.consultations}
            onImportConsultations={(items) => addConsultationsMany(items)}
            demoMode={demoMode}
          />
        )}
      </main>

      {activePair && (
        <PairModal
          pair={activePair.pair}
          dayIso={activePair.dayIso}
          isImportant={localData.importantPairIds.includes(activePair.pair.id)}
          onToggleImportant={() => toggleImportantPair(activePair.pair.id)}
          existingNote={activePairNote}
          existingOverride={localData.pairOverrides[activePair.pair.id]}
          onSaveNote={(text, dueDate, details, carryOver) =>
            upsertPairNote(activePair.pair, activePair.dayIso, text, dueDate, details, carryOver)
          }
          onDeleteNote={deleteNote}
          onSaveOverride={(ov) => savePairOverride(activePair.pair.id, ov)}
          onResetOverride={() => resetPairOverride(activePair.pair.id)}
          onClose={() => setActivePair(null)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          localData={localData}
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

      {profileOpen && (
        <ProfileModal
          student={student}
          localData={localData}
          marksCount={(historyQuery.data ?? []).reduce((acc, s) => acc + s.grades.length, 0)}
          overallGpa={overallGpa}
          onClearNotes={() => setLocalData((prev) => ({ ...prev, notes: [] }))}
          onClearCustomPairs={() => setLocalData((prev) => ({ ...prev, customPairs: [] }))}
          onToggleSync={(enabled) => setLocalData((prev) => ({ ...prev, syncEnabled: enabled }))}
          onUpdateSyncPrefs={updateSyncPrefs}
          onRegenerateKey={() =>
            setLocalData((prev) => ({ ...prev, recoveryKey: generateRecoveryKey() }))
          }
          onMarkEncrypted={() =>
            setLocalData((prev) => ({ ...prev, usedEncryption: true }))
          }
          onRestoreData={(restored) => setLocalData(restored)}
          onBackToDrawer={
            modalFromDrawer
              ? () => {
                  setProfileOpen(false);
                  setModalFromDrawer(false);
                  setMobileDrawerOpen(true);
                }
              : undefined
          }
          onClose={() => {
            setProfileOpen(false);
            setModalFromDrawer(false);
          }}
        />
      )}

      {diaryOpen && (
        <DiaryModal
          notes={localData.notes}
          currentWeek={selectedWeek ?? timetable?.week ?? 1}
          firstWeek={timetable?.weekInfo.first ?? 1}
          lastWeek={timetable?.weekInfo.last ?? 18}
          dateRange={timetable?.dateRange ?? ''}
          availableSubjects={availableSubjects}
          onAddNote={addNote}
          onUpdateNote={updateNote}
          onToggleNote={toggleNote}
          onDeleteNote={deleteNote}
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
          notes={localData.notes}
          unreadMessages={unreadCount}
          settings={localData.settings}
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
        <CustomPairModal onAdd={addCustomPair} onClose={() => setTimetableModal(null)} />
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

      {/* Всплывающие псевдо-пуши в стиле ЕТИС REBORN */}
      {toasts.length > 0 && (
        <div className="reborn-toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`reborn-toast ${t.kind} ${t.icon ? 'has-icon' : ''}`}>
              {t.icon === 'calendar' && (
                <span className="reborn-toast-icon-box">
                  <CalendarCheck size={22} />
                </span>
              )}
              <div className="reborn-toast-body">
                {t.eyebrow && <div className="reborn-toast-eyebrow">{t.eyebrow}</div>}
                <div className="reborn-toast-title">{t.title}</div>
                {t.subtitle && <div className="reborn-toast-sub">{t.subtitle}</div>}
              </div>
            </div>
          ))}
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

      <ReauthModal
        open={reauthOpen}
        reason={reauthReason}
        onReauth={handleReauth}
        onLogout={handleLogout}
        onClose={() => setReauthOpen(false)}
      />
    </div>
  );
}
