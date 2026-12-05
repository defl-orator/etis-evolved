import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowSquareOut,
  ChartLineUp,
  Info,
  MagnifyingGlass,
  User,
  X,
} from '@phosphor-icons/react';
import type { ILibraryPage, ITeachersPage } from '@etis-pwa/core';
import { fetchLibrary, fetchTeachers, getEtisFileUrl } from '../api/client';
import { useCenterActiveTab } from '../features/centerActiveTab';
import { fetchWithOfflineCache } from '../features/offlineCache';
import { AnnounceSkeletonList, MarksSkeletonList } from './Skeletons';
import { TeacherStatsView } from './RemainingRebornSections';

/* ==================== 1. ПРЕПОДАВАТЕЛИ (stu.teachers — Reborn 1-в-1) ==================== */
const DEMO_TEACHERS: ITeachersPage = {
  teachers: [
    {
      id: 't-1',
      name: 'Маркова Юлия Сергеевна',
      department: 'Кафедра социологии',
      subjects: ['Методы социологических исследований'],
      types: ['экзамен', 'лек', 'практ'],
    },
    {
      id: 't-2',
      name: 'Назукина Мария Викторовна',
      department: 'Кафедра политических наук',
      subjects: ['Количественные и качественные методы анализа политических текстов'],
      types: ['экзамен', 'лек', 'практ'],
    },
    {
      id: 't-3',
      name: 'Сулимов Константин Андреевич',
      department: 'Кафедра политических наук',
      subjects: [
        'Научно-исследовательский семинар по политическим исследованиям',
        'Эпистемологические проблемы исследования политики',
      ],
      types: ['экзамен', 'зачет', 'лек', 'практ'],
    },
  ],
};

function getTeacherTypeStyle(type: string): { bg: string; color: string } {
  const t = type.toLowerCase();
  if (t === 'лек') return { bg: 'rgba(0, 122, 255, 0.12)', color: 'var(--color-blue)' };
  if (t === 'практ') return { bg: 'rgba(52, 199, 89, 0.12)', color: 'var(--color-green)' };
  if (t === 'лаб') return { bg: 'rgba(255, 149, 0, 0.12)', color: 'var(--color-warning)' };
  if (t === 'зачет' || t === 'зачёт') return { bg: 'rgba(85, 197, 209, 0.16)', color: '#008B8B' };
  if (t === 'экзамен') return { bg: 'rgba(175, 82, 222, 0.14)', color: 'var(--color-purple)' };
  return { bg: 'var(--color-highlight)', color: 'var(--color-text-secondary)' };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const re = new RegExp(`(${escapeRegExp(q)})`, 'gi');
  const parts = text.split(re);
  if (parts.length <= 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="search-hl-mark">
        {part}
      </mark>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

function TeacherAvatar({ photoUrl, name }: { photoUrl?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!photoUrl || failed) {
    return (
      <div className="teacher-avatar-box teacher-avatar-placeholder">
        <User size={34} color="var(--color-text-secondary)" />
      </div>
    );
  }
  return (
    <div className="teacher-avatar-box">
      <img
        src={getEtisFileUrl(photoUrl)}
        alt={name}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

export function TeachersSection({
  demoMode,
  onOpenTeacherTimetable,
}: {
  demoMode?: boolean;
  onOpenTeacherTimetable?: (teacherName: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [statsHrefOpen, setStatsHrefOpen] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const teachersQuery = useQuery({
    queryKey: ['live-teachers', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode
        ? Promise.resolve(DEMO_TEACHERS)
        : fetchWithOfflineCache('teachers', fetchTeachers),
  });

  const q = query.trim().toLowerCase();
  const teachers = teachersQuery.data?.teachers ?? [];
  const filtered = useMemo(
    () =>
      teachers.filter((t) => {
        if (!q) return true;
        return (
          t.name.toLowerCase().includes(q) ||
          t.department.toLowerCase().includes(q) ||
          t.subjects.some((s) => s.toLowerCase().includes(q)) ||
          t.types.some((tp) => tp.toLowerCase().includes(q))
        );
      }),
    [teachers, q],
  );

  if (statsHrefOpen) {
    return (
      <TeacherStatsView
        href={statsHrefOpen}
        demoMode={demoMode}
        onBack={() => setStatsHrefOpen(null)}
      />
    );
  }

  return (
    <div className="reborn-main reborn-stagger">
      <div className="pill-search-box">
        <MagnifyingGlass size={18} color="var(--color-text-secondary)" />
        <input
          ref={inputRef}
          placeholder="Поиск"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {q && <span className="search-count-badge">{filtered.length}</span>}
      </div>

      {teachersQuery.isLoading && <AnnounceSkeletonList count={3} />}
      {teachersQuery.error && (
        <div className="reborn-card muted">
          Ошибка загрузки преподавателей: {(teachersQuery.error as Error).message}
        </div>
      )}

      {!teachersQuery.isLoading && filtered.length === 0 && (
        <div className="reborn-card muted">Преподаватели не найдены.</div>
      )}

      <div className="teachers-cards-list reborn-stagger">
        {filtered.map((t) => (
          <article key={t.id} className="reborn-card teacher-card">
            <TeacherAvatar photoUrl={t.photoUrl} name={t.name} />
            <div className="teacher-details">
              {onOpenTeacherTimetable ? (
                <button
                  type="button"
                  className="teacher-name-grad teacher-name-btn"
                  onClick={() => onOpenTeacherTimetable(t.name)}
                  title="Открыть расписание преподавателя"
                >
                  {highlightMatch(t.name, query)}
                </button>
              ) : (
                <div className="teacher-name-grad">{highlightMatch(t.name, query)}</div>
              )}

              <div className="teacher-meta-row">
                <div className="teacher-dept-text">{highlightMatch(t.department, query)}</div>
                {t.types.length > 0 && (
                  <div className="teacher-badges-box">
                    {t.types.map((tp) => {
                      const st = getTeacherTypeStyle(tp);
                      return (
                        <span
                          key={tp}
                          className="teacher-type-pill"
                          style={{ background: st.bg, color: st.color }}
                        >
                          {tp.toUpperCase()}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {t.subjects.length > 0 && (
                <div className="teacher-subjects-list">
                  {t.subjects.map((subj, idx) => (
                    <div key={idx} className="teacher-subject-item">
                      {highlightMatch(subj, query)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </article>
        ))}
      </div>

      {(teachersQuery.data?.statsHref || demoMode) && (
        <button
          type="button"
          className="reborn-card teacher-stats-card"
          style={{ width: '100%', textAlign: 'left', cursor: 'pointer', border: 'none' }}
          onClick={() => setStatsHrefOpen(teachersQuery.data?.statsHref || 'demo:stats')}
        >
          <span className="teacher-stats-icon">
            <ChartLineUp size={21} color="var(--color-accent-primary)" />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="modal-row-title">Статистика сдачи экзаменов и зачетов</div>
            <div className="modal-row-sub">Статистика по преподавателям за последние 2 сессии</div>
          </div>
          <ArrowSquareOut size={18} color="var(--color-text-secondary)" />
        </button>
      )}
    </div>
  );
}

/* ==================== 2. БИБЛИОТЕКА (stu.library — Reborn 1-в-1) ==================== */
const DEMO_LIBRARY: ILibraryPage = {
  mode: 'recommend',
  subjects: [
    {
      subject: 'Количественные и качественные методы анализа политических текстов',
      categories: [
        {
          categoryTitle: 'Обязательная литература',
          books: [
            {
              text: 'Алтунян, А. Г. Анализ политических текстов : учебное пособие — Москва : Логос, 2017. — 384 с.',
              pagesNote: 'Страницы 1 - 1',
              href: 'https://www.iprbookshop.ru/',
              copies: [],
            },
          ],
        },
        {
          categoryTitle: 'Дополнительная литература',
          books: [
            {
              text: 'Чернявская В. Е. Лингвистика текста. Поликодовость. Интертекстуальность — Москва : Либроком, 2009.',
              pagesNote: 'Страницы 1 - 232',
              copies: [
                { available: '12', location: 'Абонемент. Учебная литература (корпус 2, ауд. 145)' },
                { available: '1', location: 'Читальный зал. Гуманитарная литература (корпус 2, ауд. 418)' },
              ],
            },
          ],
        },
      ],
    },
  ],
  tableHeaders: [],
  tableRows: [],
  introText: 'Для чтения полных текстов изданий в электронном виде ознакомьтесь с условиями доступа к ЭБ, ЭБС, БД.',
  introLinks: [],
};

const LIB_TABS: { id: 'recommend' | 'catalog' | 'history'; label: string }[] = [
  { id: 'recommend', label: 'Рекомендуемая' },
  { id: 'catalog', label: 'Электронный каталог' },
  { id: 'history', label: 'История выдачи' },
];

export function LibrarySection({
  demoMode,
  activeMode,
  onModeChange,
}: {
  demoMode?: boolean;
  activeMode?: 'recommend' | 'catalog' | 'history' | null;
  onModeChange?: (mode: 'recommend' | 'catalog' | 'history') => void;
}) {
  const [localMode, setLocalMode] = useState<'recommend' | 'catalog' | 'history'>(
    activeMode ?? 'recommend',
  );
  const mode = activeMode ?? localMode;
  const setMode = (next: 'recommend' | 'catalog' | 'history') => {
    setLocalMode(next);
    onModeChange?.(next);
  };
  useEffect(() => {
    if (activeMode && activeMode !== localMode) {
      setLocalMode(activeMode);
    }
  }, [activeMode, localMode]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [submittedCatalogQ, setSubmittedCatalogQ] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        }, 15);
      } else if (e.key === 'Escape' && searchOpen) {
        e.preventDefault();
        setSearchOpen(false);
        setQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen]);

  const libQuery = useQuery({
    queryKey: ['live-library', demoMode ? 'demo' : 'live', mode, mode === 'catalog' ? submittedCatalogQ : ''],
    queryFn: () =>
      demoMode
        ? Promise.resolve({ ...DEMO_LIBRARY, mode })
        : fetchWithOfflineCache(`library:${mode}:${mode === 'catalog' ? submittedCatalogQ : ''}`, () =>
            fetchLibrary(mode, mode === 'catalog' ? submittedCatalogQ : undefined),
          ),
  });

  const q = query.trim().toLowerCase();
  const data = libQuery.data;
  const libTrackRef = useCenterActiveTab([mode, searchOpen]);

  const filteredSubjects = useMemo(() => {
    if (!data?.subjects) return [];
    if (!q) return data.subjects;
    return data.subjects
      .map((subj) => {
        const subjMatch = subj.subject.toLowerCase().includes(q);
        const categories = subj.categories
          .map((cat) => ({
            ...cat,
            books: subjMatch
              ? cat.books
              : cat.books.filter(
                  (b) =>
                    b.text.toLowerCase().includes(q) ||
                    b.copies.some((c) => c.location.toLowerCase().includes(q)),
                ),
          }))
          .filter((cat) => cat.books.length > 0);
        return { ...subj, categories };
      })
      .filter((s) => s.categories.length > 0);
  }, [data?.subjects, q]);

  const filteredTableRows = useMemo(() => {
    const rows = data?.tableRows ?? [];
    if (!q || mode === 'catalog') return rows;
    return rows.filter((r) => r.some((cell) => cell.text.toLowerCase().includes(q)));
  }, [data?.tableRows, q, mode]);

  return (
    <div className="reborn-main">
      {/* Единый тулбар Reborn: [ Рекомендуемая | Электронный каталог | История выдачи ] + [ 🔍 ] */}
      <div className={`semester-unified-bar ${searchOpen ? 'is-searching' : ''}`}>
        {searchOpen ? (
          <div className="reborn-toolbar-search-row">
            <div className="toolbar-search-pill">
              <MagnifyingGlass size={17} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
              <input
                ref={inputRef}
                autoFocus
                placeholder={
                  mode === 'catalog'
                    ? 'Поиск по электронному каталогу (Enter)...'
                    : 'Поиск...'
                }
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && mode === 'catalog' && query.trim().length >= 2) {
                    setSubmittedCatalogQ(query.trim());
                  }
                }}
              />
            </div>
            <button
              type="button"
              className="toolbar-search-close-circle"
              onClick={() => {
                setQuery('');
                setSearchOpen(false);
              }}
              title="Закрыть поиск"
            >
              <X size={16} />
            </button>
          </div>
        ) : (
          <>
            <div className="semester-inner-track" ref={libTrackRef}>
              {LIB_TABS.map((t, idx) => {
                const active = t.id === mode;
                const prevActive = idx > 0 && LIB_TABS[idx - 1].id === mode;
                const showSep = idx > 0 && !active && !prevActive;
                return (
                  <div key={t.id} style={{ display: 'contents' }}>
                    {showSep && <span className="tab-sep" />}
                    <button
                      type="button"
                      className={`semester-seg-btn ${active ? 'active' : ''}`}
                      onClick={() => {
                        setMode(t.id);
                        if (t.id === 'catalog') {
                          setSearchOpen(true);
                          window.setTimeout(() => inputRef.current?.focus(), 30);
                        }
                      }}
                    >
                      {t.label}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="semester-actions-inner-pill single">
              <button
                type="button"
                title="Поиск (Ctrl+F)"
                onClick={() => {
                  setSearchOpen(true);
                  window.setTimeout(() => inputRef.current?.focus(), 15);
                }}
              >
                <MagnifyingGlass size={17} />
              </button>
            </div>
          </>
        )}
      </div>

      {libQuery.isLoading && <MarksSkeletonList />}
      {libQuery.error && (
        <div className="reborn-card muted">
          Ошибка загрузки библиотеки: {(libQuery.error as Error).message}
        </div>
      )}

      {!libQuery.isLoading && mode === 'recommend' && (
        <div key={`lib-rec-${filteredSubjects.length}`} className="reborn-stagger" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {filteredSubjects.length === 0 ? (
            <div className="reborn-card muted">Рекомендуемая литература не найдена.</div>
          ) : (
            filteredSubjects.map((block, bIdx) => (
              <section key={`${block.subject}-${bIdx}`} className="lib-subject-section">
                <h3 className="subject-heading">{block.subject}</h3>

                {block.categories.map((cat, cIdx) => (
                  <div key={`${cat.categoryTitle}-${cIdx}`} className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
                    <table className="evolved-table lib-table">
                      <thead>
                        <tr>
                          <th>{cat.categoryTitle.toUpperCase()}</th>
                          <th className="col-center" style={{ width: 140 }}>ДОСТУПНО КНИГ</th>
                          <th className="col-right" style={{ width: 220 }}>МЕСТО ХРАНЕНИЯ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cat.books.map((book, bkIdx) => (
                          <tr key={bkIdx}>
                            <td className="col-primary lib-book-td">
                              {book.href ? (
                                <a
                                  href={book.href}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="lib-book-link"
                                >
                                  {book.text}
                                  {book.pagesNote && <strong> {book.pagesNote}</strong>}
                                </a>
                              ) : (
                                <span>
                                  {book.text}
                                  {book.pagesNote && <strong> {book.pagesNote}</strong>}
                                </span>
                              )}
                            </td>
                            <td className="col-center lib-copies-td" colSpan={2}>
                              {book.copies.length === 0 ? (
                                <div className="lib-copy-line empty" />
                              ) : (
                                <div className="lib-copies-stack">
                                  {book.copies.map((cp, ci) => (
                                    <div key={ci} className="lib-copy-line">
                                      <span className="lib-copy-avail">{cp.available}</span>
                                      <span className="lib-copy-loc">{cp.location}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </section>
            ))
          )}
        </div>
      )}

      {!libQuery.isLoading && mode === 'catalog' && (
        <div className="reborn-stagger" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!submittedCatalogQ ? (
            <div className="reborn-card muted" style={{ padding: 20 }}>
              Введите название книги или фамилию автора в строку поиска выше и нажмите <strong>Enter</strong>.
            </div>
          ) : filteredTableRows.length === 0 ? (
            <div className="reborn-card muted" style={{ padding: 20 }}>
              По запросу «{submittedCatalogQ}» в каталоге ПГНИУ ничего не найдено.
            </div>
          ) : (
            <div className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
              <table className="evolved-table">
                {data?.tableHeaders && data.tableHeaders.length > 0 && (
                  <thead>
                    <tr>
                      {data.tableHeaders.map((h, hi) => (
                        <th key={hi}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {filteredTableRows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci} className={ci === 0 ? 'col-primary' : ''}>
                          {cell.href ? (
                            <a href={cell.href} target="_blank" rel="noreferrer" className="lib-book-link">
                              {cell.text}
                            </a>
                          ) : (
                            cell.text
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {!libQuery.isLoading && mode === 'history' && (
        <div className="reborn-stagger">
          {filteredTableRows.length === 0 ? (
            <div className="reborn-card muted" style={{ padding: 20 }}>
              Выданных книг и записей в истории выдачи нет.
            </div>
          ) : (
            <div className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
              <table className="evolved-table">
                {data?.tableHeaders && data.tableHeaders.length > 0 && (
                  <thead>
                    <tr>
                      {data.tableHeaders.map((h, hi) => (
                        <th key={hi}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {filteredTableRows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci} className={ci === 0 ? 'col-primary' : ''}>
                          {cell.text}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {data?.introText && (
        <div className="reborn-card lib-intro-bottom">
          <div className="lib-intro-head">
            <Info size={20} color="var(--color-accent-primary)" />
            <span>Электронные издания</span>
          </div>
          <p className="lib-intro-text">{data.introText}</p>
          {data.introLinks.length > 0 && (
            <div className="announce-attachments" style={{ marginTop: 10 }}>
              {data.introLinks.map((l, i) => (
                <a key={i} href={l.href} target="_blank" rel="noreferrer" className="attachment-pill">
                  <ArrowSquareOut size={14} /> {l.text}
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
