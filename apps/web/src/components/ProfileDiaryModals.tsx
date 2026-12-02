import { useMemo, useState } from 'react';
import {
  Alarm,
  ArrowBendDownLeft,
  Bank,
  Books,
  CalendarBlank,
  CaretRight,
  Check,
  CheckSquare,
  Cloud,
  CloudCheck,
  Copy,
  Database,
  DownloadSimple,
  Key,
  PencilSimple,
  Plus,
  SignOut,
  SlidersHorizontal,
  Trash,
  Trophy,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import type { DiaryNote, StudentInfo } from '@etis-pwa/core';
import type { RebornLocalData } from '../features/store';

/* ==================== ОКНО ПРОФИЛЯ (ТОЧНО КАК IMAGES 3 & 4!) ==================== */
interface ProfileModalProps {
  student: StudentInfo;
  localData: RebornLocalData;
  marksCount: number;
  onClearNotes: () => void;
  onClearCustomPairs: () => void;
  onOpenSyncSettings: () => void;
  onClose: () => void;
}

const ACHIEVEMENTS = [
  { id: 'vet', emoji: '🛡️', title: 'Я Ветеран', desc: 'Установлен ЕТИС EVOLVED PWA', featured: true },
  { id: 'aes', emoji: '🎨', title: 'Эстет', desc: 'Настроены собственные цвета и градиенты' },
  { id: 'sec', emoji: '🐻', title: 'и Искатель тайн', desc: 'Знаток секретов ПГНИУ' },
  { id: 'gpa', emoji: '🎓', title: 'Отличник', desc: 'Средний балл выше 4.5' },
  { id: 'sync', emoji: '🔐', title: 'Криптограф', desc: 'Использовано E2EE-шифрование' },
];

export function ProfileModal({
  student,
  localData,
  marksCount,
  onClearNotes,
  onClearCustomPairs,
  onOpenSyncSettings,
  onClose,
}: ProfileModalProps) {
  const [section, setSection] = useState<'profile' | 'data'>('profile');
  const [showAllAchievements, setShowAllAchievements] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [syncEnabled, setSyncEnabled] = useState(true);

  const firstName = student.name.split(' ')[1] ?? student.name.split(' ')[0] ?? 'Студент';
  const initial = firstName.charAt(0).toUpperCase();
  const recoveryKey = 'EVLD-9F4A-72C1-8B0E-3D6F';

  const copyRecoveryKey = async () => {
    await navigator.clipboard.writeText(recoveryKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="evolved-modal-shell" onClick={(e) => e.stopPropagation()}>
        <aside className="modal-sidebar">
          <div className="modal-sidebar-title">Профиль</div>
          <button
            className={`modal-nav-btn ${section === 'profile' ? 'active' : ''}`}
            onClick={() => setSection('profile')}
          >
            <UserCircle size={18} weight={section === 'profile' ? 'fill' : 'regular'} />
            <span>Мой профиль</span>
          </button>
          <button
            className={`modal-nav-btn ${section === 'data' ? 'active' : ''}`}
            onClick={() => setSection('data')}
          >
            <Database size={18} weight={section === 'data' ? 'fill' : 'regular'} />
            <span>Мои данные</span>
          </button>
        </aside>

        <section className="modal-content-pane">
          <div className="modal-pane-header">
            <h3 className="modal-pane-title">
              {section === 'profile' ? 'Мой профиль' : 'Мои данные'}
            </h3>
            <button className="btn modal-mobile-close" style={{ padding: 7 }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>

          {section === 'profile' && (
            <>
              <div className="profile-bento-card">
                <div className="profile-top-grid">
                  <div className="profile-tile">
                    <div className="profile-avatar-circle">{initial}</div>
                    <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>Я {firstName}</div>
                    <div className="muted">Студент ПГНИУ</div>
                  </div>
                  <div className="profile-tile">
                    <Books size={24} color="var(--color-accent-primary)" />
                    <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--color-text-secondary)', letterSpacing: '0.04em' }}>
                      {student.course <= 2 ? 'ЛИШЬ НАЧИНАЮ УЧИТЬСЯ' : `${student.course} КУРС ПГНИУ`}
                    </div>
                  </div>
                </div>

                <div className="profile-major-pill">
                  <Bank size={18} color="var(--color-accent-primary)" />
                  <span className="muted">изучаю</span>
                  <strong style={{ color: 'var(--color-accent-primary)' }}>{student.faculty}</strong>
                </div>

                <div className="profile-badges-grid">
                  {ACHIEVEMENTS.slice(0, 3).map((a) => (
                    <div key={a.id} className={`profile-badge-tile ${a.featured ? 'featured' : ''}`}>
                      <span style={{ fontSize: '1.35rem' }}>{a.emoji}</span>
                      <span>{a.title}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="modal-group-card">
                <button
                  type="button"
                  className="modal-row"
                  style={{ width: '100%', border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left' }}
                  onClick={() => setShowAllAchievements((v) => !v)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Trophy size={19} color="var(--color-accent-primary)" />
                    <span className="modal-row-title">Все достижения</span>
                  </div>
                  <CaretRight
                    size={15}
                    color="var(--color-text-secondary)"
                    style={{
                      transform: showAllAchievements ? 'rotate(90deg)' : 'rotate(0deg)',
                      transition: 'transform 0.2s ease',
                    }}
                  />
                </button>

                {showAllAchievements &&
                  ACHIEVEMENTS.map((a) => (
                    <div key={a.id} className="modal-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: '1.2rem' }}>{a.emoji}</span>
                        <div>
                          <div className="modal-row-title">{a.title}</div>
                          <div className="modal-row-sub">{a.desc}</div>
                        </div>
                      </div>
                      <span className="grade-badge g5">Открыто</span>
                    </div>
                  ))}
              </div>
            </>
          )}

          {section === 'data' && (
            <>
              <div className="modal-group-card">
                <div className="modal-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="data-icon-box" style={{ background: 'var(--color-green-soft)', color: 'var(--color-green)' }}>
                      <CloudCheck size={20} />
                    </span>
                    <div>
                      <div className="modal-row-title">Сквозное шифрование (E2EE)</div>
                      <div className="modal-row-sub">
                        {syncEnabled ? 'Данные зашифрованы ключом AES-GCM 256' : 'Локальный режим (синхронизация отключена)'}
                      </div>
                    </div>
                  </div>
                </div>

                {syncEnabled && (
                  <div className="modal-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <span className="data-icon-box" style={{ background: 'var(--color-blue-soft)', color: 'var(--color-accent-primary)' }}>
                        <Key size={19} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="muted" style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.04em' }}>
                          КЛЮЧ ВОССТАНОВЛЕНИЯ
                        </div>
                        <div style={{ fontWeight: 700, filter: 'blur(4px)', userSelect: 'none' }}>
                          {recoveryKey}
                        </div>
                      </div>
                    </div>
                    <button className="btn" style={{ padding: 8 }} onClick={copyRecoveryKey} title="Копировать ключ">
                      {copiedKey ? <Check size={16} color="var(--color-green)" /> : <Copy size={16} />}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="modal-row"
                  style={{ width: '100%', border: 'none', borderBottom: '1px solid var(--color-divider)', background: 'transparent', cursor: 'pointer', textAlign: 'left' }}
                  onClick={() => {
                    onClose();
                    onOpenSyncSettings();
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="data-icon-box" style={{ background: 'var(--color-blue-soft)', color: 'var(--color-accent-primary)' }}>
                      <SlidersHorizontal size={19} />
                    </span>
                    <div>
                      <div className="modal-row-title">Настройки синхронизации</div>
                      <div className="modal-row-sub">Экспорт, восстановление и типы данных</div>
                    </div>
                  </div>
                  <CaretRight size={15} color="var(--color-text-secondary)" />
                </button>

                <button
                  type="button"
                  className="modal-row"
                  style={{ width: '100%', border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left' }}
                  onClick={() => setSyncEnabled((v) => !v)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="data-icon-box" style={{ background: 'var(--color-red-soft)', color: 'var(--color-red)' }}>
                      <SignOut size={19} />
                    </span>
                    <div>
                      <div className="modal-row-title" style={{ color: 'var(--color-red)' }}>
                        {syncEnabled ? 'Отключить синхронизацию' : 'Включить синхронизацию'}
                      </div>
                      <div className="modal-row-sub">
                        {syncEnabled ? 'Удалить мастер-ключ с этого браузера' : 'Создать локальный ключ AES-GCM 256'}
                      </div>
                    </div>
                  </div>
                </button>
              </div>

              <div className="muted" style={{ padding: '0 6px', fontSize: '0.78rem', lineHeight: 1.45 }}>
                Синхронизация позволяет переносить ваши пары, заметки и цветовые темы между устройствами в зашифрованном виде. Логин и пароли в облако не отправляются.
              </div>

              <div className="modal-group-card">
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Дата присоединения</div>
                    <div className="modal-row-sub">ЕТИС EVOLVED установлен: 2 декабря 2026 г.</div>
                  </div>
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Свои пары</div>
                    <div className="modal-row-sub" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <DownloadSimple size={14} /> + <Cloud size={14} color="var(--color-accent-primary)" />
                      <strong>{localData.customPairs.length}</strong>
                    </div>
                  </div>
                  {localData.customPairs.length > 0 && (
                    <button className="btn" style={{ padding: 8, background: 'var(--color-red-soft)', color: 'var(--color-red)' }} onClick={onClearCustomPairs}>
                      <Trash size={15} />
                    </button>
                  )}
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Заметки и ДЗ</div>
                    <div className="modal-row-sub" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <DownloadSimple size={14} /> + <Cloud size={14} color="var(--color-accent-primary)" />
                      <strong>{localData.notes.length}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn" style={{ padding: 8, color: 'var(--color-accent-primary)' }} onClick={() => { onClose(); onOpenSyncSettings(); }} title="Экспорт">
                      <ArrowBendDownLeft size={15} />
                    </button>
                    <button className="btn" style={{ padding: 8, background: 'var(--color-red-soft)', color: 'var(--color-red)' }} onClick={onClearNotes} title="Очистить заметки">
                      <Trash size={15} />
                    </button>
                  </div>
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">История оценок</div>
                    <div className="modal-row-sub" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <DownloadSimple size={14} /> + <Cloud size={14} color="var(--color-accent-primary)" />
                      <strong>{marksCount}</strong>
                    </div>
                  </div>
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Оффлайн-кэш</div>
                    <div className="modal-row-sub" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <DownloadSimple size={14} /> Сохранён (PWA Service Worker)
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/* ==================== ОКНО ДНЕВНИКА (ТОЧНО КАК IMAGE 5!) ==================== */
interface DiaryModalProps {
  notes: DiaryNote[];
  currentWeek: number;
  dateRange: string;
  onAddNote: (note: Omit<DiaryNote, 'id' | 'done' | 'createdAt'>) => void;
  onToggleNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onClose: () => void;
}

const SHORT_DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function DiaryModal({
  notes,
  currentWeek,
  dateRange,
  onAddNote,
  onToggleNote,
  onDeleteNote,
  onClose,
}: DiaryModalProps) {
  const [section, setSection] = useState<'tasks' | 'deadlines'>('tasks');
  const [selectedWeek, setSelectedWeek] = useState(currentWeek);
  const [selectedDayIdx, setSelectedDayIdx] = useState(4); // Пт
  const [adding, setAdding] = useState(false);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [dueDate, setDueDate] = useState('4 декабря в 17:00');

  const miniWeeks = useMemo(() => Array.from({ length: 10 }, (_, i) => i + 1), []);

  const submitNewTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    onAddNote({
      subject: subject.trim() || 'Общее задание',
      text: text.trim(),
      dueDate: dueDate.trim() || 'Без срока',
    });
    setSubject('');
    setText('');
    setAdding(false);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="evolved-modal-shell" onClick={(e) => e.stopPropagation()}>
        <aside className="modal-sidebar">
          <div className="modal-sidebar-title">Дневник</div>
          <button
            className={`modal-nav-btn ${section === 'tasks' ? 'active' : ''}`}
            onClick={() => setSection('tasks')}
          >
            <CheckSquare size={18} weight={section === 'tasks' ? 'fill' : 'regular'} />
            <span>Задания</span>
          </button>
          <button
            className={`modal-nav-btn ${section === 'deadlines' ? 'active' : ''}`}
            onClick={() => setSection('deadlines')}
          >
            <Alarm size={18} weight={section === 'deadlines' ? 'fill' : 'regular'} />
            <span>Дедлайны</span>
          </button>
        </aside>

        <section className="modal-content-pane">
          <div className="modal-pane-header">
            <h3 className="modal-pane-title">
              {section === 'tasks' ? 'Задания' : 'Дедлайны'}
            </h3>
            <button className="btn modal-mobile-close" style={{ padding: 7 }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>

          {section === 'tasks' && (
            <>
              {/* 1-я капсула: мини-недели + дата */}
              <div className="week-bar-unified">
                <div className="week-capsule-inner">
                  {miniWeeks.map((w, idx) => {
                    const showSep =
                      idx > 0 && w !== selectedWeek && miniWeeks[idx - 1] !== selectedWeek;
                    return (
                      <div key={w} style={{ display: 'inline-flex', alignItems: 'center' }}>
                        {showSep && <span className="week-sep" />}
                        <button
                          className={`week-btn ${w === selectedWeek ? 'active' : ''}`}
                          onClick={() => setSelectedWeek(w)}
                        >
                          {w}
                        </button>
                      </div>
                    );
                  })}
                </div>
                <div className="week-date-chip">{dateRange}</div>
              </div>

              {/* 2-я капсула: дни недели Пн..Вс с разделителями + кнопка + */}
              <div className="week-bar-unified">
                <div className="week-capsule-inner" style={{ justifyContent: 'space-between' }}>
                  {SHORT_DAYS.map((dayName, idx) => {
                    const isActive = idx === selectedDayIdx;
                    const showSep = idx > 0 && idx !== selectedDayIdx && idx - 1 !== selectedDayIdx;
                    const count = idx === 4 ? notes.filter((n) => !n.done).length : 0;
                    return (
                      <div key={dayName} style={{ display: 'contents' }}>
                        {showSep && <span className="week-sep" />}
                        <button
                          className={`week-btn ${isActive ? 'active' : ''} ${idx === 2 && !isActive ? 'is-current-week' : ''}`}
                          style={{ flex: 1, gap: 5 }}
                          onClick={() => setSelectedDayIdx(idx)}
                        >
                          <span>{dayName}</span>
                          {count > 0 && (
                            <span
                              style={{
                                fontSize: '0.68rem',
                                padding: '1px 5px',
                                borderRadius: 999,
                                background: isActive ? 'rgba(255,255,255,0.28)' : 'var(--color-accent-active)',
                                color: isActive ? '#fff' : 'var(--color-accent-primary)',
                              }}
                            >
                              {count}
                            </span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button
                  className="week-more-btn"
                  style={{ background: 'var(--accent-gradient)', color: '#ffffff' }}
                  onClick={() => setAdding((v) => !v)}
                  title="Новое задание"
                >
                  <Plus size={17} weight="bold" />
                </button>
              </div>

              {adding && (
                <form className="diary-task-card" onSubmit={submitNewTask}>
                  <input
                    className="input"
                    style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                    placeholder="Предмет"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  />
                  <input
                    className="input"
                    style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                    placeholder="Текст задания…"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    required
                    autoFocus
                  />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                      placeholder="Срок (напр. 4 декабря в 17:00)"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                    />
                    <button type="submit" className="btn btn-gradient">Сохранить</button>
                  </div>
                </form>
              )}

              {notes.length === 0 ? (
                <div className="diary-task-card muted" style={{ textAlign: 'center', padding: 24 }}>
                  На этот день заданий нет — нажмите «+», чтобы добавить.
                </div>
              ) : (
                notes.map((n) => (
                  <article key={n.id} className="diary-task-card" style={{ opacity: n.done ? 0.55 : 1 }}>
                    <span className="diary-subject-tag">{n.subject}</span>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '0.94rem',
                        textDecoration: n.done ? 'line-through' : 'none',
                      }}
                    >
                      {n.text}
                    </div>
                    <div className="diary-task-footer">
                      <span className="muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <CalendarBlank size={15} />
                        Срок: {n.dueDate}
                      </span>

                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
                          <input
                            type="checkbox"
                            checked={n.done}
                            onChange={() => onToggleNote(n.id)}
                          />
                          <span>Сдано</span>
                        </label>
                        <button
                          type="button"
                          style={{ border: 'none', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer', padding: 3 }}
                          onClick={() => setAdding(true)}
                          title="Добавить похожее"
                        >
                          <PencilSimple size={16} />
                        </button>
                        <button
                          type="button"
                          style={{ border: 'none', background: 'transparent', color: 'var(--color-red)', cursor: 'pointer', padding: 3 }}
                          onClick={() => onDeleteNote(n.id)}
                          title="Удалить"
                        >
                          <Trash size={16} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))
              )}
            </>
          )}

          {section === 'deadlines' && (
            <div className="modal-group-card">
              {notes.length === 0 ? (
                <div className="modal-row muted">Активных дедлайнов нет</div>
              ) : (
                notes.map((n) => (
                  <div key={n.id} className="modal-row">
                    <div>
                      <div className="modal-row-title" style={{ textDecoration: n.done ? 'line-through' : 'none' }}>
                        {n.text}
                      </div>
                      <div className="modal-row-sub">
                        {n.subject} · Срок: {n.dueDate}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button className="btn" onClick={() => onToggleNote(n.id)}>
                        {n.done ? 'Вернуть' : 'Сдано'}
                      </button>
                      <button className="btn" style={{ padding: 7, color: 'var(--color-red)' }} onClick={() => onDeleteNote(n.id)}>
                        <Trash size={15} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
