import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  Bell,
  BellRinging,
  CalendarBlank,
  CalendarDots,
  ChartPieSlice,
  ChatCenteredText,
  Check,
  Clock,
  Coffee,
  DotsThree,
  ForkKnife,
  Headset,
  Hourglass,
  MapPin,
  PencilSimple,
  PlayCircle,
  PlusCircle,
  ShareNetwork,
  SpinnerGap,
  Star,
  User,
  VideoCamera,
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
  | 'bells'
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
  importantPairIds: string[];
  onToggleImportantPair: (pairId: string) => void;
  onOpenTimetableModal: (modal: TimetableModalType, shareWeekday?: string) => void;
  onOpenPairModal: (pair: IPair, dayIso?: string) => void;
}

interface DisplayDayGroup {
  key: string;
  weekday: string;
  title: string;
  dateLabel: string;
  isoDate?: string;
  isToday?: boolean;
  isDaysOff: boolean;
  daysCount: number;
  pairs: IPair[];
}

function toMins(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

function formatDuration(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  if (safe < 60) return `${safe} мин`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
}

function getTodayIso(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function getWindowBetween(prev: IPair, next: IPair, includeCustom: boolean): number {
  if (prev.position > 0 && next.position > 0) {
    if (next.position > prev.position + 1) {
      return next.position - prev.position - 1;
    }
    return 0;
  }
  if (!includeCustom) return 0;
  const prevEnd = toMins(prev.timeEnd);
  const nextStart = toMins(next.timeStart);
  if (prevEnd > 0 && nextStart > prevEnd) {
    const gap = nextStart - prevEnd;
    if (gap >= 75) {
      return Math.max(1, Math.round(gap / 105));
    }
  }
  return 0;
}

function hasLunchBetween(prev: IPair | null, next: IPair): boolean {
  if (!prev) return false;
  if (prev.position > 0 && next.position > 0) {
    return prev.position <= 3 && next.position >= 4;
  }
  const prevEnd = toMins(prev.timeEnd);
  const nextStart = toMins(next.timeStart);
  return prevEnd > 0 && prevEnd <= 13 * 60 + 10 && nextStart >= 13 * 60 + 25;
}

export function TimetableView({
  timetable,
  selectedWeek,
  onSelectWeek,
  isWeekFetching,
  settings,
  onUpdateSettings,
  notes,
  customPairs,
  icsEvents,
  pairOverrides,
  importantPairIds,
  onToggleImportantPair,
  onOpenTimetableModal,
  onOpenPairModal,
}: TimetableViewProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreStatus, setMoreStatus] = useState<'idle' | 'loading' | 'done'>('idle');
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(() => {
    const idx = timetable.days.findIndex((d) => d.isToday);
    return idx >= 0 ? idx : 0;
  });
  const [now, setNow] = useState(() => new Date());
  const prevFetchingRef = useRef(false);
  const touchStartX = useRef<number | null>(null);
  const pairSwipeRef = useRef<{ x: number; y: number; pair: IPair; dayIso?: string } | null>(null);

  // Живые часы для светофора, таймера пар и затемнения прошедших пар (раз в 30 сек)
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const todayIdx = timetable.days.findIndex((d) => d.isToday);
    if (todayIdx >= 0) setSelectedDayIndex(todayIdx);
    else setSelectedDayIndex(0);
  }, [timetable.week, timetable.days]);

  // Анимация кнопки •••: загрузка (крутится) → галочка (750мс) → •••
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

  const todayIso = getTodayIso(now);
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const weeks = useMemo(() => {
    const arr: number[] = [];
    for (let w = timetable.weekInfo.first; w <= timetable.weekInfo.last; w++) {
      arr.push(w);
    }
    return arr;
  }, [timetable.weekInfo]);

  const enrichedDays = useMemo<ITimeTableDay[]>(() => {
    return timetable.days
      .filter((day) => settings.showSunday || !day.weekday.toLowerCase().includes('воскрес'))
      .map((day) => {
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
  }, [timetable.days, customPairs, icsEvents, pairOverrides, settings.showSunday]);

  const displayDays = useMemo<DisplayDayGroup[]>(() => {
    if (settings.scheduleViewMode === 'day') {
      const target = enrichedDays[Math.min(selectedDayIndex, Math.max(0, enrichedDays.length - 1))];
      if (!target) return [];
      return [
        {
          key: `${target.weekday}-${target.dateLabel}`,
          weekday: target.weekday,
          title: target.weekday,
          dateLabel: target.dateLabel,
          isoDate: target.isoDate,
          isToday: target.isToday,
          isDaysOff: target.pairs.length === 0,
          daysCount: 1,
          pairs: target.pairs,
        },
      ];
    }

    const result: DisplayDayGroup[] = [];
    for (const day of enrichedDays) {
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
          weekday: day.weekday,
          title: day.weekday,
          dateLabel: day.dateLabel,
          isoDate: day.isoDate,
          isToday: day.isToday,
          isDaysOff: isOff,
          daysCount: 1,
          pairs: day.pairs,
        });
      }
    }
    return result;
  }, [
    enrichedDays,
    selectedDayIndex,
    settings.scheduleViewMode,
    settings.mergeDaysOff,
    settings.hideDaysOff,
  ]);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) < 85) return;
    if (dx < 0 && selectedWeek < timetable.weekInfo.last) onSelectWeek(selectedWeek + 1);
    if (dx > 0 && selectedWeek > timetable.weekInfo.first) onSelectWeek(selectedWeek - 1);
  };

  const onPairTouchStart = (e: React.TouchEvent, pair: IPair, dayIso?: string) => {
    const t = e.touches[0];
    if (!t) return;
    pairSwipeRef.current = { x: t.clientX, y: t.clientY, pair, dayIso };
  };

  const onPairTouchEnd = (e: React.TouchEvent) => {
    const start = pairSwipeRef.current;
    pairSwipeRef.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = Math.abs(t.clientY - start.y);
    if (dy > 45 || Math.abs(dx) < 60) return;
    // Предотвращаем переключение недели при свайпе по конкретной паре
    touchStartX.current = null;
    if (dx < -60) {
      // Свайп влево — открыть заметку/настройки пары (как в Reborn!)
      onOpenPairModal(start.pair, start.dayIso);
    } else if (dx > 60) {
      // Свайп вправо — пометить пару важной (как в Reborn!)
      onToggleImportantPair(start.pair.id);
    }
  };

  const triggerMenu = (modal: TimetableModalType) => {
    setMenuOpen(false);
    onOpenTimetableModal(modal);
  };

  const isBusy = moreStatus !== 'idle';

  const isPairPastLive = (day: DisplayDayGroup, pair: IPair): boolean => {
    if (day.isoDate) {
      if (day.isoDate < todayIso) return true;
      if (day.isoDate > todayIso) return false;
      const endMins = toMins(pair.timeEnd);
      if (endMins > 0) return nowMins >= endMins;
    }
    return Boolean(pair.isPast);
  };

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
              <button
                className="popover-item"
                onClick={() => {
                  setMenuOpen(false);
                  onUpdateSettings({
                    scheduleViewMode: settings.scheduleViewMode === 'week' ? 'day' : 'week',
                  });
                }}
              >
                <CalendarBlank size={20} weight="regular" />
                {settings.scheduleViewMode === 'week' ? 'Режим: по дням' : 'Режим: вся неделя'}
              </button>
              <button className="popover-item" onClick={() => triggerMenu('bells')}>
                <Clock size={20} weight="regular" /> Расписание звонков
              </button>
              <div className="sidebar-divider" style={{ margin: '5px 8px' }} />
              <button className="popover-item" onClick={() => triggerMenu('summary')}>
                <ChartPieSlice size={20} weight="regular" /> Сводка нагрузки
              </button>
              <button className="popover-item" onClick={() => triggerMenu('custom-pair')}>
                <PlusCircle size={20} weight="regular" /> Добавить пару
              </button>
              <button className="popover-item" onClick={() => triggerMenu('share')}>
                <ShareNetwork size={20} weight="regular" /> Поделиться (PNG / Текст)
              </button>
              <div className="sidebar-divider" style={{ margin: '5px 8px' }} />
              <button className="popover-item" onClick={() => triggerMenu('consultations')}>
                <Headset size={20} weight="regular" /> Консультации
              </button>
              <button className="popover-item" onClick={() => triggerMenu('sync')}>
                <ArrowsClockwise size={20} weight="regular" /> Синхронизация (.ics)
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

      {/* Режим «По дням» (из ETIS-mobile) */}
      {settings.scheduleViewMode === 'day' && enrichedDays.length > 0 && (
        <div className="segmented-capsule" style={{ padding: 4 }}>
          {enrichedDays.map((d, idx) => {
            const shortName = d.weekday.slice(0, 2);
            const active = idx === selectedDayIndex;
            const showSep = idx > 0 && idx !== selectedDayIndex && idx - 1 !== selectedDayIndex;
            return (
              <div key={d.weekday} style={{ display: 'contents' }}>
                {showSep && <span className="tab-sep" />}
                <button
                  className={`segment-btn ${active ? 'active' : ''}`}
                  style={{ padding: '7px 6px', fontSize: '0.84rem' }}
                  onClick={() => setSelectedDayIndex(idx)}
                >
                  {shortName}
                  {d.pairs.length > 0 && !active && (
                    <span className="day-mini-count">{d.pairs.length}</span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {displayDays.map((day) => {
        const isTodayReal = day.isoDate ? day.isoDate === todayIso : Boolean(day.isToday);
        const isLunchNow = isTodayReal && nowMins >= 13 * 60 + 5 && nowMins < 13 * 60 + 30;

        return (
          <article key={day.key} className="reborn-card day-card">
            <header className="day-header">
              <div className="day-title-group">
                <span>{day.title}</span>
                {settings.datesOnLeft && (
                  <span className="day-date" style={{ fontWeight: 400 }}>{day.dateLabel}</span>
                )}
                {isTodayReal && (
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
                  onClick={() => onOpenTimetableModal('share', day.weekday)}
                  title="Поделиться днём (PNG / Текст)"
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
                    settings.showWindows && prevPair
                      ? getWindowBetween(prevPair, pair, settings.showCustomPairWindows)
                      : 0;
                  const showLunch =
                    settings.showLunchBreak &&
                    windowCount === 0 &&
                    hasLunchBetween(prevPair, pair);

                  const startMins = toMins(pair.timeStart);
                  const endMins = toMins(pair.timeEnd);
                  const prevEndMins = prevPair ? toMins(prevPair.timeEnd) : -1;

                  const isNowActive =
                    isTodayReal && startMins > 0 && endMins > 0 && nowMins >= startMins && nowMins < endMins;
                  const isWindowActiveNow =
                    isTodayReal && prevEndMins > 0 && startMins > 0 && nowMins >= prevEndMins && nowMins < startMins;
                  const isUpcomingSoon =
                    isTodayReal &&
                    !isNowActive &&
                    startMins > 0 &&
                    nowMins < startMins &&
                    startMins - nowMins <= 30 &&
                    (prevEndMins < 0 || nowMins >= prevEndMins);

                  const hasNote = notes.some(
                    (n) =>
                      !n.done &&
                      (n.pairId === pair.id ||
                        (n.carryOver && n.subject.toLowerCase() === pair.subject.toLowerCase())),
                  );
                  const isImportant = importantPairIds.includes(pair.id);
                  const isPast = settings.dimPastPairs && !isNowActive && isPairPastLive(day, pair);
                  const isLast = idx === day.pairs.length - 1;

                  return (
                    <div key={pair.id} className="pair-block">
                      {windowCount > 0 && (
                        <>
                          <div className={`window-row ${settings.dimPastPairs && isTodayReal && startMins > 0 && nowMins >= startMins ? 'is-past' : ''}`}>
                            <div />
                            <div className="window-pill-wrap">
                              <span className="window-pill">
                                <Hourglass size={13} weight="regular" />
                                Окно: {windowCount} {windowCount === 1 ? 'пара' : 'пары'}
                              </span>
                              {isWindowActiveNow && (
                                <>
                                  <span className="live-red-dot" title="Сейчас идёт окно" />
                                  {settings.showPairTimer && (
                                    <span className="live-timer-pill">
                                      до пары {formatDuration(startMins - nowMins)}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                          <div className="pair-indented-divider" />
                        </>
                      )}

                      {showLunch && (
                        <>
                          <div className="window-row">
                            <div />
                            <div className="window-pill-wrap">
                              <span className="window-pill lunch-pill">
                                <ForkKnife size={13} weight="regular" />
                                Большая перемена · 13:05–13:30
                              </span>
                              {isLunchNow && (
                                <>
                                  <span className="live-red-dot" title="Сейчас большая перемена" />
                                  {settings.showPairTimer && (
                                    <span className="live-timer-pill">
                                      осталось {formatDuration(13 * 60 + 30 - nowMins)}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                          <div className="pair-indented-divider" />
                        </>
                      )}

                      <div
                        className={`pair-row ${isPast ? 'is-past' : ''} ${isImportant ? 'is-important' : ''} ${isNowActive ? 'is-live' : ''}`}
                        onClick={() => onOpenPairModal(pair, day.isoDate)}
                        onTouchStart={(e) => onPairTouchStart(e, pair, day.isoDate)}
                        onTouchEnd={onPairTouchEnd}
                        title="Клик — заметка/настройки · Свайп влево — заметка · вправо — важное"
                      >
                        <div className="pair-left">
                          <div className="pair-tag-wrap">
                            <div className={`pair-type-tag ${pair.type}`}>{pair.shortType}</div>
                            <button
                              type="button"
                              className={`pair-important-btn ${isImportant ? 'active' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleImportantPair(pair.id);
                              }}
                              title={isImportant ? 'Снять отметку «Важное»' : 'Пометить пару важной'}
                            >
                              {isImportant ? <BellRinging size={14} weight="fill" /> : <Bell size={14} />}
                            </button>
                          </div>
                          {pair.position > 0 && <div className="pair-pos">{pair.position} пара</div>}
                          <div className="pair-time">{pair.timeStart}</div>
                          {pair.position === 0 && <div className="pair-time">{pair.timeEnd}</div>}
                        </div>

                        <div style={{ minWidth: 0 }}>
                          <div className="pair-subject-line">
                            <span className="pair-subject">{pair.subject}</span>
                            {isNowActive && (
                              <span className="live-pair-badge">
                                <span className="live-red-dot" />
                                {settings.showPairTimer
                                  ? `Идёт · ${formatDuration(endMins - nowMins)}`
                                  : 'Сейчас'}
                              </span>
                            )}
                            {isUpcomingSoon && settings.showPairTimer && (
                              <span className="live-timer-pill">
                                через {formatDuration(startMins - nowMins)}
                              </span>
                            )}
                          </div>
                          <div className="pair-meta-line">
                            {pair.audience && (
                              <span className="pair-meta-item">
                                <MapPin size={14} weight="regular" />
                                {pair.audience}
                                {pair.building ? `/${pair.building}` : ''}
                              </span>
                            )}
                            {pair.onlineLink && (
                              <a
                                href={pair.onlineLink}
                                target="_blank"
                                rel="noreferrer"
                                className="pair-online-pill"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <VideoCamera size={13} weight="fill" /> Онлайн
                              </a>
                            )}
                            {pair.teacher && (
                              <span className="pair-meta-item">
                                <User size={14} weight="regular" />
                                {pair.teacher}
                              </span>
                            )}
                            {pair.evalLink && (
                              <a
                                href={
                                  pair.evalLink.startsWith('http')
                                    ? pair.evalLink
                                    : `https://student.psu.ru/pls/stu_cus_et/${pair.evalLink.replace(/^\/+/, '')}`
                                }
                                target="_blank"
                                rel="noreferrer"
                                className="pair-eval-pill"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Star size={12} weight="fill" /> Оценить
                              </a>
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
        );
      })}
    </div>
  );
}
