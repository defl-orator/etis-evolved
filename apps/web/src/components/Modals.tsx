import { lazy, Suspense, useEffect, useState } from 'react';
import {
  Alarm,
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowsClockwise,
  ArrowSquareOut,
  Bell,
  BellRinging,
  BellSlash,
  BookOpen,
  Books,
  Bug,
  CalendarBlank,
  CaretRight,
  ChartLineUp,
  Check,
  CircleHalf,
  Clock,
  Columns,
  Database,
  DiceFive,
  Export,
  Flag,
  Gear,
  IdentificationCard,
  Info,
  Keyboard,
  MapPin,
  Megaphone,
  MoonStars,
  NotePencil,
  Palette,
  PencilSimple,
  PlugsConnected,
  Prohibit,
  Repeat,
  ShieldCheck,
  SignIn,
  Sparkle,
  SquaresFour,
  Star,
  Sun,
  Trash,
  User,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import type { DiaryNote, IPair } from '@etis-pwa/core';
import {
  disableAutoRelogin,
  enableAutoRelogin,
  fetchAutoReloginStatus,
  fetchTelegramBotStatus,
  verifyAdminAccess,
  type AppPublicConfig,
  type TelegramBotStatus,
} from '../api/client';
import type { ProfileModalProps } from './ProfileDiaryModals';

const LazyProfileModal = lazy(() =>
  import('./ProfileDiaryModals').then((m) => ({ default: m.ProfileModal })),
);
import {
  emitPush,
  getSystemNotificationPermission,
  requestSystemNotificationPermission,
} from '../features/push';
import {
  PALETTE_COLORS,
  resolveTheme,
  type AccentConfig,
} from '../features/theme';
import {
  clearTranslationCache,
  LANGUAGE_OPTIONS,
  useI18n,
} from '../features/i18n';
import type {
  AppLanguage,
  CustomPairItem,
  MarksColumnsConfig,
  NotificationHistoryItem,
  PairOverride,
  RebornLocalData,
  RebornSettings,
} from '../features/store';

function IosToggle({ checked, onChange }: { checked: boolean; onChange: (val: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`ios-toggle ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="ios-toggle-knob" />
    </button>
  );
}

/* ==================== SETTINGS MODAL ==================== */
export type SettingsProfileProps = Omit<
  ProfileModalProps,
  | 'embedded'
  | 'embeddedSection'
  | 'onEmbeddedBackToRoot'
  | 'onClose'
  | 'onBackToDrawer'
  | 'activeSubTab'
  | 'onSubTabChange'
>;

interface SettingsModalProps {
  localData: RebornLocalData;
  appConfig?: AppPublicConfig | null;
  profileProps?: SettingsProfileProps;
  initialSection?: SettingsSection;
  activeSubTab?: string | null;
  onSubTabChange?: (sub: string | null) => void;
  onUpdateSettings: (patch: Partial<RebornSettings>) => void;
  onRestoreData?: (restored: RebornLocalData) => void;
  onOpenFeedback?: () => void;
  onBackToDrawer?: () => void;
  onClose: () => void;
}

type SettingsSection =
  | 'profile'
  | 'data'
  | 'mcp'
  | 'admin'
  | 'general'
  | 'timetable'
  | 'marks'
  | 'appearance'
  | 'study'
  | 'version';

type SubView = null | 'theme' | 'columns' | 'notifications' | 'accounts' | 'language' | 'relogin';

function getThemeSummaryLabel(settings: RebornSettings): string {
  const resolved = resolveTheme(settings.theme, {
    themeSwitchMode: settings.themeSwitchMode,
    oledNight: settings.oledNight,
    manualTheme: settings.manualTheme,
    scheduleStart: settings.themeScheduleStart,
    scheduleEnd: settings.themeScheduleEnd,
  });
  const actual =
    resolved === 'light' ? 'Светлая' : resolved === 'night' ? 'Ночная' : 'Тёмная';

  if (settings.themeSwitchMode === 'system') return `Системная (${actual})`;
  if (settings.themeSwitchMode === 'schedule') return `По расписанию (${actual})`;
  return actual;
}

function formatBuildDate(): string {
  try {
    const raw = typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : new Date().toISOString();
    const d = new Date(raw);
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return 'Сегодня';
  }
}

export function SettingsModal({
  localData,
  appConfig,
  profileProps,
  initialSection,
  activeSubTab,
  onSubTabChange,
  onUpdateSettings,
  onOpenFeedback,
  onBackToDrawer,
  onClose,
}: SettingsModalProps) {
  const validSections: SettingsSection[] = [
    'profile',
    'data',
    'mcp',
    'admin',
    'general',
    'timetable',
    'marks',
    'appearance',
    'study',
    'version',
  ];
  const isValidSection = (v: string | null | undefined): v is SettingsSection =>
    Boolean(v && validSections.includes(v as SettingsSection));

  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    let active = true;
    const normKey = (localData.recoveryKey || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!normKey || profileProps?.demoMode || !profileProps) {
      setIsAdmin(false);
      return;
    }
    verifyAdminAccess(normKey)
      .then((ok) => {
        if (active) setIsAdmin(ok);
      })
      .catch(() => {
        if (active) setIsAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [localData.recoveryKey, profileProps?.demoMode, profileProps]);

  const [section, setSection] = useState<SettingsSection>(() =>
    isValidSection(activeSubTab) ? activeSubTab : (initialSection ?? 'general'),
  );
  const [subView, setSubView] = useState<SubView>(null);
  const [mobileAtRoot, setMobileAtRoot] = useState(() => {
    if (isValidSection(activeSubTab)) return false;
    return typeof window !== 'undefined' ? window.innerWidth <= 960 : false;
  });

  useEffect(() => {
    if (activeSubTab === undefined) return;
    if (isValidSection(activeSubTab)) {
      setSection(activeSubTab);
      setSubView(null);
      setMobileAtRoot(false);
    } else if (activeSubTab === null && typeof window !== 'undefined' && window.innerWidth <= 960) {
      setSubView(null);
      setMobileAtRoot(true);
    }
  }, [activeSubTab]);
  const [paletteTarget, setPaletteTarget] = useState<'light' | 'dark'>(() =>
    resolveTheme(localData.settings.theme, {
      themeSwitchMode: localData.settings.themeSwitchMode,
      oledNight: localData.settings.oledNight,
      manualTheme: localData.settings.manualTheme,
    }) === 'light'
      ? 'light'
      : 'dark',
  );
  const [nextSlot, setNextSlot] = useState<0 | 1 | 2>(0);
  const [savedLogin, setSavedLogin] = useState(() => {
    try {
      return localStorage?.getItem('etis_evolved_last_login') ?? '';
    } catch {
      return '';
    }
  });
  const [sysNotifPerm, setSysNotifPerm] = useState(() => getSystemNotificationPermission());
  const [reloginCookieActive, setReloginCookieActive] = useState<boolean | null>(null);
  const [reloginChoice, setReloginChoice] = useState<'yes' | 'no'>('no');
  const [reloginEmail, setReloginEmail] = useState(() => {
    try {
      return localStorage?.getItem('etis_evolved_last_login') ?? '';
    } catch {
      return '';
    }
  });
  const [reloginPassword, setReloginPassword] = useState('');
  const [reloginBusy, setReloginBusy] = useState(false);
  const [reloginError, setReloginError] = useState<string | null>(null);

  const isDemoMode = Boolean(profileProps?.demoMode);

  useEffect(() => {
    if (!open || isDemoMode) return;
    let active = true;
    fetchAutoReloginStatus()
      .then((res) => {
        if (!active) return;
        setReloginCookieActive(res.enabled);
        setReloginChoice(res.enabled ? 'yes' : 'no');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, isDemoMode]);

  const { settings } = localData;
  const { accent } = settings;

  const stayLoggedInActive = isDemoMode
    ? settings.stayLoggedIn !== false
    : reloginCookieActive !== null
      ? reloginCookieActive
      : settings.stayLoggedIn !== false;

  const handleSelectReloginChoice = async (choice: 'yes' | 'no') => {
    setReloginError(null);
    setReloginChoice(choice);
    if (isDemoMode) {
      onUpdateSettings({ stayLoggedIn: choice === 'yes' });
      return;
    }
    if (choice === 'no') {
      setReloginPassword('');
      setReloginBusy(true);
      try {
        await disableAutoRelogin();
        setReloginCookieActive(false);
        onUpdateSettings({ stayLoggedIn: false });
        emitPush('Оставаться в системе выключено', 'Зашифрованная кука автопродления удалена', 'info');
      } catch (err) {
        setReloginError(err instanceof Error ? err.message : 'Не удалось отключить автопродление');
      } finally {
        setReloginBusy(false);
      }
    }
  };

  const handleConfirmEnableStayLoggedIn = async () => {
    const email = reloginEmail.trim();
    if (!email || !reloginPassword) {
      setReloginError('Введите email и пароль ЕТИС');
      return;
    }
    setReloginBusy(true);
    setReloginError(null);
    try {
      await enableAutoRelogin(email, reloginPassword);
      setReloginCookieActive(true);
      setReloginChoice('yes');
      setReloginPassword('');
      onUpdateSettings({ stayLoggedIn: true });
      emitPush('Оставаться в системе включено', 'Сессия ЕТИС будет продлеваться автоматически', 'success');
    } catch (err) {
      setReloginError(err instanceof Error ? err.message : 'Неверный логин или пароль ЕТИС');
    } finally {
      setReloginBusy(false);
    }
  };

  const updateAccent = (patch: Partial<AccentConfig>) => {
    onUpdateSettings({ accent: { ...accent, ...patch } });
  };

  const updateColumns = (patch: Partial<MarksColumnsConfig>) => {
    onUpdateSettings({
      marksColumns: { ...settings.marksColumns, ...patch },
    });
  };

  const activeColors =
    accent.separateThemeColors && paletteTarget === 'dark'
      ? accent.darkColors
      : accent.lightColors;

  const maxSlots = !accent.useGradient ? 1 : accent.threeColors ? 3 : 2;

  const handlePickColor = (hex: string) => {
    const nextTuple: [string, string, string] = [...activeColors] as [string, string, string];
    const slot = nextSlot % maxSlots;
    nextTuple[slot] = hex;

    if (accent.separateThemeColors && paletteTarget === 'dark') {
      updateAccent({ darkColors: nextTuple });
    } else if (accent.separateThemeColors) {
      updateAccent({ lightColors: nextTuple });
    } else {
      updateAccent({ lightColors: nextTuple, darkColors: nextTuple });
    }

    setNextSlot(((slot + 1) % maxSlots) as 0 | 1 | 2);
  };

  const handleRandomizeColors = () => {
    const pick = () => PALETTE_COLORS[Math.floor(Math.random() * PALETTE_COLORS.length)];
    const randomTuple: [string, string, string] = [pick(), pick(), pick()];
    if (accent.separateThemeColors && paletteTarget === 'dark') {
      updateAccent({ darkColors: randomTuple });
    } else if (accent.separateThemeColors) {
      updateAccent({ lightColors: randomTuple });
    } else {
      updateAccent({ lightColors: randomTuple, darkColors: randomTuple });
    }
  };

  const selectSection = (next: SettingsSection) => {
    setSection(next);
    setSubView(null);
    setMobileAtRoot(false);
    onSubTabChange?.(next);
  };

  const { t, lang } = useI18n();
  const [trCacheCleared, setTrCacheCleared] = useState(false);

  const profileNavItems: { id: 'profile' | 'data' | 'mcp' | 'admin'; label: string; icon: (active: boolean) => React.ReactNode }[] = profileProps
    ? [
        { id: 'profile', label: 'Мой профиль', icon: (a) => <UserCircle size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'data', label: 'Мои данные', icon: (a) => <Database size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'mcp', label: 'Внешние сервисы', icon: (a) => <PlugsConnected size={21} weight={a ? 'fill' : 'regular'} /> },
        ...(isAdmin
          ? [{ id: 'admin' as const, label: 'Админ-панель', icon: (a: boolean) => <ShieldCheck size={21} weight={a ? 'fill' : 'regular'} /> }]
          : []),
      ]
    : [];

  const navItems: { id: SettingsSection; label: string; icon: (active: boolean) => React.ReactNode }[] = [
    { id: 'general', label: t('settings.tab.general'), icon: (a) => <Gear size={21} weight={a ? 'fill' : 'regular'} /> },
    { id: 'timetable', label: t('settings.tab.timetable'), icon: (a) => <CalendarBlank size={21} weight={a ? 'fill' : 'regular'} /> },
    { id: 'marks', label: t('settings.tab.marks'), icon: (a) => <ChartLineUp size={21} weight={a ? 'fill' : 'regular'} /> },
    { id: 'appearance', label: t('settings.tab.appearance'), icon: (a) => <Palette size={21} weight={a ? 'fill' : 'regular'} /> },
    { id: 'study', label: lang === 'ru' ? 'Обучение' : t('nav.group.study'), icon: (a) => <Books size={21} weight={a ? 'fill' : 'regular'} /> },
    { id: 'version', label: lang === 'ru' ? 'Версия' : 'Version', icon: (a) => <Info size={21} weight={a ? 'fill' : 'regular'} /> },
  ];

  const isProfileSection =
    section === 'profile' || section === 'data' || section === 'mcp' || section === 'admin';

  const subViewTitles: Record<Exclude<SubView, null>, string> = {
    theme: 'Тема интерфейса',
    columns: 'Настройка колонок',
    notifications: 'Настроить уведомления',
    accounts: 'Настроить аккаунты',
    language: t('settings.language.title'),
    relogin: 'Оставаться в системе',
  };

  const currentLangOption =
    LANGUAGE_OPTIONS.find((opt) => opt.code === (settings.language ?? 'ru')) ?? LANGUAGE_OPTIONS[0];

  const sectionTitle = subView
    ? subViewTitles[subView]
    : (navItems.find((i) => i.id === section)?.label ?? 'Настройки');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`evolved-modal-shell mobile-fullpage-modal ${mobileAtRoot ? 'mobile-at-root' : 'mobile-in-detail'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-handle modal-sheet-handle" />

        <aside className="modal-sidebar">
          <div className="modal-sidebar-head-row">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={onBackToDrawer ?? onClose}
                title="Назад"
              >
                <ArrowLeft size={21} />
              </button>
              <div className="modal-sidebar-title">Настройки</div>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-only"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>
          {profileNavItems.length > 0 && (
            <>
              <div className="modal-sidebar-list">
                {profileNavItems.map((item) => {
                  const active = section === item.id && !subView;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`modal-nav-btn ${active ? 'active' : ''}`}
                      onClick={() => selectSection(item.id)}
                    >
                      <span className="modal-nav-icon">{item.icon(active && !mobileAtRoot)}</span>
                      <span className="modal-nav-label">{item.label}</span>
                      <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
                    </button>
                  );
                })}
              </div>
              <div className="modal-sidebar-divider" />
            </>
          )}
          <div className="modal-sidebar-list">
            {navItems.map((item) => {
              const active = section === item.id && !subView;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`modal-nav-btn ${active ? 'active' : ''}`}
                  onClick={() => selectSection(item.id)}
                >
                  <span className="modal-nav-icon">{item.icon(active && !mobileAtRoot)}</span>
                  <span className="modal-nav-label">{item.label}</span>
                  <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
                </button>
              );
            })}
          </div>
        </aside>

        {isProfileSection && profileProps ? (
          <Suspense
            fallback={
              <section className="modal-content-pane">
                <div className="modal-pane-header">
                  <div className="modal-pane-title-wrap">
                    <h3 className="modal-pane-title">Загрузка…</h3>
                  </div>
                </div>
              </section>
            }
          >
            <LazyProfileModal
              {...profileProps}
              embedded
              embeddedSection={section}
              onEmbeddedBackToRoot={() => {
                setMobileAtRoot(true);
                onSubTabChange?.(null);
              }}
              onClose={onClose}
            />
          </Suspense>
        ) : (
        <section className="modal-content-pane">
          <div className="modal-pane-header">
            <div className="modal-pane-title-wrap">
              {subView ? (
                <button
                  type="button"
                  className="modal-subview-back"
                  onClick={() => setSubView(null)}
                  title="Назад"
                >
                  <ArrowLeft size={21} />
                </button>
              ) : (
                <button
                  type="button"
                  className="modal-subview-back modal-mobile-only"
                  onClick={() => {
                    setMobileAtRoot(true);
                    onSubTabChange?.(null);
                  }}
                  title="Назад к разделам"
                >
                  <ArrowLeft size={21} />
                </button>
              )}
              <h3 className="modal-pane-title">{sectionTitle}</h3>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-close"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>

          {/* ===== ПОДВКЛАДКА: ТЕМА ИНТЕРФЕЙСА ===== */}
          {subView === 'theme' && (
            <>
              <div className="modal-section-eyebrow">АВТОМАТИЧЕСКОЕ ПЕРЕКЛЮЧЕНИЕ</div>
              <div className="modal-group-card">
                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => onUpdateSettings({ themeSwitchMode: 'system', theme: 'auto' })}
                >
                  <div className="modal-row-leading">
                    <CircleHalf size={22} color="var(--color-accent-primary)" />
                    <div>
                      <div className="modal-row-title">Как на устройстве</div>
                      <div className="modal-row-sub">Переключается вместе с темой системы</div>
                    </div>
                  </div>
                  {settings.themeSwitchMode === 'system' && (
                    <Check size={20} weight="bold" color="var(--color-accent-primary)" />
                  )}
                </button>

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => onUpdateSettings({ themeSwitchMode: 'schedule', theme: 'auto' })}
                >
                  <div className="modal-row-leading">
                    <Clock size={22} color="#F59E0B" />
                    <div>
                      <div className="modal-row-title">По расписанию</div>
                      <div className="modal-row-sub">Включение по заданному времени</div>
                    </div>
                  </div>
                  {settings.themeSwitchMode === 'schedule' && (
                    <Check size={20} weight="bold" color="var(--color-accent-primary)" />
                  )}
                </button>

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => onUpdateSettings({ themeSwitchMode: 'off' })}
                >
                  <div className="modal-row-leading">
                    <Prohibit size={22} color="var(--color-text-secondary)" />
                    <div>
                      <div className="modal-row-title">Выключено</div>
                      <div className="modal-row-sub">Всегда использовать выбранную тему</div>
                    </div>
                  </div>
                  {settings.themeSwitchMode === 'off' && (
                    <Check size={20} weight="bold" color="var(--color-accent-primary)" />
                  )}
                </button>
              </div>

              {settings.themeSwitchMode === 'schedule' && (
                <div className="modal-group-card">
                  <div className="modal-row">
                    <div>
                      <div className="modal-row-title">Время тёмной темы</div>
                      <div className="modal-row-sub">Автоматически включать в заданный интервал</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="time"
                        className="input"
                        style={{ width: 102, padding: '6px 10px' }}
                        value={settings.themeScheduleStart}
                        onChange={(e) => onUpdateSettings({ themeScheduleStart: e.target.value })}
                      />
                      <span className="muted">—</span>
                      <input
                        type="time"
                        className="input"
                        style={{ width: 102, padding: '6px 10px' }}
                        value={settings.themeScheduleEnd}
                        onChange={(e) => onUpdateSettings({ themeScheduleEnd: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              )}

              {settings.themeSwitchMode === 'off' && (
                <div className="modal-group-card">
                  <div className="modal-row">
                    <div>
                      <div className="modal-row-title">Выбранная тема</div>
                      <div className="modal-row-sub">Постоянная тема оформления</div>
                    </div>
                    <div className="segmented-capsule" style={{ padding: 3, background: 'var(--color-highlight)', boxShadow: 'none', width: 210 }}>
                      <button
                        type="button"
                        className={`segment-btn ${settings.manualTheme === 'light' ? 'active' : ''}`}
                        style={{ padding: '6px 10px', fontSize: '0.84rem' }}
                        onClick={() => onUpdateSettings({ manualTheme: 'light', theme: 'light' })}
                      >
                        Светлая
                      </button>
                      <button
                        type="button"
                        className={`segment-btn ${settings.manualTheme === 'dark' ? 'active' : ''}`}
                        style={{ padding: '6px 10px', fontSize: '0.84rem' }}
                        onClick={() =>
                          onUpdateSettings({
                            manualTheme: 'dark',
                            theme: settings.oledNight ? 'night' : 'dark',
                          })
                        }
                      >
                        Тёмная
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="modal-group-card">
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Ночная тема (OLED)</div>
                    <div className="modal-row-sub">Глубокий чёрный цвет вместо тёмно-серого</div>
                  </div>
                  <IosToggle
                    checked={settings.oledNight}
                    onChange={(v) => onUpdateSettings({ oledNight: v })}
                  />
                </div>
              </div>
            </>
          )}

          {/* ===== ПОДВКЛАДКА: НАСТРОЙКА КОЛОНОК ===== */}
          {subView === 'columns' && (
            <>
              <div className="modal-subview-desc">
                Выберите, какие столбцы оставить видимыми (<strong>Тема</strong> и <strong>Оценка</strong> отображаются всегда):
              </div>
              <div className="modal-group-card">
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Вид работы</div>
                    <div className="modal-row-sub">Лек, практ, лаб, сам</div>
                  </div>
                  <IosToggle
                    checked={settings.marksColumns.workType}
                    onChange={(v) => updateColumns({ workType: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Вид контроля</div>
                    <div className="modal-row-sub">Итоговое или текущее КМ</div>
                  </div>
                  <IosToggle
                    checked={settings.marksColumns.controlType}
                    onChange={(v) => updateColumns({ controlType: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Проходной балл</div>
                    <div className="modal-row-sub">Минимум для зачета</div>
                  </div>
                  <IosToggle
                    checked={settings.marksColumns.passScore}
                    onChange={(v) => updateColumns({ passScore: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Балл в рейтинг</div>
                    <div className="modal-row-sub">Текущий и максимальный баллы</div>
                  </div>
                  <IosToggle
                    checked={settings.marksColumns.ratingScore}
                    onChange={(v) => updateColumns({ ratingScore: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Дата</div>
                    <div className="modal-row-sub">Дата выставления оценки</div>
                  </div>
                  <IosToggle
                    checked={settings.marksColumns.date}
                    onChange={(v) => updateColumns({ date: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Преподаватель</div>
                    <div className="modal-row-sub">ФИО преподавателя</div>
                  </div>
                  <IosToggle
                    checked={settings.marksColumns.teacher}
                    onChange={(v) => updateColumns({ teacher: v })}
                  />
                </div>
              </div>
            </>
          )}

          {/* ===== ПОДВКЛАДКА: НАСТРОИТЬ УВЕДОМЛЕНИЯ ===== */}
          {subView === 'notifications' && (
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Новые оценки</div>
                  <div className="modal-row-sub">Оповещать о выставленных баллах в семестре</div>
                </div>
                <IosToggle
                  checked={settings.notifyMarks}
                  onChange={(v) => onUpdateSettings({ notifyMarks: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Новые объявления и сообщения</div>
                  <div className="modal-row-sub">Показывать бейдж при появлении новых писем</div>
                </div>
                <IosToggle
                  checked={settings.notifyAnnounces}
                  onChange={(v) => onUpdateSettings({ notifyAnnounces: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Напоминания о парах и дедлайнах</div>
                  <div className="modal-row-sub">События из вашего дневника и заметок</div>
                </div>
                <IosToggle
                  checked={settings.notifyReminders}
                  onChange={(v) => onUpdateSettings({ notifyReminders: v })}
                />
              </div>
              {sysNotifPerm !== 'unsupported' && (
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Системные пуш-уведомления (PWA)</div>
                    <div className="modal-row-sub">
                      {sysNotifPerm === 'granted'
                        ? 'Разрешены в браузере и на устройстве'
                        : sysNotifPerm === 'denied'
                          ? 'Заблокированы в настройках браузера'
                          : 'Показывать системные уведомления об оценках, объявлениях и дедлайнах'}
                    </div>
                  </div>
                  {sysNotifPerm === 'granted' ? (
                    <span className="grade-badge g5">Включены</span>
                  ) : sysNotifPerm === 'denied' ? (
                    <span className="grade-badge g2">Запрещены</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-gradient"
                      onClick={async () => {
                        const res = await requestSystemNotificationPermission();
                        setSysNotifPerm(res);
                      }}
                    >
                      Разрешить
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ===== ПОДВКЛАДКА: ЯЗЫК И ПЕРЕВОД ===== */}
          {subView === 'language' && (
            <>
              <div className="modal-group-card" data-i18n-managed="1">
                {LANGUAGE_OPTIONS.map((opt) => {
                  const active = (settings.language ?? 'ru') === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      className="modal-row modal-row-clickable"
                      onClick={() => onUpdateSettings({ language: opt.code as AppLanguage })}
                    >
                      <div className="modal-row-leading">
                        <div>
                          <div className="modal-row-title">{opt.nativeLabel}</div>
                          {opt.code !== 'ru' && (
                            <div className="modal-row-sub">{opt.label}</div>
                          )}
                        </div>
                      </div>
                      {active && <Check size={19} weight="bold" color="var(--color-accent)" />}
                    </button>
                  );
                })}
              </div>

              {(settings.language ?? 'ru') !== 'ru' && (
                <div className="modal-group-card" style={{ marginTop: 14 }}>
                  <div className="modal-row">
                    <div>
                      <div className="modal-row-title">{t('settings.language.showOriginal')}</div>
                      <div className="modal-row-sub" data-i18n-managed="1">
                        {t('settings.language.showOriginalDesc')}
                      </div>
                    </div>
                    <IosToggle
                      checked={settings.showOriginalInParens !== false}
                      onChange={(v) => onUpdateSettings({ showOriginalInParens: v })}
                    />
                  </div>
                  <div className="modal-row">
                    <div>
                      <div className="modal-row-title">
                        {trCacheCleared ? t('settings.language.cacheCleared') : t('settings.language.clearCache')}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="reborn-btn-secondary"
                      style={{ padding: '6px 12px', fontSize: 12 }}
                      onClick={() => {
                        clearTranslationCache();
                        setTrCacheCleared(true);
                        window.setTimeout(() => setTrCacheCleared(false), 2500);
                      }}
                    >
                      {t('settings.language.clearCache')}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* ===== ПОДВКЛАДКА: ОСТАВАТЬСЯ В СИСТЕМЕ ===== */}
          {subView === 'relogin' && (
            <>
              <div className="modal-section-eyebrow">АВТОПРОДЛЕНИЕ СЕССИИ ЕТИС</div>
              <div className="modal-group-card">
                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  disabled={reloginBusy}
                  onClick={() => void handleSelectReloginChoice('yes')}
                >
                  <div>
                    <div className="modal-row-title">Да</div>
                    <div className="modal-row-sub">
                      Сессия ЕТИС продлевается автоматически без повторного входа
                    </div>
                  </div>
                  {reloginChoice === 'yes' && (
                    <Check size={20} weight="bold" color="var(--color-accent-primary)" />
                  )}
                </button>

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  disabled={reloginBusy}
                  onClick={() => void handleSelectReloginChoice('no')}
                >
                  <div>
                    <div className="modal-row-title">Нет</div>
                    <div className="modal-row-sub">
                      Сессия завершается по тайм-ауту ЕТИС, данные автопродления удаляются
                    </div>
                  </div>
                  {reloginChoice === 'no' && (
                    <Check size={20} weight="bold" color="var(--color-accent-primary)" />
                  )}
                </button>
              </div>

              {reloginChoice === 'yes' && !isDemoMode && (
                <>
                  <div className="modal-section-eyebrow">
                    {reloginCookieActive ? 'ДАННЫЕ ДЛЯ АВТОПРОДЛЕНИЯ (АКТИВНО)' : 'ВВОД ДАННЫХ ЕТИС'}
                  </div>
                  <div className="modal-group-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {reloginCookieActive && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '8px 12px',
                          borderRadius: 12,
                          background: 'var(--color-highlight)',
                          fontSize: '0.82rem',
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>Автопродление активно</span>
                        <span className="grade-badge g5">Включено</span>
                      </div>
                    )}
                    <div className="muted" style={{ fontSize: '0.8rem', lineHeight: 1.45 }}>
                      Логин и пароль шифруются (<code>AES-GCM-256</code>) в защищённой <code>HttpOnly</code>-куке вашего браузера и никогда не сохраняются в базе данных.
                    </div>
                    <input
                      type="email"
                      className="input"
                      placeholder="Email от ЕТИС"
                      value={reloginEmail}
                      onChange={(e) => setReloginEmail(e.target.value)}
                      autoComplete="username"
                    />
                    <input
                      type="password"
                      className="input"
                      placeholder="Пароль от ЕТИС"
                      value={reloginPassword}
                      onChange={(e) => setReloginPassword(e.target.value)}
                      autoComplete="current-password"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !reloginBusy) void handleConfirmEnableStayLoggedIn();
                      }}
                    />
                    {reloginError && (
                      <div style={{ color: 'var(--color-red)', fontSize: '0.8rem' }}>{reloginError}</div>
                    )}
                    <button
                      type="button"
                      className="btn btn-gradient"
                      style={{ width: '100%' }}
                      disabled={reloginBusy}
                      onClick={() => void handleConfirmEnableStayLoggedIn()}
                    >
                      {reloginBusy
                        ? 'Проверка…'
                        : reloginCookieActive
                          ? 'Обновить данные'
                          : 'Сохранить и включить'}
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {/* ===== ПОДВКЛАДКА: НАСТРОИТЬ АККАУНТЫ ===== */}
          {subView === 'accounts' && (
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Сохранённый Email для входа</div>
                  <div className="modal-row-sub">
                    {savedLogin || 'Логин пока не сохранён'}
                  </div>
                </div>
                {savedLogin && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      localStorage.removeItem('etis_evolved_last_login');
                      setSavedLogin('');
                    }}
                  >
                    <Trash size={15} /> Очистить
                  </button>
                )}
              </div>
              <button
                type="button"
                className="modal-row modal-row-clickable"
                onClick={() => {
                  setReloginChoice(stayLoggedInActive ? 'yes' : 'no');
                  setReloginError(null);
                  setSubView('relogin');
                }}
              >
                <div>
                  <div className="modal-row-title">Оставаться в системе</div>
                  <div className="modal-row-sub">
                    Автоматически продлевать сессию ЕТИС без повторного входа
                  </div>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <span style={{ fontSize: 13, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                    {stayLoggedInActive ? 'Да' : 'Нет'}
                  </span>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </div>
              </button>
            </div>
          )}

          {/* ===== 1. ОБЩИЕ ===== */}
          {!subView && section === 'general' && (
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Уведомления</div>
                  <div className="modal-row-sub">Всплывающие уведомления о событиях и изменениях в ЕТИС</div>
                </div>
                <IosToggle
                  checked={settings.notificationsEnabled}
                  onChange={(v) => onUpdateSettings({ notificationsEnabled: v })}
                />
              </div>

              <button
                type="button"
                className="modal-row modal-row-clickable"
                onClick={() => setSubView('notifications')}
              >
                <div className="modal-row-leading">
                  <Bell size={21} color="#007AFF" />
                  <span className="modal-row-title">Настроить уведомления</span>
                </div>
                <CaretRight size={16} color="var(--color-text-secondary)" />
              </button>

              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Генерация QR-кода</div>
                  <div className="modal-row-sub">Создавать QR-код при экспорте онлайн-занятия</div>
                </div>
                <IosToggle
                  checked={settings.generateQrCode}
                  onChange={(v) => onUpdateSettings({ generateQrCode: v })}
                />
              </div>

              <button
                type="button"
                className="modal-row modal-row-clickable"
                onClick={() => setSubView('language')}
              >
                <div>
                  <div className="modal-row-title">{t('settings.language.title')}</div>
                  <div className="modal-row-sub">{t('settings.language.desc')}</div>
                </div>
                <div
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
                  data-i18n-managed="1"
                >
                  <span style={{ fontSize: 13, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                    {currentLangOption.nativeLabel}
                  </span>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </div>
              </button>

              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Вотермарка на скриншотах</div>
                  <div className="modal-row-sub">Даёт возможность поделиться сайтом с установкой</div>
                </div>
                <IosToggle
                  checked={settings.screenshotWatermark}
                  onChange={(v) => onUpdateSettings({ screenshotWatermark: v })}
                />
              </div>

              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Компактный режим</div>
                  <div className="modal-row-sub">Уменьшает отступы карточек, пар и таблиц</div>
                </div>
                <IosToggle
                  checked={settings.compactMode}
                  onChange={(v) => onUpdateSettings({ compactMode: v })}
                />
              </div>

              <button
                type="button"
                className="modal-row modal-row-clickable"
                onClick={() => {
                  setReloginChoice(stayLoggedInActive ? 'yes' : 'no');
                  setReloginError(null);
                  setSubView('relogin');
                }}
              >
                <div>
                  <div className="modal-row-title">Оставаться в системе</div>
                  <div className="modal-row-sub">
                    Автоматически продлевать сессию ЕТИС без повторного входа
                  </div>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <span style={{ fontSize: 13, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                    {stayLoggedInActive ? 'Да' : 'Нет'}
                  </span>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </div>
              </button>

              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Отправлять отчёты о сбоях</div>
                  <div className="modal-row-sub">Только технические данные об ошибках, без личной информации</div>
                </div>
                <IosToggle
                  checked={settings.crashReportsEnabled !== false}
                  onChange={(v) => onUpdateSettings({ crashReportsEnabled: v })}
                />
              </div>

              <button
                type="button"
                className="modal-row modal-row-clickable"
                onClick={() => setSubView('accounts')}
              >
                <div className="modal-row-leading">
                  <IdentificationCard size={21} color="#007AFF" />
                  <span className="modal-row-title">Настроить аккаунты</span>
                </div>
                <CaretRight size={16} color="var(--color-text-secondary)" />
              </button>
            </div>
          )}

          {/* ===== 2. РАСПИСАНИЕ ===== */}
          {!subView && section === 'timetable' && (
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Окна</div>
                  <div className="modal-row-sub">Показывать количество свободных пар между занятиями</div>
                </div>
                <IosToggle
                  checked={settings.showWindows}
                  onChange={(v) => onUpdateSettings({ showWindows: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Окна между своими парами</div>
                  <div className="modal-row-sub">Рассчитывать окна для консультаций и внешних календарей</div>
                </div>
                <IosToggle
                  checked={settings.showCustomPairWindows}
                  onChange={(v) => onUpdateSettings({ showCustomPairWindows: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Скрывать выходные дни</div>
                  <div className="modal-row-sub">Убирает из расписания пустые дни без пар</div>
                </div>
                <IosToggle
                  checked={settings.hideDaysOff}
                  onChange={(v) => onUpdateSettings({ hideDaysOff: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Объединять выходные</div>
                  <div className="modal-row-sub">Объединяет идущие подряд дни без пар в одну карточку</div>
                </div>
                <IosToggle
                  checked={settings.mergeDaysOff}
                  onChange={(v) => onUpdateSettings({ mergeDaysOff: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Затемнение прошедших пар</div>
                  <div className="modal-row-sub">Делает прошедшие занятия тусклыми</div>
                </div>
                <IosToggle
                  checked={settings.dimPastPairs}
                  onChange={(v) => onUpdateSettings({ dimPastPairs: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Даты слева</div>
                  <div className="modal-row-sub">Писать дату рядом с днем недели, а не в правом углу</div>
                </div>
                <IosToggle
                  checked={settings.datesOnLeft}
                  onChange={(v) => onUpdateSettings({ datesOnLeft: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Большая перемена</div>
                  <div className="modal-row-sub">Отображать обеденный перерыв (13:00 – 13:30) между 3 и 4 парой</div>
                </div>
                <IosToggle
                  checked={settings.showLunchBreak}
                  onChange={(v) => onUpdateSettings({ showLunchBreak: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Таймер пар</div>
                  <div className="modal-row-sub">Показывать отсчёт до начала и окончания пары во время светофора</div>
                </div>
                <IosToggle
                  checked={settings.showPairTimer}
                  onChange={(v) => onUpdateSettings({ showPairTimer: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Показывать Воскресенье</div>
                  <div className="modal-row-sub">Добавляет 7-й день недели в конец списка</div>
                </div>
                <IosToggle
                  checked={settings.showSunday}
                  onChange={(v) => onUpdateSettings({ showSunday: v })}
                />
              </div>
            </div>
          )}

          {/* ===== 3. ОЦЕНКИ ===== */}
          {!subView && section === 'marks' && (
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Абсолютные баллы</div>
                  <div className="modal-row-sub">Отображать "из 100" над таблицей вместо макс. баллов</div>
                </div>
                <IosToggle
                  checked={settings.absoluteScores}
                  onChange={(v) => onUpdateSettings({ absoluteScores: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Компактные оценки</div>
                  <div className="modal-row-sub">Скрывает лишние столбцы в таблицах с оценками</div>
                </div>
                <IosToggle
                  checked={settings.compactMarks}
                  onChange={(v) => onUpdateSettings({ compactMarks: v })}
                />
              </div>
              <button
                type="button"
                className="modal-row modal-row-clickable"
                onClick={() => setSubView('columns')}
              >
                <div className="modal-row-leading">
                  <Columns size={21} color="#007AFF" />
                  <span className="modal-row-title">Настроить колонки</span>
                </div>
                <CaretRight size={16} color="var(--color-text-secondary)" />
              </button>
            </div>
          )}

          {/* ===== 4. ВНЕШНИЙ ВИД ===== */}
          {!subView && section === 'appearance' && (
            <>
              <div className="modal-group-card">
                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => setSubView('theme')}
                >
                  <div className="modal-row-leading">
                    <Palette size={21} color="var(--color-accent-primary)" />
                    <span className="modal-row-title">Тема интерфейса</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
                    <span>{getThemeSummaryLabel(settings)}</span>
                    <CaretRight size={16} />
                  </div>
                </button>
              </div>

              <div className="modal-group-card">
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Раздельные цвета для тем</div>
                    <div className="modal-row-sub">Настроить разные акценты для светлой и тёмной темы</div>
                  </div>
                  <IosToggle
                    checked={accent.separateThemeColors}
                    onChange={(v) => updateAccent({ separateThemeColors: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Градиент</div>
                    <div className="modal-row-sub">Использовать плавный перелив цветов</div>
                  </div>
                  <IosToggle
                    checked={accent.useGradient}
                    onChange={(v) => updateAccent({ useGradient: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">3 цвета</div>
                    <div className="modal-row-sub">Создать градиент из трёх оттенков</div>
                  </div>
                  <IosToggle
                    checked={accent.threeColors}
                    onChange={(v) => updateAccent({ threeColors: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Эффект стекла</div>
                    <div className="modal-row-sub">Размытие для капсул и кнопок</div>
                  </div>
                  <IosToggle
                    checked={settings.glassmorphism}
                    onChange={(v) => onUpdateSettings({ glassmorphism: v })}
                  />
                </div>
              </div>

              <div className="modal-group-card" style={{ padding: '16px 18px 8px' }}>
                {accent.separateThemeColors && (
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
                    <div className="segmented-capsule" style={{ padding: 3, background: 'var(--color-highlight)', boxShadow: 'none', width: 250 }}>
                      <button
                        type="button"
                        className={`segment-btn ${paletteTarget === 'light' ? 'active' : ''}`}
                        style={{ padding: '7px 14px', fontSize: '0.86rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                        onClick={() => setPaletteTarget('light')}
                      >
                        <Sun size={16} /> Светлая
                      </button>
                      <button
                        type="button"
                        className={`segment-btn ${paletteTarget === 'dark' ? 'active' : ''}`}
                        style={{ padding: '7px 14px', fontSize: '0.86rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                        onClick={() => setPaletteTarget('dark')}
                      >
                        <MoonStars size={16} /> Ночная
                      </button>
                    </div>
                  </div>
                )}

                <div className="color-grid-6x10">
                  {PALETTE_COLORS.map((hex) => {
                    const activeIndex = activeColors
                      .slice(0, maxSlots)
                      .findIndex((c) => c.toLowerCase() === hex.toLowerCase());
                    return (
                      <button
                        key={hex}
                        type="button"
                        className={`color-swatch-btn ${activeIndex >= 0 ? 'selected' : ''}`}
                        style={{ background: hex }}
                        onClick={() => handlePickColor(hex)}
                        title={hex}
                      >
                        {activeIndex >= 0 ? activeIndex + 1 : ''}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  style={{ borderTop: '1px solid var(--color-divider)', marginTop: 8, paddingLeft: 4, paddingRight: 4 }}
                  onClick={handleRandomizeColors}
                >
                  <div className="modal-row-leading">
                    <DiceFive size={20} color="var(--color-text-secondary)" />
                    <span className="modal-row-title">Случайные цвета</span>
                  </div>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </button>
              </div>

              {/* Карточка предпросмотра (как на скриншоте 7!) */}
              <div className="modal-group-card appearance-preview-card">
                <div className="appearance-preview-banner">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <UserCircle size={22} />
                    <span>Пример</span>
                  </div>
                  <CaretRight size={18} />
                </div>

                <div className="appearance-preview-pills">
                  <span className="appearance-pill-active">Активный</span>
                  <span className="appearance-pill-normal">Обычный</span>
                </div>

                <div className="appearance-preview-inner">
                  <div>
                    <div className="modal-row-title">Интерфейс</div>
                    <div className="modal-row-sub">Описание блока</div>
                  </div>
                  <Check size={20} weight="bold" color="var(--color-accent-primary)" />
                </div>
              </div>
            </>
          )}

          {/* ===== 5. ОБУЧЕНИЕ ===== */}
          {!subView && section === 'study' && (
            <>
              <div className="modal-section-eyebrow">РАСПИСАНИЕ</div>

              <div className="study-guide-card">
                <div className="study-guide-head">
                  <NotePencil size={21} color="var(--color-accent-primary)" />
                  <span>Как добавить заметку к паре</span>
                </div>
                <p className="study-guide-p">
                  🖥️ <strong>На ПК:</strong> Наведите курсор на строку пары — появится значок карандаша ✎. Введите текст во вкладке «Заметка». Тумблер «На следующую пару» автоматически перенесет ее к следующему такому же занятию.
                </p>
                <p className="study-guide-p">
                  📱 <strong>На телефоне:</strong> Смахните строку пары <strong>влево</strong> — откроется окно ввода заметки.
                </p>
              </div>

              <div className="study-guide-card">
                <div className="study-guide-head">
                  <BellRinging size={21} color="var(--color-accent-primary)" />
                  <span>Как пометить пару важной</span>
                </div>
                <p className="study-guide-p">
                  🖥️ <strong>На ПК:</strong> Наведите курсор на ячейку с номером пары слева — на бейдже появится колокольчик. Нажмите на него, чтобы пара выделилась красным.
                </p>
                <p className="study-guide-p">
                  📱 <strong>На телефоне:</strong> Смахните строку пары <strong>вправо</strong> до появления колокольчика с легкой вибрацией.
                </p>
              </div>

              <div className="study-guide-card">
                <div className="study-guide-head">
                  <Star size={21} color="var(--color-accent-primary)" />
                  <span>Как оценить пару</span>
                </div>
                <p className="study-guide-p">
                  🖥️ <strong>На ПК:</strong> Наведите курсор на пару — появится кнопка «Оценить» справа от преподавателя со ссылкой на форму отзыва.
                </p>
                <p className="study-guide-p">
                  📱 <strong>На телефоне:</strong> Смахните уже прошедшую пару <strong>вправо</strong> — появится значок звезды для быстрого перехода к отзыву.
                </p>
              </div>

              <div className="study-guide-card">
                <div className="study-guide-head">
                  <Export size={21} color="var(--color-accent-primary)" />
                  <span>Как поделиться днем</span>
                </div>
                <p className="study-guide-p">
                  🖥️ <strong>На ПК:</strong> Наведите курсор на заголовок дня — в правом углу появится иконка экспорта для сохранения картинки (не работает в Safari на macOS).
                </p>
                <p className="study-guide-p">
                  📱 <strong>На телефоне:</strong> Смахните заголовок дня <strong>влево</strong> (или нажмите иконку «Поделиться» в шапке дня).
                </p>
              </div>

              <div className="modal-section-eyebrow" style={{ marginTop: 8 }}>
                ФУНКЦИИ И НАСТРОЙКИ
              </div>

              <div className="study-guide-card">
                <div className="study-guide-head">
                  <Alarm size={21} color="var(--color-accent-primary)" />
                  <span>Как создать напоминание о паре</span>
                </div>
                <p className="study-guide-p">
                  Нажмите на значок карандаша ✎ у пары (или смахните пару влево на телефоне) ➔ вкладка «Напоминание» ➔ выберите дату, время и за сколько минут прислать уведомление в Telegram-бота @etisevolved_app ➔ нажмите «Сохранить».
                </p>
              </div>

              <div className="study-guide-card">
                <div className="study-guide-head">
                  <ArrowsClockwise size={21} color="var(--color-accent-primary)" />
                  <span>Синхронизация между устройствами</span>
                </div>
                <p className="study-guide-p">
                  Перейдите в раздел «Профиль» ➔ «Мои данные» ➔ включите синхронизацию. Все ваши заметки, пары и цветовые темы будут мгновенно переноситься на другие устройства.
                </p>
              </div>

              <div className="study-guide-card">
                <div className="study-guide-head">
                  <Keyboard size={21} color="var(--color-accent-primary)" />
                  <span>Горячие клавиши</span>
                </div>
                <p className="study-guide-p">Удобное управление порталом с клавиатуры.</p>
                <ul className="study-hotkeys-list">
                  <li><strong>Ctrl + K (или Cmd + K)</strong> — Глобальный поиск по ЕТИС</li>
                  <li><strong>Alt (Opt) + Shift + D</strong> или <strong>Alt (Opt) + 3</strong> — Дневник и дедлайны</li>
                  <li><strong>Alt (Opt) + Shift + S</strong> или <strong>Alt (Opt) + 8</strong> — Настройки</li>
                  <li><strong>Alt (Opt) + Shift + P</strong> или <strong>Alt (Opt) + 6</strong> — Мой профиль и достижения</li>
                  <li><strong>Alt (Opt) + Shift + C</strong> или <strong>Alt (Opt) + 4</strong> — График консультаций</li>
                  <li><strong>Alt (Opt) + Shift + N</strong> или <strong>Alt (Opt) + 7</strong> — Центр уведомлений</li>
                  <li><strong>Alt (Opt) + Shift + T</strong> или <strong>Alt (Opt) + 1</strong> — Моё расписание</li>
                  <li><strong>Alt (Opt) + 2</strong> — Мои оценки</li>
                  <li><strong>Esc</strong> — Закрыть любое открытое окно</li>
                </ul>
              </div>
            </>
          )}

          {/* ===== 6. ВЕРСИЯ ===== */}
          {!subView && section === 'version' && (
            <>
              <div className="modal-group-card">
                <div className="modal-row">
                  <div className="modal-row-leading">
                    <img
                      src="/bear-logo.png"
                      alt="ЕТИС EVOLVED"
                      className="bear-logo-img"
                      width={34}
                      height={34}
                    />
                    <div>
                      <div className="modal-row-title">ЕТИС EVOLVED</div>
                      <div className="modal-row-sub">
                        Версия {appConfig?.currentVersion || '1.0.3'}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Последнее обновление</div>
                    <div className="modal-row-sub">{formatBuildDate()}</div>
                  </div>
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Режим работы</div>
                    <div className="modal-row-sub">
                      {window.matchMedia('(display-mode: standalone)').matches
                        ? 'Установленное PWA-приложение'
                        : 'Веб-версия в браузере'}
                    </div>
                  </div>
                </div>
                {onOpenFeedback && (
                  <button
                    type="button"
                    className="modal-row modal-row-clickable"
                    onClick={onOpenFeedback}
                  >
                    <div className="modal-row-leading">
                      <Bug size={20} color="var(--color-red)" />
                      <span className="modal-row-title">Нашли ошибку?</span>
                    </div>
                    <CaretRight size={16} color="var(--color-text-secondary)" />
                  </button>
                )}
                <a
                  href="https://github.com/defl-orator/etis-evolved"
                  target="_blank"
                  rel="noreferrer"
                  className="modal-row modal-row-clickable"
                  style={{ textDecoration: 'none' }}
                >
                  <div className="modal-row-leading">
                    <ArrowSquareOut size={20} color="var(--color-accent-primary)" />
                    <span className="modal-row-title">Исходный код на GitHub</span>
                  </div>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </a>
              </div>

              {(appConfig?.versions?.length ?? 0) > 0 && (
                <div className="modal-group-card">
                  <div className="modal-row">
                    <div className="modal-row-title">История версий</div>
                  </div>
                  {appConfig!.versions.map((v) => {
                    const isCur = v.version === appConfig!.currentVersion;
                    return (
                      <div key={v.id} className="modal-row" style={{ alignItems: 'flex-start' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="modal-row-title" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span>v{v.version}</span>
                            {v.title && <span className="muted">· {v.title}</span>}
                            {isCur && <span className="sync-device-badge">ТЕКУЩАЯ</span>}
                          </div>
                          {v.date && <div className="modal-row-sub">{v.date}</div>}
                          {v.notes && (
                            <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)', marginTop: 4, whiteSpace: 'pre-wrap' }}>
                              {v.notes}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
        )}
      </div>
    </div>
  );
}

/* ==================== PAIR MODAL (Заметка | Push-напоминание | Настройки) ==================== */
interface PairModalProps {
  pair: IPair;
  dayIso?: string;
  isImportant?: boolean;
  onToggleImportant?: () => void;
  existingNote?: DiaryNote;
  existingOverride?: PairOverride;
  onSaveNote: (
    text: string,
    dueDate: string,
    details?: string,
    carryOver?: boolean,
    reminder?: string,
  ) => void;
  onDeleteNote: (id: string) => void;
  onSaveOverride: (override: PairOverride) => void;
  onResetOverride: () => void;
  onDeleteCustomPair?: () => void;
  onClose: () => void;
}

export function PairModal({
  pair,
  dayIso,
  isImportant,
  onToggleImportant,
  existingNote,
  existingOverride,
  onSaveNote,
  onDeleteNote,
  onSaveOverride,
  onResetOverride,
  onDeleteCustomPair,
  onClose,
}: PairModalProps) {
  const isPairPassed = (() => {
    if (!dayIso || !/^\d{4}-\d{2}-\d{2}$/.test(dayIso)) return false;
    const endOrStart = pair.timeEnd || pair.timeStart || '23:59';
    const [hh, mm] = endOrStart.split(':').map((n) => Number.parseInt(n, 10));
    const pairEnd = new Date(
      Number(dayIso.slice(0, 4)),
      Number(dayIso.slice(5, 7)) - 1,
      Number(dayIso.slice(8, 10)),
      Number.isFinite(hh) ? hh : 23,
      Number.isFinite(mm) ? mm : 59,
    );
    return pairEnd.getTime() < Date.now();
  })();

  const [tab, setTab] = useState<'note' | 'reminder' | 'edit'>('note');
  const [noteText, setNoteText] = useState(existingNote?.text ?? '');
  const [noteDetails, setNoteDetails] = useState(existingNote?.details ?? '');
  const [carryOver, setCarryOver] = useState(Boolean(existingNote?.carryOver));
  const [reminderEnabled, setReminderEnabled] = useState(
    !isPairPassed && Boolean(existingNote?.dueDate && existingNote.dueDate.includes('-')),
  );
  const [reminderLead, setReminderLead] = useState<string>(existingNote?.reminder || '30m');
  const [tgStatus, setTgStatus] = useState<TelegramBotStatus | null>(null);

  useEffect(() => {
    if (tab !== 'reminder') return;
    let active = true;
    void fetchTelegramBotStatus().then((st) => {
      if (active) setTgStatus(st);
    });
    return () => {
      active = false;
    };
  }, [tab]);
  const [dueDate, setDueDate] = useState(
    existingNote?.dueDate && existingNote.dueDate.includes('-')
      ? existingNote.dueDate.slice(0, 10)
      : dayIso || new Date().toISOString().slice(0, 10),
  );
  const [dueTime, setDueTime] = useState(
    existingNote?.dueDate?.match(/\d{2}:\d{2}/)?.[0] ?? pair.timeStart ?? '18:00',
  );

  const [subject, setSubject] = useState(existingOverride?.subject ?? pair.subject);
  const [teacher, setTeacher] = useState(existingOverride?.teacher ?? pair.teacher);
  const [audience, setAudience] = useState(existingOverride?.audience ?? pair.audience);
  const [timeStart, setTimeStart] = useState(existingOverride?.timeStart ?? pair.timeStart);
  const [timeEnd, setTimeEnd] = useState(existingOverride?.timeEnd ?? pair.timeEnd);

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim() && !noteDetails.trim()) return;
    const due = reminderEnabled && dueDate ? `${dueDate} ${dueTime}` : 'К ближайшей паре';
    onSaveNote(
      noteText.trim() || 'Заметка к паре',
      due,
      noteDetails.trim(),
      carryOver,
      reminderEnabled ? reminderLead : undefined,
    );
    onClose();
  };

  const handleSaveReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPairPassed) return;
    if (reminderEnabled && dueDate) {
      const [hh, mm] = (dueTime || '00:00').split(':').map((n) => Number.parseInt(n, 10));
      const targetTime = new Date(
        Number(dueDate.slice(0, 4)),
        Number(dueDate.slice(5, 7)) - 1,
        Number(dueDate.slice(8, 10)),
        Number.isFinite(hh) ? hh : 0,
        Number.isFinite(mm) ? mm : 0,
      );
      if (targetTime.getTime() < Date.now()) {
        emitPush('Время уже прошло', 'Выберите будущие дату и время для напоминания', 'warning');
        return;
      }
    }
    const due = reminderEnabled && dueDate ? `${dueDate} ${dueTime}` : 'К ближайшей паре';
    const textToSave = noteText.trim() || `Пара: ${pair.subject}`;
    onSaveNote(
      textToSave,
      due,
      noteDetails.trim(),
      carryOver,
      reminderEnabled ? reminderLead : undefined,
    );
    if (reminderEnabled) {
      const leadLabel =
        reminderLead === '0m'
          ? 'в указанное время'
          : reminderLead === '10m'
            ? 'за 10 мин'
            : reminderLead === '15m'
              ? 'за 15 мин'
              : reminderLead === '30m'
                ? 'за 30 мин'
                : reminderLead === '1d'
                  ? 'за 1 день'
                  : 'за 1 час';
      emitPush(
        'Push-напоминание сохранено',
        `${pair.subject} · ${dueDate} ${dueTime} (${leadLabel})`,
        'success',
        { eyebrow: 'НАПОМИНАНИЕ' },
      );
    }
    onClose();
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveOverride({
      subject: subject.trim() || pair.subject,
      teacher: teacher.trim(),
      audience: audience.trim(),
      timeStart,
      timeEnd,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 620, padding: 22 }} onClick={(e) => e.stopPropagation()}>
        {/* Точно как Image 8: сразу верхняя капсула [Заметка | Напоминание | Настройки] */}
        <div className="segmented-capsule" style={{ marginBottom: 18 }}>
          <button className={`segment-btn ${tab === 'note' ? 'active' : ''}`} onClick={() => setTab('note')}>
            Заметка
          </button>
          {tab !== 'note' && tab !== 'reminder' && <span className="tab-sep" />}
          <button className={`segment-btn ${tab === 'reminder' ? 'active' : ''}`} onClick={() => setTab('reminder')}>
            Напоминание
          </button>
          {tab !== 'reminder' && tab !== 'edit' && <span className="tab-sep" />}
          <button className={`segment-btn ${tab === 'edit' ? 'active' : ''}`} onClick={() => setTab('edit')}>
            Настройки
          </button>
        </div>

        {tab === 'note' && (
          <form onSubmit={handleSaveNote} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <div className="pair-modal-label">ЧТО НУЖНО СДЕЛАТЬ:</div>
              <textarea
                className="pair-modal-textarea"
                rows={2}
                placeholder="Кратко о задании…"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <div className="pair-modal-label">САМО ЗАДАНИЕ:</div>
              <textarea
                className="pair-modal-textarea"
                rows={3}
                placeholder="Условия, номера задач, полезные ссылки..."
                value={noteDetails}
                onChange={(e) => setNoteDetails(e.target.value)}
              />
            </div>

            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">На следующую пару</div>
                  <div className="modal-row-sub">Перенести заметку к следующему занятию</div>
                </div>
                <IosToggle checked={carryOver} onChange={setCarryOver} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, marginTop: 4 }}>
              {existingNote && (
                <button
                  type="button"
                  className="btn btn-danger-solid"
                  onClick={() => {
                    onDeleteNote(existingNote.id);
                    onClose();
                  }}
                >
                  Удалить
                </button>
              )}
              <button type="submit" className="btn btn-gradient" style={{ padding: '9px 20px' }}>
                Сохранить
              </button>
            </div>
          </form>
        )}

        {tab === 'reminder' && (
          <form onSubmit={handleSaveReminder} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Напоминание о паре в Telegram</div>
                  <div className="modal-row-sub">
                    {isPairPassed
                      ? 'Пара уже прошла — включить напоминание нельзя'
                      : tgStatus?.connected
                        ? 'Придёт уведомление от @etisevolved_app даже при закрытом приложении'
                        : 'Придёт в Telegram-бот @etisevolved_app (подключите в Профиль → Внешние сервисы)'}
                  </div>
                </div>
                <div style={isPairPassed ? { opacity: 0.45, pointerEvents: 'none' } : undefined}>
                  <IosToggle
                    checked={isPairPassed ? false : reminderEnabled}
                    onChange={(v) => {
                      if (!isPairPassed) setReminderEnabled(v);
                    }}
                  />
                </div>
              </div>

              {!isPairPassed && reminderEnabled && tgStatus && !tgStatus.connected && (
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Telegram-бот не подключён</div>
                    <div className="modal-row-sub">
                      Создайте токен в «Профиль → Внешние сервисы» и отправьте /connect боту
                    </div>
                  </div>
                  <a
                    href="https://t.me/etisevolved_app"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn"
                    style={{ padding: '6px 12px', fontSize: '0.8rem', textDecoration: 'none', flexShrink: 0 }}
                  >
                    Открыть бота
                  </a>
                </div>
              )}
            </div>

            <div>
              <div className="pair-modal-label">ТЕКСТ НАПОМИНАНИЯ:</div>
              <input
                className="input"
                placeholder={`Например: подготовить отчёт (${pair.subject})`}
                value={noteText}
                disabled={isPairPassed}
                onChange={(e) => setNoteText(e.target.value)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div className="pair-modal-label">ДАТА:</div>
                <input
                  className="input"
                  type="date"
                  value={dueDate}
                  disabled={isPairPassed}
                  onChange={(e) => {
                    setDueDate(e.target.value);
                    if (!reminderEnabled) setReminderEnabled(true);
                  }}
                />
              </div>
              <div>
                <div className="pair-modal-label">ВРЕМЯ:</div>
                <input
                  className="input"
                  type="time"
                  value={dueTime}
                  disabled={isPairPassed}
                  onChange={(e) => {
                    setDueTime(e.target.value);
                    if (!reminderEnabled) setReminderEnabled(true);
                  }}
                />
              </div>
            </div>

            <div>
              <div className="pair-modal-label">КОГДА ПРИСЛАТЬ В TELEGRAM:</div>
              <select
                className="select"
                value={reminderLead}
                disabled={isPairPassed}
                onChange={(e) => {
                  setReminderLead(e.target.value);
                  if (!reminderEnabled) setReminderEnabled(true);
                }}
              >
                <option value="0m">В указанное время</option>
                <option value="10m">За 10 минут</option>
                <option value="15m">За 15 минут</option>
                <option value="30m">За 30 минут</option>
                <option value="1h">За 1 час</option>
                <option value="1d">За 1 день</option>
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
              <div>
                {existingNote && (
                  <button
                    type="button"
                    className="btn btn-danger-solid"
                    onClick={() => {
                      onDeleteNote(existingNote.id);
                      onClose();
                    }}
                  >
                    Удалить
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn" onClick={onClose}>Закрыть</button>
                <button
                  type="submit"
                  className="btn btn-gradient"
                  style={{ padding: '9px 20px' }}
                  disabled={isPairPassed}
                >
                  Сохранить
                </button>
              </div>
            </div>
          </form>
        )}

        {tab === 'edit' && (
          <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {onToggleImportant && (
              <div className="modal-group-card">
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Важная пара</div>
                    <div className="modal-row-sub">Выделяет занятие красным акцентом в расписании</div>
                  </div>
                  <IosToggle checked={Boolean(isImportant)} onChange={() => onToggleImportant()} />
                </div>
              </div>
            )}
            <div>
              <div className="pair-modal-label">НАЗВАНИЕ ПРЕДМЕТА:</div>
              <input className="input" placeholder="Название предмета" value={subject} onChange={(e) => setSubject(e.target.value)} required />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div className="pair-modal-label">АУДИТОРИЯ:</div>
                <input className="input" placeholder="Напр. 309/2" value={audience} onChange={(e) => setAudience(e.target.value)} />
              </div>
              <div>
                <div className="pair-modal-label">ПРЕПОДАВАТЕЛЬ:</div>
                <input className="input" placeholder="ФИО преподавателя" value={teacher} onChange={(e) => setTeacher(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div className="pair-modal-label">НАЧАЛО:</div>
                <input className="input" type="time" value={timeStart} onChange={(e) => setTimeStart(e.target.value)} />
              </div>
              <div>
                <div className="pair-modal-label">ОКОНЧАНИЕ:</div>
                <input className="input" type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
              <div>
                {onDeleteCustomPair && (
                  <button
                    type="button"
                    className="btn btn-danger-solid"
                    onClick={() => {
                      onDeleteCustomPair();
                      onClose();
                    }}
                  >
                    <Trash size={15} /> Удалить пару
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                {existingOverride && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      onResetOverride();
                      onClose();
                    }}
                  >
                    <ArrowCounterClockwise size={15} /> Сбросить
                  </button>
                )}
                <button type="submit" className="btn btn-gradient" style={{ padding: '9px 20px' }}>
                  Сохранить
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ==================== CUSTOM PAIR MODAL (1-в-1 КАК REBORN!) ==================== */
interface CustomPairModalProps {
  initialWeekday?: string;
  onAdd: (item: CustomPairItem) => void;
  onClose: () => void;
}

const WEEKDAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

const CUSTOM_TYPES: { id: IPair['type']; label: string; short: string }[] = [
  { id: 'custom', label: 'Личное', short: 'ЛИЧН' },
  { id: 'lecture', label: 'Лекция', short: 'ЛЕК' },
  { id: 'practice', label: 'Практика', short: 'ПРАКТ' },
  { id: 'lab', label: 'Лабораторная', short: 'ЛАБ' },
  { id: 'consultation', label: 'Консультация', short: 'КОНС' },
];

function addMinutesToHm(hm: string, delta: number): string {
  const m = hm.match(/(\d{1,2}):(\d{2})/);
  if (!m) return '09:30';
  const total = (Number(m[1]) * 60 + Number(m[2]) + delta) % (24 * 60);
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Приводит предмет из дательного падежа (после «по») в именительный:
 * «математике» → «Математика», «иностранному языку» → «Иностранный язык»,
 * «программированию» → «Программирование», «истории» → «История», «праву» → «Право».
 */
function normalizeDativeWord(word: string): string {
  const lower = word.toLowerCase();
  if (lower.length < 4) return word;
  const exceptions: Record<string, string> = {
    праву: 'право',
    физре: 'физра',
    'физ-ре': 'физ-ра',
    математике: 'математика',
    физике: 'физика',
    информатике: 'информатика',
    экономике: 'экономика',
    статистике: 'статистика',
    логике: 'логика',
    этике: 'этика',
    педагогике: 'педагогика',
    политике: 'политика',
    лингвистике: 'лингвистика',
    алгебре: 'алгебра',
    геометрии: 'геометрия',
    литературе: 'литература',
    культуре: 'культура',
    архитектуре: 'архитектура',
    русскому: 'русский',
    английскому: 'английский',
    немецкому: 'немецкий',
    французскому: 'французский',
    китайскому: 'китайский',
    высшей: 'высшая',
    дискретной: 'дискретная',
    линейной: 'линейная',
    общей: 'общая',
  };
  if (exceptions[lower]) return exceptions[lower];

  // Прилагательные муж./ср. рода: -ому / -ему
  if (lower.endsWith('скому') || lower.endsWith('ческому') || lower.endsWith('кому') || lower.endsWith('гому') || lower.endsWith('хому')) {
    return lower.slice(0, -3) + 'ий';
  }
  if (lower.endsWith('ому')) return lower.slice(0, -3) + 'ый';
  if (lower.endsWith('ему')) return lower.slice(0, -3) + 'ий';

  // Прилагательные жен. рода: -ой / -ей
  if (lower.endsWith('ой') && lower.length > 5) return lower.slice(0, -2) + 'ая';
  if (lower.endsWith('ей') && lower.length > 5) return lower.slice(0, -2) + 'яя';

  // Существительные на -ия (-ии → -ия): истории, политологии, философии, химии
  if (lower.endsWith('ии')) return lower.slice(0, -1) + 'я';
  // Существительные на -ие (-ию → -ие): программированию, моделированию, праву
  if (lower.endsWith('ию')) return lower.slice(0, -1) + 'е';
  // Существительные 1 скл. (-е → -а): математике, физике, экономике, культуре
  if (lower.endsWith('е') && /[кхгтднмлрвсзпбф]е$/i.test(lower)) {
    return lower.slice(0, -1) + 'а';
  }
  // Существительные 2 скл. муж. рода (-у → ''): языку, анализу, менеджменту, маркетингу
  if (lower.endsWith('у') && /[кхгтднмлрзпбф]у$/i.test(lower)) {
    return lower.slice(0, -1);
  }
  return word;
}

function normalizeSubjectFromDative(raw: string): string {
  const words = raw.split(/\s+/).filter(Boolean);
  const stopWords = new Set(['в', 'на', 'для', 'с', 'со', 'и', 'по', 'при', 'о', 'об']);
  const out: string[] = [];
  let stopReached = false;
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    if (i > 0 && stopWords.has(w.toLowerCase())) {
      stopReached = true;
    }
    out.push(stopReached ? w : normalizeDativeWord(w));
  }
  return out.join(' ');
}

export function CustomPairModal({ initialWeekday, onAdd, onClose }: CustomPairModalProps) {
  const [smartText, setSmartText] = useState('');
  const [weekday, setWeekday] = useState(() => {
    if (initialWeekday && WEEKDAYS.includes(initialWeekday)) return initialWeekday;
    const todayIdx = (new Date().getDay() + 6) % 7;
    return WEEKDAYS[todayIdx] ?? 'Понедельник';
  });
  const [subject, setSubject] = useState('');
  const [timeStart, setTimeStart] = useState('08:00');
  const [timeEnd, setTimeEnd] = useState('09:30');
  const [pairType, setPairType] = useState<IPair['type']>('custom');
  const [repeatMode, setRepeatMode] = useState<'once' | 'weekly'>('once');
  const [audience, setAudience] = useState('');
  const [teacher, setTeacher] = useState('');

  // Умный локальный разбор строки в реальном времени (как в Reborn custom-pair-modal.js!)
  const handleSmartInput = (val: string) => {
    setSmartText(val);
    const lower = val.toLowerCase();
    let cleaned = val;
    let hadPo = /\bпо\s+/i.test(val);

    if (/лабораторн|лаба?\b/i.test(lower)) {
      setPairType('lab');
      cleaned = cleaned.replace(/лабораторн(?:ая|ую|ой|ые)?\s*(?:по\s*)?|лаба?\b\s*(?:по\s*)?/i, '');
    } else if (/лекци|лек\b/i.test(lower)) {
      setPairType('lecture');
      cleaned = cleaned.replace(/лекци(?:я|ю|и|й)?\s*(?:по\s*)?|лек\b\s*(?:по\s*)?/i, '');
    } else if (/практик|практ\b|семинар/i.test(lower)) {
      setPairType('practice');
      cleaned = cleaned.replace(/(?:практик(?:а|у|е|и)?|практ\b|семинар(?:ы|а)?)\s*(?:по\s*)?/i, '');
    } else if (/консультац/i.test(lower)) {
      setPairType('consultation');
      cleaned = cleaned.replace(/консультац(?:ия|ию|ии|ий)?\s*(?:по\s*)?/i, '');
    }

    const dayMap: [RegExp, string][] = [
      [/(?:в\s+)?понедельник\b|\bпн\b/i, 'Понедельник'],
      [/(?:во?\s+)?вторник\b|\bвт\b/i, 'Вторник'],
      [/(?:в\s+)?сред[ауе]\b|\bср\b/i, 'Среда'],
      [/(?:в\s+)?четверг\b|\bчт\b/i, 'Четверг'],
      [/(?:в\s+)?пятниц[ауе]\b|\bпт\b/i, 'Пятница'],
      [/(?:в\s+)?суббот[ауе]\b|\bсб\b/i, 'Суббота'],
      [/(?:в\s+)?воскресень[ея]\b|\bвс\b/i, 'Воскресенье'],
    ];
    for (const [rx, dayName] of dayMap) {
      if (rx.test(cleaned)) {
        setWeekday(dayName);
        cleaned = cleaned.replace(rx, ' ');
        break;
      }
    }

    const naturalTimeMatch = cleaned.match(/(?:в|на|к)?\s*(\d{1,2})\s+(утра|вечера|дня|ночи|часов|час|часа)\b/i);
    if (naturalTimeMatch) {
      let h = Number.parseInt(naturalTimeMatch[1], 10);
      const mod = naturalTimeMatch[2].toLowerCase();
      if ((mod.includes('вечер') || mod.includes('дня')) && h < 12) h += 12;
      else if (mod.includes('ноч') && h === 12) h = 0;
      const start = `${String(h).padStart(2, '0')}:00`;
      setTimeStart(start);
      setTimeEnd(addMinutesToHm(start, 90));
      cleaned = cleaned.replace(naturalTimeMatch[0], ' ');
    } else {
      const timeMatch = cleaned.match(/(?:(?:в|на|к)\s+)?(\d{1,2})[:.](\d{2})(?:\s*[-–]\s*(\d{1,2})[:.](\d{2}))?/i);
      if (timeMatch) {
        const start = `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
        setTimeStart(start);
        if (timeMatch[3] && timeMatch[4]) {
          setTimeEnd(`${timeMatch[3].padStart(2, '0')}:${timeMatch[4]}`);
        } else {
          setTimeEnd(addMinutesToHm(start, 90));
        }
        cleaned = cleaned.replace(timeMatch[0], ' ');
      }
    }

    const audSlash = cleaned.match(/(?:(?:в|ауд\.?|каб\.?)\s+)?(\d+[a-zа-я]?)\s*[/\\]\s*(\d+)\b/i);
    if (audSlash) {
      setAudience(`${audSlash[1]}/${audSlash[2]}`);
      cleaned = cleaned.replace(audSlash[0], ' ');
    } else {
      const audMatch = cleaned.match(/(?:ауд\.?|каб\.?)\s*([0-9а-яё/\\-]+)/i);
      if (audMatch) {
        setAudience(audMatch[1]);
        cleaned = cleaned.replace(audMatch[0], ' ');
      }
    }

    let subj = cleaned
      .replace(/\s+/g, ' ')
      .replace(/^[,\s-]+|[,\s-]+$/g, '')
      .replace(/^(?:по|в|на|с)\s+/i, (m) => {
        if (/^по\s+/i.test(m)) hadPo = true;
        return '';
      })
      .replace(/\s+(?:по|в|на|с)$/i, '')
      .trim();

    if (subj) {
      if (hadPo) {
        subj = normalizeSubjectFromDative(subj);
      }
      setSubject(subj.charAt(0).toUpperCase() + subj.slice(1));
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    const typeMeta = CUSTOM_TYPES.find((t) => t.id === pairType) ?? CUSTOM_TYPES[0];
    const id = `custom-${crypto.randomUUID()}`;
    const isUrl = /^https?:\/\//i.test(audience.trim());
    const pair: IPair = {
      id,
      position: 0,
      timeStart,
      timeEnd,
      subject: subject.trim(),
      type: typeMeta.id,
      typeLabel: typeMeta.label,
      shortType: typeMeta.short,
      teacher: teacher.trim(),
      audience: isUrl ? 'Онлайн' : audience.trim(),
      building: '',
      onlineLink: isUrl ? audience.trim() : undefined,
      isDistance: isUrl,
      isCustom: true,
      source: 'custom',
    };
    onAdd({ id, weekday, pair });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal-panel reborn-cp-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div className="drawer-handle modal-sheet-handle" />

        <div className="modal-header" style={{ marginBottom: 2 }}>
          <h3 className="modal-pane-title">Добавить пару</h3>
          <button
            type="button"
            className="modal-sheet-close-btn modal-mobile-close"
            onClick={onClose}
            title="Закрыть"
          >
            <X size={20} />
          </button>
        </div>

        {/* Умная строка ввода (как на скриншоте Reborn!) */}
        <div className="reborn-pill-field reborn-smart-pill">
          <Sparkle size={18} color="var(--color-accent-primary)" weight="regular" />
          <input
            autoFocus
            placeholder="Лабораторная по Иностранному языку в сфере IT в 17:00 в четверг..."
            value={smartText}
            onChange={(e) => handleSmartInput(e.target.value)}
          />
        </div>

        {/* Название предмета */}
        <div className="reborn-pill-field">
          <BookOpen size={18} color="var(--color-text-secondary)" />
          <input
            placeholder="Название предмета *"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
          />
        </div>

        {/* День недели + Начало + Конец */}
        <div className="reborn-cp-row-3">
          <div className="reborn-pill-field">
            <CalendarBlank size={18} color="var(--color-text-secondary)" />
            <select value={weekday} onChange={(e) => setWeekday(e.target.value)}>
              {WEEKDAYS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="reborn-pill-field">
            <Clock size={18} color="var(--color-text-secondary)" />
            <input
              type="time"
              value={timeStart}
              onChange={(e) => {
                setTimeStart(e.target.value);
                setTimeEnd(addMinutesToHm(e.target.value, 90));
              }}
            />
          </div>
          <div className="reborn-pill-field">
            <Flag size={18} color="var(--color-text-secondary)" />
            <input
              type="time"
              value={timeEnd}
              onChange={(e) => setTimeEnd(e.target.value)}
            />
          </div>
        </div>

        {/* Тип + Повторение */}
        <div className="reborn-cp-row-2">
          <div className="reborn-pill-field">
            <SquaresFour size={18} color="var(--color-text-secondary)" />
            <select
              value={pairType}
              onChange={(e) => setPairType(e.target.value as IPair['type'])}
            >
              {CUSTOM_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="reborn-pill-field">
            <Repeat size={18} color="var(--color-text-secondary)" />
            <select
              value={repeatMode}
              onChange={(e) => setRepeatMode(e.target.value as 'once' | 'weekly')}
            >
              <option value="once">Эта неделя</option>
              <option value="weekly">Каждую неделю</option>
            </select>
          </div>
        </div>

        {/* Аудитория/Ссылка + Преподаватель */}
        <div className="reborn-cp-row-2">
          <div className="reborn-pill-field">
            <MapPin size={18} color="var(--color-text-secondary)" />
            <input
              placeholder="Аудитория / Ссылка"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
            />
          </div>
          <div className="reborn-pill-field">
            <User size={18} color="var(--color-text-secondary)" />
            <input
              placeholder="Преподаватель"
              value={teacher}
              onChange={(e) => setTeacher(e.target.value)}
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
          <button
            type="submit"
            className="btn btn-gradient"
            style={{ padding: '10px 26px', fontSize: '0.92rem', fontWeight: 700 }}
          >
            Добавить
          </button>
        </div>
      </form>
    </div>
  );
}

/* ==================== NOTIFICATIONS MODAL (1-в-1 с ЕТИС REBORN) ==================== */
interface NotificationsModalProps {
  notifications: NotificationHistoryItem[];
  onMarkAllRead: () => void;
  onSelectNotification?: (item: NotificationHistoryItem) => void;
  onBackToDrawer?: () => void;
  onClose: () => void;
}

function renderNotifIcon(icon?: string) {
  switch (icon) {
    case 'school':
    case 'grade':
    case 'trending_up':
    case 'assessment':
      return <ChartLineUp size={21} weight="duotone" />;
    case 'alarm':
    case 'event':
    case 'schedule':
      return <Alarm size={21} weight="duotone" />;
    case 'campaign':
    case 'announcement':
    case 'mail':
      return <Megaphone size={21} weight="duotone" />;
    case 'auto_awesome':
    case 'tips_and_updates':
      return <Sparkle size={21} weight="duotone" />;
    case 'sync':
    case 'cloud_done':
      return <ArrowsClockwise size={21} weight="duotone" />;
    default:
      return <Bell size={21} weight="duotone" />;
  }
}

export function NotificationsModal({
  notifications,
  onMarkAllRead,
  onSelectNotification,
  onBackToDrawer,
  onClose,
}: NotificationsModalProps) {
  // Снимок непрочитанных на момент открытия окна, чтобы пользователь видел, что было новым
  const [initialUnreadIds] = useState<Set<string>>(
    () => new Set(notifications.filter((n) => !n.read).map((n) => n.id)),
  );
  const initialUnreadCount = initialUnreadIds.size;

  useEffect(() => {
    if (notifications.some((n) => !n.read)) {
      onMarkAllRead();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sortedHistory = [...notifications].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel notif-modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-handle modal-sheet-handle" />
        <div className="notif-modal-header">
          <div className="modal-pane-title-wrap">
            {onBackToDrawer && (
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={onBackToDrawer}
                title="Назад"
              >
                <ArrowLeft size={21} />
              </button>
            )}
            <h3 className="modal-pane-title">Уведомления</h3>
            {initialUnreadCount > 0 && (
              <span className="notif-unread-badge">{initialUnreadCount}</span>
            )}
          </div>
          <button
            type="button"
            className="modal-sheet-close-btn modal-mobile-close"
            onClick={onClose}
            title="Закрыть"
          >
            <X size={21} />
          </button>
        </div>

        <div className="notif-modal-body">
          {sortedHistory.length === 0 ? (
            <div className="notif-empty-state">
              <BellSlash size={48} weight="regular" style={{ opacity: 0.35 }} />
              <div className="notif-empty-title">Уведомлений пока нет</div>
              <div className="notif-empty-sub">
                Здесь будут сохраняться изменения ваших оценок, напоминания и оповещения.
              </div>
            </div>
          ) : (
            <div className="notif-history-list">
              {sortedHistory.map((n) => {
                const isUnread = initialUnreadIds.has(n.id);
                const timeStr = n.timestamp
                  ? new Date(n.timestamp).toLocaleDateString('ru-RU', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';

                let iconColor = 'var(--color-accent-primary)';
                let iconBg = 'var(--color-accent-active)';
                if (n.type === 'success') {
                  iconColor = 'var(--color-green)';
                  iconBg = 'rgba(52, 199, 89, 0.15)';
                } else if (n.type === 'warning') {
                  iconColor = 'var(--color-orange)';
                  iconBg = 'rgba(255, 149, 0, 0.15)';
                } else if (n.type === 'error') {
                  iconColor = 'var(--color-red)';
                  iconBg = 'rgba(255, 59, 48, 0.15)';
                }

                const bodyText = n.body || n.subtitle || '';
                const clickable = Boolean(n.targetUrl && onSelectNotification);

                return (
                  <div
                    key={n.id}
                    className={`notif-history-item ${isUnread ? 'is-unread' : 'is-read'} ${clickable ? 'is-clickable' : ''}`}
                    onClick={() => {
                      if (clickable) {
                        onSelectNotification?.(n);
                        onClose();
                      }
                    }}
                  >
                    <div
                      className="notif-icon-box"
                      style={{ background: iconBg, color: iconColor }}
                    >
                      {renderNotifIcon(n.icon)}
                    </div>
                    <div className="notif-item-content">
                      <div className="notif-item-top">
                        <span className="notif-item-category" style={{ color: iconColor }}>
                          {n.title}
                        </span>
                        {timeStr && <span className="notif-item-time">{timeStr}</span>}
                      </div>
                      {n.subject && <div className="notif-item-subject">{n.subject}</div>}
                      {bodyText && <div className="notif-item-body">{bodyText}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ==================== LOGIN MODAL ==================== */
interface LoginModalProps {
  onLogin: (username: string, password: string) => Promise<void>;
  onClose: () => void;
}

export function LoginModal({ onLogin, onClose }: LoginModalProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await onLogin(username, password);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-panel" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Вход в ЕТИС ПГНИУ</h3>
          <button type="button" className="btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="muted">
          Логин и пароль отправляются на student.psu.ru через ваш прокси; сессия хранится в HttpOnly-cookie.
        </div>
        <input className="input" placeholder="Логин (фамилия / email)" value={username} onChange={(e) => setUsername(e.target.value)} required />
        <input className="input" type="password" placeholder="Пароль" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <div style={{ color: 'var(--color-red)', fontSize: '0.88rem' }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button type="submit" className="btn btn-gradient" disabled={loading}>
            {loading ? 'Входим…' : 'Войти'}
          </button>
        </div>
      </form>
    </div>
  );
}
