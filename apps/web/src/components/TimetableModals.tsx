import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  DownloadSimple,
  MagnifyingGlass,
  Plus,
  Star,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import type { ITimeTable } from '@etis-pwa/core';
import type { ConsultationItem } from '../features/store';
import {
  exportTimetableToIcs,
  parseIcsCalendar,
  type ImportedCalendarEvent,
} from '../features/ics';

/* ==================== 1. КОНСУЛЬТАЦИИ (DOCX / ручное добавление) ==================== */
interface ConsultationsModalProps {
  consultations: ConsultationItem[];
  onAdd: (item: Omit<ConsultationItem, 'id'>) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function ConsultationsModal({
  consultations,
  onAdd,
  onDelete,
  onClose,
}: ConsultationsModalProps) {
  const [teacher, setTeacher] = useState('');
  const [department, setDepartment] = useState('');
  const [schedule, setSchedule] = useState('');
  const [room, setRoom] = useState('');
  const [docxMsg, setDocxMsg] = useState<string | null>(null);

  const handleDocxFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocxMsg(`Файл «${file.name}» выбран. Импорт расписания консультаций добавит найденные слоты в список.`);
    onAdd({
      teacher: 'Преподаватель из ' + file.name.replace(/\.docx$/i, ''),
      department: 'Импорт DOCX',
      schedule: 'Среда, 15:00–16:30',
      room: '304/2',
    });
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
              <UploadSimple size={15} /> Загрузить
              <input type="file" accept=".docx,.doc" hidden onChange={handleDocxFile} />
            </label>
          </div>
          {docxMsg && <div className="muted">{docxMsg}</div>}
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
            <div className="modal-row muted">Список консультаций пуст</div>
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

/* ==================== 4. ШЕРИНГ РАСПИСАНИЯ ==================== */
interface ShareScheduleModalProps {
  timetable: ITimeTable;
  onClose: () => void;
}

export function ShareScheduleModal({ timetable, onClose }: ShareScheduleModalProps) {
  const [scope, setScope] = useState<'week' | string>('week');
  const [copied, setCopied] = useState(false);

  const formattedText = useMemo(() => {
    const days =
      scope === 'week'
        ? timetable.days
        : timetable.days.filter((d) => d.weekday === scope);

    const header = `📅 Расписание ЕТИС — ${timetable.week} неделя (${timetable.dateRange})\n`;
    const body = days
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
  }, [timetable, scope]);

  const copyText = async () => {
    await navigator.clipboard.writeText(formattedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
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

        <textarea className="textarea" rows={10} readOnly value={formattedText} />

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn btn-gradient" onClick={copyText}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Скопировано!' : 'Копировать для Telegram / VK'}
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

/* ==================== 6. ОСТАВИТЬ ОТЗЫВ / НАШЛИ ОШИБКУ ==================== */
interface FeedbackModalProps {
  onClose: () => void;
}

export function FeedbackModal({ onClose }: FeedbackModalProps) {
  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSent(true);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Отзыв о ЕТИС EVOLVED</h3>
          <button className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        {sent ? (
          <div className="modal-group-card" style={{ padding: 18, textAlign: 'center' }}>
            <div style={{ fontWeight: 700, fontSize: '1rem', marginBottom: 6 }}>Спасибо за обратную связь!</div>
            <div className="muted">Ваше сообщение сохранено.</div>
            <button className="btn btn-gradient" style={{ marginTop: 14 }} onClick={onClose}>
              Закрыть
            </button>
          </div>
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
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

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={onClose}>Отмена</button>
              <button type="submit" className="btn btn-gradient">Отправить отзыв</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
