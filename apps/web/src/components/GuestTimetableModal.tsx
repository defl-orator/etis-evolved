import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Buildings,
  ChalkboardTeacher,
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

  // Дебаунс-поиск групп / преподавателей / аудиторий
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
    }, 320);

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
      <div
        className="modal-panel"
        style={{ maxWidth: 740, maxHeight: '88vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {activeTarget && (
              <button
                type="button"
                className="btn"
                style={{ padding: 7 }}
                onClick={() => {
                  setActiveTarget(null);
                  setTimetable(null);
                  setTtError(null);
                }}
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div>
              <h3 className="modal-pane-title">
                {activeTarget ? activeTarget.title : 'Гостевой поиск расписания ПГНИУ'}
              </h3>
              <div className="muted" style={{ fontSize: '0.82rem' }}>
                {activeTarget
                  ? activeTarget.subtitle || 'Публичное расписание без входа в ЕТИС'
                  : 'Расписание любой группы, преподавателя или аудитории без авторизации'}
              </div>
            </div>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {!activeTarget ? (
          <>
            <div className="segmented-capsule" style={{ padding: 4 }}>
              <button
                type="button"
                className={`segment-btn ${tab === 'group' ? 'active' : ''}`}
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                onClick={() => {
                  setTab('group');
                  setQuery('');
                }}
              >
                <UsersThree size={16} /> Группы
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'teacher' ? 'active' : ''}`}
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                onClick={() => {
                  setTab('teacher');
                  setQuery('');
                }}
              >
                <ChalkboardTeacher size={16} /> Преподаватели
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'audience' ? 'active' : ''}`}
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                onClick={() => {
                  setTab('audience');
                  setQuery('');
                }}
              >
                <Buildings size={16} /> Аудитории
              </button>
            </div>

            {tab === 'group' && faculties.length > 0 && (
              <select
                className="select"
                value={facultyId}
                onChange={(e) => setFacultyId(e.target.value)}
              >
                <option value="">Все факультеты ПГНИУ</option>
                {faculties.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}

            {tab === 'audience' && (
              <select
                className="select"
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
            )}

            <div className="pill-search-box" style={{ height: 44 }}>
              <MagnifyingGlass size={17} color="var(--color-text-secondary)" />
              <input
                autoFocus
                placeholder={
                  tab === 'group'
                    ? 'Введите название группы (например, ПМИ-2-2024)…'
                    : tab === 'teacher'
                      ? 'Введите фамилию преподавателя…'
                      : 'Введите номер аудитории (например, 514)…'
                }
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            {searching && <div className="muted" style={{ padding: '4px 6px' }}>Поиск…</div>}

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
                    <span className="grade-badge g4">{g.course ?? 1} курс</span>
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <MapPin size={17} color="var(--color-accent-primary)" />
                      <span className="modal-row-title">{a.name}</span>
                    </div>
                    {a.building && <span className="grade-badge g4">{a.building} корп.</span>}
                  </button>
                ))}
              </div>
            )}

            {!searching &&
              ((tab === 'group' && groups.length === 0) ||
                (tab === 'teacher' && teachers.length === 0) ||
                (tab === 'audience' && audiences.length === 0)) &&
              query.trim().length >= 2 && (
                <div className="reborn-card muted" style={{ textAlign: 'center', padding: 16 }}>
                  Ничего не найдено или сервис каталога ПГНИУ временно недоступен.
                </div>
              )}

            {recents.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="modal-section-eyebrow">НЕДАВНИЕ ПОИСКИ</div>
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

            {loadingTt && <div className="reborn-card muted">Загружаем расписание…</div>}
            {ttError && <div className="reborn-card" style={{ color: 'var(--color-red)' }}>{ttError}</div>}

            {timetable &&
              timetable.days.map((day) => (
                <article key={day.weekday} className="reborn-card day-card">
                  <header className="day-header">
                    <span className="day-title-group">{day.weekday}</span>
                    {day.dateLabel && <span className="day-date">{day.dateLabel}</span>}
                  </header>
                  <div className="day-body">
                    {day.pairs.length === 0 ? (
                      <div className="muted" style={{ padding: '12px 18px' }}>Занятий нет</div>
                    ) : (
                      day.pairs.map((p, idx) => (
                        <div key={p.id} className="pair-block">
                          <div className="pair-row" style={{ cursor: 'default' }}>
                            <div className="pair-left">
                              <div className={`pair-type-tag ${p.type}`}>{p.shortType}</div>
                              {p.position > 0 && <div className="pair-pos">{p.position} пара</div>}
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
                      ))
                    )}
                  </div>
                </article>
              ))}
          </>
        )}
      </div>
    </div>
  );
}
