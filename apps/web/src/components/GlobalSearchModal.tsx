import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowElbowDownLeft,
  ArrowLeft,
  Book,
  BookOpenText,
  Buildings,
  CalendarBlank,
  CalendarDots,
  CaretRight,
  ChalkboardTeacher,
  ChartBar,
  ChatsCircle,
  Clock,
  ClockCounterClockwise,
  FileText,
  FolderSimple,
  Gear,
  GraduationCap,
  Headset,
  IdentificationCard,
  ListChecks,
  MagnifyingGlass,
  MapPin,
  Megaphone,
  Notebook,
  PushPin,
  User,
  UsersThree,
  X,
} from '@phosphor-icons/react';
import type {
  IGuestAudience,
  IGuestFaculty,
  IGuestGroup,
  IGuestTeacher,
  ITimeTable,
} from '@etis-pwa/core';
import {
  fetchGuestAudienceTimetable,
  fetchGuestFaculties,
  fetchGuestGroupTimetable,
  fetchGuestTeacherTimetable,
  searchGuestAudiences,
  searchGuestGroups,
  searchGuestTeachers,
} from '../api/client';
import { useCenterActiveTab } from '../features/centerActiveTab';
import { RebornEmptyState } from './RebornEmptyState';

export interface GlobalSearchItem {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  iconKey?: string;
  onSelect: () => void;
}

type ModalMainTab = 'etis' | 'schedule';
const MONTHS_GEN_RU = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
] as const;

const WEEKDAY_INDEX_RU: Record<string, number> = {
  понедельник: 0,
  вторник: 1,
  среда: 2,
  четверг: 3,
  пятница: 4,
  суббота: 5,
  воскресенье: 6,
};

function getAcademicFirstMonday(now = new Date()): Date {
  const year = now.getFullYear();
  const sept1 = new Date(year, 8, 1);
  const dow = (sept1.getDay() + 6) % 7;
  const academicStart = new Date(year, 8, 1 - dow);
  const eduYear = now >= academicStart ? year : year - 1;
  const startSept1 = new Date(eduYear, 8, 1);
  const startDow = (startSept1.getDay() + 6) % 7;
  return new Date(eduYear, 8, 1 - startDow);
}

function getCurrentEduWeek(now = new Date()): number {
  const firstMonday = getAcademicFirstMonday(now);
  const diffDays = Math.floor((now.getTime() - firstMonday.getTime()) / (24 * 60 * 60 * 1000));
  return Math.max(1, Math.min(47, Math.floor(diffDays / 7) + 1));
}

function getWeekDayDateLabel(weekNum: number, weekday: string): string {
  const idx = WEEKDAY_INDEX_RU[weekday.trim().toLowerCase()];
  if (idx === undefined) return '';
  const firstMonday = getAcademicFirstMonday();
  const d = new Date(
    firstMonday.getFullYear(),
    firstMonday.getMonth(),
    firstMonday.getDate() + (weekNum - 1) * 7 + idx,
  );
  return `${d.getDate()} ${MONTHS_GEN_RU[d.getMonth()]}`;
}

function getWeekDateRangeLabel(weekNum: number): string {
  const firstMonday = getAcademicFirstMonday();
  const mon = new Date(
    firstMonday.getFullYear(),
    firstMonday.getMonth(),
    firstMonday.getDate() + (weekNum - 1) * 7,
  );
  const sat = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 5);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${mon.getDate()}.${pad(mon.getMonth() + 1)}–${sat.getDate()}.${pad(sat.getMonth() + 1)}`;
}

function parseGroupList(raw?: string): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
}

function formatGuestAudience(audience?: string, building?: string): string {
  const cleanAud = (audience ?? '').replace(/^ауд\.?\s*/i, '').replace(/^[.,;:\-–—]+|[.,;:\-–—]+$/g, '').trim();
  if (!cleanAud || !/[0-9а-яa-z]/i.test(cleanAud)) return '';
  if (/дистанц|online|онлайн/i.test(cleanAud)) return 'Дистанционно';
  const cleanBld = (building ?? '').trim();
  return cleanBld && !cleanAud.includes('/') ? `${cleanAud}/${cleanBld}` : cleanAud;
}

type GuestTab = 'group' | 'teacher' | 'audience';

interface SavedGuestTarget {
  kind: GuestTab;
  id: string;
  title: string;
  subtitle?: string;
  facultyId?: string;
  course?: number;
  period?: number;
  year?: number;
  cathedraId?: string;
}

const RECENT_ETIS_KEY = 'etis_evolved_recent_search_ids_v1';
const RECENT_GUEST_KEY = 'etis_evolved_recent_guest_v1';
const PINNED_GUEST_KEY = 'etis_evolved_guest_pinned_v1';

function readPinnedGuest(): SavedGuestTarget[] {
  try {
    const raw = localStorage.getItem(PINNED_GUEST_KEY);
    return raw ? (JSON.parse(raw) as SavedGuestTarget[]) : [];
  } catch {
    return [];
  }
}

function togglePinnedGuest(target: SavedGuestTarget): SavedGuestTarget[] {
  const prev = readPinnedGuest();
  const exists = prev.some((t) => t.kind === target.kind && t.id === target.id);
  const next = exists
    ? prev.filter((t) => !(t.kind === target.kind && t.id === target.id))
    : [target, ...prev].slice(0, 12);
  try {
    localStorage.setItem(PINNED_GUEST_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function readRecentIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_ETIS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function saveRecentId(id: string): string[] {
  const next = [id, ...readRecentIds().filter((x) => x !== id)].slice(0, 6);
  try {
    localStorage.setItem(RECENT_ETIS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function readRecentGuest(): SavedGuestTarget[] {
  try {
    const raw = localStorage.getItem(RECENT_GUEST_KEY);
    return raw ? (JSON.parse(raw) as SavedGuestTarget[]) : [];
  } catch {
    return [];
  }
}

function saveRecentGuest(target: SavedGuestTarget): SavedGuestTarget[] {
  const prev = readRecentGuest().filter((t) => !(t.kind === target.kind && t.id === target.id));
  const next = [target, ...prev].slice(0, 6);
  try {
    localStorage.setItem(RECENT_GUEST_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function renderItemIcon(iconKey?: string, kind?: string) {
  const size = 19;
  switch (iconKey) {
    case 'timetable':
      return <CalendarDots size={size} />;
    case 'marks':
      return <ChartBar size={size} />;
    case 'teach-plan':
      return <GraduationCap size={size} />;
    case 'announces':
      return <Megaphone size={size} />;
    case 'messages':
      return <ChatsCircle size={size} />;
    case 'library':
      return <Book size={size} />;
    case 'attendance':
    case 'visits-journal':
    case 'pe-slots':
      return <ListChecks size={size} />;
    case 'certificates':
    case 'orders':
    case 'contracts':
      return <FileText size={size} />;
    case 'portfolio':
      return <FolderSimple size={size} />;
    case 'personal-records':
    case 'change-password':
    case 'change-email':
      return <IdentificationCard size={size} />;
    case 'settings':
      return <Gear size={size} />;
    case 'bells':
      return <Clock size={size} />;
    case 'consultations':
      return <Headset size={size} />;
    case 'diary':
      return <BookOpenText size={size} />;
    default:
      if (kind === 'Пара') return <CalendarBlank size={size} />;
      if (kind === 'Оценка') return <ChartBar size={size} />;
      if (kind === 'Дневник') return <Notebook size={size} />;
      return <MagnifyingGlass size={size} />;
  }
}

interface GlobalSearchModalProps {
  items: GlobalSearchItem[];
  initialTab?: ModalMainTab;
  guestOnly?: boolean;
  currentWeek?: number;
  onBack?: () => void;
  onClose: () => void;
}

export function GlobalSearchModal({
  items,
  initialTab = 'etis',
  guestOnly = false,
  currentWeek,
  onBack,
  onClose,
}: GlobalSearchModalProps) {
  const [mainTab, setMainTab] = useState<ModalMainTab>(guestOnly ? 'schedule' : initialTab);

  // --- Вкладка 1: Поиск по ЕТИС ---
  const [q, setQ] = useState('');
  const [recentIds, setRecentIds] = useState<string[]>(readRecentIds);
  const [activeIdx, setActiveIdx] = useState(0);

  const norm = q.trim().toLowerCase();

  const displayedEtisItems = useMemo(() => {
    if (norm) {
      return items
        .filter(
          (i) =>
            i.title.toLowerCase().includes(norm) ||
            i.subtitle.toLowerCase().includes(norm) ||
            i.kind.toLowerCase().includes(norm),
        )
        .slice(0, 12);
    }
    const byId = new Map(items.map((i) => [i.id, i]));
    const recents = recentIds.map((id) => byId.get(id)).filter((x): x is GlobalSearchItem => Boolean(x));
    if (recents.length > 0) return recents;
    return items.slice(0, 6);
  }, [items, norm, recentIds]);

  useEffect(() => {
    setActiveIdx(0);
  }, [norm, mainTab]);

  const selectEtisItem = (item: GlobalSearchItem) => {
    setRecentIds(saveRecentId(item.id));
    item.onSelect();
    onClose();
  };

  const handleEtisKeyDown = (e: React.KeyboardEvent) => {
    if (mainTab !== 'etis' || displayedEtisItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % displayedEtisItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + displayedEtisItems.length) % displayedEtisItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = displayedEtisItems[activeIdx];
      if (target) selectEtisItem(target);
    }
  };

  // --- Вкладка 2: Расписание ПГНИУ (Преподаватели / Группы / Аудитории) ---
  const [guestTab, setGuestTab] = useState<GuestTab>('teacher');
  const mainTabsRef = useCenterActiveTab([mainTab]);
  const guestTabsRef = useCenterActiveTab([guestTab, mainTab]);
  const [faculties, setFaculties] = useState<IGuestFaculty[]>([]);
  const [facultyId, setFacultyId] = useState('');
  const [building, setBuilding] = useState('');
  const [guestQuery, setGuestQuery] = useState('');
  const [searchingGuest, setSearchingGuest] = useState(false);

  const [groups, setGroups] = useState<IGuestGroup[]>([]);
  const [teachers, setTeachers] = useState<IGuestTeacher[]>([]);
  const [audiences, setAudiences] = useState<IGuestAudience[]>([]);
  const [recentGuest, setRecentGuest] = useState<SavedGuestTarget[]>(readRecentGuest);
  const [pinnedGuest, setPinnedGuest] = useState<SavedGuestTarget[]>(readPinnedGuest);
  const isTargetPinned = (kind: GuestTab, id: string) =>
    pinnedGuest.some((p) => p.kind === kind && p.id === id);
  const handleTogglePin = (target: SavedGuestTarget) => {
    setPinnedGuest(togglePinnedGuest(target));
  };

  const defaultWeek = useMemo(
    () => (currentWeek && currentWeek > 0 ? currentWeek : getCurrentEduWeek()),
    [currentWeek],
  );
  const [activeTarget, setActiveTarget] = useState<SavedGuestTarget | null>(null);
  const [week, setWeek] = useState(defaultWeek);
  const guestWeeksRef = useCenterActiveTab([week, activeTarget?.id]);
  const [timetable, setTimetable] = useState<ITimeTable | null>(null);
  const [loadingTt, setLoadingTt] = useState(false);
  const [ttError, setTtError] = useState<string | null>(null);
  const [expandedGroupsId, setExpandedGroupsId] = useState<string | null>(null);
  const ttReqIdRef = useRef(0);
  const autoOpenedGuestRef = useRef(false);

  // В гостевом режиме (без входа) сразу открываем закреплённое расписание группы/преподавателя
  useEffect(() => {
    if (!guestOnly || autoOpenedGuestRef.current || activeTarget || pinnedGuest.length === 0) {
      return;
    }
    autoOpenedGuestRef.current = true;
    void loadTargetTimetable(pinnedGuest[0], defaultWeek);
  }, [guestOnly, pinnedGuest, activeTarget, defaultWeek]);

  useEffect(() => {
    if (mainTab !== 'schedule') return;
    fetchGuestFaculties()
      .then((list) => setFaculties(list))
      .catch(() => {});
  }, [mainTab]);

  useEffect(() => {
    if (mainTab !== 'schedule') return;
    const gq = guestQuery.trim();
    if (guestTab === 'group' && !gq && !facultyId) {
      setGroups([]);
      return;
    }
    if (guestTab === 'teacher' && gq.length < 2) {
      setTeachers([]);
      return;
    }
    if (guestTab === 'audience' && !gq && !building) {
      setAudiences([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchingGuest(true);
      try {
        if (guestTab === 'group') {
          const res = await searchGuestGroups(gq, facultyId || undefined);
          if (!cancelled) setGroups(res);
        } else if (guestTab === 'teacher') {
          const res = await searchGuestTeachers(gq);
          if (!cancelled) setTeachers(res);
        } else {
          const res = await searchGuestAudiences(gq, building || undefined);
          if (!cancelled) setAudiences(res);
        }
      } catch {
        // silent
      } finally {
        if (!cancelled) setSearchingGuest(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mainTab, guestTab, guestQuery, facultyId, building]);

  const loadTargetTimetable = async (target: SavedGuestTarget, targetWeek: number) => {
    const reqId = ++ttReqIdRef.current;
    setActiveTarget(target);
    setWeek(targetWeek);
    setExpandedGroupsId(null);
    setRecentGuest(saveRecentGuest(target));
    setLoadingTt(true);
    setTtError(null);
    try {
      let data: ITimeTable;
      if (target.kind === 'group') {
        data = await fetchGuestGroupTimetable({
          groupId: target.id,
          facultyId: target.facultyId,
          course: target.course,
          period: target.period,
          year: target.year,
          week: targetWeek,
        });
      } else if (target.kind === 'teacher') {
        data = await fetchGuestTeacherTimetable({
          teacherId: target.id,
          cathedraId: target.cathedraId,
          week: targetWeek,
        });
      } else {
        data = await fetchGuestAudienceTimetable(Number(target.id), targetWeek);
      }
      if (reqId !== ttReqIdRef.current) return;
      setTimetable(data);
    } catch (err) {
      if (reqId !== ttReqIdRef.current) return;
      setTtError(err instanceof Error ? err.message : 'Не удалось загрузить расписание');
      setTimetable(null);
    } finally {
      if (reqId === ttReqIdRef.current) {
        setLoadingTt(false);
      }
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="gsearch-modal-shell"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleEtisKeyDown}
      >
        <div className="drawer-handle modal-sheet-handle" />

        {/* Верхний ряд: стрелка возврата + заголовок + кнопка закрытия */}
        <div className="gsearch-header-row">
          <div className="modal-pane-title-wrap">
            <button
              type="button"
              className="modal-subview-back modal-mobile-only"
              onClick={onBack ?? onClose}
              title="Назад"
            >
              <ArrowLeft size={21} />
            </button>
            <h3 className="gsearch-header-title">
              {guestOnly ? 'Расписание ПГНИУ' : 'Глобальный поиск'}
            </h3>
          </div>
          <button
            type="button"
            className="modal-sheet-close-btn modal-mobile-close"
            onClick={onClose}
            title="Закрыть (Esc)"
          >
            <X size={21} />
          </button>
        </div>

        {/* Переключатель 2 вкладок — отдельной строкой под заголовком */}
        {!guestOnly && (
          <div className="gsearch-tabs-bar">
            <div className="segmented-capsule gsearch-main-tabs" ref={mainTabsRef}>
              <button
                type="button"
                className={`segment-btn ${mainTab === 'etis' ? 'active' : ''}`}
                onClick={() => setMainTab('etis')}
              >
                Поиск по ЕТИС
              </button>
              <button
                type="button"
                className={`segment-btn ${mainTab === 'schedule' ? 'active' : ''}`}
                onClick={() => setMainTab('schedule')}
              >
                Расписание ПГНИУ
              </button>
            </div>
          </div>
        )}

        {/* ==================== ВКЛАДКА 1: ГЛОБАЛЬНЫЙ ПОИСК (ТОЧНО КАК REBORN!) ==================== */}
        {mainTab === 'etis' && (
          <div className="gsearch-content">
            <div className="gsearch-input-pill">
              <MagnifyingGlass size={19} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
              <input
                autoFocus
                placeholder="Предмет, оценка, раздел, задание..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              {q && (
                <button type="button" className="guest-clear-btn" onClick={() => setQ('')}>
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="gsearch-section-head">
              <span>{norm ? 'РЕЗУЛЬТАТЫ' : recentIds.length > 0 ? 'НЕДАВНЕЕ' : 'БЫСТРЫЙ ПЕРЕХОД'}</span>
              {!norm && recentIds.length > 0 && (
                <button
                  type="button"
                  className="gsearch-clear-link"
                  onClick={() => {
                    localStorage.removeItem(RECENT_ETIS_KEY);
                    setRecentIds([]);
                  }}
                >
                  Очистить
                </button>
              )}
            </div>

            <div className="gsearch-cards-list">
              {displayedEtisItems.length === 0 ? (
                <div className="gsearch-empty">Ничего не найдено по запросу «{q}»</div>
              ) : (
                displayedEtisItems.map((item, idx) => {
                  const isActive = idx === activeIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`gsearch-card-item ${isActive ? 'active' : ''}`}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => selectEtisItem(item)}
                    >
                      <span className="gsearch-card-icon">
                        {renderItemIcon(item.iconKey, item.kind)}
                      </span>
                      <div className="gsearch-card-text">
                        <div className="gsearch-card-title">{item.title}</div>
                        <div className="gsearch-card-sub">{item.subtitle}</div>
                      </div>
                      <div className="gsearch-card-right">
                        {isActive && (
                          <span className="gsearch-open-hint">
                            Открыть <ArrowElbowDownLeft size={14} weight="bold" />
                          </span>
                        )}
                        <span className="gsearch-kind-pill">{item.kind.toUpperCase()}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ==================== ВКЛАДКА 2: ПОИСК РАСПИСАНИЯ ПГНИУ ==================== */}
        {mainTab === 'schedule' && (
          <div className="gsearch-content">
            {!activeTarget ? (
              <>
                <div className="segmented-capsule guest-tabs-capsule" ref={guestTabsRef}>
                  <button
                    type="button"
                    className={`segment-btn ${guestTab === 'group' ? 'active' : ''}`}
                    onClick={() => {
                      setGuestTab('group');
                      setGuestQuery('');
                    }}
                  >
                    <UsersThree size={16} /> <span>Группы</span>
                  </button>
                  <button
                    type="button"
                    className={`segment-btn ${guestTab === 'teacher' ? 'active' : ''}`}
                    onClick={() => {
                      setGuestTab('teacher');
                      setGuestQuery('');
                    }}
                  >
                    <ChalkboardTeacher size={16} /> <span>Преподаватели</span>
                  </button>
                  <button
                    type="button"
                    className={`segment-btn ${guestTab === 'audience' ? 'active' : ''}`}
                    onClick={() => {
                      setGuestTab('audience');
                      setGuestQuery('');
                    }}
                  >
                    <Buildings size={16} /> <span>Аудитории</span>
                  </button>
                </div>

                <div className="modal-group-card guest-filter-card">
                  {guestTab === 'group' && faculties.length > 0 && (
                    <div className="guest-field-row">
                      <span className="guest-field-label">Факультет</span>
                      <select
                        className="guest-clean-select"
                        value={facultyId}
                        onChange={(e) => setFacultyId(e.target.value)}
                      >
                        <option value="">Все факультеты</option>
                        {faculties.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {guestTab === 'audience' && (
                    <div className="guest-field-row">
                      <span className="guest-field-label">Корпус</span>
                      <select
                        className="guest-clean-select"
                        value={building}
                        onChange={(e) => setBuilding(e.target.value)}
                      >
                        <option value="">Все корпуса</option>
                        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'].map((b) => (
                          <option key={b} value={b}>
                            Корпус {b}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="guest-search-row">
                    <MagnifyingGlass size={18} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
                    <input
                      autoFocus
                      className="guest-search-input"
                      placeholder={
                        guestTab === 'group'
                          ? 'Название группы, например ПМИ-2-2024…'
                          : guestTab === 'teacher'
                            ? 'Фамилия преподавателя…'
                            : 'Номер аудитории, например 514…'
                      }
                      value={guestQuery}
                      onChange={(e) => setGuestQuery(e.target.value)}
                    />
                    {guestQuery && (
                      <button
                        type="button"
                        className="guest-clear-btn"
                        onClick={() => setGuestQuery('')}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {searchingGuest && (
                  <div className="muted" style={{ textAlign: 'center', padding: '6px 0', fontSize: '0.86rem' }}>
                    Ищем в расписании ПГНИУ…
                  </div>
                )}

                <div className="gsearch-cards-list">
                  {guestTab === 'group' &&
                    groups.slice(0, 20).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        className="gsearch-card-item"
                        onClick={() =>
                          loadTargetTimetable(
                            {
                              kind: 'group',
                              id: g.id,
                              title: g.name,
                              subtitle: g.facultyName,
                              facultyId: g.facultyId,
                              course: g.course,
                              period: g.period,
                              year: g.year,
                            },
                            defaultWeek,
                          )
                        }
                      >
                        <span className="gsearch-card-icon"><UsersThree size={19} /></span>
                        <div className="gsearch-card-text">
                          <div className="gsearch-card-title">{g.name}</div>
                          {g.facultyName && <div className="gsearch-card-sub">{g.facultyName}</div>}
                        </div>
                        <div className="gsearch-card-right">
                          <span className="gsearch-kind-pill">{g.course ?? 1} КУРС</span>
                          <CaretRight size={15} color="var(--color-text-secondary)" />
                        </div>
                      </button>
                    ))}

                  {guestTab === 'teacher' &&
                    teachers.slice(0, 20).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className="gsearch-card-item"
                        onClick={() =>
                          loadTargetTimetable(
                            {
                              kind: 'teacher',
                              id: t.id,
                              title: t.name,
                              subtitle: t.cathedraName,
                              cathedraId: t.cathedraId,
                            },
                            defaultWeek,
                          )
                        }
                      >
                        <span className="gsearch-card-icon"><ChalkboardTeacher size={19} /></span>
                        <div className="gsearch-card-text">
                          <div className="gsearch-card-title">{t.name}</div>
                          {t.cathedraName && <div className="gsearch-card-sub">{t.cathedraName}</div>}
                        </div>
                        <CaretRight size={15} color="var(--color-text-secondary)" />
                      </button>
                    ))}

                  {guestTab === 'audience' &&
                    audiences.slice(0, 20).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className="gsearch-card-item"
                        onClick={() =>
                          loadTargetTimetable(
                            {
                              kind: 'audience',
                              id: String(a.id),
                              title: `Аудитория ${a.name}`,
                              subtitle: a.building ? `Корпус ${a.building}` : undefined,
                            },
                            defaultWeek,
                          )
                        }
                      >
                        <span className="gsearch-card-icon"><MapPin size={19} /></span>
                        <div className="gsearch-card-text">
                          <div className="gsearch-card-title">{a.name}</div>
                          {a.building && <div className="gsearch-card-sub">Корпус {a.building}</div>}
                        </div>
                        <CaretRight size={15} color="var(--color-text-secondary)" />
                      </button>
                    ))}
                </div>

                {!searchingGuest &&
                  (guestQuery.trim().length >= 2 ||
                    (guestTab === 'group' && Boolean(facultyId)) ||
                    (guestTab === 'audience' && Boolean(building))) &&
                  ((guestTab === 'group' && groups.length === 0) ||
                    (guestTab === 'teacher' && teachers.length === 0) ||
                    (guestTab === 'audience' && audiences.length === 0)) && (
                    <div className="gsearch-empty">
                      {guestTab === 'teacher'
                        ? 'Преподаватель не найден — введите фамилию (от 2 букв) или должность.'
                        : guestTab === 'group'
                          ? 'Группа не найдена — попробуйте часть названия (например, «ПМИ» или «БИО») или выберите факультет.'
                          : 'Аудитория не найдена в расписании текущей недели — введите номер аудитории (например, «512» или «138») или выберите корпус.'}
                    </div>
                  )}

                {pinnedGuest.length > 0 && (
                  <>
                    <div className="gsearch-section-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <PushPin size={13} weight="fill" /> ЗАКРЕПЛЁННЫЕ РАСПИСАНИЯ
                      </span>
                    </div>
                    <div className="gsearch-cards-list">
                      {pinnedGuest.map((item) => (
                        <div key={`pin-${item.kind}-${item.id}`} className="gsearch-card-item gsearch-pin-row">
                          <button
                            type="button"
                            className="gsearch-pin-main"
                            onClick={() => loadTargetTimetable(item, defaultWeek)}
                          >
                            <span className="gsearch-card-icon">
                              {item.kind === 'group' ? (
                                <UsersThree size={19} />
                              ) : item.kind === 'teacher' ? (
                                <ChalkboardTeacher size={19} />
                              ) : (
                                <Buildings size={19} />
                              )}
                            </span>
                            <div className="gsearch-card-text">
                              <div className="gsearch-card-title">{item.title}</div>
                              <div className="gsearch-card-sub">
                                {item.subtitle ||
                                  (item.kind === 'group'
                                    ? 'Группа'
                                    : item.kind === 'teacher'
                                      ? 'Преподаватель'
                                      : 'Аудитория')}
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            className="gsearch-pin-btn is-pinned"
                            onClick={() => handleTogglePin(item)}
                            title="Открепить"
                          >
                            <PushPin size={16} weight="fill" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {recentGuest.length > 0 && (
                  <>
                    <div className="gsearch-section-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <ClockCounterClockwise size={13} /> НЕДАВНИЕ РАСПИСАНИЯ
                      </span>
                      <button
                        type="button"
                        className="gsearch-clear-link"
                        onClick={() => {
                          localStorage.removeItem(RECENT_GUEST_KEY);
                          setRecentGuest([]);
                        }}
                      >
                        Очистить
                      </button>
                    </div>
                    <div className="gsearch-cards-list">
                      {recentGuest.map((item) => (
                        <button
                          key={`${item.kind}-${item.id}`}
                          type="button"
                          className="gsearch-card-item"
                          onClick={() => loadTargetTimetable(item, defaultWeek)}
                        >
                          <span className="gsearch-card-icon">
                            {item.kind === 'group' ? (
                              <UsersThree size={19} />
                            ) : item.kind === 'teacher' ? (
                              <ChalkboardTeacher size={19} />
                            ) : (
                              <Buildings size={19} />
                            )}
                          </span>
                          <div className="gsearch-card-text">
                            <div className="gsearch-card-title">{item.title}</div>
                            <div className="gsearch-card-sub">
                              {item.subtitle ||
                                (item.kind === 'group'
                                  ? 'Группа'
                                  : item.kind === 'teacher'
                                    ? 'Преподаватель'
                                    : 'Аудитория')}
                            </div>
                          </div>
                          <CaretRight size={15} color="var(--color-text-secondary)" />
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    type="button"
                    className="guest-icon-circle-btn"
                    onClick={() => {
                      setActiveTarget(null);
                      setTimetable(null);
                      setTtError(null);
                    }}
                    title="Назад к поиску"
                  >
                    <ArrowLeft size={17} />
                  </button>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 800, fontSize: '0.98rem' }}>{activeTarget.title}</div>
                    {activeTarget.subtitle && (
                      <div className="muted" style={{ fontSize: '0.8rem' }}>{activeTarget.subtitle}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`guest-icon-circle-btn ${isTargetPinned(activeTarget.kind, activeTarget.id) ? 'is-pinned' : ''}`}
                    onClick={() => handleTogglePin(activeTarget)}
                    title={
                      isTargetPinned(activeTarget.kind, activeTarget.id)
                        ? 'Открепить из избранного'
                        : 'Закрепить расписание'
                    }
                  >
                    <PushPin
                      size={17}
                      weight={isTargetPinned(activeTarget.kind, activeTarget.id) ? 'fill' : 'regular'}
                    />
                  </button>
                </div>

                <div className="week-bar-unified">
                  <div className="week-capsule-inner" ref={guestWeeksRef}>
                    {(() => {
                      const firstW = timetable?.weekInfo?.first ?? 1;
                      const lastW = Math.max(
                        18,
                        defaultWeek + 2,
                        week,
                        timetable?.weekInfo?.last ?? 18,
                      );
                      return Array.from({ length: lastW - firstW + 1 }, (_, i) => firstW + i).map((w) => (
                        <button
                          key={w}
                          type="button"
                          className={`week-btn ${w === week ? 'active' : ''} ${w === defaultWeek && w !== week ? 'actual-week' : ''}`}
                          onClick={() => loadTargetTimetable(activeTarget, w)}
                        >
                          {w === week ? `${w} нед.` : w}
                        </button>
                      ));
                    })()}
                  </div>
                  <div className="week-date-chip">
                    {getWeekDateRangeLabel(week)}
                  </div>
                </div>

                {loadingTt && <div className="gsearch-empty">Загружаем расписание…</div>}
                {ttError && <div className="gsearch-empty" style={{ color: 'var(--color-red)' }}>{ttError}</div>}

                {timetable && !loadingTt && (() => {
                  const activeDays = timetable.days.filter((d) => d.pairs.length > 0);
                  if (activeDays.length === 0) {
                    return (
                      <RebornEmptyState
                        icon={<CalendarBlank size={40} weight="regular" />}
                        title="На этой неделе занятий нет"
                        subtitle="Выберите другую неделю в переключателе выше."
                      />
                    );
                  }
                  return (
                    <div className="gsearch-cards-list">
                      {activeDays.map((day) => {
                        let seq = 0;
                        const displayDate = day.dateLabel || getWeekDayDateLabel(week, day.weekday);
                        return (
                          <article key={day.weekday} className="reborn-card day-card">
                            <header className="day-header">
                              <span className="day-title-group">{day.weekday}</span>
                              {displayDate && <span className="day-date">{displayDate}</span>}
                            </header>
                            <div className="day-body">
                              {day.pairs.map((p, idx) => {
                                const num = ++seq;
                                const isAudienceMode = activeTarget.kind === 'audience';
                                const isTeacherMode = activeTarget.kind === 'teacher';
                                const roomLabel = isAudienceMode
                                  ? ''
                                  : formatGuestAudience(p.audience, p.building);
                                const groupsList = parseGroupList(
                                  isAudienceMode ? p.audience : isTeacherMode ? p.teacher : '',
                                );
                                const hasManyGroups = groupsList.length > 1;
                                const isExpanded = expandedGroupsId === p.id;
                                const teacherText = !isTeacherMode ? (p.teacher || '').trim() : '';

                                return (
                                  <div key={p.id} className="pair-block">
                                    <div className="pair-row">
                                      <div className="pair-left">
                                        <div className={`pair-type-tag ${p.type}`}>{p.shortType}</div>
                                        <div className="pair-pos">{num} пара</div>
                                        <div className="pair-time">{p.timeStart}</div>
                                      </div>
                                      <div style={{ minWidth: 0 }}>
                                        <div className="pair-subject">{p.subject}</div>
                                        {(roomLabel || teacherText || groupsList.length > 0) && (
                                          <div className="pair-meta-line">
                                            {roomLabel && (
                                              <span className="pair-meta-item">
                                                <MapPin size={18} weight="regular" />
                                                {roomLabel}
                                              </span>
                                            )}
                                            {teacherText && (
                                              <span className="pair-meta-item">
                                                <User size={18} weight="regular" />
                                                {teacherText}
                                              </span>
                                            )}
                                            {groupsList.length > 0 &&
                                              (hasManyGroups ? (
                                                <button
                                                  type="button"
                                                  className="peo-groups-pill"
                                                  onClick={() =>
                                                    setExpandedGroupsId(isExpanded ? null : p.id)
                                                  }
                                                >
                                                  <UsersThree size={15} weight="regular" />
                                                  {groupsList[0]} +{groupsList.length - 1}
                                                </button>
                                              ) : (
                                                <span className="pair-meta-item">
                                                  <UsersThree size={18} weight="regular" />
                                                  {groupsList[0]}
                                                </span>
                                              ))}
                                          </div>
                                        )}
                                        {isExpanded && hasManyGroups && (
                                          <div
                                            className="guest-meta-text"
                                            style={{ marginTop: 6, flexWrap: 'wrap', gap: 6 }}
                                          >
                                            {groupsList.map((g) => (
                                              <span
                                                key={g}
                                                style={{
                                                  padding: '2px 8px',
                                                  borderRadius: 999,
                                                  background: 'var(--color-highlight)',
                                                  fontSize: '0.76rem',
                                                }}
                                              >
                                                {g}
                                              </span>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                    {idx < day.pairs.length - 1 && <div className="pair-indented-divider" />}
                                  </div>
                                );
                              })}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
