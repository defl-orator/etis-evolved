import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Buildings,
  CaretRight,
  ChalkboardTeacher,
  ClockCounterClockwise,
  MagnifyingGlass,
  MapPin,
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

const RECENT_GUEST_KEY = 'etis_evolved_recent_guest_v1';

function readRecentTargets(): SavedGuestTarget[] {
  try {
    const raw = localStorage.getItem(RECENT_GUEST_KEY);
    return raw ? (JSON.parse(raw) as SavedGuestTarget[]) : [];
  } catch {
    return [];
  }
}

function saveRecentTarget(target: SavedGuestTarget): SavedGuestTarget[] {
  const prev = readRecentTargets().filter((t) => !(t.kind === target.kind && t.id === target.id));
  const next = [target, ...prev].slice(0, 6);
  try {
    localStorage.setItem(RECENT_GUEST_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

interface GuestTimetableModalProps {
  onClose: () => void;
}

export function GuestTimetableModal({ onClose }: GuestTimetableModalProps) {
  const [tab, setTab] = useState<GuestTab>('group');
  const [faculties, setFaculties] = useState<IGuestFaculty[]>([]);
  const [facultyId, setFacultyId] = useState('');
  const [building, setBuilding] = useState('');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);

  const [groups, setGroups] = useState<IGuestGroup[]>([]);
  const [teachers, setTeachers] = useState<IGuestTeacher[]>([]);
  const [audiences, setAudiences] = useState<IGuestAudience[]>([]);
  const [recents, setRecents] = useState<SavedGuestTarget[]>(readRecentTargets);

  const [activeTarget, setActiveTarget] = useState<SavedGuestTarget | null>(null);
  const [week, setWeek] = useState(1);
  const [timetable, setTimetable] = useState<ITimeTable | null>(null);
  const [loadingTt, setLoadingTt] = useState(false);
  const [ttError, setTtError] = useState<string | null>(null);

  useEffect(() => {
    fetchGuestFaculties()
      .then((list) => setFaculties(list))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (tab === 'group' && !q && !facultyId) {
      setGroups([]);
      return;
    }
    if (tab === 'teacher' && q.length < 2) {
      setTeachers([]);
      return;
    }
    if (tab === 'audience' && !q && !building) {
      setAudiences([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        if (tab === 'group') {
          const res = await searchGuestGroups(q, facultyId || undefined);
          if (!cancelled) setGroups(res);
        } else if (tab === 'teacher') {
          const res = await searchGuestTeachers(q);
          if (!cancelled) setTeachers(res);
        } else {
          const res = await searchGuestAudiences(q, building || undefined);
          if (!cancelled) setAudiences(res);
        }
      } catch {
        // silent
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tab, query, facultyId, building]);

  const loadTargetTimetable = async (target: SavedGuestTarget, targetWeek: number) => {
    setActiveTarget(target);
    setWeek(targetWeek);
    setRecents(saveRecentTarget(target));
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
      setTimetable(data);
    } catch (err) {
      setTtError(err instanceof Error ? err.message : 'Не удалось загрузить расписание');
      setTimetable(null);
    } finally {
      setLoadingTt(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="guest-modal-shell" onClick={(e) => e.stopPropagation()}>
        {/* Шапка модального окна */}
        <div className="guest-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            {activeTarget ? (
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
                <ArrowLeft size={18} />
              </button>
            ) : (
              <div className="guest-header-badge">
                <MagnifyingGlass size={20} weight="bold" />
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <h3 className="guest-modal-title">
                {activeTarget ? activeTarget.title : 'Поиск расписания ПГНИУ'}
              </h3>
              <div className="guest-modal-sub">
                {activeTarget
                  ? activeTarget.subtitle || 'Публичное расписание'
                  : 'Группы, преподаватели и аудитории без входа в ЕТИС'}
              </div>
            </div>
          </div>
          <button type="button" className="guest-icon-circle-btn" onClick={onClose} title="Закрыть">
            <X size={18} />
          </button>
        </div>

        <div className="guest-modal-body">
          {!activeTarget ? (
            <>
              {/* Капсула режимов */}
              <div className="segmented-capsule guest-tabs-capsule">
                <button
                  type="button"
                  className={`segment-btn ${tab === 'group' ? 'active' : ''}`}
                  onClick={() => {
                    setTab('group');
                    setQuery('');
                  }}
                >
                  <UsersThree size={17} /> <span>Группы</span>
                </button>
                <button
                  type="button"
                  className={`segment-btn ${tab === 'teacher' ? 'active' : ''}`}
                  onClick={() => {
                    setTab('teacher');
                    setQuery('');
                  }}
                >
                  <ChalkboardTeacher size={17} /> <span>Преподаватели</span>
                </button>
                <button
                  type="button"
                  className={`segment-btn ${tab === 'audience' ? 'active' : ''}`}
                  onClick={() => {
                    setTab('audience');
                    setQuery('');
                  }}
                >
                  <Buildings size={17} /> <span>Аудитории</span>
                </button>
              </div>

              {/* Группа фильтров и ввода в стиле iOS / Reborn */}
              <div className="modal-group-card guest-filter-card">
                {tab === 'group' && faculties.length > 0 && (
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

                {tab === 'audience' && (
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
                      tab === 'group'
                        ? 'Название группы, например ПМИ-2-2024…'
                        : tab === 'teacher'
                          ? 'Фамилия преподавателя…'
                          : 'Номер аудитории, например 514…'
                    }
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button
                      type="button"
                      className="guest-clear-btn"
                      onClick={() => setQuery('')}
                      title="Очистить"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              </div>

              {searching && (
                <div className="muted" style={{ textAlign: 'center', padding: '8px 0', fontSize: '0.88rem' }}>
                  Ищем в расписании ПГНИУ…
                </div>
              )}

              {/* Результаты поиска */}
              {tab === 'group' && groups.length > 0 && (
                <div className="modal-group-card">
                  {groups.slice(0, 20).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className="modal-row modal-row-clickable"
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
                          1,
                        )
                      }
                    >
                      <div>
                        <div className="modal-row-title">{g.name}</div>
                        {g.facultyName && <div className="modal-row-sub">{g.facultyName}</div>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="grade-badge g4">{g.course ?? 1} курс</span>
                        <CaretRight size={15} color="var(--color-text-secondary)" />
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {tab === 'teacher' && teachers.length > 0 && (
                <div className="modal-group-card">
                  {teachers.slice(0, 20).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="modal-row modal-row-clickable"
                      onClick={() =>
                        loadTargetTimetable(
                          {
                            kind: 'teacher',
                            id: t.id,
                            title: t.name,
                            subtitle: t.cathedraName,
                            cathedraId: t.cathedraId,
                          },
                          1,
                        )
                      }
                    >
                      <div>
                        <div className="modal-row-title">{t.name}</div>
                        {t.cathedraName && <div className="modal-row-sub">{t.cathedraName}</div>}
                      </div>
                      <CaretRight size={15} color="var(--color-text-secondary)" />
                    </button>
                  ))}
                </div>
              )}

              {tab === 'audience' && audiences.length > 0 && (
                <div className="modal-group-card">
                  {audiences.slice(0, 20).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      className="modal-row modal-row-clickable"
                      onClick={() =>
                        loadTargetTimetable(
                          {
                            kind: 'audience',
                            id: String(a.id),
                            title: `Аудитория ${a.name}`,
                            subtitle: a.building ? `Корпус ${a.building}` : undefined,
                          },
                          1,
                        )
                      }
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <MapPin size={18} color="var(--color-accent-primary)" />
                        <span className="modal-row-title">{a.name}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {a.building && <span className="grade-badge g4">{a.building} корп.</span>}
                        <CaretRight size={15} color="var(--color-text-secondary)" />
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {!searching &&
                query.trim().length >= 2 &&
                ((tab === 'group' && groups.length === 0) ||
                  (tab === 'teacher' && teachers.length === 0) ||
                  (tab === 'audience' && audiences.length === 0)) && (
                  <div className="modal-group-card" style={{ padding: 20, textAlign: 'center' }}>
                    <div className="modal-row-title" style={{ marginBottom: 4 }}>Ничего не найдено</div>
                    <div className="muted" style={{ fontSize: '0.84rem' }}>
                      Попробуйте уточнить запрос или выберите факультет / корпус
                    </div>
                  </div>
                )}

              {recents.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="modal-section-eyebrow" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <ClockCounterClockwise size={14} /> НЕДАВНИЕ ПОИСКИ
                  </div>
                  <div className="modal-group-card">
                    {recents.map((item) => (
                      <button
                        key={`${item.kind}-${item.id}`}
                        type="button"
                        className="modal-row modal-row-clickable"
                        onClick={() => loadTargetTimetable(item, 1)}
                      >
                        <div>
                          <div className="modal-row-title">{item.title}</div>
                          <div className="modal-row-sub">
                            {item.kind === 'group'
                              ? 'Группа'
                              : item.kind === 'teacher'
                                ? 'Преподаватель'
                                : 'Аудитория'}
                            {item.subtitle ? ` · ${item.subtitle}` : ''}
                          </div>
                        </div>
                        <CaretRight size={15} color="var(--color-text-secondary)" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="week-bar-unified">
                <div className="week-capsule-inner">
                  {Array.from({ length: 18 }, (_, i) => i + 1).map((w) => (
                    <button
                      key={w}
                      type="button"
                      className={`week-btn ${w === week ? 'active' : ''}`}
                      onClick={() => loadTargetTimetable(activeTarget, w)}
                    >
                      {w === week ? `${w} нед.` : w}
                    </button>
                  ))}
                </div>
                {timetable?.dateRange && <div className="week-date-chip">{timetable.dateRange}</div>}
              </div>

              {loadingTt && <div className="modal-group-card" style={{ padding: 18 }}><span className="muted">Загружаем расписание…</span></div>}
              {ttError && <div className="modal-group-card" style={{ padding: 18, color: 'var(--color-red)' }}>{ttError}</div>}

              {timetable &&
                timetable.days.map((day) => {
                  let seq = 0;
                  return (
                    <article key={day.weekday} className="reborn-card day-card">
                      <header className="day-header">
                        <span className="day-title-group">{day.weekday}</span>
                        {day.dateLabel && <span className="day-date">{day.dateLabel}</span>}
                      </header>
                      <div className="day-body">
                        {day.pairs.length === 0 ? (
                          <div className="muted" style={{ padding: '12px 18px' }}>Занятий нет</div>
                        ) : (
                          day.pairs.map((p, idx) => {
                            const num = ++seq;
                            return (
                              <div key={p.id} className="pair-block">
                                <div className="pair-row" style={{ cursor: 'default' }}>
                                  <div className="pair-left">
                                    <div className={`pair-type-tag ${p.type}`}>{p.shortType}</div>
                                    <div className="pair-pos">{num} пара</div>
                                    <div className="pair-time">{p.timeStart}</div>
                                  </div>
                                  <div>
                                    <div className="pair-subject">{p.subject}</div>
                                    <div className="pair-meta-line">
                                      {p.audience && <span className="pair-meta-item">{p.audience}</span>}
                                      {p.teacher && <span className="pair-meta-item">{p.teacher}</span>}
                                    </div>
                                  </div>
                                </div>
                                {idx < day.pairs.length - 1 && <div className="pair-indented-divider" />}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </article>
                  );
                })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
