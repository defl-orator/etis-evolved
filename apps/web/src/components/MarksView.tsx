import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Calculator,
  ChartLineUp,
  Export,
  FolderOpen,
  Hourglass,
  Info,
  MagnifyingGlass,
  SpinnerGap,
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
import {
  renderAnalyticsToPngBlob,
  renderTopSubjectsToPngBlob,
} from '../features/scheduleImage';
import { useCenterActiveTab } from '../features/centerActiveTab';
import { MarksSkeletonList } from './Skeletons';
import { RebornEmptyState } from './RebornEmptyState';

interface MarksViewProps {
  marks: ISessionMarks;
  history: ISemesterHistory[];
  historyLoading?: boolean;
  semesterLoading?: boolean;
  selectedTerm?: number;
  onSelectTerm?: (term: number) => void;
  activeSubTab?: GradesTab | null;
  onSubTabChange?: (tab: GradesTab) => void;
  onOpenTheme?: (href: string, title: string) => void;
  onDiplomaGpaLoaded?: (val: string) => void;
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
    return (
      <RebornEmptyState
        icon={<FolderOpen size={44} weight="regular" />}
        title="Данных пока нет"
        subtitle="В этом разделе ЕТИС ещё не появилось ни одной записи."
      />
    );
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

function getRatingPercentileStyle(percentile?: number): { bg: string; color: string } {
  if (percentile === undefined) {
    return { bg: 'rgba(142, 142, 147, 0.15)', color: 'var(--color-text-secondary)' };
  }
  if (percentile < 30) return { bg: 'rgba(255, 59, 48, 0.15)', color: 'var(--color-red)' };
  if (percentile < 60) return { bg: 'rgba(255, 149, 0, 0.15)', color: 'var(--color-warning)' };
  if (percentile < 85) return { bg: 'rgba(139, 195, 74, 0.15)', color: '#8BC34A' };
  return { bg: 'rgba(52, 199, 89, 0.15)', color: 'var(--color-green)' };
}

function getDiplomaPillStyle(tone: string): { bg: string; color: string } {
  switch (tone) {
    case 'g5':
    case 'pass':
      return { bg: 'rgba(52, 199, 89, 0.15)', color: 'var(--color-green)' };
    case 'g4':
      return { bg: 'rgba(0, 122, 255, 0.15)', color: 'var(--color-blue)' };
    case 'g3':
      return { bg: 'rgba(255, 149, 0, 0.15)', color: 'var(--color-warning)' };
    case 'g2':
      return { bg: 'rgba(255, 59, 48, 0.15)', color: 'var(--color-red)' };
    default:
      return { bg: 'rgba(142, 142, 147, 0.15)', color: 'var(--color-text-secondary)' };
  }
}

export function MarksView({
  marks,
  history,
  historyLoading,
  semesterLoading,
  selectedTerm,
  onSelectTerm,
  activeSubTab,
  onSubTabChange,
  onOpenTheme,
  onDiplomaGpaLoaded,
  settings,
  demoMode,
}: MarksViewProps) {
  const [localSubTab, setLocalSubTab] = useState<GradesTab>(activeSubTab ?? 'semester');
  const subTab: GradesTab = activeSubTab ?? localSubTab;
  const setSubTab = (next: GradesTab) => {
    setLocalSubTab(next);
    onSubTabChange?.(next);
  };
  useEffect(() => {
    if (activeSubTab && activeSubTab !== localSubTab) {
      setLocalSubTab(activeSubTab);
    }
  }, [activeSubTab, localSubTab]);
  const [localSem, setLocalSem] = useState<number>(marks.currentSession || 1);
  const selectedSem = selectedTerm ?? localSem;
  const handleSelectSem = (sem: number) => {
    setLocalSem(sem);
    onSelectTerm?.(sem);
  };
  const [searchOpen, setSearchOpen] = useState(false);
  const [simMode, setSimMode] = useState(false);
  const [simScores, setSimScores] = useState<Record<string, number>>({});
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const topTabsRef = useCenterActiveTab([subTab]);
  const semTrackRef = useCenterActiveTab([selectedSem, subTab, searchOpen, marks.latestSession]);
  const [topSubjectsOpen, setTopSubjectsOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [hoveredTermIdx, setHoveredTermIdx] = useState<number | null>(null);

  useEffect(() => {
    setSearchOpen(false);
    setQuery('');
  }, [subTab]);

  // Перехват Ctrl+F / Cmd+F для открытия встроенного поиска Reborn
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (subTab === 'semester' || subTab === 'sessions') {
          e.preventDefault();
          if (subTab === 'semester') setSearchOpen(true);
          window.setTimeout(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
          }, 10);
        }
      } else if (e.key === 'Escape' && (searchOpen || query)) {
        e.preventDefault();
        e.stopPropagation();
        setSearchOpen(false);
        setQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, query, subTab]);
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

  useEffect(() => {
    if (!diplomaQuery.data || demoMode || !onDiplomaGpaLoaded) return;
    if (diplomaQuery.data.hasDebts) {
      onDiplomaGpaLoaded('debts');
    } else if (diplomaQuery.data.gradedCount > 0) {
      onDiplomaGpaLoaded(diplomaQuery.data.gpa.toFixed(2));
    } else {
      onDiplomaGpaLoaded('none');
    }
  }, [diplomaQuery.data, demoMode, onDiplomaGpaLoaded]);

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

  // Данные для модалки «Топ предметов» (1-в-1 с ЕТИС REBORN current.js)
  const topSubjects = useMemo(() => {
    const list: { id: string; name: string; current: number; max: number; percent: number }[] = [];
    for (const subject of marks.subjects) {
      const ratingGraded = subject.checkpoints.filter(
        (cp) =>
          !/^(всего|итого)(?:[\s:–—-]|$)/i.test(cp.theme.trim()) &&
          !cp.isUnknown &&
          cp.maxScore > 0 &&
          !/входн/i.test(cp.controlType ?? ''),
      );
      const current =
        Math.round(
          ratingGraded.reduce((acc, cp) => acc + (cp.isAbsent ? 0 : cp.points), 0) * 10,
        ) / 10;
      const max =
        Math.round(ratingGraded.reduce((acc, cp) => acc + cp.maxScore, 0) * 10) / 10;
      if (max > 0) {
        const cleanName = subject.name.replace(/\[.*?\]/g, '').trim();
        list.push({
          id: subject.id,
          name: cleanName,
          current,
          max,
          percent: Math.round((current / max) * 100),
        });
      }
    }
    return list.sort((a, b) => b.percent - a.percent || b.current - a.current);
  }, [marks.subjects]);

  // Данные для модалки «Аналитика успеваемости» (1-в-1 с ЕТИС REBORN session.js)
  const sessionAnalytics = useMemo(() => {
    let excellent = 0;
    let pass = 0;
    let good = 0;
    let satisfactory = 0;
    let debts = 0;
    let termWord = 'семестр';

    const terms: { num: number; avg: number; title: string }[] = [];

    for (const sem of history) {
      if (sem.title.toLowerCase().includes('триместр')) termWord = 'триместр';
      let sum = 0;
      let count = 0;

      for (const g of sem.grades) {
        const gt = g.grade.trim().toLowerCase();
        if (!gt || gt === 'н' || gt === '-' || gt === '—' || gt.includes('неизвестно')) continue;

        if (gt.includes('незач') || gt.includes('неуд') || gt === '2' || g.numericValue === 2) {
          debts += 1;
          sum += 2;
          count += 1;
        } else if (gt.includes('зач')) {
          pass += 1;
          sum += 5;
          count += 1;
        } else if (g.numericValue === 5 || gt.includes('отл') || gt === '5') {
          excellent += 1;
          sum += 5;
          count += 1;
        } else if (g.numericValue === 4 || gt.includes('хор') || gt === '4') {
          good += 1;
          sum += 4;
          count += 1;
        } else if (g.numericValue === 3 || gt.includes('удовл') || gt === '3') {
          satisfactory += 1;
          sum += 3;
          count += 1;
        }
      }

      const avg = count > 0 ? Math.round((sum / count) * 100) / 100 : sem.gpa || 0;
      if (avg > 0) {
        terms.push({ num: sem.semester, avg, title: sem.title });
      }
    }

    terms.sort((a, b) => a.num - b.num);
    const maxAvg = terms.length > 0 ? Math.max(...terms.map((t) => t.avg)) : 0;
    const minAvg = terms.length > 0 ? Math.min(...terms.map((t) => t.avg)) : 0;
    const bestTermsText = terms.filter((t) => t.avg === maxAvg).map((t) => t.num).join(', ');
    const worstTermsText = terms.filter((t) => t.avg === minAvg).map((t) => t.num).join(', ');

    return {
      terms,
      termWord,
      maxAvg,
      minAvg,
      bestTermsText,
      worstTermsText,
      counts: { excellent, pass, good, satisfactory, debts },
    };
  }, [history]);

  const currentGpa = useMemo(() => calculateEstimatedGpa(marks.subjects), [marks.subjects]);

  const overallGpa = useMemo(() => {
    const nums = history.flatMap((s) =>
      s.grades.map((g) => g.numericValue).filter((v): v is number => typeof v === 'number'),
    );
    if (nums.length === 0) return currentGpa;
    return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
  }, [history, currentGpa]);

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

  const shareOrDownloadPng = async (blob: Blob, fileName: string, title: string) => {
    const file = new File([blob], fileName, { type: 'image/png' });
    if (window.innerWidth <= 960 && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title });
        return;
      } catch {
        // fallback к скачиванию
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadAnalyticsPng = async () => {
    if (sessionAnalytics.terms.length === 0) return;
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
      const isOled = resolved === 'night';
      const palette =
        settings.accent.separateThemeColors && isDark
          ? settings.accent.darkColors
          : settings.accent.lightColors;

      const blob = await renderAnalyticsToPngBlob({
        terms: sessionAnalytics.terms,
        termWord: sessionAnalytics.termWord,
        bestTermsText: sessionAnalytics.bestTermsText,
        bestAvg: sessionAnalytics.maxAvg,
        worstTermsText: sessionAnalytics.worstTermsText,
        worstAvg: sessionAnalytics.minAvg,
        counts: sessionAnalytics.counts,
        watermark: settings.screenshotWatermark,
        isDark,
        isOled,
        accentPrimary: palette[0],
      });
      await shareOrDownloadPng(blob, 'EtisAnalytics.png', 'Аналитика успеваемости');
    } finally {
      setExportingPng(false);
    }
  };

  const handleDownloadTopSubjectsPng = async () => {
    if (topSubjects.length === 0) return;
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
      const isOled = resolved === 'night';
      const blob = await renderTopSubjectsToPngBlob({
        items: topSubjects,
        title: `Топ предметов ${selectedSem} семестра`,
        watermark: settings.screenshotWatermark,
        isDark,
        isOled,
      });
      await shareOrDownloadPng(blob, 'EtisTopSubjects.png', 'Топ предметов');
    } finally {
      setExportingPng(false);
    }
  };

  // Координаты кривой для SVG-графика «Динамика среднего балла»
  const chartGeometry = useMemo(() => {
    const terms = sessionAnalytics.terms;
    const plotX = 34;
    const plotY = 16;
    const plotW = 508;
    const plotH = 142;

    const pts = terms.map((t, i) => ({
      x: plotX + (terms.length === 1 ? plotW / 2 : (i * plotW) / (terms.length - 1)),
      y: plotY + plotH - ((Math.max(2, Math.min(5, t.avg)) - 2) / 3) * plotH,
      num: t.num,
      avg: t.avg,
    }));

    let linePath = '';
    if (pts.length === 1) {
      linePath = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    } else if (pts.length > 1) {
      linePath = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(pts.length - 1, i + 2)];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;
        linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
      }
    }

    const areaPath =
      pts.length > 1
        ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(plotY + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(plotY + plotH).toFixed(1)} Z`
        : '';

    return { plotX, plotY, plotW, plotH, pts, linePath, areaPath };
  }, [sessionAnalytics.terms]);

  return (
    <div className="reborn-main">
      {/* 1-я капсула: 4 вкладки */}
      <div className="segmented-capsule" ref={topTabsRef}>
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

      {/* 2-я строка для «Оценки в семестре»: [ семестры 1..N ] + [ 🔍 | 🏆 Топ предметов ] */}
      {subTab === 'semester' && (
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
              <div className="semester-inner-track" ref={semTrackRef}>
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
                  onClick={() => setSimMode((v) => !v)}
                  title="Симулятор баллов («что если»)"
                  style={simMode ? { color: 'var(--color-accent-primary)' } : undefined}
                >
                  <Calculator size={16} weight={simMode ? 'fill' : 'regular'} />
                </button>
                {topSubjects.length > 0 && (
                  <>
                    <span className="pill-sep" />
                    <button
                      type="button"
                      onClick={() => setTopSubjectsOpen(true)}
                      title="Топ предметов"
                    >
                      <Trophy size={16} weight="regular" />
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* 2-я строка для «Оценки за сессии»: ТОЛЬКО поиск + кнопка аналитики успеваемости (если оценки есть) */}
      {subTab === 'sessions' && history.length > 0 && (
        <div className="sessions-controls-row">
          <div className="pill-search-box sessions-search-input">
            <MagnifyingGlass size={17} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
            <input
              ref={searchInputRef}
              placeholder="Поиск"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="sessions-search-clear"
                onClick={() => setQuery('')}
                title="Очистить"
              >
                <X size={15} />
              </button>
            )}
          </div>
          {sessionAnalytics.terms.length > 0 && (
            <button
              type="button"
              className="sessions-analytics-btn"
              onClick={() => setAnalyticsOpen(true)}
              title="Аналитика успеваемости"
            >
              <ChartLineUp size={19} weight="bold" />
            </button>
          )}
        </div>
      )}

      {/* 2-я строка для «Итоговый рейтинг за семестр»: только выбор семестра (без поиска и топа) */}
      {subTab === 'rating' && semestersList.length > 1 && (
        <div className="semester-unified-bar">
          <div className="semester-inner-track" ref={semTrackRef}>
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
        </div>
      )}

      {/* Вкладка 1: Оценки за сессии */}
      {subTab === 'sessions' && (
        <div key="marks-sessions" className="reborn-stagger tt-days-stack">
          {historyLoading && <MarksSkeletonList />}
          {!historyLoading && filteredHistory.length === 0 && (
            <RebornEmptyState
              icon={
                query.trim() ? (
                  <MagnifyingGlass size={44} weight="regular" />
                ) : (
                  <FolderOpen size={44} weight="regular" />
                )
              }
              title={query.trim() ? 'Ничего не нашлось' : 'Оценок пока нет'}
              subtitle={
                query.trim()
                  ? `По запросу «${query.trim()}» дисциплины не найдены.`
                  : 'Оценок за прошлые сессии в ЕТИС пока нет.'
              }
            />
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
          {simMode && (
            <div className="reborn-card sim-banner">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <Calculator size={18} weight="fill" color="var(--color-accent-primary)" />
                <span style={{ fontSize: '0.86rem', fontWeight: 600 }}>
                  Симулятор баллов — введите прогноз по КТ для расчёта итоговой оценки
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                {Object.keys(simScores).length > 0 && (
                  <button
                    type="button"
                    className="btn-soft-accent"
                    style={{ padding: '5px 10px', fontSize: '0.8rem' }}
                    onClick={() => setSimScores({})}
                  >
                    Сбросить
                  </button>
                )}
                <button
                  type="button"
                  className="btn-soft-accent"
                  style={{ padding: '5px 10px', fontSize: '0.8rem' }}
                  onClick={() => setSimMode(false)}
                >
                  Готово
                </button>
              </div>
            </div>
          )}
          {semesterLoading ? (
            <MarksSkeletonList />
          ) : (
            <>
              {filteredCurrent.length === 0 && (
                <RebornEmptyState
                  icon={
                    query.trim() ? (
                      <MagnifyingGlass size={44} weight="regular" />
                    ) : (
                      <FolderOpen size={44} weight="regular" />
                    )
                  }
                  title={query.trim() ? 'Ничего не нашлось' : 'Оценок пока нет'}
                  subtitle={
                    query.trim()
                      ? `По запросу «${query.trim()}» контрольные точки не найдены.`
                      : 'В выбранном семестре ещё не выставлено ни одного контрольного мероприятия.'
                  }
                />
              )}
              {filteredCurrent.map((subject) => {
                // Динамический подсчёт текущего и максимального балла ТОЛЬКО по рейтинговым КТ
                // (исключаем входное тестирование и КТ с макс. баллом в рейтинг = 0, как в Reborn!)
                const ratingGradedCheckpoints = subject.checkpoints
                  .map((cp, idx) => {
                    const simKey = `${subject.id}:${idx}`;
                    const simVal = simMode ? simScores[simKey] : undefined;
                    if (simVal !== undefined) {
                      return { ...cp, points: simVal, isUnknown: false, isAbsent: false };
                    }
                    return cp;
                  })
                  .filter(
                    (cp) =>
                      !cp.isUnknown &&
                      cp.maxScore > 0 &&
                      !/входн/i.test(cp.theme) &&
                      !/входн/i.test(cp.controlType ?? ''),
                  );
                const hasSimulatedInSubject =
                  simMode &&
                  subject.checkpoints.some((_, idx) => simScores[`${subject.id}:${idx}`] !== undefined);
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
                    <span>
                      {showEmptyPill
                        ? 'Нет оценок'
                        : `${hasSimulatedInSubject ? '~' : ''}${finalPoints} / ${finalMax}`}
                    </span>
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
                          {simMode && cp.maxScore > 0 && !/входн/i.test(cp.theme) ? (
                            <div className="sim-input-wrap">
                              <input
                                type="number"
                                min={0}
                                max={cp.maxScore}
                                step="0.5"
                                className="sim-score-input"
                                placeholder={cp.isUnknown ? '0' : String(cp.isAbsent ? 0 : cp.points)}
                                value={simScores[`${subject.id}:${idx}`] ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const key = `${subject.id}:${idx}`;
                                  setSimScores((prev) => {
                                    if (raw === '') {
                                      const next = { ...prev };
                                      delete next[key];
                                      return next;
                                    }
                                    const num = Math.max(0, Math.min(cp.maxScore, Number(raw)));
                                    if (!Number.isFinite(num)) return prev;
                                    return { ...prev, [key]: num };
                                  });
                                }}
                              />
                              <span className="sim-max-label">/ {cp.maxScore}</span>
                            </div>
                          ) : (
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
                          )}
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

      {/* Вкладка 3: Итоговый рейтинг за семестр (Reborn 1-в-1) */}
      {subTab === 'rating' && (
        <div key={`marks-rating-${selectedSem}`} className="reborn-stagger tt-days-stack">
          {demoMode ? (
            <>
              <div className="reborn-card grades-table-card">
                <div className="grades-table-head">
                  <span>СОВОКУПНОСТЬ СТУДЕНТОВ</span>
                  <span>РЕЙТИНГ</span>
                </div>
                {[
                  { group: 'Группа ПМИ-3-2026', val: '3 из 28', p: 92 },
                  { group: 'Курс направления «Прикладная математика и информатика»', val: '11 из 84', p: 88 },
                  { group: 'Институт компьютерных наук и технологий (3 курс)', val: '38 из 240', p: 84 },
                ].map((r, i) => {
                  const st = getRatingPercentileStyle(r.p);
                  return (
                    <div key={i} className="grades-row">
                      <span className="topic-link">{r.group}</span>
                      <span className="cp-score-pill" style={{ background: st.bg, color: st.color }}>
                        {r.val}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              {ratingQuery.isLoading && <MarksSkeletonList />}
              {ratingQuery.error && (
                <div className="reborn-card muted">
                  Ошибка загрузки рейтинга: {(ratingQuery.error as Error).message}
                </div>
              )}
              {ratingQuery.data && (
                <>
                  {ratingQuery.data.rows.length > 0 ? (
                    <div className="reborn-card grades-table-card">
                      <div className="grades-table-head">
                        <span>СОВОКУПНОСТЬ СТУДЕНТОВ</span>
                        <span>МЕСТО В РЕЙТИНГЕ</span>
                      </div>
                      {ratingQuery.data.rows
                        .filter((r) => !q || r.group.toLowerCase().includes(q))
                        .map((row, ri) => {
                          const st = getRatingPercentileStyle(row.percentile);
                          return (
                            <div key={ri} className="grades-row">
                              <span className="topic-link">{row.group}</span>
                              <span
                                className="cp-score-pill"
                                style={{ background: st.bg, color: st.color }}
                              >
                                {row.valueText}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  ) : ratingQuery.data.blocks.length > 0 ? (
                    <GenericMarksBlocks blocks={ratingQuery.data.blocks} query={query} />
                  ) : (
                    <RebornEmptyState
                      icon={<Hourglass size={44} weight="regular" />}
                      title="Данных пока нет"
                      subtitle="Статистика рейтинга за выбранный период ещё не сформирована."
                    />
                  )}

                  {ratingQuery.data.noticeLines.length > 0 && (
                    <div className="reborn-card marks-notice-card">
                      <div className="marks-notice-head">
                        <Info size={20} color="var(--color-accent-primary)" weight="duotone" />
                        <span>Порядок уточнения оценок</span>
                      </div>
                      {ratingQuery.data.noticeLines.map((line, i) => (
                        <p key={i} className="marks-notice-p">
                          {line}
                        </p>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Вкладка 4: Оценки в диплом (Reborn 1-в-1) */}
      {subTab === 'diploma' && (
        <div key="marks-diploma" className="reborn-stagger tt-days-stack">
          {demoMode ? (
            <>
              <div className="subject-outer-header">
                <span className="subject-outer-title">Выписка оценок к диплому</span>
                <div
                  className="score-total-pill"
                  style={{
                    background: 'var(--color-green)',
                    color: '#ffffff',
                    boxShadow: overallGpa >= 4.75 ? '0 0 0 2px #FFD700' : undefined,
                  }}
                >
                  {overallGpa.toFixed(2)} / 5
                </div>
              </div>
              <div className="reborn-card grades-table-card">
                <div className="grades-table-head">
                  <span>ДИСЦИПЛИНА</span>
                  <span>ОЦЕНКА</span>
                </div>
                {history.flatMap((s) => s.grades).slice(0, 8).map((g) => (
                  <div key={g.id} className="grades-row">
                    <span className="topic-link">{g.subject}</span>
                    <span className={`grade-badge ${getGradeBadgeClass(g.grade)}`}>{g.grade}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              {diplomaQuery.isLoading && <MarksSkeletonList />}
              {diplomaQuery.error && (
                <div className="reborn-card muted">
                  Ошибка загрузки оценок в диплом: {(diplomaQuery.error as Error).message}
                </div>
              )}
              {diplomaQuery.data && (
                <>
                  <div className="subject-outer-header">
                    <span className="subject-outer-title">Выписка оценок к диплому</span>
                    {diplomaQuery.data.hasDebts ? (
                      <div
                        className="score-total-pill"
                        style={{ background: 'var(--color-red)', color: '#ffffff' }}
                      >
                        ЕСТЬ ДОЛГИ
                      </div>
                    ) : diplomaQuery.data.gradedCount > 0 ? (
                      <div
                        className="score-total-pill"
                        style={{
                          background:
                            diplomaQuery.data.gpa < 3.05
                              ? '#FFCC00'
                              : diplomaQuery.data.gpa < 4.05
                                ? '#8BC34A'
                                : 'var(--color-green)',
                          color: diplomaQuery.data.gpa < 3.05 ? '#111111' : '#ffffff',
                          boxShadow:
                            diplomaQuery.data.gpa >= 4.75 ? '0 0 0 2px #FFD700' : undefined,
                        }}
                      >
                        {diplomaQuery.data.gpa.toFixed(2)} / 5
                      </div>
                    ) : (
                      <div
                        className="score-total-pill"
                        style={{
                          background: 'var(--color-highlight)',
                          color: 'var(--color-text-secondary)',
                        }}
                      >
                        Нет оценок
                      </div>
                    )}
                  </div>

                  {diplomaQuery.data.gradedCount > 0 && (
                    <div className="reborn-card" style={{ padding: '14px 18px', fontSize: '0.86rem' }}>
                      <strong>{diplomaQuery.data.fivePercent}% пятёрок</strong>
                      <span className="muted">
                        {' '}
                        · 5: {diplomaQuery.data.fiveCount} · 4: {diplomaQuery.data.fourCount} · 3:{' '}
                        {diplomaQuery.data.threeCount} · Зачётов: {diplomaQuery.data.passCount}
                        {diplomaQuery.data.redDiplomaEligible ? ' · Идёте на красный диплом!' : ''}
                      </span>
                    </div>
                  )}

                  {diplomaQuery.data.rows.length > 0 ? (
                    <div className="reborn-card grades-table-card">
                      <div className="grades-table-head">
                        <span>ДИСЦИПЛИНА</span>
                        <span>ОЦЕНКА</span>
                      </div>
                      {diplomaQuery.data.rows
                        .filter((r) => !q || r.subject.toLowerCase().includes(q))
                        .map((row, ri) => {
                          const st = getDiplomaPillStyle(row.tone);
                          return (
                            <div key={ri} className="grades-row">
                              <div>
                                <div className="topic-link">{row.subject}</div>
                                {row.hours && (
                                  <div className="muted" style={{ fontSize: '0.78rem', marginTop: 2 }}>
                                    {row.hours}
                                  </div>
                                )}
                              </div>
                              <span
                                className="cp-score-pill"
                                style={{ background: st.bg, color: st.color }}
                              >
                                {row.grade}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  ) : diplomaStats && diplomaQuery.data.blocks.length > 0 ? (
                    <GenericMarksBlocks blocks={diplomaQuery.data.blocks} query={query} />
                  ) : (
                    <RebornEmptyState
                      icon={<Hourglass size={44} weight="regular" />}
                      title="Данных пока нет"
                      subtitle="Статистика рейтинга за выбранный период ещё не сформирована."
                    />
                  )}

                  {diplomaQuery.data.noticeLines.length > 0 && (
                    <div className="reborn-card marks-notice-card">
                      <div className="marks-notice-head">
                        <Info size={20} color="var(--color-accent-primary)" weight="duotone" />
                        <span>Правила расчёта</span>
                      </div>
                      {diplomaQuery.data.noticeLines.map((line, i) => (
                        <p key={i} className="marks-notice-p">
                          {line}
                        </p>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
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

      {/* Модалка 1: «Топ предметов» (из вкладки «Оценки в семестре», Reborn 1-в-1 со скрином 1) */}
      {topSubjectsOpen && (
        <div className="modal-backdrop" onClick={() => setTopSubjectsOpen(false)}>
          <div
            className="modal-panel reborn-analytics-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drawer-handle modal-sheet-handle" />
            <div className="reborn-analytics-header">
              <h3 className="modal-pane-title">Топ предметов семестра</h3>
              <div className="reborn-analytics-header-actions">
                {topSubjects.length > 0 && (
                  <button
                    type="button"
                    className="modal-sheet-close-btn"
                    onClick={handleDownloadTopSubjectsPng}
                    disabled={exportingPng}
                    title="Поделиться / сохранить PNG"
                  >
                    {exportingPng ? <SpinnerGap size={20} className="spin-icon" /> : <Export size={20} />}
                  </button>
                )}
                <button
                  type="button"
                  className="modal-sheet-close-btn"
                  onClick={() => setTopSubjectsOpen(false)}
                  title="Закрыть"
                >
                  <X size={21} />
                </button>
              </div>
            </div>

            <div className="reborn-analytics-body">
              {topSubjects.length === 0 ? (
                <div className="muted" style={{ textAlign: 'center', padding: '36px 12px' }}>
                  Недостаточно данных (баллов) для построения рейтинга.
                </div>
              ) : (
                <div className="reborn-leaderboard-list">
                  {topSubjects.map((subj, idx) => {
                    const rankClass =
                      idx === 0
                        ? 'rank-1'
                        : idx === 1
                          ? 'rank-2'
                          : idx === 2
                            ? 'rank-3'
                            : '';
                    const pill = getScoreCapsuleStyle(subj.percent, 100);
                    return (
                      <div key={subj.id} className="reborn-leaderboard-item">
                        <div className={`reborn-leaderboard-rank ${rankClass}`}>{idx + 1}</div>
                        <div className="reborn-leaderboard-info">
                          <div className="reborn-leaderboard-name">{subj.name}</div>
                          <div className="reborn-leaderboard-meta">
                            Набрано: {subj.current} из {subj.max}
                          </div>
                        </div>
                        <span
                          className="reborn-leaderboard-pct"
                          style={{ background: pill.bg, color: pill.color }}
                        >
                          {subj.percent}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Модалка 2: «Аналитика успеваемости» (из вкладки «Оценки за сессии», Reborn 1-в-1 со скрином 2) */}
      {analyticsOpen && (
        <div className="modal-backdrop" onClick={() => setAnalyticsOpen(false)}>
          <div
            className="modal-panel reborn-analytics-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drawer-handle modal-sheet-handle" />
            <div className="reborn-analytics-header">
              <h3 className="modal-pane-title">Аналитика успеваемости</h3>
              <div className="reborn-analytics-header-actions">
                {sessionAnalytics.terms.length > 0 && (
                  <button
                    type="button"
                    className="modal-sheet-close-btn"
                    onClick={handleDownloadAnalyticsPng}
                    disabled={exportingPng}
                    title="Поделиться / сохранить PNG"
                  >
                    {exportingPng ? <SpinnerGap size={20} className="spin-icon" /> : <Export size={20} />}
                  </button>
                )}
                <button
                  type="button"
                  className="modal-sheet-close-btn"
                  onClick={() => setAnalyticsOpen(false)}
                  title="Закрыть"
                >
                  <X size={21} />
                </button>
              </div>
            </div>

            <div className="reborn-analytics-body">
              {sessionAnalytics.terms.length === 0 ? (
                <div className="muted" style={{ textAlign: 'center', padding: '36px 12px' }}>
                  Недостаточно данных с оценками для построения аналитики.
                </div>
              ) : (
                <div className="analytics-bento-shell">
                  {/* 1. График: Динамика среднего балла */}
                  <div className="analytics-bento-tile">
                    <div className="analytics-tile-eyebrow">ДИНАМИКА СРЕДНЕГО БАЛЛА</div>
                    <div className="analytics-chart-wrap">
                      <svg viewBox="0 0 560 186" className="analytics-svg">
                        <defs>
                          <linearGradient id="etisGpaAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--color-accent-primary)" stopOpacity="0.34" />
                            <stop offset="100%" stopColor="var(--color-accent-primary)" stopOpacity="0.02" />
                          </linearGradient>
                        </defs>

                        {[2, 3, 4, 5].map((lvl) => {
                          const gy =
                            chartGeometry.plotY +
                            chartGeometry.plotH -
                            ((lvl - 2) / 3) * chartGeometry.plotH;
                          return (
                            <g key={lvl}>
                              <line
                                x1={chartGeometry.plotX}
                                y1={gy}
                                x2={chartGeometry.plotX + chartGeometry.plotW}
                                y2={gy}
                                stroke="var(--color-divider)"
                                strokeWidth="1"
                              />
                              <text
                                x={chartGeometry.plotX - 14}
                                y={gy + 4}
                                textAnchor="end"
                                fontSize="11.5"
                                fontWeight="700"
                                fill="var(--color-text-secondary)"
                              >
                                {lvl}
                              </text>
                            </g>
                          );
                        })}

                        {chartGeometry.areaPath && (
                          <path d={chartGeometry.areaPath} fill="url(#etisGpaAreaGrad)" />
                        )}

                        {chartGeometry.linePath && (
                          <path
                            d={chartGeometry.linePath}
                            fill="none"
                            stroke="var(--color-accent-primary)"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {chartGeometry.pts.map((pt, i) => {
                          const isHovered = hoveredTermIdx === i;
                          return (
                            <g
                              key={`${pt.num}-${i}`}
                              style={{ cursor: 'pointer' }}
                              onMouseEnter={() => setHoveredTermIdx(i)}
                              onMouseLeave={() => setHoveredTermIdx(null)}
                              onClick={() => setHoveredTermIdx(isHovered ? null : i)}
                            >
                              <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={isHovered ? 6 : 4.5}
                                fill="var(--color-accent-primary)"
                                stroke="#ffffff"
                                strokeWidth="2"
                              />
                              <text
                                x={pt.x}
                                y={chartGeometry.plotY + chartGeometry.plotH + 22}
                                textAnchor="middle"
                                fontSize="11.5"
                                fontWeight="700"
                                fill="var(--color-text-secondary)"
                              >
                                {pt.num}
                              </text>
                            </g>
                          );
                        })}
                      </svg>

                      {hoveredTermIdx !== null && chartGeometry.pts[hoveredTermIdx] && (
                        <div className="analytics-chart-tooltip">
                          <strong>
                            {chartGeometry.pts[hoveredTermIdx].num}-й {sessionAnalytics.termWord}
                          </strong>
                          <span>Ср. балл: {chartGeometry.pts[hoveredTermIdx].avg.toFixed(2)}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 2. Лучший и худший семестр */}
                  <div className="analytics-bento-row-2">
                    <div className="analytics-bento-tile analytics-term-tile">
                      <span className="analytics-tile-eyebrow">
                        ЛУЧШИЙ {sessionAnalytics.termWord.toUpperCase()}
                      </span>
                      <div className="analytics-term-val-row">
                        <span className="analytics-term-num">
                          {sessionAnalytics.bestTermsText || '—'}
                        </span>
                        <span className="analytics-gpa-pill is-good">
                          {sessionAnalytics.maxAvg.toFixed(1)}
                        </span>
                      </div>
                    </div>

                    <div className="analytics-bento-tile analytics-term-tile">
                      <span className="analytics-tile-eyebrow">
                        ХУДШИЙ {sessionAnalytics.termWord.toUpperCase()}
                      </span>
                      <div className="analytics-term-val-row">
                        <span className="analytics-term-num">
                          {sessionAnalytics.worstTermsText || '—'}
                        </span>
                        <span className="analytics-gpa-pill is-bad">
                          {sessionAnalytics.minAvg.toFixed(1)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 3. Всего оценок (5 цветных плиток Reborn) */}
                  <div className="analytics-bento-tile">
                    <span className="analytics-tile-eyebrow">ВСЕГО ОЦЕНОК</span>
                    <div className="analytics-counts-grid">
                      {sessionAnalytics.counts.excellent > 0 && (
                        <div className="analytics-count-tile is-excellent">
                          <span className="analytics-count-num">
                            {sessionAnalytics.counts.excellent}
                          </span>
                          <span className="analytics-count-label">ОТЛИЧНО</span>
                        </div>
                      )}
                      {sessionAnalytics.counts.pass > 0 && (
                        <div className="analytics-count-tile is-pass">
                          <span className="analytics-count-num">
                            {sessionAnalytics.counts.pass}
                          </span>
                          <span className="analytics-count-label">ЗАЧЕТ</span>
                        </div>
                      )}
                      {sessionAnalytics.counts.good > 0 && (
                        <div className="analytics-count-tile is-good">
                          <span className="analytics-count-num">
                            {sessionAnalytics.counts.good}
                          </span>
                          <span className="analytics-count-label">ХОРОШО</span>
                        </div>
                      )}
                      {sessionAnalytics.counts.satisfactory > 0 && (
                        <div className="analytics-count-tile is-sat">
                          <span className="analytics-count-num">
                            {sessionAnalytics.counts.satisfactory}
                          </span>
                          <span className="analytics-count-label">УДОВЛ.</span>
                        </div>
                      )}
                      {sessionAnalytics.counts.debts > 0 && (
                        <div className="analytics-count-tile is-debt">
                          <span className="analytics-count-num">
                            {sessionAnalytics.counts.debts}
                          </span>
                          <span className="analytics-count-label">ДОЛГИ</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
