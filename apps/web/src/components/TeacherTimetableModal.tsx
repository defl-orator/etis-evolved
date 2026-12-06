import { useEffect, useMemo, useState } from 'react';
import {
  Export,
  MapPin,
  SpinnerGap,
  UsersThree,
  X,
} from '@phosphor-icons/react';
import type { IGuestTeacher, ITimeTable } from '@etis-pwa/core';
import { fetchGuestTeacherTimetable, searchGuestTeachers } from '../api/client';
import type { RebornSettings } from '../features/store';
import { resolveTheme } from '../features/theme';
import { renderScheduleToPngBlob } from '../features/scheduleImage';
import { emitPush } from '../features/push';
import { useCenterActiveTab } from '../features/centerActiveTab';

interface TeacherTimetableModalProps {
  teacherName: string;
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

function formatTeacherAudience(audience?: string, building?: string): string {
  const cleanAud = (audience ?? '').replace(/^ауд\.?\s*/i, '').replace(/^[.,;:\-–—]+|[.,;:\-–—]+$/g, '').trim();
  if (!cleanAud || !/[0-9а-яa-z]/i.test(cleanAud)) return '';
  if (/дистанц|online|онлайн/i.test(cleanAud)) return 'Дистанционно';
  const cleanBld = (building ?? '').trim();
  return cleanBld && !cleanAud.includes('/') ? `${cleanAud}/${cleanBld}` : cleanAud;
}

/**
 * Разбирает строку аудитории/групп в расписании преподавателя, выделяя группы,
 * если их больше одной (аналог `+N групп` из ЕТИС REBORN peo-tt.js).
 */
function parsePairGroups(raw: string): string[] {
  if (!raw) return [];
  const parts = raw
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set(parts));
}

export function TeacherTimetableModal({
  teacherName,
  initialWeek = 1,
  settings,
  onClose,
}: TeacherTimetableModalProps) {
  const [candidates, setCandidates] = useState<IGuestTeacher[]>([]);
  const [selectedTeacher, setSelectedTeacher] = useState<IGuestTeacher | null>(null);
  const [searching, setSearching] = useState(true);
  const [week, setWeek] = useState(initialWeek);
  const [timetable, setTimetable] = useState<ITimeTable | null>(null);
  const [loadingTt, setLoadingTt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [groupsModal, setGroupsModal] = useState<{ subject: string; groups: string[] } | null>(null);
  const [exporting, setExporting] = useState(false);
  const weekCapsuleRef = useCenterActiveTab([week, selectedTeacher?.id]);
  const allWeeks = useMemo(() => Array.from({ length: 47 }, (_, i) => i + 1), []);

  // Поиск преподавателя по фамилии и инициалам (например «Маркова Ю. С.» → «Маркова Юлия Сергеевна»)
  useEffect(() => {
    let active = true;
    const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').trim();
    const rawTokens = norm(teacherName)
      .replace(/[.,;]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    const surname = rawTokens[0] || teacherName.trim();
    const initials = rawTokens.slice(1);

    setSearching(true);
    setError(null);
    searchGuestTeachers(surname)
      .then((list) => {
        if (!active) return;
        const scoreCandidate = (t: IGuestTeacher): number => {
          const words = norm(t.name).split(/\s+/).filter(Boolean);
          if (words.length === 0) return 0;
          if (norm(t.name) === norm(teacherName)) return 100;
          let score = 0;
          if (words[0] === surname) score += 50;
          else if (words[0].startsWith(surname)) score += 30;
          if (initials.length > 0 && words[1]?.startsWith(initials[0])) score += 25;
          if (initials.length > 1 && words[2]?.startsWith(initials[1])) score += 25;
          return score;
        };

        const sorted = list
          .slice()
          .sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
        setCandidates(sorted);
        const exact = sorted[0] || null;
        setSelectedTeacher(exact);
        if (!exact) setError(`Преподаватель «${teacherName}» не найден в публичном расписании ПГНИУ.`);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Ошибка поиска преподавателя');
      })
      .finally(() => {
        if (active) setSearching(false);
      });
    return () => {
      active = false;
    };
  }, [teacherName]);

  // Загрузка расписания выбранного преподавателя
  useEffect(() => {
    if (!selectedTeacher) return;
    let active = true;
    setLoadingTt(true);
    setError(null);
    fetchGuestTeacherTimetable({
      teacherId: selectedTeacher.id,
      cathedraId: selectedTeacher.cathedraId,
      week,
    })
      .then((tt) => {
        if (active) setTimetable(tt);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Не удалось загрузить расписание');
      })
      .finally(() => {
        if (active) setLoadingTt(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTeacher, week]);

  const activeDays = useMemo(
    () => (timetable?.days ?? []).filter((d) => d.pairs.length > 0),
    [timetable],
  );

  const handleExportPng = async () => {
    if (!timetable || !selectedTeacher) return;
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
          dateRange: `${selectedTeacher.name} · ${timetable.dateRange || `${week} неделя`}`,
        },
        days: activeDays.length > 0 ? activeDays : timetable.days,
        watermark: settings.screenshotWatermark,
        includeOnlineQrNote: false,
        isDark,
        isOled,
        accentPrimary: palette[0],
        accentSecondary: settings.accent.useGradient ? palette[1] : palette[0],
      });

      const fileName = `etis-teacher-${selectedTeacher.name.split(' ')[0] || 'tt'}-w${week}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });
      if (window.innerWidth <= 960 && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: selectedTeacher.name }).catch(() => {});
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
      }
      emitPush('Скриншот расписания преподавателя сохранён', selectedTeacher.name, 'success');
    } catch {
      emitPush('Не удалось сохранить скриншот', undefined, 'error');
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
            <h3 className="modal-pane-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {selectedTeacher?.name || teacherName}
            </h3>
            <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
              {selectedTeacher?.cathedraName || 'Расписание преподавателя ПГНИУ'}
            </div>
          </div>
          <div className="reborn-analytics-header-actions">
            {timetable && (
              <button
                type="button"
                className="modal-sheet-close-btn"
                onClick={handleExportPng}
                disabled={exporting}
                title="Сохранить расписание в PNG"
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
              {candidates.slice(0, 6).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`peo-cand-chip ${selectedTeacher?.id === c.id ? 'active' : ''}`}
                  onClick={() => setSelectedTeacher(c)}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          {selectedTeacher && (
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
              <div>Загружаем расписание…</div>
            </div>
          )}

          {!searching && !loadingTt && error && (
            <div className="reborn-card muted" style={{ padding: 18, textAlign: 'center', flexShrink: 0 }}>
              {error}
            </div>
          )}

          {!searching && !loadingTt && !error && timetable && activeDays.length === 0 && (
            <div className="reborn-card muted" style={{ padding: 24, textAlign: 'center', flexShrink: 0 }}>
              На {week}-й неделе занятий у преподавателя не найдено.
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
                  {day.pairs.map((pair, idx) => {
                    const groups = parsePairGroups(pair.teacher);
                    const hasManyGroups = groups.length > 1;
                    const roomLabel = formatTeacherAudience(pair.audience, pair.building);
                    return (
                      <div key={pair.id} className="pair-block">
                        <div className="pair-row">
                          <div className="pair-left">
                            <div className={`pair-type-tag ${pair.type}`}>{pair.shortType}</div>
                            {pair.position > 0 && <div className="pair-pos">{pair.position} пара</div>}
                            <div className="pair-time">{pair.timeStart}</div>
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div className="pair-subject">{pair.subject}</div>
                            {(roomLabel || groups.length > 0) && (
                              <div className="pair-meta-line">
                                {roomLabel && (
                                  <span className="pair-meta-item">
                                    <MapPin size={18} weight="regular" />
                                    {roomLabel}
                                  </span>
                                )}
                                {groups.length > 0 &&
                                  (hasManyGroups ? (
                                    <button
                                      type="button"
                                      className="peo-groups-pill"
                                      onClick={() =>
                                        setGroupsModal({ subject: pair.subject, groups })
                                      }
                                    >
                                      <UsersThree size={15} weight="regular" />
                                      {groups[0]} +{groups.length - 1}
                                    </button>
                                  ) : (
                                    <span className="pair-meta-item">
                                      <UsersThree size={18} weight="regular" />
                                      {groups[0]}
                                    </span>
                                  ))}
                              </div>
                            )}
                          </div>
                        </div>
                        {idx < day.pairs.length - 1 && <div className="pair-indented-divider" />}
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })}
        </div>

        {/* Подмодалка списка групп (+N групп) */}
        {groupsModal && (
          <div className="modal-backdrop" style={{ zIndex: 420 }} onClick={() => setGroupsModal(null)}>
            <div
              className="modal-panel"
              style={{ maxWidth: 420 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div>
                  <h3 className="modal-pane-title">Учебные группы</h3>
                  <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
                    {groupsModal.subject}
                  </div>
                </div>
                <button
                  type="button"
                  className="modal-sheet-close-btn"
                  onClick={() => setGroupsModal(null)}
                >
                  <X size={20} />
                </button>
              </div>
              <div className="peo-groups-list">
                {groupsModal.groups.map((g, i) => (
                  <span key={i} className="peo-group-badge">
                    {g}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
