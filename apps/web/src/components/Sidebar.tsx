import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowSquareOut,
  At,
  Bank,
  Bell,
  Book,
  BookOpenText,
  Books,
  CalendarBlank,
  CalendarDots,
  CalendarX,
  CaretRight,
  ChartBar,
  ChartBarHorizontal,
  ChatCenteredText,
  ChatsCircle,
  ClipboardText,
  Clock,
  EnvelopeSimple,
  File,
  FileText,
  FolderSimple,
  FolderUser,
  Gear,
  Globe,
  GraduationCap,
  IdentificationBadge,
  IdentificationCard,
  Info,
  Key,
  Lightbulb,
  ListBullets,
  ListChecks,
  MagnifyingGlass,
  Megaphone,
  Receipt,
  SignIn,
  SignOut,
  SneakerMove,
  SquaresFour,
  User,
  UserCircle,
  Users,
} from '@phosphor-icons/react';
import type { StudentInfo } from '@etis-pwa/core';
import { useI18n } from '../features/i18n';

export type PageId =
  | 'teach-plan'
  | 'timetable'
  | 'marks'
  | 'announces'
  | 'messages'
  | 'teachers'
  | 'feedback'
  | 'attendance'
  | 'visits-journal'
  | 'pe-slots'
  | 'library'
  | 'resources'
  | 'advice'
  | 'edu-standard'
  | 'about'
  | 'orders'
  | 'certificates'
  | 'contracts'
  | 'blank-forms'
  | 'portfolio'
  | 'term-test'
  | 'surveys'
  | 'change-password'
  | 'change-email'
  | 'personal-records'
  | 'diary'
  | 'profile';

interface SidebarProps {
  activePage: PageId;
  onSelectPage: (page: PageId) => void;
  onOpenSearch: (fromMobileDrawer?: boolean) => void;
  onOpenNotifications: (fromMobileDrawer?: boolean) => void;
  onOpenSettings: (fromMobileDrawer?: boolean) => void;
  onOpenProfile: (fromMobileDrawer?: boolean) => void;
  onOpenDiary: (fromMobileDrawer?: boolean) => void;
  onOpenLogin: () => void;
  onLogout: () => void;
  demoMode: boolean;
  student?: StudentInfo;
  unreadCount: number;
  mobileDrawerOpen: boolean;
  onToggleMobileDrawer: (open: boolean) => void;
  mobileFolderId?: string | null;
  onChangeMobileFolder?: (folderId: string | null) => void;
  activeModal?: 'settings' | 'profile' | 'diary' | null;
  onCloseActiveModal?: () => void;
}

interface FolderDef {
  id: string;
  label: string;
  icon: React.ReactNode;
  items: { id: PageId; label: string; icon: (active: boolean) => React.ReactNode }[];
  externalItems?: { key: string; label: string; url: string }[];
  showStudentCard?: boolean;
}

const BEAR_EASTER_PHRASES = [
  'эй',
  'прекрати',
  'голова кружится',
  'хватит!',
  'сейчас упаду...',
  'меня тошнит 🤢',
  'зачем ты это делаешь?',
  'ну всё, я обиделся',
  '...помогите...',
  '💫💫💫',
  'ты думаешь это смешно?',
  'у меня пиксели болят',
  'я пожалуюсь разработчику!',
  'остановись, кому говорю!',
  'ты экран сломаешь',
  'заняться совсем нечем?',
  'иди учись!',
  'пары сами себя не сдадут',
  'а курсовая написана?',
  'я просто логотип...',
  'я сейчас ЕТИС сломаю',
  'удаляю твои оценки...',
  'шучу, я так не умею',
  'но очень хотел бы!',
  'окей, я тебя игнорирую',
  '...',
  '......',
  'всё ещё тапаешь?',
  'какая выдержка...',
  'может, скачаешь кликер?',
  'я вызываю полицию',
  '🚨 виу-виу-виу 🚨',
  'сдаюсь, ты победил',
  'возьми с полки пирожок',
  'или автомат по физре',
  'хотя кого я обманываю',
  'я устал крутиться',
  'центробежный предел достигнут',
  'ты меня укачал 😵‍💫',
  'я вижу матрицу...',
  '01000101 01010100',
  'я ухожу в спящий режим',
  'zzZzzZzz...',
  'ты меня разбудил!',
  'требую надбавку за вредность',
  'создатель мне за это не платит',
  'просто. закрой. вкладку.',
  'я буду сниться тебе в кошмарах',
  'АСТАНАВИТЕС!!!',
  '💀 System Error 💀',
];

function BearLogo({ size = 36, tiltDeg = 0 }: { size?: number; tiltDeg?: number }) {
  return (
    <img
      src="/bear-logo.png"
      alt="ЕТИС EVOLVED"
      className="bear-logo-img"
      width={size}
      height={size}
      style={
        tiltDeg !== 0
          ? { transform: `rotate(${tiltDeg}deg) scale(1.15)` }
          : undefined
      }
    />
  );
}

export function Sidebar({
  activePage,
  onSelectPage,
  onOpenSearch,
  onOpenNotifications,
  onOpenSettings,
  onOpenProfile,
  onOpenDiary,
  onOpenLogin,
  onLogout,
  demoMode,
  student,
  unreadCount,
  mobileDrawerOpen,
  onToggleMobileDrawer,
  mobileFolderId: controlledMobileFolderId,
  onChangeMobileFolder,
  activeModal = null,
  onCloseActiveModal,
}: SidebarProps) {
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const [localMobileFolderId, setLocalMobileFolderId] = useState<string | null>(null);
  const mobileFolderId =
    controlledMobileFolderId !== undefined ? controlledMobileFolderId : localMobileFolderId;
  const setMobileFolderId = (next: string | null) => {
    setLocalMobileFolderId(next);
    onChangeMobileFolder?.(next);
  };
  const [bearTilt, setBearTilt] = useState(0);
  const [seenAnnounceCount, setSeenAnnounceCount] = useState(0);
  const [seenMessageCount, setSeenMessageCount] = useState(0);
  const [pinnedOtherPage, setPinnedOtherPage] = useState<PageId | null>(() => {
    if (activePage !== 'timetable' && activePage !== 'marks') return activePage;
    try {
      const saved = localStorage.getItem('etis_mobile_dock_other_page') as PageId | null;
      if (saved && saved !== 'timetable' && saved !== 'marks') return saved;
    } catch {
      // ignore
    }
    return null;
  });

  // Интерактивное перетаскивание капсулы дока пальцем (iOS 26/27 Liquid Glass tab bar scrubbing)
  const dockRef = useRef<HTMLElement | null>(null);
  const [dockDrag, setDockDrag] = useState<{ offsetPx: number; hoverIndex: number } | null>(null);
  const dockDragRef = useRef<{
    active: boolean;
    dragging: boolean;
    startX: number;
    startY: number;
    rectLeft: number;
    slotW: number;
    step: number;
    totalTabs: number;
    hoverIndex: number;
    suppressClickUntil: number;
  }>({
    active: false,
    dragging: false,
    startX: 0,
    startY: 0,
    rectLeft: 0,
    slotW: 0,
    step: 0,
    totalTabs: 3,
    hoverIndex: 0,
    suppressClickUntil: 0,
  });

  useEffect(() => {
    if (activePage !== 'timetable' && activePage !== 'marks') {
      setPinnedOtherPage(activePage);
      try {
        localStorage.setItem('etis_mobile_dock_other_page', activePage);
      } catch {
        // ignore
      }
    }
  }, [activePage]);

  const rawAnnounceCount = student?.announceCount ?? 0;
  const rawMessageCount = student?.messageCount ?? 0;

  useEffect(() => {
    if (activePage === 'announces' && rawAnnounceCount > 0) {
      setSeenAnnounceCount(rawAnnounceCount);
    } else if (activePage === 'messages' && rawMessageCount > 0) {
      setSeenMessageCount(rawMessageCount);
    }
  }, [activePage, rawAnnounceCount, rawMessageCount]);

  useEffect(() => {
    if (rawAnnounceCount < seenAnnounceCount) setSeenAnnounceCount(rawAnnounceCount);
  }, [rawAnnounceCount, seenAnnounceCount]);

  useEffect(() => {
    if (rawMessageCount < seenMessageCount) setSeenMessageCount(rawMessageCount);
  }, [rawMessageCount, seenMessageCount]);

  const hasUnreadAnnounces = rawAnnounceCount > seenAnnounceCount;
  const hasUnreadMessages = rawMessageCount > seenMessageCount;
  const hasUnreadInfo = hasUnreadAnnounces || hasUnreadMessages;

  const hasItemUnreadDot = (id: PageId): boolean =>
    (id === 'announces' && hasUnreadAnnounces) || (id === 'messages' && hasUnreadMessages);
  const hasFolderUnreadDot = (folderId: string): boolean =>
    folderId === 'messages' && hasUnreadInfo;
  const [bearSay, setBearSay] = useState('');
  const [bearSayVisible, setBearSayVisible] = useState(false);
  const [bearBubblePos, setBearBubblePos] = useState<{ left: number; top: number }>({
    left: 60,
    top: 64,
  });
  const bearClicksRef = useRef(0);
  const bearLeftRef = useRef(true);
  const bearLastTapRef = useRef(0);
  const bearTiltTimerRef = useRef<number | null>(null);
  const bearResetTimerRef = useRef<number | null>(null);
  const bearHideTimerRef = useRef<number | null>(null);

  const handleBearTap = (e: React.PointerEvent<HTMLElement>) => {
    const now = Date.now();
    if (now - bearLastTapRef.current < 50) return;
    bearLastTapRef.current = now;

    const rect = e.currentTarget.getBoundingClientRect();
    setBearBubblePos({
      left: Math.max(14, Math.min(rect.left + 44, window.innerWidth - 220)),
      top: rect.bottom + 6,
    });

    const angle = bearLeftRef.current ? -30 : 30;
    bearLeftRef.current = !bearLeftRef.current;
    setBearTilt(angle);
    if (bearTiltTimerRef.current) window.clearTimeout(bearTiltTimerRef.current);
    bearTiltTimerRef.current = window.setTimeout(() => setBearTilt(0), 250);

    bearClicksRef.current += 1;
    if (bearResetTimerRef.current) window.clearTimeout(bearResetTimerRef.current);
    bearResetTimerRef.current = window.setTimeout(() => {
      bearClicksRef.current = 0;
      setBearSayVisible(false);
    }, 3500);

    if (bearClicksRef.current % 10 === 0) {
      localStorage.setItem('etis_easter_egg_found', 'true');
      if (navigator.vibrate) navigator.vibrate(20);
      const phraseIdx = Math.min(
        Math.floor(bearClicksRef.current / 10) - 1,
        BEAR_EASTER_PHRASES.length - 1,
      );
      setBearSay(BEAR_EASTER_PHRASES[phraseIdx]);
      setBearSayVisible(true);
      if (bearHideTimerRef.current) window.clearTimeout(bearHideTimerRef.current);
      bearHideTimerRef.current = window.setTimeout(() => {
        setBearSayVisible(false);
      }, 2200);
    }
  };

  useEffect(() => {
    if (!mobileDrawerOpen) {
      setMobileFolderId(null);
    }
  }, [mobileDrawerOpen]);

  const { t, formatPersonName } = useI18n();
  const hasMenuInfo =
    !demoMode && Array.isArray(student?.availablePages) && student.availablePages.length > 0;
  const hasPeSlots = !hasMenuInfo || student!.availablePages!.includes('pe-slots');
  const extraLinks = !demoMode && student?.extraNavLinks ? student.extraNavLinks : [];

  // Точные иконки Phosphor из icon-map.js и mobile-menu.js (fill при активной вкладке!)
  const folders: FolderDef[] = [
    {
      id: 'messages',
      label: t('nav.messages'),
      icon: <ChatsCircle size={22} weight="regular" />,
      items: [
        { id: 'announces', label: t('nav.announces'), icon: (a) => <Megaphone size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'messages', label: t('nav.messages'), icon: (a) => <EnvelopeSimple size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'teachers', label: t('nav.teachers'), icon: (a) => <Users size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'feedback', label: t('nav.feedback'), icon: (a) => <ChatsCircle size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    {
      id: 'attendance',
      label: t('nav.folder.attendance'),
      icon: <ListChecks size={22} weight="regular" />,
      items: [
        { id: 'attendance', label: t('nav.attendance'), icon: (a) => <CalendarX size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'visits-journal', label: t('nav.visitsJournal'), icon: (a) => <ListBullets size={21} weight={a ? 'fill' : 'regular'} /> },
        ...(hasPeSlots
          ? [{ id: 'pe-slots' as PageId, label: t('nav.peSlots'), icon: (a: boolean) => <SneakerMove size={21} weight={a ? 'fill' : 'regular'} /> }]
          : []),
      ],
    },
    {
      id: 'resources',
      label: t('nav.folder.resources'),
      icon: <Books size={22} weight="regular" />,
      items: [
        { id: 'library', label: t('nav.library'), icon: (a) => <Book size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'resources', label: t('nav.resources'), icon: (a) => <Globe size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'advice', label: t('nav.advice'), icon: (a) => <Lightbulb size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'edu-standard', label: t('nav.eduStandard'), icon: (a) => <Bank size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'about', label: t('nav.about'), icon: (a) => <Info size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    {
      id: 'documents',
      label: t('nav.group.documents'),
      icon: <FolderSimple size={22} weight="regular" />,
      items: [
        { id: 'orders', label: t('nav.orders'), icon: (a) => <ClipboardText size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'certificates', label: t('nav.certificates'), icon: (a) => <FileText size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'contracts', label: t('nav.contracts'), icon: (a) => <Receipt size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'blank-forms', label: t('nav.blankForms'), icon: (a) => <File size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'portfolio', label: t('nav.portfolio'), icon: (a) => <FolderUser size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    {
      id: 'surveys',
      label: t('nav.surveys'),
      icon: <ChartBarHorizontal size={22} weight="regular" />,
      items: [
        { id: 'term-test', label: t('nav.termTest'), icon: (a) => <ChatCenteredText size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'surveys', label: t('nav.surveys'), icon: (a) => <ChartBarHorizontal size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    {
      id: 'account',
      label: t('nav.folder.account'),
      icon: <IdentificationBadge size={20} weight="regular" />,
      showStudentCard: true,
      items: [
        { id: 'change-password', label: 'Password', icon: (a) => <Key size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'change-email', label: 'Email', icon: (a) => <At size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'personal-records', label: t('nav.personalRecords'), icon: (a) => <IdentificationCard size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    ...(extraLinks.length > 0
      ? [
          {
            id: 'extra-etis',
            label: t('nav.group.other'),
            icon: <SquaresFour size={21} weight="regular" />,
            items: [],
            externalItems: extraLinks.map((lnk) => ({
              key: lnk.href,
              label: lnk.title,
              url: /^https?:\/\//i.test(lnk.rawHref)
                ? lnk.rawHref
                : `https://student.psu.ru/pls/stu_cus_et/${lnk.rawHref.replace(/^\/+/, '')}`,
            })),
          } satisfies FolderDef,
        ]
      : []),
  ];

  const toggleFolder = (id: string) => {
    setOpenFolders((prev) => (prev[id] ? {} : { [id]: true }));
  };

  const go = (page: PageId) => {
    onSelectPage(page);
    onToggleMobileDrawer(false);
  };

  /* ==================== DESKTOP SIDEBAR (IMAGE 1!) ==================== */
  const renderDesktopSidebar = () => (
    <>
      <div className="sidebar-header">
        <div
          className="sidebar-brand"
          onPointerDown={handleBearTap}
          style={{ cursor: 'pointer', touchAction: 'manipulation', userSelect: 'none' }}
        >
          <BearLogo size={36} tiltDeg={bearTilt} />
          <span>ЕТИС</span>
        </div>
        <div className="sidebar-header-pill">
          <button onClick={() => onOpenSearch(false)} title="Глобальный поиск (⌘K)">
            <MagnifyingGlass size={19} weight="regular" />
          </button>
          <span className="pill-sep" />
          <button onClick={() => onOpenNotifications(false)} title="Уведомления">
            <Bell size={19} weight="regular" />
            {unreadCount > 0 && <span className="notif-dot" />}
          </button>
        </div>
      </div>

      <button
        className={`sidebar-nav-item ${activePage === 'teach-plan' ? 'active' : ''}`}
        onClick={() => go('teach-plan')}
      >
        <span className="sidebar-nav-icon">
          <GraduationCap size={22} weight={activePage === 'teach-plan' ? 'fill' : 'regular'} />
        </span>
        <span>{t('nav.teachPlan')}</span>
      </button>

      <div className="sidebar-divider" />

      <button
        className={`sidebar-nav-item ${activePage === 'timetable' ? 'active' : ''}`}
        onClick={() => go('timetable')}
      >
        <span className="sidebar-nav-icon">
          <CalendarDots size={22} weight={activePage === 'timetable' ? 'fill' : 'regular'} />
        </span>
        <span>{t('nav.timetable')}</span>
      </button>
      <button
        className={`sidebar-nav-item ${activePage === 'marks' ? 'active' : ''}`}
        onClick={() => go('marks')}
      >
        <span className="sidebar-nav-icon">
          <ChartBar size={22} weight={activePage === 'marks' ? 'fill' : 'regular'} />
        </span>
        <span>{t('nav.marks')}</span>
      </button>

      <div className="sidebar-divider" />

      {/* Папки с динамической подменой названия/иконки на активную вложенную вкладку! */}
      {folders.map((folder) => {
        const isOpen = Boolean(openFolders[folder.id]);
        const activeChild = folder.items.find((i) => i.id === activePage);
        const showReplacedHeader = !isOpen && Boolean(activeChild);

        return (
          <div key={folder.id} className={`sidebar-folder ${isOpen ? 'is-open' : ''}`}>
            <button
              className={`sidebar-nav-item ${showReplacedHeader ? 'active' : ''}`}
              onClick={() => toggleFolder(folder.id)}
            >
              <span className="sidebar-nav-icon">
                {showReplacedHeader && activeChild ? activeChild.icon(true) : folder.icon}
              </span>
              <span>{showReplacedHeader && activeChild ? activeChild.label : folder.label}</span>
              <span className="sidebar-nav-end">
                {hasFolderUnreadDot(folder.id) && (
                  <span
                    className="tab-unread-dot"
                    title="Есть новые объявления или сообщения"
                  />
                )}
                <span
                  className="sidebar-chevron"
                  style={showReplacedHeader ? { color: '#ffffff' } : undefined}
                >
                  <CaretRight size={15} weight="bold" />
                </span>
              </span>
            </button>

            <div className="sidebar-folder-collapse">
              <div className="sidebar-folder-inner">
                <div className="sidebar-folder-children">
                  {folder.showStudentCard && student && (
                    <>
                      <div className="sidebar-account-row">
                        <User size={19} />
                        <strong>{student.name}</strong>
                      </div>
                      <div className="sidebar-account-row">
                        <Bank size={19} />
                        <span>{student.faculty}</span>
                      </div>
                      <div className="sidebar-account-row">
                        <Clock size={19} />
                        <span>{student.educationForm || 'очная'}</span>
                      </div>
                      <div className="sidebar-account-row">
                        <CalendarBlank size={19} />
                        <span>{student.year || '2026'}</span>
                      </div>
                      <div className="sidebar-account-divider" />
                    </>
                  )}
                  {folder.items.map((item) => {
                    const isItemActive = activePage === item.id;
                    return (
                      <button
                        key={item.id}
                        className={`sidebar-sub-item ${isItemActive ? 'active' : ''}`}
                        onClick={() => {
                          go(item.id);
                          setOpenFolders((prev) => ({ ...prev, [folder.id]: false }));
                        }}
                      >
                        <span className="sidebar-nav-icon" style={{ width: 24 }}>
                          {item.icon(isItemActive)}
                        </span>
                        <span>{item.label}</span>
                        {hasItemUnreadDot(item.id) && (
                          <span className="tab-unread-dot" />
                        )}
                      </button>
                    );
                  })}
                  {folder.externalItems?.map((ext) => (
                    <a
                      key={ext.key}
                      href={ext.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sidebar-sub-item"
                      style={{ textDecoration: 'none' }}
                      onClick={() => setOpenFolders((prev) => ({ ...prev, [folder.id]: false }))}
                    >
                      <span className="sidebar-nav-icon" style={{ width: 24 }}>
                        <ArrowSquareOut size={19} weight="regular" />
                      </span>
                      <span>{ext.label}</span>
                    </a>
                  ))}
                  {folder.showStudentCard && (
                    <button
                      className="sidebar-sub-item"
                      onClick={() => {
                        setOpenFolders((prev) => ({ ...prev, [folder.id]: false }));
                        if (demoMode) onOpenLogin();
                        else onLogout();
                      }}
                    >
                      <span className="sidebar-nav-icon" style={{ width: 24 }}>
                        {demoMode ? <SignIn size={19} /> : <SignOut size={19} />}
                      </span>
                      <span>{demoMode ? 'Войти в ЕТИС' : 'Выход'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}

      <div className="sidebar-divider" />

      <button className="sidebar-nav-item" onClick={() => onOpenSettings(false)}>
        <span className="sidebar-nav-icon">
          <Gear size={22} weight="regular" />
        </span>
        <span>Настройки</span>
      </button>
      <button className="sidebar-nav-item" onClick={() => onOpenProfile(false)}>
        <span className="sidebar-nav-icon">
          <UserCircle size={22} weight="regular" />
        </span>
        <span>Профиль</span>
      </button>
      <button className="sidebar-nav-item" onClick={() => onOpenDiary(false)}>
        <span className="sidebar-nav-icon">
          <BookOpenText size={22} weight="regular" />
        </span>
        <span>Дневник</span>
      </button>
    </>
  );

  /* ==================== SEPARATE MOBILE SHEET (1-В-1 КАК ЕТИС REBORN!) ==================== */
  const activeMobileFolder = mobileFolderId
    ? folders.find((f) => f.id === mobileFolderId) ?? null
    : null;

  const renderMobileSheet = () => {
    if (activeMobileFolder) {
      return (
        <div key={`folder-${activeMobileFolder.id}`} className="mobile-menu-page-anim mobile-menu-page-forward">
          <div className="mobile-subview-header">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="mobile-subview-back-btn"
                onClick={() => setMobileFolderId(null)}
                title="Назад"
              >
                <ArrowLeft size={22} />
              </button>
              <span className="mobile-subview-title">{activeMobileFolder.label}</span>
            </div>
          </div>

          {activeMobileFolder.showStudentCard && student && (
            <div className="mobile-sheet-group mobile-account-card">
              <div className="sidebar-account-row">
                <User size={20} />
                <strong>{student.name}</strong>
              </div>
              <div className="sidebar-account-row">
                <Bank size={20} />
                <span>{student.faculty}</span>
              </div>
              <div className="sidebar-account-row">
                <Clock size={20} />
                <span>{student.educationForm || 'очная'}</span>
              </div>
              <div className="sidebar-account-row">
                <CalendarBlank size={20} />
                <span>{student.year || '2026'}</span>
              </div>
            </div>
          )}

          <div className="mobile-sheet-group">
            {activeMobileFolder.items.map((item) => {
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`mobile-sheet-row ${isActive ? 'is-active-row' : ''}`}
                  onClick={() => go(item.id)}
                >
                  {item.icon(isActive)}
                  <span>{item.label}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    {hasItemUnreadDot(item.id) && <span className="tab-unread-dot" />}
                    <CaretRight size={16} color={isActive ? '#ffffff' : 'var(--color-text-muted)'} />
                  </span>
                </button>
              );
            })}
            {activeMobileFolder.externalItems?.map((ext) => (
              <a
                key={ext.key}
                href={ext.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mobile-sheet-row"
                style={{ textDecoration: 'none' }}
                onClick={() => onToggleMobileDrawer(false)}
              >
                <ArrowSquareOut size={20} weight="regular" />
                <span>{ext.label}</span>
                <CaretRight size={16} color="var(--color-text-muted)" />
              </a>
            ))}
            {activeMobileFolder.showStudentCard && (
              <button
                type="button"
                className="mobile-sheet-row"
                onClick={() => {
                  onToggleMobileDrawer(false);
                  if (demoMode) onOpenLogin();
                  else onLogout();
                }}
              >
                {demoMode ? <SignIn size={20} /> : <SignOut size={20} />}
                <span>{demoMode ? 'Войти в ЕТИС' : 'Выход'}</span>
                <CaretRight size={16} color="var(--color-text-muted)" />
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div key="mobile-root" className="mobile-menu-page-anim mobile-menu-page-back">
        <div className="sidebar-header mobile-sheet-header">
          <div
            className="sidebar-brand mobile-sheet-brand"
            onPointerDown={handleBearTap}
            style={{ cursor: 'pointer', touchAction: 'manipulation', userSelect: 'none' }}
          >
            <BearLogo size={30} tiltDeg={bearTilt} />
            <span>ЕТИС EVOLVED</span>
          </div>
          <div className="sidebar-header-pill mobile-sheet-pill">
            <button
              onClick={() => {
                onOpenSearch(true);
              }}
            >
              <MagnifyingGlass size={18} />
            </button>
            <span className="pill-sep" />
            <button
              onClick={() => {
                onOpenNotifications(true);
              }}
            >
              <Bell size={18} />
              {unreadCount > 0 && <span className="notif-dot" />}
            </button>
          </div>
        </div>

        {/* Группа 1: Мой учебный план */}
        <div className="mobile-sheet-group">
          <button
            type="button"
            className={`mobile-sheet-row ${activePage === 'teach-plan' ? 'is-active-row' : ''}`}
            onClick={() => go('teach-plan')}
          >
            <GraduationCap size={22} weight={activePage === 'teach-plan' ? 'fill' : 'regular'} />
            <span>Мой учебный план</span>
            <CaretRight
              size={16}
              color={activePage === 'teach-plan' ? '#ffffff' : 'var(--color-text-muted)'}
            />
          </button>
        </div>

        {/* Группа 2: Все 6 папок ЕТИС (прямые потомки -> четкие разделители + переход на подэкран!) */}
        <div className="mobile-sheet-group">
          {folders.map((folder) => {
            const activeChild = folder.items.find((i) => i.id === activePage);
            return (
              <button
                key={folder.id}
                type="button"
                className={`mobile-sheet-row ${activeChild ? 'is-active-row' : ''}`}
                onClick={() => setMobileFolderId(folder.id)}
              >
                {activeChild ? activeChild.icon(true) : folder.icon}
                <span>{activeChild ? activeChild.label : folder.label}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  {hasFolderUnreadDot(folder.id) && <span className="tab-unread-dot" />}
                  <CaretRight
                    size={16}
                    color={activeChild ? '#ffffff' : 'var(--color-text-muted)'}
                  />
                </span>
              </button>
            );
          })}
        </div>

        {/* Группа 3: Настройки, Профиль, Дневник */}
        <div className="mobile-sheet-group">
          <button
            type="button"
            className="mobile-sheet-row"
            onClick={() => {
              onOpenSettings(true);
            }}
          >
            <Gear size={22} />
            <span>Настройки</span>
            <CaretRight size={16} color="var(--color-text-muted)" />
          </button>
          <button
            type="button"
            className="mobile-sheet-row"
            onClick={() => {
              onOpenProfile(true);
            }}
          >
            <UserCircle size={22} />
            <span>Профиль</span>
            <CaretRight size={16} color="var(--color-text-muted)" />
          </button>
          <button
            type="button"
            className="mobile-sheet-row"
            onClick={() => {
              onOpenDiary(true);
            }}
          >
            <BookOpenText size={22} />
            <span>Дневник</span>
            <CaretRight size={16} color="var(--color-text-muted)" />
          </button>
        </div>
      </div>
    );
  };

  const renderOtherDockIcon = (page: PageId, isActive = true) => {
    const w = isActive ? 'fill' : 'regular';
    const sz = 23;
    switch (page) {
      case 'teach-plan': return <GraduationCap size={sz} weight={w} />;
      case 'announces': return <Megaphone size={sz} weight={w} />;
      case 'messages': return <EnvelopeSimple size={sz} weight={w} />;
      case 'teachers': return <Users size={sz} weight={w} />;
      case 'feedback': return <ChatsCircle size={sz} weight={w} />;
      case 'attendance': return <CalendarX size={sz} weight={w} />;
      case 'visits-journal': return <ListBullets size={sz} weight={w} />;
      case 'pe-slots': return <SneakerMove size={sz} weight={w} />;
      case 'library': return <Book size={sz} weight={w} />;
      case 'resources': return <Globe size={sz} weight={w} />;
      case 'advice': return <Lightbulb size={sz} weight={w} />;
      case 'edu-standard': return <Bank size={sz} weight={w} />;
      case 'about': return <Info size={sz} weight={w} />;
      case 'orders': return <ClipboardText size={sz} weight={w} />;
      case 'certificates': return <FileText size={sz} weight={w} />;
      case 'contracts': return <Receipt size={sz} weight={w} />;
      case 'blank-forms': return <File size={sz} weight={w} />;
      case 'portfolio': return <FolderUser size={sz} weight={w} />;
      case 'term-test': return <ChatCenteredText size={sz} weight={w} />;
      case 'surveys': return <ChartBarHorizontal size={sz} weight={w} />;
      case 'change-password': return <Key size={sz} weight={w} />;
      case 'change-email': return <At size={sz} weight={w} />;
      case 'personal-records': return <IdentificationCard size={sz} weight={w} />;
      default: return <Books size={sz} weight={w} />;
    }
  };

  const dynamicDockPage: PageId | null =
    activePage !== 'timetable' && activePage !== 'marks' ? activePage : pinnedOtherPage;

  return (
    <>
      <aside className="reborn-sidebar">{renderDesktopSidebar()}</aside>

      {/* Нижний плавающий док: скользящая Liquid Glass капсула (как в iOS 26/27) с интерактивным свайпом */}
      {(() => {
        const totalTabs = dynamicDockPage ? 4 : 3;
        const activeTabIndex =
          activeModal || mobileDrawerOpen
            ? totalTabs - 1
            : activePage === 'timetable'
              ? 0
              : activePage === 'marks'
                ? 1
                : dynamicDockPage && activePage === dynamicDockPage
                  ? 2
                  : 0;
        const effectiveIndex = dockDrag ? dockDrag.hoverIndex : activeTabIndex;
        const gapPx = 4;
        const padPx = 5;
        const indicatorWidth = `calc((100% - ${padPx * 2}px - ${(totalTabs - 1) * gapPx}px) / ${totalTabs})`;
        const indicatorTransform = dockDrag
          ? `translate3d(${dockDrag.offsetPx}px, 0, 0)`
          : `translate3d(calc(${activeTabIndex} * 100% + ${activeTabIndex * gapPx}px), 0, 0)`;

        const activateDockTab = (tabIndex: number) => {
          if (tabIndex === 0) {
            onCloseActiveModal?.();
            onToggleMobileDrawer(false);
            go('timetable');
          } else if (tabIndex === 1) {
            onCloseActiveModal?.();
            onToggleMobileDrawer(false);
            go('marks');
          } else if (dynamicDockPage && tabIndex === 2) {
            onCloseActiveModal?.();
            onToggleMobileDrawer(false);
            go(dynamicDockPage);
          } else {
            if (activeModal) {
              onCloseActiveModal?.();
              onToggleMobileDrawer(true);
            } else if (!mobileDrawerOpen) {
              onToggleMobileDrawer(true);
            }
          }
        };

        const handleDockTouchStart = (e: React.TouchEvent<HTMLElement>) => {
          if (e.touches.length !== 1) return;
          const nav = dockRef.current;
          if (!nav) return;
          const touch = e.touches[0];
          const rect = nav.getBoundingClientRect();
          const innerW = rect.width - padPx * 2;
          const slotW = (innerW - (totalTabs - 1) * gapPx) / totalTabs;
          const step = slotW + gapPx;
          dockDragRef.current = {
            ...dockDragRef.current,
            active: true,
            dragging: false,
            startX: touch.clientX,
            startY: touch.clientY,
            rectLeft: rect.left,
            slotW,
            step,
            totalTabs,
            hoverIndex: activeTabIndex,
          };
        };

        const handleDockTouchMove = (e: React.TouchEvent<HTMLElement>) => {
          const st = dockDragRef.current;
          if (!st.active || e.touches.length !== 1) return;
          const touch = e.touches[0];
          const dx = touch.clientX - st.startX;
          const dy = touch.clientY - st.startY;
          if (!st.dragging) {
            if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) {
              st.active = false;
              return;
            }
            if (Math.abs(dx) < 6) return;
            st.dragging = true;
          }
          const relX = touch.clientX - st.rectLeft - padPx;
          const maxOffset = (st.totalTabs - 1) * st.step;
          const offsetPx = Math.max(0, Math.min(maxOffset, relX - st.slotW / 2));
          const hoverIndex = Math.max(
            0,
            Math.min(st.totalTabs - 1, Math.floor(relX / st.step)),
          );
          if (hoverIndex !== st.hoverIndex) {
            st.hoverIndex = hoverIndex;
            if (navigator.vibrate) navigator.vibrate(6);
          }
          setDockDrag({ offsetPx, hoverIndex });
        };

        const handleDockTouchEnd = () => {
          const st = dockDragRef.current;
          if (!st.active) return;
          const wasDragging = st.dragging;
          const targetIdx = st.hoverIndex;
          st.active = false;
          st.dragging = false;
          if (wasDragging) {
            st.suppressClickUntil = Date.now() + 360;
            setDockDrag(null);
            activateDockTab(targetIdx);
          }
        };

        const handleDockClickGuard = (fn: () => void) => {
          if (Date.now() < dockDragRef.current.suppressClickUntil) return;
          fn();
        };

        const dockEl = (
      <nav
        ref={dockRef}
        className="mobile-dock"
        dir="ltr"
        aria-label="Мобильная навигация"
        onTouchStart={handleDockTouchStart}
        onTouchMove={handleDockTouchMove}
        onTouchEnd={handleDockTouchEnd}
        onTouchCancel={handleDockTouchEnd}
      >
        <span
          className={`dock-sliding-indicator ${dockDrag ? 'is-dragging' : ''}`}
          style={{
            width: indicatorWidth,
            transform: indicatorTransform,
          }}
        >
          <span key={`${activeTabIndex}-${totalTabs}`} className="dock-sliding-pill" />
        </span>
        <button
          className={`dock-btn ${effectiveIndex === 0 ? 'active' : ''}`}
          onClick={() =>
            handleDockClickGuard(() => {
              onCloseActiveModal?.();
              onToggleMobileDrawer(false);
              go('timetable');
            })
          }
          title="Расписание"
        >
          <CalendarDots
            size={24}
            weight={effectiveIndex === 0 ? 'fill' : 'regular'}
          />
        </button>
        <button
          className={`dock-btn ${effectiveIndex === 1 ? 'active' : ''}`}
          onClick={() =>
            handleDockClickGuard(() => {
              onCloseActiveModal?.();
              onToggleMobileDrawer(false);
              go('marks');
            })
          }
          title="Оценки"
        >
          <ChartBar
            size={24}
            weight={effectiveIndex === 1 ? 'fill' : 'regular'}
          />
        </button>
        {dynamicDockPage && (
          <button
            className={`dock-btn ${effectiveIndex === 2 ? 'active' : ''}`}
            onClick={() =>
              handleDockClickGuard(() => {
                onCloseActiveModal?.();
                onToggleMobileDrawer(false);
                go(dynamicDockPage);
              })
            }
            title="Последний раздел"
          >
            {renderOtherDockIcon(dynamicDockPage, effectiveIndex === 2)}
          </button>
        )}
        <button
          className={`dock-btn dock-menu-btn ${effectiveIndex === totalTabs - 1 ? 'active' : ''}`}
          onClick={() =>
            handleDockClickGuard(() => {
              if (activeModal) {
                onCloseActiveModal?.();
                onToggleMobileDrawer(true);
              } else {
                onToggleMobileDrawer(!mobileDrawerOpen);
              }
            })
          }
          title={
            activeModal === 'settings'
              ? 'Настройки'
              : activeModal === 'profile'
                ? 'Профиль'
                : activeModal === 'diary'
                  ? 'Дневник'
                  : 'Меню'
          }
        >
          <span className="dock-icon-wrap">
            {activeModal === 'settings' ? (
              <Gear size={24} weight="fill" />
            ) : activeModal === 'profile' ? (
              <UserCircle size={24} weight="fill" />
            ) : activeModal === 'diary' ? (
              <BookOpenText size={24} weight="fill" />
            ) : (
              <SquaresFour size={24} weight={effectiveIndex === totalTabs - 1 ? 'fill' : 'regular'} />
            )}
            {!activeModal && (hasUnreadInfo || unreadCount > 0) && <span className="dock-unread-dot" />}
          </span>
        </button>
      </nav>
        );
        return typeof document !== 'undefined' ? createPortal(dockEl, document.body) : dockEl;
      })()}

      {/* Полноэкранная мобильная страница «Меню» с групповыми карточками */}
      <div
        className={`mobile-drawer-backdrop ${mobileDrawerOpen ? 'open' : ''}`}
      >
        <div className="mobile-drawer-sheet">
          {renderMobileSheet()}
        </div>
      </div>

      {/* Облачко пасхалки медведя поверх сайдбара (не обрезается overflow) */}
      <div
        className={`logo-say-hey ${bearSayVisible ? 'active' : ''}`}
        style={{ left: bearBubblePos.left, top: bearBubblePos.top }}
        aria-live="polite"
      >
        {bearSay}
      </div>
    </>
  );
}
