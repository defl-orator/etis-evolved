import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MagnifyingGlass, Trophy, X } from '@phosphor-icons/react';
import {
  calculateEstimatedGpa,
  getPointsToNextGrades,
  type GenericPageBlock,
  type ICheckpoint,
  type ISemesterHistory,
  type ISessionMarks,
} from '@etis-pwa/core';
import {
  fetchLiveMarksDiploma,
  fetchLiveMarksRating,
  getEtisFileUrl,
} from '../api/client';

interface MarksViewProps {
  marks: ISessionMarks;
  history: ISemesterHistory[];
  historyLoading?: boolean;
  selectedTerm?: number;
  onSelectTerm?: (term: number) => void;
  showGpaBadges: boolean;
}

type GradesTab = 'sessions' | 'semester' | 'rating' | 'diploma';

const GRADES_TABS: { id: GradesTab; label: string }[] = [
  { id: 'sessions', label: 'оценки за сессии' },
  { id: 'semester', label: 'оценки в семестре' },
  { id: 'rating', label: 'итоговый рейтинг за семестр' },
  { id: 'diploma', label: 'оценки в диплом' },
];

function getGradeBadgeClass(grade: string): string {
  const g = grade.toLowerCase();
  if (g === '5' || g.includes('отлично')) return 'g5';
  if (g.includes('зачет') || g.includes('зачёт')) return 'pass';
  if (g === '4' || g.includes('хорошо')) return 'g4';
  if (g === '3' || g.includes('удовл')) return 'g3';
  return 'g2';
}

function getScorePillColor(points: number, maxPoints: number): string {
  const ratio = maxPoints > 0 ? points / maxPoints : 0;
  if (ratio >= 0.8) return '#27B853';
  if (ratio >= 0.65) return '#7BC938';
  if (ratio >= 0.45) return '#F5A623';
  return '#F0655E';
}

function getCheckpointBadgeStyle(cp: ICheckpoint): { bg: string; color: string } {
  if (cp.isUnknown) {
    return { bg: 'var(--color-highlight)', color: 'var(--color-text-secondary)' };
  }
  const ratio = cp.maxScore > 0 ? cp.points / cp.maxScore : 0;
  if (ratio >= 0.75) return { bg: 'rgba(52, 199, 89, 0.16)', color: '#27B853' };
  if (ratio >= 0.55) return { bg: 'rgba(130, 201, 30, 0.16)', color: '#65A30D' };
  if (ratio >= 0.4) return { bg: 'rgba(255, 149, 0, 0.16)', color: '#D97706' };
  return { bg: 'var(--color-highlight)', color: 'var(--color-text-secondary)' };
}

function GenericMarksBlocks({ blocks, query }: { blocks: GenericPageBlock[]; query: string }) {
  const q = query.trim().toLowerCase();
  if (blocks.length === 0) {
    return <div className="reborn-card muted">В этом разделе ЕТИС пока нет данных.</div>;
  }

  return (
    <>
      {blocks.map((block, bIdx) => {
        if (block.type === 'heading') {
          return (
            <div key={bIdx} className="semester-header">
              <span className="semester-title">{block.text}</span>
            </div>
          );
        }
        if (block.type === 'notice') {
          return (
            <div key={bIdx} className="reborn-card muted">
              {block.text}
            </div>
          );
        }
        if (block.type === 'table') {
          const filteredRows = block.rows.filter(
            (r) => !q || r.some((cell) => cell.text.toLowerCase().includes(q)),
          );
          if (filteredRows.length === 0) return null;

          return (
            <div key={bIdx} className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
              <table className="evolved-table">
                {block.headers.length > 0 && (
                  <thead>
                    <tr>
                      {block.headers.map((h, hIdx) => (
                        <th key={hIdx}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {filteredRows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className={cIdx === 0 ? 'col-primary' : ''}>
                          {cell.href ? (
                            <a href={getEtisFileUrl(cell.href)} target="_blank" rel="noreferrer" className="topic-link">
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
          );
        }
        return null;
      })}
    </>
  );
}

export function MarksView({
  marks,
  history,
  historyLoading,
  selectedTerm,
  onSelectTerm,
  showGpaBadges,
}: MarksViewProps) {
  const [subTab, setSubTab] = useState<GradesTab>('semester');
  const [localSem, setLocalSem] = useState<number>(marks.currentSession || 1);
  const selectedSem = selectedTerm ?? localSem;
  const handleSelectSem = (sem: number) => {
    setLocalSem(sem);
    onSelectTerm?.(sem);
  };
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [analyticsOpen, setAnalyticsOpen] = useState(false);

  const ratingQuery = useQuery({
    queryKey: ['live-marks-rating', selectedSem],
    queryFn: () => fetchLiveMarksRating(selectedSem),
    enabled: subTab === 'rating',
  });

  const diplomaQuery = useQuery({
    queryKey: ['live-marks-diploma'],
    queryFn: fetchLiveMarksDiploma,
    enabled: subTab === 'diploma',
  });

  const q = query.trim().toLowerCase();

  const semestersList = useMemo(() => {
    const count = Math.max(1, marks.latestSession || 1);
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [marks.latestSession]);

  const filteredHistory = useMemo(
    () =>
      history
        .map((sem) => ({
          ...sem,
          grades: sem.grades.filter((g) => !q || g.subject.toLowerCase().includes(q)),
        }))
        .filter((sem) => sem.grades.length > 0),
    [history, q],
  );

  const filteredCurrent = useMemo(
    () =>
      marks.subjects.filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.checkpoints.some((cp) => cp.theme.toLowerCase().includes(q)),
      ),
    [marks.subjects, q],
  );

  const currentGpa = useMemo(() => calculateEstimatedGpa(marks.subjects), [marks.subjects]);

  const overallGpa = useMemo(() => {
    const nums = history.flatMap((s) =>
      s.grades.map((g) => g.numericValue).filter((v): v is number => typeof v === 'number'),
    );
    if (nums.length === 0) return currentGpa;
    return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
  }, [history, currentGpa]);

  const gpaPoints = useMemo(
    () => [
      ...history.map((h) => ({ label: `${h.semester} сем`, value: h.gpa })),
      { label: `${marks.currentSession} сем*`, value: currentGpa },
    ],
    [history, marks.currentSession, currentGpa],
  );

  return (
    <div className="reborn-main">
      {/* 1-я капсула: 4 вкладки */}
      <div className="segmented-capsule">
        {GRADES_TABS.map((t, idx) => {
          const showSep =
            idx > 0 && t.id !== subTab && GRADES_TABS[idx - 1].id !== subTab;
          return (
            <div key={t.id} style={{ display: 'contents' }}>
              {showSep && <span className="tab-sep" />}
              <button
                className={`segment-btn ${subTab === t.id ? 'active' : ''}`}
                onClick={() => setSubTab(t.id)}
              >
                {t.label}
              </button>
            </div>
          );
        })}
      </div>

      {/* 2-я строка: Единая капсула семестров + [🔍 | 🏆] */}
      <div className="semester-unified-bar">
        <div className="semester-inner-track">
          {semestersList.map((semNum, idx) => {
            const showSep =
              idx > 0 && semNum !== selectedSem && semestersList[idx - 1] !== selectedSem;
            return (
              <div key={semNum} style={{ display: 'contents' }}>
                {showSep && <span className="tab-sep" />}
                <button
                  className={`semester-seg-btn ${selectedSem === semNum ? 'active' : ''}`}
                  onClick={() => handleSelectSem(semNum)}
                >
                  {selectedSem === semNum ? `${semNum} семестр` : semNum}
                </button>
              </div>
            );
          })}
        </div>

        <div className="semester-actions-group">
          <button
            onClick={() => setSearchOpen((v) => !v)}
            title="Поиск по предметам и темам"
            style={{ color: searchOpen ? 'var(--color-accent-primary)' : undefined }}
          >
            <MagnifyingGlass size={16} weight="regular" />
          </button>
          <span className="tab-sep" style={{ margin: '0 2px' }} />
          <button onClick={() => setAnalyticsOpen(true)} title="Топ / Аналитика GPA">
            <Trophy size={16} weight="regular" />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="pill-search-box">
          <MagnifyingGlass size={17} color="var(--color-text-secondary)" />
          <input
            autoFocus
            placeholder="Поиск по дисциплине или теме КТ…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              style={{ border: 'none', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer' }}
              onClick={() => setQuery('')}
            >
              <X size={16} />
            </button>
          )}
        </div>
      )}

      {/* Вкладка 1: Оценки за сессии */}
      {subTab === 'sessions' && (
        <>
          {historyLoading && <div className="reborn-card muted">Загружаем оценки за сессии…</div>}
          {!historyLoading && filteredHistory.length === 0 && (
            <div className="reborn-card muted">
              Оценок за прошлые сессии в ЕТИС пока нет.
            </div>
          )}
          {filteredHistory.map((sem) => (
            <section key={sem.id} className="subject-block">
              <div className="semester-header">
                <span className="semester-title">{sem.title}</span>
                {showGpaBadges && sem.gpa > 0 && <span className="gpa-pill">{sem.gpa} / 5</span>}
              </div>

              <div className="reborn-card grades-table-card">
                <div className="grades-table-head">
                  <span>ДИСЦИПЛИНА</span>
                  <span>ОЦЕНКА</span>
                </div>
                {sem.grades.map((g) => (
                  <div key={g.id} className="grades-row">
                    <span className="topic-link">{g.subject}</span>
                    <span className={`grade-badge ${getGradeBadgeClass(g.grade)}`}>{g.grade}</span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </>
      )}

      {/* Вкладка 2: Оценки в семестре */}
      {subTab === 'semester' && (
        <>
          {filteredCurrent.length === 0 && (
            <div className="reborn-card muted">Нет контрольных точек за выбранный семестр.</div>
          )}
          {filteredCurrent.map((subject) => {
            const pillColor = getScorePillColor(subject.totalPoints, subject.maxPoints);
            const targets = getPointsToNextGrades(subject);
            const nextTarget = targets.find((t) => !t.achieved);

            return (
              <section key={subject.id} className="subject-block">
                <div className="subject-outer-header">
                  <span className="subject-outer-title">{subject.name}</span>
                  <span
                    className="score-total-pill"
                    style={{ background: pillColor }}
                    title={
                      nextTarget
                        ? `До «${nextTarget.label}»: +${nextTarget.pointsNeeded} б.`
                        : 'Максимальный порог достигнут'
                    }
                  >
                    {subject.totalPoints} / {subject.maxPoints}
                  </span>
                </div>

                <div className="reborn-card grades-table-card">
                  <div className="grades-table-head">
                    <span>ТЕМА</span>
                    <span>ОЦЕНКА</span>
                  </div>
                  {subject.checkpoints.map((cp, idx) => {
                    const badgeStyle = getCheckpointBadgeStyle(cp);
                    return (
                      <div key={idx} className="grades-row">
                        <span className="topic-link">{cp.theme}</span>
                        <span
                          className={`cp-score-pill ${cp.isUnknown ? 'unknown' : ''}`}
                          style={{ background: badgeStyle.bg, color: badgeStyle.color }}
                        >
                          {cp.isUnknown ? 'Неизвестно' : cp.points}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </>
      )}

      {/* Вкладка 3: Итоговый рейтинг за семестр (реальный запрос p_mode=rating!) */}
      {subTab === 'rating' && (
        <>
          {ratingQuery.isLoading && <div className="reborn-card muted">Загружаем итоговый рейтинг…</div>}
          {ratingQuery.error && (
            <div className="reborn-card muted">
              Ошибка загрузки рейтинга: {(ratingQuery.error as Error).message}
            </div>
          )}
          {ratingQuery.data && (
            <GenericMarksBlocks blocks={ratingQuery.data.blocks} query={query} />
          )}
        </>
      )}

      {/* Вкладка 4: Оценки в диплом (реальный запрос p_mode=diplom!) */}
      {subTab === 'diploma' && (
        <>
          {diplomaQuery.isLoading && <div className="reborn-card muted">Загружаем оценки в диплом…</div>}
          {diplomaQuery.error && (
            <div className="reborn-card muted">
              Ошибка загрузки оценок в диплом: {(diplomaQuery.error as Error).message}
            </div>
          )}
          {diplomaQuery.data && (
            <GenericMarksBlocks blocks={diplomaQuery.data.blocks} query={query} />
          )}
        </>
      )}

      {analyticsOpen && (
        <div className="modal-backdrop" onClick={() => setAnalyticsOpen(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-pane-title">Аналитика и рейтинг GPA</h3>
              <button className="btn" onClick={() => setAnalyticsOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
              <div className="reborn-card" style={{ padding: 14 }}>
                <div className="muted">Общий GPA</div>
                <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--color-green)' }}>
                  {overallGpa.toFixed(2)}
                </div>
              </div>
              <div className="reborn-card" style={{ padding: 14 }}>
                <div className="muted">Прогноз семестра</div>
                <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--color-accent-primary)' }}>
                  {currentGpa.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="modal-group-card" style={{ padding: 16 }}>
              <div className="muted" style={{ marginBottom: 8 }}>Динамика среднего балла по семестрам</div>
              <svg viewBox="0 0 360 130" style={{ width: '100%', height: 140, display: 'block' }}>
                {[3, 4, 5].map((lvl) => {
                  const y = 110 - ((lvl - 2) / 3) * 90;
                  return (
                    <g key={lvl}>
                      <line x1="28" y1={y} x2="345" y2={y} stroke="var(--color-divider)" strokeDasharray="4 4" />
                      <text x="8" y={y + 4} fontSize="10" fill="var(--color-text-secondary)">
                        {lvl}
                      </text>
                    </g>
                  );
                })}

                {gpaPoints.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="var(--color-accent-primary)"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={gpaPoints
                      .map((p, i) => {
                        const x = 48 + (i * 280) / Math.max(1, gpaPoints.length - 1);
                        const y = 110 - ((Math.max(2, Math.min(5, p.value)) - 2) / 3) * 90;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                )}

                {gpaPoints.map((p, i) => {
                  const x = 48 + (i * 280) / Math.max(1, gpaPoints.length - 1);
                  const y = 110 - ((Math.max(2, Math.min(5, p.value)) - 2) / 3) * 90;
                  return (
                    <g key={p.label}>
                      <circle cx={x} cy={y} r="5" fill="var(--color-green)" />
                      <text x={x} y={y - 10} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--color-text-primary)">
                        {p.value.toFixed(2)}
                      </text>
                      <text x={x} y="126" textAnchor="middle" fontSize="10" fill="var(--color-text-secondary)">
                        {p.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
