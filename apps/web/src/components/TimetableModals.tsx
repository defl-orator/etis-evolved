import { useEffect, useMemo, useState } from 'react';
import {
  ArrowSquareOut,
  BookOpenText,
  Check,
  Clock,
  Copy,
  DownloadSimple,
  Image as ImageIcon,
  MagnifyingGlass,
  Paperclip,
  Plus,
  ShareNetwork,
  Star,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import type { GenericEtisPage, IPair, ITimeTable } from '@etis-pwa/core';
import { fetchSubjectDetails, getEtisFileUrl } from '../api/client';
import type { ConsultationItem, RebornSettings } from '../features/store';
import {
  exportTimetableToIcs,
  parseIcsCalendar,
  type ImportedCalendarEvent,
} from '../features/ics';
import { parseConsultationsDocx } from '../features/docx';
import { BELL_SCHEDULES } from '../features/bellSchedule';
import { renderScheduleToPngBlob } from '../features/scheduleImage';
import { resolveTheme } from '../features/theme';

/* ==================== 1. КОНСУЛЬТАЦИИ (Реальный парсер DOCX + ручное добавление) ==================== */
interface ConsultationsModalProps {
  consultations: ConsultationItem[];
  onAdd: (item: Omit<ConsultationItem, 'id'>) => void;
  onAddMany?: (items: Omit<ConsultationItem, 'id'>[]) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function ConsultationsModal({
  consultations,
  onAdd,
  onAddMany,
  onDelete,
  onClose,
}: ConsultationsModalProps) {
  const [teacher, setTeacher] = useState('');
  const [department, setDepartment] = useState('');
  const [schedule, setSchedule] = useState('');
  const [room, setRoom] = useState('');
  const [docxMsg, setDocxMsg] = useState<string | null>(null);
  const [docxError, setDocxError] = useState<string | null>(null);
  const [parsingDocx, setParsingDocx] = useState(false);

  const handleDocxFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParsingDocx(true);
    setDocxMsg(null);
    setDocxError(null);
    try {
      const parsed = await parseConsultationsDocx(file);
      if (parsed.length === 0) {
        setDocxError(`В файле «${file.name}» не удалось распознать строки с расписанием консультаций.`);
      } else {
        if (onAddMany) {
          onAddMany(parsed);
        } else {
          parsed.forEach((item) => onAdd(item));
        }
        setDocxMsg(`Из «${file.name}» распознано и добавлено консультаций: ${parsed.length}.`);
      }
    } catch (err) {
      setDocxError(err instanceof Error ? err.message : 'Ошибка чтения .docx файла');
    } finally {
      setParsingDocx(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacher.trim() || !schedule.trim()) return;
    onAdd({
      teacher: teacher.trim(),
      department: department.trim() || 'Кафедра ПГНИУ',
      schedule: schedule.trim(),
      room: room.trim() || 'Уточняется',
    });
    setTeacher('');
    setDepartment('');
    setSchedule('');
    setRoom('');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Консультации</h3>
          <button className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="modal-group-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div>
              <div className="modal-row-title">Импорт из DOCX</div>
              <div className="modal-row-sub">Загрузите график консультаций кафедры (.docx)</div>
            </div>
            <label className="btn btn-gradient">
              <UploadSimple size={15} /> {parsingDocx ? 'Читаем…' : 'Загрузить'}
              <input type="file" accept=".docx" hidden disabled={parsingDocx} onChange={handleDocxFile} />
            </label>
          </div>
          {docxMsg && <div style={{ color: 'var(--color-green)', fontSize: '0.84rem', fontWeight: 600 }}>{docxMsg}</div>}
          {docxError && <div style={{ color: 'var(--color-red)', fontSize: '0.84rem' }}>{docxError}</div>}
        </div>

        <form className="modal-group-card" onSubmit={submit} style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="modal-row-title">Добавить вручную</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <input className="input" style={{ background: 'var(--color-input)', boxShadow: 'none' }} placeholder="Преподаватель" value={teacher} onChange={(e) => setTeacher(e.target.value)} required />
            <input className="input" style={{ background: 'var(--color-input)', boxShadow: 'none' }} placeholder="Кафедра" value={department} onChange={(e) => setDepartment(e.target.value)} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 8 }}>
            <input className="input" style={{ background: 'var(--color-input)', boxShadow: 'none' }} placeholder="День и время (напр. Вт, 14:00–15:00)" value={schedule} onChange={(e) => setSchedule(e.target.value)} required />
            <input className="input" style={{ background: 'var(--color-input)', boxShadow: 'none' }} placeholder="Ауд. 302/8" value={room} onChange={(e) => setRoom(e.target.value)} />
          </div>
          <div>
            <button type="submit" className="btn btn-gradient"><Plus size={15} /> Добавить</button>
          </div>
        </form>

        <div className="modal-group-card">
          {consultations.length === 0 ? (
            <div className="modal-row muted">Список консультаций пуст — загрузите .docx кафедры или добавьте вручную</div>
          ) : (
            consultations.map((c) => (
              <div key={c.id} className="modal-row">
                <div>
                  <div className="modal-row-title">{c.teacher}</div>
                  <div className="modal-row-sub">{c.schedule} · {c.room} · {c.department}</div>
                </div>
                <button className="btn" style={{ padding: 7 }} onClick={() => onDelete(c.id)}>
                  <Trash size={15} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* ==================== 2. СИНХРОНИЗАЦИЯ КАЛЕНДАРЕЙ (.ics импорт + экспорт) ==================== */
interface CalendarSyncModalProps {
  timetable: ITimeTable;
  existingCount: number;
  onImport: (events: ImportedCalendarEvent[]) => void;
  onClear: () => void;
  onClose: () => void;
}

export function CalendarSyncModal({
  timetable,
  existingCount,
  onImport,
  onClear,
  onClose,
}: CalendarSyncModalProps) {
  const [icsText, setIcsText] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const handleDownloadIcs = () => {
    const content = exportTimetableToIcs(timetable);
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `etis-week-${timetable.week}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`Скачан файл etis-week-${timetable.week}.ics — откройте его в Apple или Google Calendar.`);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIcsText(await file.text());
  };

  const applyImport = () => {
    const parsed = parseIcsCalendar(icsText);
    if (parsed.length === 0) {
      setStatus('События VEVENT не найдены. Проверьте формат .ics файла.');
      return;
    }
    onImport(parsed);
    setStatus(`Импортировано событий: ${parsed.length}`);
    setIcsText('');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Синхронизация календарей</h3>
          <button className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="modal-group-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div>
              <div className="modal-row-title">Экспорт недели в .ics</div>
              <div className="modal-row-sub">Для Apple Calendar (iCloud), Google Calendar и Outlook</div>
            </div>
            <button className="btn btn-gradient" onClick={handleDownloadIcs}>
              <DownloadSimple size={15} /> Скачать .ics
            </button>
          </div>
        </div>

        <div className="modal-group-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="modal-row-title">Импорт внешнего календаря (.ics)</div>
          <div className="modal-row-sub">Активных внешних событий: {existingCount}</div>
          <label className="btn" style={{ width: 'fit-content' }}>
            <UploadSimple size={15} /> Выбрать .ics файл
            <input type="file" accept=".ics,text/calendar" hidden onChange={handleFile} />
          </label>
          <textarea
            className="textarea"
            style={{ background: 'var(--color-input)', boxShadow: 'none' }}
            rows={4}
            placeholder="Или вставьте содержимое .ics файла сюда…"
            value={icsText}
            onChange={(e) => setIcsText(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            {existingCount > 0 ? (
              <button className="btn" onClick={onClear}>Очистить импорт</button>
            ) : <span />}
            <button className="btn btn-gradient" onClick={applyImport}>Добавить в расписание</button>
          </div>
        </div>

        {status && <div className="muted" style={{ padding: '0 4px' }}>{status}</div>}
      </div>
    </div>
  );
}

/* ==================== 3. НЕДЕЛЬНАЯ СВОДКА ==================== */
interface WeeklySummaryModalProps {
  timetable: ITimeTable;
  onClose: () => void;
}

export function WeeklySummaryModal({ timetable, onClose }: WeeklySummaryModalProps) {
  const stats = useMemo(() => {
    const allPairs = timetable.days.flatMap((d) => d.pairs);
    const studyDays = timetable.days.filter((d) => d.pairs.length > 0).length;
    const freeDays = timetable.days.length - studyDays;
    const lectures = allPairs.filter((p) => p.type === 'lecture').length;
    const practices = allPairs.filter((p) => p.type === 'practice').length;
    const labs = allPairs.filter((p) => p.type === 'lab').length;
    const earliest = allPairs.map((p) => p.timeStart).sort()[0] ?? '—';
    const latest = allPairs.map((p) => p.timeEnd).sort().reverse()[0] ?? '—';
    return { total: allPairs.length, studyDays, freeDays, lectures, practices, labs, earliest, latest };
  }, [timetable]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <div>
            <h3 className="modal-pane-title">Недельная сводка</h3>
            <div className="muted">{timetable.week} неделя · {timetable.dateRange}</div>
          </div>
          <button className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <div className="reborn-card" style={{ textAlign: 'center', padding: 14 }}>
            <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--color-accent)' }}>{stats.total}</div>
            <div className="muted">Всего занятий</div>
          </div>
          <div className="reborn-card" style={{ textAlign: 'center', padding: 14 }}>
            <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--color-green)' }}>{stats.freeDays}</div>
            <div className="muted">Выходных</div>
          </div>
          <div className="reborn-card" style={{ textAlign: 'center', padding: 14 }}>
            <div style={{ fontSize: '1.5rem', fontWeight: 800 }}>{stats.studyDays}</div>
            <div className="muted">Учебных дней</div>
          </div>
        </div>

        <div className="modal-group-card">
          <div className="modal-row">
            <span className="modal-row-title">Лекции</span>
            <span className="grade-badge g4">{stats.lectures}</span>
          </div>
          <div className="modal-row">
            <span className="modal-row-title">Практики</span>
            <span className="grade-badge g5">{stats.practices}</span>
          </div>
          <div className="modal-row">
            <span className="modal-row-title">Лабораторные</span>
            <span className="grade-badge" style={{ background: 'var(--color-purple-soft)', color: 'var(--color-purple)' }}>{stats.labs}</span>
          </div>
          <div className="modal-row">
            <span className="modal-row-title">Самое раннее начало / конец</span>
            <strong>{stats.earliest} — {stats.latest}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==================== 4. ШЕРИНГ РАСПИСАНИЯ (PNG-картинка + Текст) ==================== */
interface ShareScheduleModalProps {
  timetable: ITimeTable;
  initialScope?: string;
  settings: RebornSettings;
  onClose: () => void;
}

export function ShareScheduleModal({
  timetable,
  initialScope,
  settings,
  onClose,
}: ShareScheduleModalProps) {
  const [scope, setScope] = useState<'week' | string>(initialScope || 'week');
  const [copied, setCopied] = useState(false);
  const [pngBusy, setPngBusy] = useState(false);
  const [pngStatus, setPngStatus] = useState<string | null>(null);

  const selectedDays = useMemo(
    () => (scope === 'week' ? timetable.days : timetable.days.filter((d) => d.weekday === scope)),
    [timetable, scope],
  );

  const formattedText = useMemo(() => {
    const header = `📅 Расписание ЕТИС — ${timetable.week} неделя (${timetable.dateRange})\n`;
    const body = selectedDays
      .map((d) => {
        if (d.pairs.length === 0) return `\n🌿 ${d.weekday} (${d.dateLabel}): Выходной`;
        const rows = d.pairs
          .map(
            (p) =>
              `  • ${p.timeStart} [${p.shortType}] ${p.subject} — ${p.audience} (${p.teacher})`,
          )
          .join('\n');
        return `\n📌 ${d.weekday} (${d.dateLabel}):\n${rows}`;
      })
      .join('\n');

    return `${header}${body}`;
  }, [timetable, selectedDays]);

  const copyText = async () => {
    await navigator.clipboard.writeText(formattedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const buildPngBlob = async () => {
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

    return renderScheduleToPngBlob({
      timetable,
      days: selectedDays,
      watermark: settings.screenshotWatermark,
      includeOnlineQrNote: settings.generateQrCode,
      isDark,
      accentPrimary: palette[0],
      accentSecondary: settings.accent.useGradient ? palette[1] : palette[0],
    });
  };

  const handleDownloadPng = async () => {
    setPngBusy(true);
    setPngStatus(null);
    try {
      const blob = await buildPngBlob();
      const fileName = `etis-week-${timetable.week}-${scope === 'week' ? 'all' : scope.toLowerCase()}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `Расписание ЕТИС · ${timetable.week} неделя`,
          });
          setPngStatus('Картинка отправлена!');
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
      setPngStatus(`Сохранено изображение ${fileName}`);
    } catch (err) {
      setPngStatus(err instanceof Error ? err.message : 'Ошибка экспорта PNG');
    } finally {
      setPngBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Поделиться расписанием</h3>
          <button className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        <select className="select" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="week">Вся неделя ({timetable.dateRange})</option>
          {timetable.days.map((d) => (
            <option key={d.weekday} value={d.weekday}>
              Только {d.weekday} ({d.dateLabel})
            </option>
          ))}
        </select>

        <textarea className="textarea" rows={9} readOnly value={formattedText} />

        {pngStatus && <div className="muted" style={{ fontSize: '0.84rem' }}>{pngStatus}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
          <button className="btn" onClick={copyText}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Скопировано!' : 'Копировать текст'}
          </button>
          <button className="btn btn-gradient" onClick={handleDownloadPng} disabled={pngBusy}>
            {pngBusy ? <ShareNetwork size={15} /> : <ImageIcon size={15} />}
            {pngBusy ? 'Генерируем PNG…' : 'Сохранить PNG'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ==================== 5. ПОДРОБНОЕ РАСПИСАНИЕ ==================== */
interface DetailedScheduleModalProps {
  timetable: ITimeTable;
  onClose: () => void;
}

export function DetailedScheduleModal({ timetable, onClose }: DetailedScheduleModalProps) {
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();

  const rows = useMemo(
    () =>
      timetable.days.flatMap((d) =>
        d.pairs
          .filter(
            (p) =>
              !q ||
              p.subject.toLowerCase().includes(q) ||
              p.teacher.toLowerCase().includes(q) ||
              p.audience.toLowerCase().includes(q),
          )
          .map((p) => ({ day: `${d.weekday}, ${d.dateLabel}`, pair: p })),
      ),
    [timetable, q],
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 680, display: 'flex', flexDirection: 'column', gap: 14 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Подробное расписание ({timetable.week} неделя)</h3>
          <button className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="pill-search-box">
          <MagnifyingGlass size={17} color="var(--color-text-secondary)" />
          <input
            placeholder="Фильтр по предмету, преподавателю или аудитории…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>

        <div className="reborn-card grades-table-card">
          <div className="grades-table-head">
            <span>ДЕНЬ / ВРЕМЯ / ПРЕДМЕТ</span>
            <span>АУДИТОРИЯ</span>
          </div>
          {rows.length === 0 ? (
            <div className="grades-row muted">Совпадений не найдено</div>
          ) : (
            rows.map(({ day, pair }) => (
              <div key={pair.id} className="grades-row">
                <div>
                  <div className="muted" style={{ fontSize: '0.76rem' }}>
                    {day} · {pair.timeStart}–{pair.timeEnd} · {pair.typeLabel}
                  </div>
                  <div style={{ fontWeight: 600, marginTop: 2 }}>{pair.subject}</div>
                  <div className="muted">{pair.teacher}</div>
                </div>
                <span className="grade-badge g4">{pair.audience || '—'}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* ==================== 6. РАСПИСАНИЕ ЗВОНКОВ ПГНИУ (из ETIS-mobile) ==================== */
interface BellScheduleModalProps {
  onClose: () => void;
}

export function BellScheduleModal({ onClose }: BellScheduleModalProps) {
  const [groupId, setGroupId] = useState<'university' | 'lyceum' | 'skibase'>('university');
  const activeGroup = BELL_SCHEDULES.find((g) => g.id === groupId) ?? BELL_SCHEDULES[0];

  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const toM = (s: string) => {
    const [h, m] = s.split(':').map(Number);
    return h * 60 + m;
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Clock size={22} color="var(--color-accent-primary)" />
            <div>
              <h3 className="modal-pane-title">Расписание звонков</h3>
              <div className="muted">{activeGroup.subtitle}</div>
            </div>
          </div>
          <button className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="segmented-capsule" style={{ padding: 4 }}>
          {BELL_SCHEDULES.map((g, idx) => {
            const active = g.id === groupId;
            const showSep = idx > 0 && !active && BELL_SCHEDULES[idx - 1].id !== groupId;
            return (
              <div key={g.id} style={{ display: 'contents' }}>
                {showSep && <span className="tab-sep" />}
                <button
                  className={`segment-btn ${active ? 'active' : ''}`}
                  style={{ padding: '7px 8px', fontSize: '0.84rem' }}
                  onClick={() => setGroupId(g.id)}
                >
                  {g.id === 'university' ? 'Университет' : g.id === 'lyceum' ? 'Лицей' : 'Лыжная база'}
                </button>
              </div>
            );
          })}
        </div>

        <div className="modal-group-card">
          {activeGroup.slots.map((slot) => {
            const isNow = nowMins >= toM(slot.start) && nowMins < toM(slot.end);
            return (
              <div
                key={slot.number}
                className="modal-row"
                style={isNow ? { background: 'var(--color-accent-active)' } : undefined}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className={`grade-badge ${isNow ? 'g5' : 'g4'}`} style={{ minWidth: 32 }}>
                    {slot.number}
                  </span>
                  <div>
                    <div className="modal-row-title">
                      {slot.start} — {slot.end}
                      {isNow && <span style={{ marginLeft: 8, fontSize: '0.78rem', color: 'var(--color-green)' }}>• сейчас</span>}
                    </div>
                    {slot.breakAfter && (
                      <div className="modal-row-sub">Перемена после пары: {slot.breakAfter}</div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ==================== 7. ОСТАВИТЬ ОТЗЫВ / НАШЛИ ОШИБКУ (реальный GitHub Issue + буфер обмена) ==================== */
interface FeedbackModalProps {
  onClose: () => void;
}

export function FeedbackModal({ onClose }: FeedbackModalProps) {
  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  const buildReportBody = () => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches ? 'PWA' : 'Browser';
    return [
      `Оценка: ${'★'.repeat(rating)}${'☆'.repeat(5 - rating)} (${rating}/5)`,
      `Режим: ${standalone}`,
      `Экран: ${window.innerWidth}×${window.innerHeight}`,
      `User-Agent: ${navigator.userAgent}`,
      '',
      'Описание:',
      message.trim(),
    ].join('\n');
  };

  const openGithubIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    const url = new URL('https://github.com/defl-orator/etis-evolved/issues/new');
    url.searchParams.set('title', `Отзыв / Ошибка (${rating}/5)`);
    url.searchParams.set('body', buildReportBody());
    window.open(url.toString(), '_blank', 'noopener,noreferrer');
    onClose();
  };

  const copyReport = async () => {
    if (!message.trim()) return;
    await navigator.clipboard.writeText(buildReportBody());
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Отзыв о ЕТИС EVOLVED</h3>
          <button className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        <form onSubmit={openGithubIssue} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="modal-group-card" style={{ padding: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="modal-row-title">Оценка приложения</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 2 }}
                  onClick={() => setRating(star)}
                >
                  <Star
                    size={22}
                    weight={star <= rating ? 'fill' : 'regular'}
                    color={star <= rating ? '#FFCC00' : 'var(--color-text-secondary)'}
                  />
                </button>
              ))}
            </div>
          </div>

          <textarea
            className="textarea"
            rows={4}
            placeholder="Опишите найденную ошибку, пожелание или отзыв…"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            required
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn" onClick={copyReport} disabled={!message.trim()}>
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? 'Скопировано!' : 'Копировать отчёт'}
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn" onClick={onClose}>Отмена</button>
              <button type="submit" className="btn btn-gradient">
                <ArrowSquareOut size={15} /> Открыть GitHub Issue
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}


/* ==================== 8. ОПИСАНИЕ ПРЕДМЕТА / ТЕМАТИКА (stu.tpr / stu.theme) ==================== */
interface SubjectInfoModalProps {
  pair: IPair;
  demoMode?: boolean;
  onClose: () => void;
}

export function SubjectInfoModal({ pair, demoMode, onClose }: SubjectInfoModalProps) {
  const [data, setData] = useState<GenericEtisPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const originalUrl = pair.subjectLink
    ? pair.subjectLink.startsWith('http')
      ? pair.subjectLink
      : `https://student.psu.ru/pls/stu_cus_et/${pair.subjectLink.replace(/^\/+/, '')}`
    : null;

  useEffect(() => {
    if (!pair.subjectLink) {
      setLoading(false);
      return;
    }
    if (demoMode) {
      setData({
        title: pair.subject,
        submenu: [],
        blocks: [
          {
            type: 'card',
            title: `${pair.typeLabel} · ${pair.teacher || 'ПГНИУ'}`,
            paragraphs: [
              'В реальном аккаунте здесь загружается полная карточка дисциплины (stu.tpr): тематический план, распределение баллов по контрольным точкам и прикреплённые учебные материалы.',
            ],
            links: [],
          },
        ],
      });
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchSubjectDetails(pair.subjectLink)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Не удалось загрузить описание предмета');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pair, demoMode]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="guest-modal-shell"
        style={{ maxWidth: 720 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="guest-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div className="guest-header-badge">
              <BookOpenText size={20} weight="bold" />
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 className="guest-modal-title">{pair.subject}</h3>
              <div className="guest-modal-sub">
                {[pair.typeLabel, pair.teacher, pair.audience].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {originalUrl && (
              <a
                href={originalUrl}
                target="_blank"
                rel="noreferrer"
                className="btn"
                style={{ padding: '7px 12px', fontSize: '0.8rem' }}
                title="Открыть в ЕТИС"
              >
                <ArrowSquareOut size={15} /> ЕТИС
              </a>
            )}
            <button type="button" className="guest-icon-circle-btn" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="guest-modal-body">
          {loading && (
            <div className="modal-group-card" style={{ padding: 18 }}>
              <span className="muted">Загружаем программу и описание предмета из ЕТИС…</span>
            </div>
          )}
          {error && (
            <div className="modal-group-card" style={{ padding: 18, color: 'var(--color-red)' }}>
              {error}
            </div>
          )}
          {!loading && !error && data && (
            <>
              {data.blocks.length === 0 && (
                <div className="modal-group-card" style={{ padding: 18 }}>
                  <span className="muted">В ЕТИС пока нет подробного описания для этой дисциплины.</span>
                </div>
              )}
              {data.blocks.map((block, idx) => {
                if (block.type === 'heading') {
                  return (
                    <h4 key={idx} className="section-page-h2" style={{ margin: '4px 0 0', fontSize: '0.96rem' }}>
                      {block.text}
                    </h4>
                  );
                }
                if (block.type === 'notice') {
                  return (
                    <div key={idx} className="modal-group-card muted" style={{ padding: 14, lineHeight: 1.5 }}>
                      {block.text}
                    </div>
                  );
                }
                if (block.type === 'table') {
                  return (
                    <div key={idx} className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
                      <table className="evolved-table">
                        {block.headers.length > 0 && (
                          <thead>
                            <tr>
                              {block.headers.map((h, hi) => (
                                <th key={hi}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                        )}
                        <tbody>
                          {block.rows.map((row, ri) => (
                            <tr key={ri}>
                              {row.map((cell, ci) => (
                                <td key={ci} className={ci === 0 ? 'col-primary' : ''}>
                                  {cell.href ? (
                                    <a
                                      href={getEtisFileUrl(cell.href)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="topic-link"
                                    >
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
                return (
                  <div key={idx} className="modal-group-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {block.title && <div style={{ fontWeight: 700 }}>{block.title}</div>}
                    {block.paragraphs.map((p, pi) => (
                      <p key={pi} className="announce-paragraph" style={{ margin: 0 }}>
                        {p}
                      </p>
                    ))}
                    {block.links.length > 0 && (
                      <div className="announce-attachments">
                        {block.links.map((ln, li) => (
                          <a
                            key={li}
                            href={getEtisFileUrl(ln.href)}
                            target="_blank"
                            rel="noreferrer"
                            className="attachment-pill"
                          >
                            <Paperclip size={14} /> {ln.text}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
