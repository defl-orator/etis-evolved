import { useEffect, useMemo, useState } from 'react';
import {
  Export,
  MapPin,
  SpinnerGap,
  User,
  UsersThree,
  X,
} from '@phosphor-icons/react';
import type { IGuestAudience, ITimeTable } from '@etis-pwa/core';
import { fetchGuestAudienceTimetable, searchGuestAudiences } from '../api/client';
import type { RebornSettings } from '../features/store';
import { resolveTheme } from '../features/theme';
import { renderScheduleToPngBlob } from '../features/scheduleImage';
import { emitPush } from '../features/push';
import { useCenterActiveTab } from '../features/centerActiveTab';

interface AudienceTimetableModalProps {
  audience: string;
  building?: string;
  initialWeek?: number;
  settings: RebornSettings;
  onClose: () => void;
}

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

function getShortWeekRange(weekNum: number): string {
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

function parseRoomAndBuilding(rawAudience: string, rawBuilding?: string): {
  room: string;
  building: string;
  fullQuery: string;
} {
  const cleaned = rawAudience
    .replace(/^ауд\.?\s*/i, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const slashMatch = cleaned.match(/^([^\s/]+)\s*\/\s*([^\s,]+)/);
  if (slashMatch) {
    return {
      room: slashMatch[1].trim(),
      building: slashMatch[2].trim(),
      fullQuery: `${slashMatch[1].trim()}/${slashMatch[2].trim()}`,
    };
  }

  const bld = (rawBuilding ?? '').replace(/корп\.?|к\.?/gi, '').trim();
  const roomToken = cleaned.split(/[\s,]+/)[0] || cleaned;
  return {
    room: roomToken,
    building: bld,
    fullQuery: bld ? `${roomToken}/${bld}` : roomToken,
  };
}

export function AudienceTimetableModal({
  audience,
  building,
  initialWeek = 1,
  settings,
  onClose,
}: AudienceTimetableModalProps) {
  const [candidates, setCandidates] = useState<IGuestAudience[]>([]);
  const [selectedAudience, setSelectedAudience] = useState<IGuestAudience | null>(null);
  const [searching, setSearching] = useState(true);
  const [week, setWeek] = useState(initialWeek);
  const [timetable, setTimetable] = useState<ITimeTable | null>(null);
  const [loadingTt, setLoadingTt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const weekCapsuleRef = useCenterActiveTab([week, selectedAudience?.id]);
  const allWeeks = useMemo(() => Array.from({ length: 47 }, (_, i) => i + 1), []);

  const parsedTarget = useMemo(
    () => parseRoomAndBuilding(audience, building),
    [audience, building],
  );

  // Поиск аудитории в справочнике ПГНИУ
  useEffect(() => {
    let active = true;
    setSearching(true);
    setError(null);
    setSelectedAudience(null);
    setTimetable(null);

    (async () => {
      try {
        let list = await searchGuestAudiences(parsedTarget.fullQuery, parsedTarget.building || undefined);
        if (list.length === 0 && parsedTarget.room) {
          list = await searchGuestAudiences(parsedTarget.room, parsedTarget.building || undefined);
        }
        if (list.length === 0 && parsedTarget.room) {
          list = await searchGuestAudiences(parsedTarget.room);
        }
        if (!active) return;

        const norm = (s: string) => s.toLowerCase().replace(/^ауд\.?\s*/i, '').replace(/\s+/g, '');
        const fullNorm = norm(parsedTarget.fullQuery);
        const roomNorm = norm(parsedTarget.room);
        const exact =
          list.find((a) => norm(a.name) === fullNorm) ||
          list.find((a) => norm(a.name) === roomNorm && (!parsedTarget.building || (a.building ?? '').toLowerCase() === parsedTarget.building.toLowerCase())) ||
          list.find((a) => norm(a.name).startsWith(fullNorm)) ||
          list[0] ||
          null;

        setCandidates(list);
        if (exact) {
          setSelectedAudience(exact);
        } else {
          setError(`Аудитория «${parsedTarget.fullQuery}» не найдена в открытом расписании ПГНИУ`);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Не удалось найти аудиторию');
      } finally {
        if (active) setSearching(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [parsedTarget]);

  // Загрузка расписания выбранной аудитории на неделю
  useEffect(() => {
    if (!selectedAudience) return;
    let active = true;
    setLoadingTt(true);
    setError(null);
    fetchGuestAudienceTimetable(selectedAudience.id, week)
      .then((tt) => {
        if (!active) return;
        setTimetable(tt);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить расписание аудитории');
      })
      .finally(() => {
        if (active) setLoadingTt(false);
      });
    return () => {
      active = false;
    };
  }, [selectedAudience, week]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const activeDays = useMemo(() => {
    if (!timetable) return [];
    return timetable.days.filter((d) => d.pairs.length > 0);
  }, [timetable]);

  const titleLabel = selectedAudience
    ? `Ауд. ${selectedAudience.name}`
    : `Ауд. ${parsedTarget.fullQuery}`;

  const handleExportPng = async () => {
    if (!timetable || !selectedAudience || exporting) return;
    setExporting(true);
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

      const blob = await renderScheduleToPngBlob({
        timetable: {
          ...timetable,
          dateRange: `${titleLabel} · ${timetable.dateRange || `${week} неделя`}`,
        },
        days: activeDays.length > 0 ? activeDays : timetable.days,
        watermark: settings.screenshotWatermark,
        includeOnlineQrNote: false,
        isDark,
        isOled,
        accentPrimary: palette[0],
        accentSecondary: settings.accent.useGradient ? palette[1] : palette[0],
      });
      const filename = `audience-${selectedAudience.name.replace(/[^\wа-яё-]+/gi, '_')}-w${week}.png`;
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: titleLabel });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        emitPush('Карточка сохранена', filename, 'success');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      emitPush('Ошибка экспорта', err instanceof Error ? err.message : 'Не удалось сохранить PNG', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel reborn-analytics-modal"
        style={{ maxWidth: 720 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-handle modal-sheet-handle" />
        <div className="reborn-analytics-header">
          <div style={{ minWidth: 0 }}>
            <h3 className="modal-pane-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MapPin size={20} weight="fill" color="var(--color-accent-primary)" style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {titleLabel}
              </span>
            </h3>
            <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
              {selectedAudience?.building
                ? `Корпус ${selectedAudience.building} · Расписание аудитории`
                : 'Расписание аудитории ПГНИУ'}
            </div>
          </div>
          <div className="reborn-analytics-header-actions">
            {timetable && activeDays.length > 0 && (
              <button
                type="button"
                className="modal-sheet-close-btn"
                onClick={handleExportPng}
                disabled={exporting}
                title="Поделиться / сохранить PNG"
              >
                {exporting ? <SpinnerGap size={19} className="spin-icon" /> : <Export size={20} />}
              </button>
            )}
            <button
              type="button"
              className="modal-sheet-close-btn"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>
        </div>

        <div
          className="reborn-analytics-body"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
          }}
        >
          {candidates.length > 1 && (
            <div className="peo-candidates-row" style={{ flexShrink: 0 }}>
              {candidates.slice(0, 8).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`peo-cand-chip ${selectedAudience?.id === c.id ? 'active' : ''}`}
                  onClick={() => setSelectedAudience(c)}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          {selectedAudience && (
            <div className="week-bar-unified" style={{ flexShrink: 0, margin: 0 }}>
              <div className="week-capsule-inner" ref={weekCapsuleRef}>
                {allWeeks.map((w, idx) => {
                  const active = w === week;
                  const showSep = idx > 0 && !active && allWeeks[idx - 1] !== week;
                  return (
                    <div key={w} style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                      {showSep && <span className="week-sep" />}
                      <button
                        type="button"
                        className={`week-btn ${active ? 'active' : ''}`}
                        onClick={() => setWeek(w)}
                      >
                        {active ? `${w} Неделя` : w}
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="week-date-chip">{getShortWeekRange(week)}</div>
            </div>
          )}

          {(searching || loadingTt) && (
            <div className="muted" style={{ textAlign: 'center', padding: '32px 12px', flexShrink: 0 }}>
              <SpinnerGap size={24} className="spin-icon" style={{ marginBottom: 8 }} />
              <div>Загружаем расписание аудитории…</div>
            </div>
          )}

          {!searching && !loadingTt && error && (
            <div className="reborn-card muted" style={{ padding: 18, textAlign: 'center', flexShrink: 0 }}>
              {error}
            </div>
          )}

          {!searching && !loadingTt && !error && timetable && activeDays.length === 0 && (
            <div className="reborn-card muted" style={{ padding: 24, textAlign: 'center', flexShrink: 0 }}>
              На {week}-й неделе занятий в этой аудитории не найдено.
            </div>
          )}

          {!searching &&
            !loadingTt &&
            !error &&
            activeDays.map((day) => {
              const displayDate = day.dateLabel || getWeekDayDateLabel(week, day.weekday);
              return (
                <div
                  key={`${day.weekday}-${displayDate}`}
                  className="reborn-card day-card"
                  style={{ flexShrink: 0 }}
                >
                  <header className="day-header">
                    <div className="day-title-group">
                      <span>{day.weekday}</span>
                    </div>
                    {displayDate && <span className="day-date">{displayDate}</span>}
                  </header>
                  <div className="day-body">
                    {day.pairs.map((pair, idx) => (
                      <div key={pair.id} className="pair-block">
                        <div className="pair-row">
                          <div className="pair-left">
                            <div className={`pair-type-tag ${pair.type}`}>{pair.shortType}</div>
                            {pair.position > 0 && <div className="pair-pos">{pair.position} пара</div>}
                            <div className="pair-time">{pair.timeStart}</div>
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div className="pair-subject">{pair.subject}</div>
                            {(pair.teacher || pair.audience) && (
                              <div className="pair-meta-line">
                                {pair.teacher && (
                                  <span className="pair-meta-item">
                                    <User size={17} weight="regular" />
                                    {pair.teacher}
                                  </span>
                                )}
                                {pair.audience && pair.audience !== selectedAudience?.name && (
                                  <span className="pair-meta-item">
                                    <UsersThree size={17} weight="regular" />
                                    {pair.audience}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                        {idx < day.pairs.length - 1 && <div className="pair-indented-divider" />}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
