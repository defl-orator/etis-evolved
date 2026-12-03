import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  DownloadSimple,
  MagnifyingGlass,
  Trophy,
  X,
} from '@phosphor-icons/react';
import {
  calculateEstimatedGpa,
  type GenericPageBlock,
  type ICheckpoint,
  type IPointUpdate,
  type ISemesterHistory,
  type ISessionMarks,
  type ISubjectMarks,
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
import { MarksSkeletonList } from './Skeletons';

interface MarksViewProps {
  marks: ISessionMarks;
  history: ISemesterHistory[];
  historyLoading?: boolean;
  semesterLoading?: boolean;
  selectedTerm?: number;
  onSelectTerm?: (term: number) => void;
  onOpenTheme?: (href: string, title: string) => void;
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

function getScoreCapsuleStyle(points: number, maxPoints: number): { bg: string; color: string } {
  const p = maxPoints > 0 ? (points / maxPoints) * 100 : 0;
  if (p < 41) return { bg: 'var(--color-red)', color: '#ffffff' };
  if (p < 61) return { bg: '#FFCC00', color: '#111111' };
  if (p < 81) return { bg: '#8BC34A', color: '#ffffff' };
  return { bg: 'var(--color-green)', color: '#ffffff' };
}

function getCheckpointBadgeMeta(cp: ICheckpoint): { bg: string; color: string; mark: string } {
  if (cp.isAbsent) {
    return { bg: 'rgba(255, 59, 48, 0.15)', color: 'var(--color-red)', mark: 'Н' };
  }
  if (cp.isUnknown) {
    return { bg: 'rgba(142, 142, 147, 0.15)', color: 'var(--color-text-secondary)', mark: '' };
  }
  if (cp.maxScore > 0) {
    const p = (cp.points / cp.maxScore) * 100;
    if (p < 41) return { bg: 'rgba(255, 59, 48, 0.15)', color: 'var(--color-red)', mark: '2' };
    if (p < 61) return { bg: 'rgba(255, 149, 0, 0.15)', color: 'var(--color-warning)', mark: '3' };
    if (p < 81) return { bg: 'rgba(139, 195, 74, 0.15)', color: '#8BC34A', mark: '4' };
    return { bg: 'rgba(52, 199, 89, 0.15)', color: 'var(--color-green)', mark: '5' };
  }
  return { bg: 'rgba(142, 142, 147, 0.15)', color: 'var(--color-text-secondary)', mark: '' };
}

function getWorkTypeBadgeStyle(raw: string): { bg: string; color: string; label: string } {
  const t = raw.trim().toLowerCase();
  if (t.startsWith('лек')) return { bg: 'rgba(0, 122, 255, 0.12)', color: 'var(--color-blue)', label: 'ЛЕК' };
  if (t.startsWith('практ') || t.startsWith('сем')) return { bg: 'rgba(52, 199, 89, 0.12)', color: 'var(--color-green)', label: 'ПРАКТ' };
  if (t.startsWith('лаб')) return { bg: 'rgba(255, 149, 0, 0.12)', color: 'var(--color-warning)', label: 'ЛАБ' };
  if (t.startsWith('сам')) return { bg: 'rgba(175, 82, 222, 0.16)', color: '#AF52DE', label: 'САМ' };
  return { bg: 'var(--color-highlight)', color: 'var(--color-text-secondary)', label: (raw || 'КТ').toUpperCase() };
}

function formatControlType(raw?: string): string {
  if (!raw) return '—';
  const shortened = raw.trim().replace(/контрольное мероприятие/gi, 'КМ');
  return shortened.charAt(0).toUpperCase() + shortened.slice(1);
}

function getSubjectTooltip(subject: ISubjectMarks, currentPoints: number): {
  mark: string;
  markColor: string;
  text: string;
} {
  const pts = Math.round(currentPoints * 10) / 10;
  if (subject.isCredit) {
    if (pts < 41) {
      return { mark: 'НЕЗАЧЕТ', markColor: 'var(--color-red)', text: `До зачёта: ${Math.round((41 - pts) * 10) / 10} б.` };
    }
    return { mark: 'ЗАЧЕТ', markColor: 'var(--color-green)', text: 'Зачёт получен!' };
  }
  if (pts < 41) {
    return { mark: '2', markColor: 'var(--color-red)', text: `До тройки: ${Math.round((41 - pts) * 10) / 10} б.` };
  }
  if (pts < 61) {
    return { mark: '3', markColor: 'var(--color-warning)', text: `До четвёрки: ${Math.round((61 - pts) * 10) / 10} б.` };
  }
  if (pts < 81) {
    return { mark: '4', markColor: '#8BC34A', text: `До пятёрки: ${Math.round((81 - pts) * 10) / 10} б.` };
  }
  return { mark: '5', markColor: 'var(--color-green)', text: 'Отлично!' };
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
  semesterLoading,
  selectedTerm,
  onSelectTerm,
  onOpenTheme,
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);

  // Перехват Ctrl+F / Cmd+F для открытия встроенного поиска Reborn
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 10);
      } else if (e.key === 'Escape' && searchOpen) {
        e.preventDefault();
        e.stopPropagation();
        setSearchOpen(false);
        setQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen]);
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

  // Очищаем возможные строки "Всего:" / "Итого:" из старого оффлайн-кэша и фильтруем по поиску
  const filteredCurrent = useMemo(
    () =>
      marks.subjects
        .map((s) => ({
          ...s,
          checkpoints: s.checkpoints.filter(
            (cp) => !/^(всего|итого)(?:[\s:–—-]|$)/i.test(cp.theme.trim()),
          ),
        }))
        .filter(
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

      {/* 2-я строка: Единая внешняя капсула, внутри неё капсула семестров + капсула [🔍 | 🏆]; при поиске (или Ctrl+F) серая пилюля + отдельный круглый X */}
      <div className={`semester-unified-bar ${searchOpen ? 'is-searching' : ''}`}>
        {searchOpen ? (
          <div className="reborn-toolbar-search-row">
            <div className="toolbar-search-pill">
              <MagnifyingGlass size={17} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
              <input
                ref={searchInputRef}
                autoFocus
                placeholder="Поиск..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="toolbar-search-close-circle"
              onClick={() => {
                setQuery('');
                setSearchOpen(false);
              }}
              title="Закрыть поиск (Esc)"
            >
              <X size={16} />
            </button>
          </div>
        ) : (
          <>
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

            <div className="semester-actions-inner-pill">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                title="Поиск по предметам и темам (Ctrl+F)"
              >
                <MagnifyingGlass size={16} weight="regular" />
              </button>
              <span className="pill-sep" />
              <button
                type="button"
                onClick={() => setAnalyticsOpen(true)}
                title="Топ / Аналитика GPA"
              >
                <Trophy size={16} weight="regular" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* Вкладка 1: Оценки за сессии */}
      {subTab === 'sessions' && (
        <div key="marks-sessions" className="reborn-stagger tt-days-stack">
          {historyLoading && <MarksSkeletonList />}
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
        </div>
      )}

      {/* Вкладка 2: Оценки в семестре (1-в-1 как в ЕТИС REBORN!) */}
      {subTab === 'semester' && (
        <div key={`marks-sem-${selectedSem}`} className="reborn-stagger tt-days-stack">
          {semesterLoading ? (
            <MarksSkeletonList />
          ) : (
            <>
              {filteredCurrent.length === 0 && (
                <div className="reborn-card muted">Нет контрольных точек за выбранный семестр.</div>
              )}
              {filteredCurrent.map((subject) => {
                // Динамический подсчёт текущего и максимального балла ТОЛЬКО по рейтинговым КТ
                // (исключаем входное тестирование и КТ с макс. баллом в рейтинг = 0, как в Reborn!)
                const ratingGradedCheckpoints = subject.checkpoints.filter(
                  (cp) =>
                    !cp.isUnknown &&
                    cp.maxScore > 0 &&
                    !/входн/i.test(cp.theme) &&
                    !/входн/i.test(cp.controlType ?? ''),
                );
                const hasAnyGrades = ratingGradedCheckpoints.length > 0;
                const calculatedCurrent = Math.round(
                  ratingGradedCheckpoints.reduce((acc, cp) => acc + (cp.isAbsent ? 0 : cp.points), 0) * 10,
                ) / 10;
                const calculatedMax = Math.round(
                  ratingGradedCheckpoints.reduce((acc, cp) => acc + cp.maxScore, 0) * 10,
                ) / 10;

                const finalPoints = calculatedCurrent;
                const finalMax = settings.absoluteScores ? 100 : calculatedMax;
                const showEmptyPill = !hasAnyGrades || finalMax <= 0;
                const pillStyle = showEmptyPill
                  ? { bg: 'var(--color-highlight)', color: 'var(--color-text-secondary)' }
                  : getScoreCapsuleStyle(finalPoints, finalMax);
                const tooltipMeta = !showEmptyPill ? getSubjectTooltip(subject, finalPoints) : null;

            return (
              <section key={subject.id} className="subject-block">
                <div className="subject-outer-header">
                  <span className="subject-outer-title">{subject.name}</span>

                  <div
                    className="score-total-pill reborn-tooltip-host"
                    style={{ background: pillStyle.bg, color: pillStyle.color }}
                    tabIndex={0}
                  >
                    <span>{showEmptyPill ? 'Нет оценок' : `${finalPoints} / ${finalMax}`}</span>
                    {tooltipMeta && (
                      <div className="reborn-score-tooltip" role="tooltip">
                        <strong style={{ color: tooltipMeta.markColor }}>{tooltipMeta.mark}</strong>
                        <span className="reborn-tooltip-dot">•</span>
                        <span>{tooltipMeta.text}</span>
                      </div>
                    )}
                  </div>
                </div>

                {!hasExtraColumns ? (
                  <div className="reborn-card grades-table-card">
                    <div className="grades-table-head">
                      <span>ТЕМА</span>
                      <span>ОЦЕНКА</span>
                    </div>
                    {subject.checkpoints.map((cp, idx) => {
                      const badge = getCheckpointBadgeMeta(cp);
                      const clickable = Boolean(cp.updatesUrl && !demoMode);
                      const hasScoreTooltip = !cp.isUnknown && !cp.isAbsent && cp.maxScore > 0;
                      return (
                        <div key={idx} className="grades-row">
                          {cp.themeLink || demoMode ? (
                            <button
                              type="button"
                              className="topic-link topic-link-btn"
                              onClick={() =>
                                onOpenTheme?.(cp.themeLink || `demo:theme:${idx}`, cp.theme)
                              }
                            >
                              {cp.theme}
                            </button>
                          ) : (
                            <span className="topic-link">{cp.theme}</span>
                          )}
                          <div className="reborn-tooltip-host">
                            <button
                              type="button"
                              className={`cp-score-pill ${cp.isUnknown ? 'unknown' : ''} ${clickable ? 'clickable' : ''}`}
                              style={{ background: badge.bg, color: badge.color, border: 'none' }}
                              disabled={!clickable}
                              onClick={() => openPointUpdates(subject.name, cp)}
                            >
                              {cp.isAbsent ? 'н' : cp.isUnknown ? 'Неизвестно' : cp.points}
                            </button>
                            {hasScoreTooltip && (
                              <div className="reborn-score-tooltip" role="tooltip">
                                {badge.mark && <strong style={{ color: badge.color }}>{badge.mark}</strong>}
                                {badge.mark && <span className="reborn-tooltip-dot">•</span>}
                                <span>{cp.points} из {cp.maxScore}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="reborn-card grades-table-card marks-wide-wrap">
                    <table className="evolved-table reborn-marks-table">
                      <thead>
                        <tr>
                          <th>ТЕМА</th>
                          {extraCols.workType && (
                            <th className="col-center">ВИД РАБОТЫ</th>
                          )}
                          {extraCols.controlType && (
                            <th className="col-center">ВИД КОНТРОЛЯ</th>
                          )}
                          <th className="col-center">ОЦЕНКА</th>
                          {extraCols.passScore && (
                            <th className="col-center">ПРОХОДНОЙ БАЛЛ</th>
                          )}
                          {extraCols.ratingScore && (
                            <>
                              <th className="col-center">БАЛЛ В РЕЙТИНГ</th>
                              <th className="col-center">РЕЙТИНГ МАКС.</th>
                            </>
                          )}
                          {extraCols.date && (
                            <th className="col-center">ДАТА</th>
                          )}
                          {extraCols.teacher && (
                            <th className="col-right">ПРЕПОДАВАТЕЛЬ</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {subject.checkpoints.map((cp, idx) => {
                          const badge = getCheckpointBadgeMeta(cp);
                          const workBadge = getWorkTypeBadgeStyle(cp.type);
                          const clickable = Boolean(cp.updatesUrl && !demoMode);
                          const hasScoreTooltip = !cp.isUnknown && !cp.isAbsent && cp.maxScore > 0;

                          return (
                            <tr key={idx}>
                              <td className="col-primary marks-theme-td">
                                {cp.themeLink || demoMode ? (
                                  <button
                                    type="button"
                                    className="topic-link topic-link-btn"
                                    onClick={() =>
                                      onOpenTheme?.(cp.themeLink || `demo:theme:${idx}`, cp.theme)
                                    }
                                  >
                                    {cp.theme}
                                  </button>
                                ) : (
                                  <span className="topic-link">{cp.theme}</span>
                                )}
                              </td>
                              {extraCols.workType && (
                                <td className="col-center">
                                  <span
                                    className="marks-work-pill"
                                    style={{ background: workBadge.bg, color: workBadge.color }}
                                  >
                                    {workBadge.label}
                                  </span>
                                </td>
                              )}
                              {extraCols.controlType && (
                                <td className="col-center marks-nowrap muted">
                                  {formatControlType(cp.controlType)}
                                </td>
                              )}
                              <td className="col-center">
                                <div className="reborn-tooltip-host" style={{ display: 'inline-flex' }}>
                                  <button
                                    type="button"
                                    className={`cp-score-pill ${cp.isUnknown ? 'unknown' : ''} ${clickable ? 'clickable' : ''}`}
                                    style={{ background: badge.bg, color: badge.color, border: 'none' }}
                                    disabled={!clickable}
                                    onClick={() => openPointUpdates(subject.name, cp)}
                                  >
                                    {cp.isAbsent ? 'н' : cp.isUnknown ? 'Неизвестно' : cp.points}
                                  </button>
                                  {hasScoreTooltip && (
                                    <div className="reborn-score-tooltip" role="tooltip">
                                      {badge.mark && <strong style={{ color: badge.color }}>{badge.mark}</strong>}
                                      {badge.mark && <span className="reborn-tooltip-dot">•</span>}
                                      <span>{cp.points} из {cp.maxScore}</span>
                                    </div>
                                  )}
                                </div>
                              </td>
                              {extraCols.passScore && (
                                <td className="col-center marks-num-cell">
                                  {cp.passScore > 0 ? cp.passScore : ''}
                                </td>
                              )}
                              {extraCols.ratingScore && (
                                <>
                                  <td className="col-center marks-num-cell">
                                    {!cp.isUnknown && !cp.isAbsent ? (cp.currentScore ?? cp.points) : ''}
                                  </td>
                                  <td className="col-center marks-num-cell">
                                    {cp.maxScore > 0 ? cp.maxScore : ''}
                                  </td>
                                </>
                              )}
                              {extraCols.date && (
                                <td className="col-center marks-nowrap marks-num-cell">
                                  {cp.date && cp.date !== '—' ? cp.date : ''}
                                </td>
                              )}
                              {extraCols.teacher && (
                                <td className="col-right marks-nowrap">
                                  {cp.teacher && cp.teacher !== '—' ? cp.teacher : ''}
                                </td>
                              )}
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
        </div>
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
              {ratingQuery.isLoading && <MarksSkeletonList />}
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

      {/* Вкладка 4: Оценки в диплом */}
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
              {diplomaQuery.isLoading && <MarksSkeletonList />}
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

      {/* Модалка истории изменений балла КТ */}
      {updatesModal && (
        <div className="modal-backdrop" onClick={() => setUpdatesModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="modal-header" style={{ marginBottom: 0 }}>
              <div style={{ minWidth: 0 }}>
                <h3 className="modal-pane-title">История изменений балла</h3>
                <div className="muted" style={{ marginTop: 3 }}>
                  {updatesModal.subject} · {updatesModal.theme}
                </div>
              </div>
              <button
                type="button"
                className="btn modal-mobile-close"
                style={{ padding: 7, flexShrink: 0 }}
                onClick={() => setUpdatesModal(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-group-card">
              {updatesModal.loading && <div className="modal-row muted">Загружаем историю из ЕТИС…</div>}
              {updatesModal.error && <div className="modal-row" style={{ color: 'var(--color-red)' }}>{updatesModal.error}</div>}
              {!updatesModal.loading && !updatesModal.error && updatesModal.items.length === 0 && (
                <div className="modal-row muted">Записей об изменении балла не найдено</div>
              )}
              {updatesModal.items.map((u, idx) => {
                const isShortScore = Boolean(u.points && u.points.length <= 12);
                const mainText = u.teacher || u.comment || (!isShortScore ? u.points : '') || u.date;
                const subParts = [
                  u.date && u.date !== mainText ? u.date : '',
                  u.teacher && u.comment ? u.comment : '',
                ].filter(Boolean);

                return (
                  <div key={idx} className="modal-row updates-history-row">
                    <div className="updates-history-body">
                      <div className="updates-history-title">{mainText}</div>
                      {subParts.length > 0 && (
                        <div className="updates-history-sub">{subParts.join(' · ')}</div>
                      )}
                    </div>
                    {isShortScore && (
                      <span className="grade-badge g5">{u.points}</span>
                    )}
                  </div>
                );
              })}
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
