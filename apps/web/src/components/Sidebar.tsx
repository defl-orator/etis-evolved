import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  At,
  Bank,
  Bell,
  Book,
  BookOpenText,
  Books,
  Bug,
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
  Sparkle,
  SquaresFour,
  User,
  UserCircle,
  Users,
} from '@phosphor-icons/react';
import type { StudentInfo } from '@etis-pwa/core';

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
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
  onOpenDiary: () => void;
  onOpenFeedback: () => void;
  onOpenLogin: () => void;
  onLogout: () => void;
  demoMode: boolean;
  student?: StudentInfo;
  unreadCount: number;
  mobileDrawerOpen: boolean;
  onToggleMobileDrawer: (open: boolean) => void;
}

interface FolderDef {
  id: string;
  label: string;
  icon: React.ReactNode;
  items: { id: PageId; label: string; icon: (active: boolean) => React.ReactNode }[];
  showStudentCard?: boolean;
}

function BearLogo() {
  return (
    <img
      src="/bear-logo.png"
      alt="ЕТИС EVOLVED"
      className="bear-logo-img"
      width={36}
      height={36}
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
  onOpenFeedback,
  onOpenLogin,
  onLogout,
  demoMode,
  student,
  unreadCount,
  mobileDrawerOpen,
  onToggleMobileDrawer,
}: SidebarProps) {
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const [mobileFolderId, setMobileFolderId] = useState<string | null>(null);

  useEffect(() => {
    if (!mobileDrawerOpen) {
      setMobileFolderId(null);
    }
  }, [mobileDrawerOpen]);

  // Точные иконки Phosphor из icon-map.js и mobile-menu.js (fill при активной вкладке!)
  const folders: FolderDef[] = [
    {
      id: 'messages',
      label: 'Сообщения',
      icon: <ChatsCircle size={22} weight="regular" />,
      items: [
        { id: 'announces', label: 'Объявления', icon: (a) => <Megaphone size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'messages', label: 'Сообщения от преподавателей', icon: (a) => <EnvelopeSimple size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'teachers', label: 'Преподаватели', icon: (a) => <Users size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'feedback', label: 'Обратная связь', icon: (a) => <ChatsCircle size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    {
      id: 'attendance',
      label: 'Посещаемость',
      icon: <ListChecks size={22} weight="regular" />,
      items: [
        { id: 'attendance', label: 'Пропущенные занятия', icon: (a) => <CalendarX size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'visits-journal', label: 'Журнал посещений', icon: (a) => <ListBullets size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'pe-slots', label: 'Запись на физкультуру', icon: (a) => <SneakerMove size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    {
      id: 'resources',
      label: 'Ресурсы',
      icon: <Books size={22} weight="regular" />,
      items: [
        { id: 'library', label: 'Библиотека', icon: (a) => <Book size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'resources', label: 'Электронные ресурсы', icon: (a) => <Globe size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'advice', label: 'Рекомендации и советы', icon: (a) => <Lightbulb size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'edu-standard', label: 'Образовательный стандарт', icon: (a) => <Bank size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'about', label: 'О ресурсе', icon: (a) => <Info size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    {
      id: 'documents',
      label: 'Документы',
      icon: <FolderSimple size={22} weight="regular" />,
      items: [
        { id: 'orders', label: 'Приказы', icon: (a) => <ClipboardText size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'certificates', label: 'Заказ справок', icon: (a) => <FileText size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'contracts', label: 'Договоры', icon: (a) => <Receipt size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'blank-forms', label: 'Бланки форм и документов', icon: (a) => <File size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'portfolio', label: 'Портфолио', icon: (a) => <FolderUser size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    {
      id: 'surveys',
      label: 'Опросы',
      icon: <ChartBarHorizontal size={22} weight="regular" />,
      items: [
        { id: 'term-test', label: 'Анкетирование по семестру', icon: (a) => <ChatCenteredText size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'surveys', label: 'Специальные опросы', icon: (a) => <ChartBarHorizontal size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
    {
      id: 'account',
      label: 'Аккаунт',
      icon: <IdentificationBadge size={20} weight="regular" />,
      showStudentCard: true,
      items: [
        { id: 'change-password', label: 'Смена пароля', icon: (a) => <Key size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'change-email', label: 'Указать email', icon: (a) => <At size={21} weight={a ? 'fill' : 'regular'} /> },
        { id: 'personal-records', label: 'Смена личной записи', icon: (a) => <IdentificationCard size={21} weight={a ? 'fill' : 'regular'} /> },
      ],
    },
  ];

  const toggleFolder = (id: string) => {
    setOpenFolders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const go = (page: PageId) => {
    onSelectPage(page);
    onToggleMobileDrawer(false);
  };

  /* ==================== DESKTOP SIDEBAR (IMAGE 1!) ==================== */
  const renderDesktopSidebar = () => (
    <>
      <div className="sidebar-header">
        <div className="sidebar-brand">
          <BearLogo />
          <span>ЕТИС</span>
        </div>
        <div className="sidebar-header-pill">
          <button onClick={() => onOpenSearch(false)} title="Глобальный поиск (⌘K)">
            <MagnifyingGlass size={19} weight="regular" />
          </button>
          <span className="pill-sep" />
          <button onClick={onOpenNotifications} title="Уведомления">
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
        <span>Мой учебный план</span>
      </button>

      <div className="sidebar-divider" />

      <button
        className={`sidebar-nav-item ${activePage === 'timetable' ? 'active' : ''}`}
        onClick={() => go('timetable')}
      >
        <span className="sidebar-nav-icon">
          <CalendarDots size={22} weight={activePage === 'timetable' ? 'fill' : 'regular'} />
        </span>
        <span>Мое расписание</span>
      </button>
      <button
        className={`sidebar-nav-item ${activePage === 'marks' ? 'active' : ''}`}
        onClick={() => go('marks')}
      >
        <span className="sidebar-nav-icon">
          <ChartBar size={22} weight={activePage === 'marks' ? 'fill' : 'regular'} />
        </span>
        <span>Мои оценки</span>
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
              <span
                className="sidebar-chevron"
                style={showReplacedHeader ? { color: '#ffffff' } : undefined}
              >
                <CaretRight size={15} weight="bold" />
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
                      </button>
                    );
                  })}
                  {folder.showStudentCard && (
                    <button
                      className="sidebar-sub-item"
                      onClick={() => {
                        setOpenFolders((prev) => ({ ...prev, [folder.id]: false }));
                        if (demoMode) onOpenLogin();
                        else onLogout();
                      }}
                    >
                      <span className="sidebar-nav-icon" style={{ width: 22 }}>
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

      <button className="sidebar-nav-item" onClick={onOpenSettings}>
        <span className="sidebar-nav-icon">
          <Gear size={22} weight="regular" />
        </span>
        <span>Настройки</span>
      </button>
      <button className="sidebar-nav-item" onClick={onOpenProfile}>
        <span className="sidebar-nav-icon">
          <UserCircle size={22} weight="regular" />
        </span>
        <span>Профиль</span>
      </button>
      <button className="sidebar-nav-item" onClick={onOpenDiary}>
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
        <>
          <div className="drawer-handle" />

          <div className="mobile-subview-header">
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
                  <CaretRight size={16} color="var(--color-text-muted)" />
                </button>
              );
            })}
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
        </>
      );
    }

    return (
      <>
        <div className="drawer-handle" />

        <div className="sidebar-header mobile-sheet-header">
          <div className="sidebar-brand mobile-sheet-brand">
            <img
              src="/bear-logo.png"
              alt="ЕТИС EVOLVED"
              className="bear-logo-img"
              width={30}
              height={30}
            />
            <span>ЕТИС</span>
          </div>
          <div className="sidebar-header-pill mobile-sheet-pill">
            <button
              onClick={() => {
                onToggleMobileDrawer(false);
                onOpenSearch(true);
              }}
            >
              <MagnifyingGlass size={18} />
            </button>
            <span className="pill-sep" />
            <button
              onClick={() => {
                onToggleMobileDrawer(false);
                onOpenNotifications();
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
            <GraduationCap size={22} />
            <span>Мой учебный план</span>
            <CaretRight size={16} color="var(--color-text-muted)" />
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
                <CaretRight size={16} color="var(--color-text-muted)" />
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
              onToggleMobileDrawer(false);
              onOpenSettings();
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
              onToggleMobileDrawer(false);
              onOpenProfile();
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
              onToggleMobileDrawer(false);
              onOpenDiary();
            }}
          >
            <BookOpenText size={22} />
            <span>Дневник</span>
            <CaretRight size={16} color="var(--color-text-muted)" />
          </button>
        </div>

        {/* Группа 4: ЕТИС EVOLVED, Нашли ошибку? (выход находится внутри папки «Аккаунт», как в Reborn!) */}
        <div className="mobile-sheet-group">
          <button
            type="button"
            className="mobile-sheet-row"
            onClick={() => {
              onToggleMobileDrawer(false);
              onOpenSettings();
            }}
          >
            <Sparkle size={22} />
            <span style={{ fontWeight: 700 }}>ЕТИС EVOLVED</span>
            <CaretRight size={16} color="var(--color-text-muted)" />
          </button>
          <button
            type="button"
            className="mobile-sheet-row"
            onClick={() => {
              onToggleMobileDrawer(false);
              onOpenFeedback();
            }}
          >
            <Bug size={22} />
            <span>Нашли ошибку?</span>
            <CaretRight size={16} color="var(--color-text-muted)" />
          </button>
        </div>
      </>
    );
  };

  const renderOtherDockIcon = (page: PageId) => {
    const w = !mobileDrawerOpen ? 'fill' : 'regular';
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

  const isOtherPage = activePage !== 'timetable' && activePage !== 'marks';

  return (
    <>
      <aside className="reborn-sidebar">{renderDesktopSidebar()}</aside>

      {/* Нижний плавающий док (с динамической 4-й кнопкой активного раздела как в Reborn!) */}
      <nav className="mobile-dock" aria-label="Мобильная навигация">
        <button
          className={`dock-btn ${activePage === 'timetable' && !mobileDrawerOpen ? 'active' : ''}`}
          onClick={() => go('timetable')}
          title="Расписание"
        >
          <CalendarDots size={24} weight={activePage === 'timetable' && !mobileDrawerOpen ? 'fill' : 'regular'} />
        </button>
        <button
          className={`dock-btn ${activePage === 'marks' && !mobileDrawerOpen ? 'active' : ''}`}
          onClick={() => go('marks')}
          title="Оценки"
        >
          <ChartBar size={24} weight={activePage === 'marks' && !mobileDrawerOpen ? 'fill' : 'regular'} />
        </button>
        {isOtherPage && (
          <button
            className={`dock-btn ${!mobileDrawerOpen ? 'active' : ''}`}
            onClick={() => onToggleMobileDrawer(false)}
            title="Текущий раздел"
          >
            {renderOtherDockIcon(activePage)}
          </button>
        )}
        <button
          className={`dock-btn ${mobileDrawerOpen ? 'active' : ''}`}
          onClick={() => onToggleMobileDrawer(!mobileDrawerOpen)}
          title="Меню"
        >
          <SquaresFour size={24} weight={mobileDrawerOpen ? 'fill' : 'regular'} />
        </button>
      </nav>

      {/* Отдельная мобильная шторка с групповыми карточками */}
      <div
        className={`mobile-drawer-backdrop ${mobileDrawerOpen ? 'open' : ''}`}
        onClick={() => onToggleMobileDrawer(false)}
      >
        <div className="mobile-drawer-sheet" onClick={(e) => e.stopPropagation()}>
          {renderMobileSheet()}
        </div>
      </div>
    </>
  );
}
