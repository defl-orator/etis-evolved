import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  CalendarDots,
  ChartPieSlice,
  ChatCenteredText,
  Check,
  Coffee,
  DotsThree,
  Headset,
  Hourglass,
  MapPin,
  PencilSimple,
  PlayCircle,
  PlusCircle,
  ShareNetwork,
  SpinnerGap,
  User,
} from '@phosphor-icons/react';
import type { DiaryNote, IPair, ITimeTable, ITimeTableDay } from '@etis-pwa/core';
import type { CustomPairItem, PairOverride, RebornSettings } from '../features/store';
import type { ImportedCalendarEvent } from '../features/ics';

export type TimetableModalType =
  | 'consultations'
  | 'sync'
  | 'summary'
  | 'share'
  | 'detailed'
  | 'custom-pair'
  | 'feedback';

interface TimetableViewProps {
  timetable: ITimeTable;
  selectedWeek: number;
  onSelectWeek: (week: number) => void;
  isWeekFetching: boolean;
  settings: RebornSettings;
  onUpdateSettings: (patch: Partial<RebornSettings>) => void;
  notes: DiaryNote[];
  customPairs: CustomPairItem[];
  icsEvents: ImportedCalendarEvent[];
  pairOverrides: Record<string, PairOverride>;
  onOpenTimetableModal: (modal: TimetableModalType) => void;
  onOpenPairModal: (pair: IPair) => void;
}

interface DisplayDayGroup {
  key: string;
  title: string;
  dateLabel: string;
  isToday?: boolean;
  isDaysOff: boolean;
  daysCount: number;
  pairs: IPair[];
}

function getWindowBetween(prev: IPair, next: IPair): number {
  if (prev.position > 0 && next.position > prev.position + 1) {
    return next.position - prev.position - 1;
  }
  if (prev.type === 'consultation' && next.position >= 1) {
    return 1;
  }
  return 0;
}

export function TimetableView({
  timetable,
  selectedWeek,
  onSelectWeek,
  isWeekFetching,
  settings,
  notes,
  customPairs,
  icsEvents,
  pairOverrides,
  onOpenTimetableModal,
  onOpenPairModal,
}: TimetableViewProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreStatus, setMoreStatus] = useState<'idle' | 'loading' | 'done'>('idle');
  const prevFetchingRef = useRef(false);
  const touchStartX = useRef<number | null>(null);

  // Анимация кнопки •••: загрузка (крутится) → галочка (700мс) → •••
  useEffect(() => {
    if (isWeekFetching) {
      setMenuOpen(false);
      setMoreStatus('loading');
      prevFetchingRef.current = true;
    } else if (prevFetchingRef.current) {
      prevFetchingRef.current = false;
      setMoreStatus('done');
      const t = window.setTimeout(() => setMoreStatus('idle'), 750);
      return () => window.clearTimeout(t);
    }
  }, [isWeekFetching]);

  const weeks = useMemo(() => {
    const arr: number[] = [];
    for (let w = timetable.weekInfo.first; w <= timetable.weekInfo.last; w++) {
      arr.push(w);
    }
    return arr;
  }, [timetable.weekInfo]);

  const displayDays = useMemo<DisplayDayGroup[]>(() => {
    const enriched: ITimeTableDay[] = timetable.days.map((day) => {
      const extraCustom = customPairs
        .filter((c) => c.weekday === day.weekday)
        .map((c) => c.pair);
      const extraIcs = icsEvents
        .filter((e) => e.weekday === day.weekday)
        .map((e) => e.pair);

      const merged = [...day.pairs, ...extraCustom, ...extraIcs]
        .map((p) => {
          const ov = pairOverrides[p.id];
          return ov ? { ...p, ...ov } : p;
        })
        .sort((a, b) => a.timeStart.localeCompare(b.timeStart));

      return { ...day, pairs: merged };
    });

    const result: DisplayDayGroup[] = [];
    for (const day of enriched) {
      if (!settings.showSunday && day.weekday.toLowerCase().includes('воскрес')) {
        continue;
      }
      const isOff = day.pairs.length === 0;
      if (settings.hideDaysOff && isOff) {
        continue;
      }
      const prev = result[result.length - 1];

      if (settings.mergeDaysOff && isOff && prev?.isDaysOff) {
        const firstDayNum = prev.dateLabel.match(/\d+/)?.[0] ?? '';
        const nextDayMatch = day.dateLabel.match(/^(\d+)\s+(.+)$/);
        prev.title = `${prev.title.split('–')[0]}–${day.weekday}`;
        prev.dateLabel =
          firstDayNum && nextDayMatch
            ? `${firstDayNum}–${nextDayMatch[1]} ${nextDayMatch[2]}`
            : `${prev.dateLabel} — ${day.dateLabel}`;
        prev.daysCount += 1;
      } else {
        result.push({
          key: `${day.weekday}-${day.dateLabel}`,
          title: day.weekday,
          dateLabel: day.dateLabel,
          isToday: day.isToday,
          isDaysOff: isOff,
          daysCount: 1,
          pairs: day.pairs,
        });
      }
    }
    return result;
  }, [
    timetable.days,
    customPairs,
    icsEvents,
    pairOverrides,
    settings.mergeDaysOff,
    settings.hideDaysOff,
    settings.showSunday,
  ]);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) < 70) return;
    if (dx < 0 && selectedWeek < timetable.weekInfo.last) onSelectWeek(selectedWeek + 1);
    if (dx > 0 && selectedWeek > timetable.weekInfo.first) onSelectWeek(selectedWeek - 1);
  };

  const triggerMenu = (modal: TimetableModalType) => {
    setMenuOpen(false);
    onOpenTimetableModal(modal);
  };

  const isBusy = moreStatus !== 'idle';

  return (
    <div className="reborn-main" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="week-bar-unified">
        <div className="week-capsule-inner">
          {weeks.map((w, idx) => {
            const isCurrentRealWeek = w === timetable.weekInfo.selected;
            const isSession = timetable.weekInfo.sessionWeeks?.includes(w);
            const showSep =
              idx > 0 && w !== selectedWeek && weeks[idx - 1] !== selectedWeek;
            return (
              <div key={w} style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                {showSep && <span className="week-sep" />}
                <button
                  className={`week-btn ${w === selectedWeek ? 'active' : ''} ${
                    isCurrentRealWeek && w !== selectedWeek ? 'is-current-week' : ''
                  } ${isSession && w !== selectedWeek ? 'is-session-week' : ''}`}
                  onClick={() => onSelectWeek(w)}
                >
                  {w === selectedWeek ? `${w} Неделя` : w}
                </button>
              </div>
            );
          })}
        </div>

        <div className="week-date-chip">{timetable.dateRange}</div>

        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button
            className={`week-more-btn ${moreStatus === 'done' ? 'is-done' : ''}`}
            disabled={isBusy}
            onClick={() => !isBusy && setMenuOpen((v) => !v)}
            title={
              moreStatus === 'loading'
                ? 'Загрузка недели…'
                : moreStatus === 'done'
                  ? 'Неделя загружена'
                  : 'Инструменты расписания'
            }
          >
            {moreStatus === 'loading' ? (
              <SpinnerGap size={19} weight="bold" className="spin-icon" />
            ) : moreStatus === 'done' ? (
              <Check size={19} weight="bold" color="var(--color-green)" />
            ) : (
              <DotsThree size={20} weight="bold" />
            )}
          </button>

          {menuOpen && !isBusy && (
            <div className="popover-menu">
              <button className="popover-item" onClick={() => triggerMenu('summary')}>
                <ChartPieSlice size={20} weight="regular" /> Сводка нагрузки
              </button>
              <button className="popover-item" onClick={() => triggerMenu('custom-pair')}>
                <PlusCircle size={20} weight="regular" /> Добавить пару
              </button>
              <div className="sidebar-divider" style={{ margin: '5px 8px' }} />
              <button className="popover-item" onClick={() => triggerMenu('consultations')}>
                <Headset size={20} weight="regular" /> Консультации
              </button>
              <button className="popover-item" onClick={() => triggerMenu('sync')}>
                <ArrowsClockwise size={20} weight="regular" /> Синхронизация
              </button>
              <button className="popover-item" onClick={() => triggerMenu('detailed')}>
                <CalendarDots size={20} weight="regular" /> Подробное расписание
              </button>
              <button className="popover-item" onClick={() => triggerMenu('feedback')}>
                <ChatCenteredText size={20} weight="regular" /> Оставить отзыв
              </button>
            </div>
          )}
        </div>
      </div>

      {displayDays.map((day) => (
        <article key={day.key} className="reborn-card day-card">
          <header className="day-header">
            <div className="day-title-group">
              <span>{day.title}</span>
              {settings.datesOnLeft && (
                <span className="day-date" style={{ fontWeight: 400 }}>{day.dateLabel}</span>
              )}
              {day.isToday && (
                <>
                  <span className="today-dot" title="Сегодня" />
                  <button
                    className="day-play-btn"
                    onClick={() => onOpenTimetableModal('summary')}
                    title="Сводка нагрузки"
                  >
                    <PlayCircle size={19} weight="regular" />
                  </button>
                </>
              )}
            </div>
            <div className="day-header-right">
              {!settings.datesOnLeft && <span className="day-date">{day.dateLabel}</span>}
              <button
                className="day-share-btn"
                onClick={() => onOpenTimetableModal('share')}
                title="Поделиться расписанием"
              >
                <ShareNetwork size={16} />
              </button>
            </div>
          </header>

          <div className="day-body">
            {day.isDaysOff ? (
              <div className="dayoff-row">
                <div className="dayoff-left">
                  <div className="dayoff-tag">ВЫХ</div>
                  <div className="dayoff-sub">0 пар</div>
                  <div className="dayoff-sub">00:00</div>
                </div>
                <div className="dayoff-pill">
                  <Coffee size={16} weight="regular" />
                  <span>{day.daysCount > 1 ? 'Выходные' : 'Выходной'}</span>
                </div>
              </div>
            ) : (
              day.pairs.map((pair, idx) => {
                const prevPair = idx > 0 ? day.pairs[idx - 1] : null;
                const windowCount =
                  settings.showWindows && prevPair ? getWindowBetween(prevPair, pair) : 0;
                const hasNote = notes.some(
                  (n) =>
                    !n.done &&
                    (n.pairId === pair.id ||
                      n.subject.toLowerCase() === pair.subject.toLowerCase()),
                );
                const isPast = settings.dimPastPairs && Boolean(pair.isPast);
                const isLast = idx === day.pairs.length - 1;

                return (
                  <div key={pair.id} className="pair-block">
                    {windowCount > 0 && (
                      <>
                        <div className="window-row">
                          <div />
                          <div className="window-pill-wrap">
                            <span className="window-pill">
                              <Hourglass size={13} weight="regular" />
                              Окно: {windowCount} {windowCount === 1 ? 'пара' : 'пары'}
                            </span>
                            {day.isToday && <span className="live-red-dot" title="Сейчас идёт окно" />}
                          </div>
                        </div>
                        <div className="pair-indented-divider" />
                      </>
                    )}

                    <div
                      className={`pair-row ${isPast ? 'is-past' : ''}`}
                      onClick={() => onOpenPairModal(pair)}
                      title="Нажмите, чтобы добавить заметку, напоминание или изменить пару"
                    >
                      <div className="pair-left">
                        <div className={`pair-type-tag ${pair.type}`}>{pair.shortType}</div>
                        {pair.position > 0 && <div className="pair-pos">{pair.position} пара</div>}
                        <div className="pair-time">{pair.timeStart}</div>
                        {pair.position === 0 && <div className="pair-time">{pair.timeEnd}</div>}
                      </div>

                      <div>
                        <div className="pair-subject">{pair.subject}</div>
                        <div className="pair-meta-line">
                          {pair.audience && (
                            <span className="pair-meta-item">
                              <MapPin size={14} weight="regular" />
                              {pair.audience}
                              {pair.building ? `/${pair.building}` : ''}
                            </span>
                          )}
                          {pair.teacher && (
                            <span className="pair-meta-item">
                              <User size={14} weight="regular" />
                              {pair.teacher}
                            </span>
                          )}
                          {hasNote && (
                            <span className="pair-note-indicator" title="Есть заметка / ДЗ">
                              <PencilSimple size={14} weight="bold" />
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {!isLast && <div className="pair-indented-divider" />}
                  </div>
                );
              })
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
