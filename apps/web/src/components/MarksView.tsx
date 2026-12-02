import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ClockCounterClockwise,
  DownloadSimple,
  MagnifyingGlass,
  Trophy,
  X,
} from '@phosphor-icons/react';
import {
  calculateEstimatedGpa,
  getPointsToNextGrades,
  type GenericPageBlock,
  type ICheckpoint,
  type IPointUpdate,
  type ISemesterHistory,
  type ISessionMarks,
} from '@etis-pwa/core';
import {
  fetchLiveMarksDiploma,
  fetchLiveMarksRating,
  fetchLivePointUpdates,
  getEtisFileUrl,
} from '../api/client';
import type { RebornSettings } from '../features/store';
import { resolveTheme } from '../features/theme';
import { renderAnalyticsToPngBlob } from '../features/scheduleImage';

interface MarksViewProps {
  marks: ISessionMarks;
  history: ISemesterHistory[];
  historyLoading?: boolean;
  selectedTerm?: number;
  onSelectTerm?: (term: number) => void;
  settings: RebornSettings;
  demoMode?: boolean;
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
  if (cp.isAbsent) {
    return { bg: 'var(--color-red-soft)', color: 'var(--color-red)' };
  }
  if (cp.isUnknown) {
    return { bg: 'var(--color-highlight)', color: 'var(--color-text-secondary)' };
  }
  const ratio = cp.maxScore > 0 ? cp.points / cp.maxScore : 0;
  if (ratio >= 0.75) return { bg: 'rgba(52, 199, 89, 0.16)', color: '#27B853' };
  if (ratio >= 0.55) return { bg: 'rgba(130, 201, 30, 0.16)', color: '#65A30D' };
  if (ratio >= 0.4) return { bg: 'rgba(255, 149, 0, 0.16)', color: '#D97706' };
  return { bg: 'var(--color-red-soft)', color: 'var(--color-red)' };
}

function computeDiplomaStats(blocks: GenericPageBlock[]) {
  let five = 0;
  let four = 0;
  let three = 0;
  let pass = 0;
  for (const b of blocks) {
    if (b.type !== 'table') continue;
    for (const row of b.rows) {
      const gradeText = row.map((c) => c.text.toLowerCase()).join(' ');
      if (/\b5\b|отлично/.test(gradeText)) five += 1;
      else if (/\b4\b|хорошо/.test(gradeText)) four += 1;
      else if (/\b3\b|удовл/.test(gradeText)) three += 1;
      else if (/зач[её]т/.test(gradeText)) pass += 1;
    }
  }
  const graded = five + four + three;
  const gpa = graded > 0 ? (five * 5 + four * 4 + three * 3) / graded : 0;
  const fivePercent = graded > 0 ? Math.round((five / graded) * 100) : 0;
  return { five, four, three, pass, graded, gpa, fivePercent, redDiplomaEligible: graded > 0 && three === 0 && fivePercent >= 75 };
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
  settings,
  demoMode,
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
  const [exportingPng, setExportingPng] = useState(false);
  const [updatesModal, setUpdatesModal] = useState<{
    subject: string;
    theme: string;
    loading: boolean;
    error?: string;
    items: IPointUpdate[];
  } | null>(null);

  const ratingQuery = useQuery({
    queryKey: ['live-marks-rating', selectedSem],
    queryFn: () => fetchLiveMarksRating(selectedSem),
    enabled: subTab === 'rating' && !demoMode,
  });

  const diplomaQuery = useQuery({
    queryKey: ['live-marks-diploma'],
    queryFn: fetchLiveMarksDiploma,
    enabled: subTab === 'diploma' && !demoMode,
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

  const gradeCounts = useMemo(() => {
    let five = 0;
    let four = 0;
    let three = 0;
    let pass = 0;
    for (const s of history) {
      for (const g of s.grades) {
        if (g.numericValue === 5) five += 1;
        else if (g.numericValue === 4) four += 1;
        else if (g.numericValue === 3) three += 1;
        else if (g.grade.toLowerCase().includes('зач')) pass += 1;
      }
    }
    return { five, four, three, pass };
  }, [history]);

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
      ...(currentGpa > 0 ? [{ label: `${marks.currentSession} сем*`, value: currentGpa }] : []),
    ],
    [history, marks.currentSession, currentGpa],
  );

  const diplomaStats = useMemo(
    () => (diplomaQuery.data ? computeDiplomaStats(diplomaQuery.data.blocks) : null),
    [diplomaQuery.data],
  );

  // Какие дополнительные колонки КТ показывать (учитывает compactMarks и marksColumns!)
  const extraCols = useMemo(() => {
    if (!settings.compactMarks) {
      return {
        workType: true,
        controlType: true,
        passScore: true,
        ratingScore: true,
        date: true,
        teacher: true,
      };
    }
    return settings.marksColumns;
  }, [settings.compactMarks, settings.marksColumns]);

  const hasExtraColumns = Object.values(extraCols).some(Boolean);

  const openPointUpdates = async (subject: string, cp: ICheckpoint) => {
    if (!cp.updatesUrl || demoMode) return;
    setUpdatesModal({ subject, theme: cp.theme, loading: true, items: [] });
    try {
      const items = await fetchLivePointUpdates(cp.updatesUrl);
      setUpdatesModal({ subject, theme: cp.theme, loading: false, items });
    } catch (err) {
      setUpdatesModal({
        subject,
        theme: cp.theme,
        loading: false,
        error: err instanceof Error ? err.message : 'Не удалось загрузить историю балла',
        items: [],
      });
    }
  };

  const handleDownloadAnalyticsPng = async () => {
    setExportingPng(true);
    try {
      const resolved = resolveTheme(settings.theme, {
        themeSwitchMode: settings.themeSwitchMode,
        oledNight: settings.oledNight,
        manualTheme: settings.manualTheme,
        scheduleStart: settings.themeScheduleStart,
        scheduleEnd: settings.themeScheduleEnd,
      });
      const isDark = resolved !== 'light';
      const palette =
        settings.accent.separateThemeColors && isDark
          ? settings.accent.darkColors
          : settings.accent.lightColors;

      const blob = await renderAnalyticsToPngBlob({
        overallGpa,
        currentGpa,
        counts: gradeCounts,
        points: gpaPoints,
        watermark: settings.screenshotWatermark,
        isDark,
        accentPrimary: palette[0],
        accentSecondary: settings.accent.useGradient ? palette[1] : palette[0],
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `etis-gpa-analytics.png`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExportingPng(false);
    }
  };

  const gradedTotal = gradeCounts.five + gradeCounts.four + gradeCounts.three;
  const fivePct = gradedTotal > 0 ? Math.round((gradeCounts.five / gradedTotal) * 100) : 0;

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
                {settings.showGpaBadges && sem.gpa > 0 && <span className="gpa-pill">{sem.gpa} / 5</span>}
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

      {/* Вкладка 2: Оценки в семестре (учитывает absoluteScores, compactMarks, marksColumns + прогноз + история КТ!) */}
      {subTab === 'semester' && (
        <>
          {filteredCurrent.length === 0 && (
            <div className="reborn-card muted">Нет контрольных точек за выбранный семестр.</div>
          )}
          {filteredCurrent.map((subject) => {
            const displayMax = settings.absoluteScores ? 100 : subject.maxPoints;
            const pillColor = getScorePillColor(subject.totalPoints, displayMax);
            const targets = getPointsToNextGrades(subject);
            const nextTarget = targets.find((t) => !t.achieved);
            const forecastLabel = nextTarget
              ? `До «${nextTarget.label}»: +${nextTarget.pointsNeeded} б.`
              : subject.isCredit
                ? 'Зачёт получен'
                : 'Отлично достигнуто';

            return (
              <section key={subject.id} className="subject-block">
                <div className="subject-outer-header">
                  <div style={{ minWidth: 0 }}>
                    <div className="subject-outer-title">{subject.name}</div>
                    <div className="subject-forecast-sub">
                      {subject.currentGrade} · {forecastLabel}
                    </div>
                  </div>
                  <span
                    className="score-total-pill"
                    style={{ background: pillColor }}
                    title={forecastLabel}
                  >
                    {subject.totalPoints} / {displayMax}
                  </span>
                </div>

                {!hasExtraColumns ? (
                  <div className="reborn-card grades-table-card">
                    <div className="grades-table-head">
                      <span>ТЕМА</span>
                      <span>ОЦЕНКА</span>
                    </div>
                    {subject.checkpoints.map((cp, idx) => {
                      const badgeStyle = getCheckpointBadgeStyle(cp);
                      const clickable = Boolean(cp.updatesUrl && !demoMode);
                      return (
                        <div key={idx} className="grades-row">
                          <span className="topic-link">{cp.theme}</span>
                          <button
                            type="button"
                            className={`cp-score-pill ${cp.isUnknown ? 'unknown' : ''} ${clickable ? 'clickable' : ''}`}
                            style={{ background: badgeStyle.bg, color: badgeStyle.color, border: 'none' }}
                            disabled={!clickable}
                            onClick={() => openPointUpdates(subject.name, cp)}
                            title={
                              clickable
                                ? `${cp.points} из ${cp.maxScore} · Нажмите, чтобы посмотреть историю изменений`
                                : `${cp.isAbsent ? 'Неявка' : cp.isUnknown ? 'Нет оценки' : `${cp.points} из ${cp.maxScore}`} (проходной: ${cp.passScore})`
                            }
                          >
                            {cp.isAbsent ? 'Н' : cp.isUnknown ? 'Неизвестно' : cp.points}
                            {clickable && <ClockCounterClockwise size={12} style={{ marginLeft: 4 }} />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
                    <table className="evolved-table">
                      <thead>
                        <tr>
                          <th>ТЕМА</th>
                          {extraCols.workType && <th className="col-center">ВИД РАБОТЫ</th>}
                          {extraCols.controlType && <th className="col-center">КОНТРОЛЬ</th>}
                          {extraCols.passScore && <th className="col-center">ПРОХОДНОЙ</th>}
                          {extraCols.ratingScore && <th className="col-center">БАЛЛ / МАКС</th>}
                          {extraCols.date && <th className="col-center">ДАТА</th>}
                          {extraCols.teacher && <th>ПРЕПОДАВАТЕЛЬ</th>}
                          <th className="col-right">ОЦЕНКА</th>
                        </tr>
                      </thead>
                      <tbody>
                        {subject.checkpoints.map((cp, idx) => {
                          const badgeStyle = getCheckpointBadgeStyle(cp);
                          const clickable = Boolean(cp.updatesUrl && !demoMode);
                          return (
                            <tr key={idx}>
                              <td className="col-primary">
                                <span className="topic-link">{cp.theme}</span>
                              </td>
                              {extraCols.workType && <td className="col-center">{cp.type || '—'}</td>}
                              {extraCols.controlType && <td className="col-center">{cp.controlType || '—'}</td>}
                              {extraCols.passScore && <td className="col-center">{cp.passScore || '—'}</td>}
                              {extraCols.ratingScore && (
                                <td className="col-center">
                                  {cp.currentScore ?? cp.points} / {cp.maxScore}
                                </td>
                              )}
                              {extraCols.date && <td className="col-center">{cp.date || '—'}</td>}
                              {extraCols.teacher && <td>{cp.teacher || '—'}</td>}
                              <td className="col-right">
                                <button
                                  type="button"
                                  className={`cp-score-pill ${cp.isUnknown ? 'unknown' : ''} ${clickable ? 'clickable' : ''}`}
                                  style={{ background: badgeStyle.bg, color: badgeStyle.color, border: 'none' }}
                                  disabled={!clickable}
                                  onClick={() => openPointUpdates(subject.name, cp)}
                                >
                                  {cp.isAbsent ? 'Н' : cp.isUnknown ? 'Неизвестно' : cp.points}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })}
        </>
      )}

      {/* Вкладка 3: Итоговый рейтинг за семестр */}
      {subTab === 'rating' && (
        <>
          {demoMode ? (
            <div className="reborn-card muted">
              В демо-режиме итоговый рейтинг группы не загружается — войдите в ЕТИС для просмотра реальной позиции.
            </div>
          ) : (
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
        </>
      )}

      {/* Вкладка 4: Оценки в диплом (с расчётом среднего балла и красного диплома как в Reborn!) */}
      {subTab === 'diploma' && (
        <>
          {demoMode ? (
            <div className="reborn-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700 }}>Средний балл диплома (демо)</div>
                <div className="muted">Отлично: {gradeCounts.five} · Хорошо: {gradeCounts.four} · Удовл.: {gradeCounts.three}</div>
              </div>
              <span className="gpa-pill">{overallGpa.toFixed(2)} / 5</span>
            </div>
          ) : (
            <>
              {diplomaQuery.isLoading && <div className="reborn-card muted">Загружаем оценки в диплом…</div>}
              {diplomaQuery.error && (
                <div className="reborn-card muted">
                  Ошибка загрузки оценок в диплом: {(diplomaQuery.error as Error).message}
                </div>
              )}
              {diplomaStats && diplomaStats.graded > 0 && (
                <div className="reborn-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                      Средний балл в диплом · {diplomaStats.fivePercent}% пятёрок
                    </div>
                    <div className="muted">
                      5: {diplomaStats.five} · 4: {diplomaStats.four} · 3: {diplomaStats.three} · Зачётов: {diplomaStats.pass}
                      {diplomaStats.redDiplomaEligible ? ' · Идёте на красный диплом!' : ''}
                    </div>
                  </div>
                  <span className="gpa-pill">{diplomaStats.gpa.toFixed(2)} / 5</span>
                </div>
              )}
              {diplomaQuery.data && (
                <GenericMarksBlocks blocks={diplomaQuery.data.blocks} query={query} />
              )}
            </>
          )}
        </>
      )}

      {/* Модалка истории изменений балла КТ (из ETIS-mobile pointUpdates) */}
      {updatesModal && (
        <div className="modal-backdrop" onClick={() => setUpdatesModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="modal-header" style={{ marginBottom: 0 }}>
              <div>
                <h3 className="modal-pane-title">История изменений балла</h3>
                <div className="muted">{updatesModal.subject} · {updatesModal.theme}</div>
              </div>
              <button className="btn" onClick={() => setUpdatesModal(null)}><X size={16} /></button>
            </div>
            <div className="modal-group-card">
              {updatesModal.loading && <div className="modal-row muted">Загружаем историю из ЕТИС…</div>}
              {updatesModal.error && <div className="modal-row" style={{ color: 'var(--color-red)' }}>{updatesModal.error}</div>}
              {!updatesModal.loading && !updatesModal.error && updatesModal.items.length === 0 && (
                <div className="modal-row muted">Записей об изменении балла не найдено</div>
              )}
              {updatesModal.items.map((u, idx) => (
                <div key={idx} className="modal-row">
                  <div>
                    <div className="modal-row-title">{u.date}</div>
                    {(u.teacher || u.comment) && (
                      <div className="modal-row-sub">
                        {[u.teacher, u.comment].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  <span className="grade-badge g5">{u.points}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Модалка Аналитики GPA + PNG-экспорт */}
      {analyticsOpen && (
        <div className="modal-backdrop" onClick={() => setAnalyticsOpen(false)}>
          <div className="modal-panel" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-pane-title">Аналитика и рейтинг GPA</h3>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-gradient"
                  onClick={handleDownloadAnalyticsPng}
                  disabled={exportingPng}
                  title="Сохранить карточку аналитики в PNG"
                >
                  <DownloadSimple size={15} /> {exportingPng ? 'PNG…' : 'PNG'}
                </button>
                <button className="btn" onClick={() => setAnalyticsOpen(false)}>
                  <X size={16} />
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
              <div className="reborn-card" style={{ padding: 14 }}>
                <div className="muted">Общий GPA</div>
                <div style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--color-green)' }}>
                  {overallGpa.toFixed(2)}
                </div>
              </div>
              <div className="reborn-card" style={{ padding: 14 }}>
                <div className="muted">Прогноз семестра</div>
                <div style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--color-accent-primary)' }}>
                  {currentGpa.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="modal-group-card" style={{ marginBottom: 12 }}>
              <div className="modal-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <span className="grade-badge g5">5: {gradeCounts.five}</span>
                <span className="grade-badge g4">4: {gradeCounts.four}</span>
                <span className="grade-badge g3">3: {gradeCounts.three}</span>
                <span className="grade-badge pass">Зачёты: {gradeCounts.pass}</span>
                {gradedTotal > 0 && (
                  <span className="muted" style={{ marginLeft: 'auto', fontWeight: 600 }}>
                    Пятёрок: {fivePct}% {gradeCounts.three === 0 && fivePct >= 75 ? '🎓' : ''}
                  </span>
                )}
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
