import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DiaryNote, IPair, ITimeTable, StudentInfo } from '@etis-pwa/core';
import {
  checkAuth,
  fetchLiveAnnounces,
  fetchLiveMarks,
  fetchLiveMarksHistory,
  fetchLiveMessages,
  fetchLiveTimeTable,
  getLastApiActivityAt,
  keepAliveSession,
  login,
  logout,
  onUnauthorized,
} from './api/client';
import { applyVisualSettings } from './features/theme';
import {
  loadLocalData,
  saveLocalData,
  type ConsultationItem,
  type CustomPairItem,
  type PairOverride,
  type RebornLocalData,
  type RebornSettings,
} from './features/store';
import type { ImportedCalendarEvent } from './features/ics';
import { LoginPage } from './components/LoginPage';
import { Sidebar, type PageId } from './components/Sidebar';
import { TimetableView, type TimetableModalType } from './components/TimetableView';
import { MarksView } from './components/MarksView';
import { SectionsView } from './components/SectionsView';
import {
  CustomPairModal,
  GlobalSearchModal,
  NotificationsModal,
  PairModal,
  SettingsModal,
} from './components/Modals';
import {
  CalendarSyncModal,
  ConsultationsModal,
  DetailedScheduleModal,
  FeedbackModal,
  ShareScheduleModal,
  WeeklySummaryModal,
} from './components/TimetableModals';
import { DiaryModal, ProfileModal } from './components/ProfileDiaryModals';
import { ReauthModal } from './components/ReauthModal';

const WEEK_CACHE_KEY = 'etis_evolved_week_cache_v1';

function readCachedWeeks(): Record<string, { timetable: ITimeTable; student: StudentInfo }> {
  try {
    const raw = localStorage.getItem(WEEK_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, { timetable: ITimeTable; student: StudentInfo }>) : {};
  } catch {
    return {};
  }
}

function writeCachedWeek(week: number, data: { timetable: ITimeTable; student: StudentInfo }): void {
  try {
    const all = readCachedWeeks();
    all[String(week)] = data;
    localStorage.setItem(WEEK_CACHE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota
  }
}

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

export function App() {
  const queryClient = useQueryClient();

  const [authStatus, setAuthStatus] = useState<'checking' | 'authenticated' | 'unauthenticated'>('checking');
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthReason, setReauthReason] = useState<string | null>(null);
  const [student, setStudent] = useState<StudentInfo>(DEFAULT_STUDENT);

  const [activePage, setActivePage] = useState<PageId>('timetable');
  const [selectedWeek, setSelectedWeek] = useState<number | undefined>(undefined);
  const [selectedTerm, setSelectedTerm] = useState<number | undefined>(undefined);
  const [localData, setLocalData] = useState<RebornLocalData>(loadLocalData);

  // Modals & mobile drawer
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [diaryOpen, setDiaryOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [timetableModal, setTimetableModal] = useState<TimetableModalType | null>(null);
  const [activePair, setActivePair] = useState<IPair | null>(null);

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
        setAuthStatus('unauthenticated');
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
        setTimetableModal(null);
        setMobileDrawerOpen(false);
        setActivePair(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authStatus]);

  const isAuth = authStatus === 'authenticated';

  // Кэшированное расписание: показывает прошлую неделю, пока грузится новая, и кэширует открытые недели в localStorage!
  const timetableQuery = useQuery({
    queryKey: ['live-timetable', selectedWeek],
    queryFn: async () => {
      const res = await fetchLiveTimeTable(selectedWeek);
      writeCachedWeek(res.timetable.week, res);
      return res;
    },
    initialData: () => {
      if (selectedWeek === undefined) return undefined;
      return readCachedWeeks()[String(selectedWeek)];
    },
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 15,
    enabled: isAuth,
  });

  const marksQuery = useQuery({
    queryKey: ['live-marks', selectedTerm],
    queryFn: () => fetchLiveMarks(selectedTerm),
    placeholderData: keepPreviousData,
    enabled: isAuth && (activePage === 'marks' || searchOpen),
  });

  const historyQuery = useQuery({
    queryKey: ['live-history'],
    queryFn: fetchLiveMarksHistory,
    enabled: isAuth && (activePage === 'marks' || profileOpen || searchOpen),
  });

  const messagesQuery = useQuery({
    queryKey: ['live-messages'],
    queryFn: fetchLiveMessages,
    enabled: isAuth && activePage === 'messages',
  });

  const announcesQuery = useQuery({
    queryKey: ['live-announces'],
    queryFn: fetchLiveAnnounces,
    enabled: isAuth && activePage === 'announces',
  });

  useEffect(() => {
    if (timetableQuery.data?.student) {
      setStudent(timetableQuery.data.student);
    }
    if (timetableQuery.data?.timetable && selectedWeek === undefined) {
      setSelectedWeek(timetableQuery.data.timetable.week);
    }
  }, [timetableQuery.data, selectedWeek]);

  // Глобальный перехват 401: вместо выкидывания на LoginPage и сброса данных открываем окно продления сессии поверх текущей вкладки
  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    return onUnauthorized((reason) => {
      setSessionExpired(true);
      setReauthReason(reason);
      setReauthOpen(true);
    });
  }, [authStatus]);

  // Умное фоновое продление сессии ЕТИС (keep-alive раз в 10 минут и при возвращении на вкладку)
  useEffect(() => {
    if (authStatus !== 'authenticated' || sessionExpired) return;

    const pingIfIdle = async (idleMs: number) => {
      if (document.visibilityState !== 'visible') return;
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
  }, [authStatus, sessionExpired]);

  const updateSettings = (patch: Partial<RebornSettings>) => {
    setLocalData((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleLogin = async (username: string, password: string) => {
    const res = await login(username, password);
    if (res.student) setStudent(res.student);
    setSessionNotice(null);
    setSessionExpired(false);
    setReauthOpen(false);
    setReauthReason(null);
    setSelectedWeek(undefined);
    setSelectedTerm(undefined);
    localStorage.removeItem(WEEK_CACHE_KEY);
    queryClient.clear();
    setAuthStatus('authenticated');
  };

  const handleReauth = async (username: string, password: string) => {
    const res = await login(username, password);
    if (res.student) setStudent(res.student);
    setSessionExpired(false);
    setReauthOpen(false);
    setReauthReason(null);
    // Перезапрашиваем активные вкладки прямо на месте, ничего не сбрасывая и не перезагружая!
    await queryClient.refetchQueries({ type: 'active' });
  };

  const handleLogout = async () => {
    await logout();
    localStorage.removeItem(WEEK_CACHE_KEY);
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

  const upsertPairNote = (
    pair: IPair,
    text: string,
    dueDate: string,
    details?: string,
    carryOver?: boolean,
  ) => {
    setLocalData((prev) => {
      const existing = prev.notes.find(
        (n) => !n.done && (n.pairId === pair.id || n.subject === pair.subject),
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

  const deleteConsultation = (id: string) => {
    setLocalData((prev) => ({
      ...prev,
      consultations: prev.consultations.filter((c) => c.id !== id),
    }));
  };

  const importIcs = (events: ImportedCalendarEvent[]) => {
    setLocalData((prev) => ({
      ...prev,
      icsEvents: [...prev.icsEvents, ...events],
    }));
  };

  const clearIcs = () => {
    setLocalData((prev) => ({ ...prev, icsEvents: [] }));
  };

  const timetable = timetableQuery.data?.timetable;

  const searchItems = useMemo(() => {
    const list: { kind: string; title: string; subtitle: string; onSelect: () => void }[] = [];

    for (const day of timetable?.days ?? []) {
      for (const pair of day.pairs) {
        list.push({
          kind: 'Пара',
          title: pair.subject,
          subtitle: `${day.weekday}, ${pair.timeStart} · ${pair.teacher}`,
          onSelect: () => setActivePage('timetable'),
        });
      }
    }

    for (const sem of historyQuery.data ?? []) {
      for (const g of sem.grades) {
        list.push({
          kind: 'Оценка',
          title: g.subject,
          subtitle: `${sem.title} · ${g.grade}`,
          onSelect: () => setActivePage('marks'),
        });
      }
    }

    for (const note of localData.notes) {
      list.push({
        kind: 'Дневник',
        title: note.text,
        subtitle: `${note.subject} · ${note.dueDate}`,
        onSelect: () => setDiaryOpen(true),
      });
    }

    return list;
  }, [timetable, historyQuery.data, localData.notes]);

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
    return <LoginPage onLogin={handleLogin} sessionNotice={sessionNotice} />;
  }

  const unreadCount = (student.messageCount ?? 0) + (student.announceCount ?? 0);

  const activePairNote = activePair
    ? localData.notes.find(
        (n) => !n.done && (n.pairId === activePair.id || n.subject === activePair.subject),
      )
    : undefined;

  const displayedMessages =
    activePage === 'announces' ? (announcesQuery.data ?? []) : (messagesQuery.data ?? []);
  const messagesLoading =
    activePage === 'announces' ? announcesQuery.isLoading : messagesQuery.isLoading;

  return (
    <div className="reborn-layout">
      <Sidebar
        activePage={activePage}
        onSelectPage={setActivePage}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenNotifications={() => setNotificationsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenProfile={() => setProfileOpen(true)}
        onOpenDiary={() => setDiaryOpen(true)}
        onOpenFeedback={() => setTimetableModal('feedback')}
        onOpenLogin={() => setAuthStatus('unauthenticated')}
        onLogout={handleLogout}
        demoMode={false}
        student={student}
        unreadCount={unreadCount}
        mobileDrawerOpen={mobileDrawerOpen}
        onToggleMobileDrawer={setMobileDrawerOpen}
      />

      <main className="reborn-main">
        {activePage === 'timetable' && (
          <>
            {!timetable && timetableQuery.isLoading && (
              <div className="reborn-card">Загружаем расписание из ЕТИС…</div>
            )}
            {!timetable && timetableQuery.error && (
              <div className="reborn-card">
                Не удалось загрузить расписание: {(timetableQuery.error as Error).message}
              </div>
            )}
            {timetable && (
              <TimetableView
                timetable={timetable}
                selectedWeek={selectedWeek ?? timetable.week}
                onSelectWeek={setSelectedWeek}
                isWeekFetching={timetableQuery.isFetching}
                settings={localData.settings}
                onUpdateSettings={updateSettings}
                notes={localData.notes}
                customPairs={localData.customPairs}
                icsEvents={localData.icsEvents}
                pairOverrides={localData.pairOverrides}
                onOpenTimetableModal={setTimetableModal}
                onOpenPairModal={setActivePair}
              />
            )}
          </>
        )}

        {activePage === 'marks' && (
          <>
            {!marksQuery.data && marksQuery.isLoading && (
              <div className="reborn-card">Загружаем оценки из ЕТИС…</div>
            )}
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
                selectedTerm={selectedTerm ?? marksQuery.data.currentSession}
                onSelectTerm={setSelectedTerm}
                showGpaBadges={localData.settings.showGpaBadges}
              />
            )}
          </>
        )}

        {activePage !== 'timetable' && activePage !== 'marks' && (
          <SectionsView
            page={activePage}
            messages={displayedMessages}
            messagesLoading={messagesLoading}
          />
        )}
      </main>

      {activePair && (
        <PairModal
          pair={activePair}
          existingNote={activePairNote}
          existingOverride={localData.pairOverrides[activePair.id]}
          onSaveNote={(text, dueDate, details, carryOver) =>
            upsertPairNote(activePair, text, dueDate, details, carryOver)
          }
          onDeleteNote={deleteNote}
          onSaveOverride={(ov) => savePairOverride(activePair.id, ov)}
          onResetOverride={() => resetPairOverride(activePair.id)}
          onClose={() => setActivePair(null)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          localData={localData}
          onUpdateSettings={updateSettings}
          onRestoreData={setLocalData}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {profileOpen && (
        <ProfileModal
          student={student}
          localData={localData}
          marksCount={(historyQuery.data ?? []).reduce((acc, s) => acc + s.grades.length, 0)}
          onClearNotes={() => setLocalData((prev) => ({ ...prev, notes: [] }))}
          onClearCustomPairs={() => setLocalData((prev) => ({ ...prev, customPairs: [] }))}
          onOpenSyncSettings={() => setSettingsOpen(true)}
          onClose={() => setProfileOpen(false)}
        />
      )}

      {diaryOpen && (
        <DiaryModal
          notes={localData.notes}
          currentWeek={selectedWeek ?? timetable?.week ?? 1}
          dateRange={timetable?.dateRange ?? ''}
          onAddNote={addNote}
          onToggleNote={toggleNote}
          onDeleteNote={deleteNote}
          onClose={() => setDiaryOpen(false)}
        />
      )}

      {searchOpen && (
        <GlobalSearchModal items={searchItems} onClose={() => setSearchOpen(false)} />
      )}

      {notificationsOpen && (
        <NotificationsModal
          notes={localData.notes}
          unreadMessages={unreadCount}
          onClose={() => setNotificationsOpen(false)}
        />
      )}

      {timetableModal === 'custom-pair' && (
        <CustomPairModal onAdd={addCustomPair} onClose={() => setTimetableModal(null)} />
      )}

      {timetableModal === 'consultations' && (
        <ConsultationsModal
          consultations={localData.consultations}
          onAdd={addConsultation}
          onDelete={deleteConsultation}
          onClose={() => setTimetableModal(null)}
        />
      )}

      {timetableModal === 'sync' && timetable && (
        <CalendarSyncModal
          timetable={timetable}
          existingCount={localData.icsEvents.length}
          onImport={importIcs}
          onClear={clearIcs}
          onClose={() => setTimetableModal(null)}
        />
      )}

      {timetableModal === 'summary' && timetable && (
        <WeeklySummaryModal timetable={timetable} onClose={() => setTimetableModal(null)} />
      )}

      {timetableModal === 'share' && timetable && (
        <ShareScheduleModal timetable={timetable} onClose={() => setTimetableModal(null)} />
      )}

      {timetableModal === 'detailed' && timetable && (
        <DetailedScheduleModal timetable={timetable} onClose={() => setTimetableModal(null)} />
      )}

      {timetableModal === 'feedback' && (
        <FeedbackModal onClose={() => setTimetableModal(null)} />
      )}

      {sessionExpired && !reauthOpen && (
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
