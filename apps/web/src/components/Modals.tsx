import { useState } from 'react';
import {
  ArrowCircleDown,
  ArrowCounterClockwise,
  BellRinging,
  Books,
  CalendarBlank,
  CaretRight,
  ChartLineUp,
  Check,
  Copy,
  DiceFive,
  DownloadSimple,
  Gear,
  LockSimple,
  MagnifyingGlass,
  MoonStars,
  Palette,
  PencilSimple,
  ShieldCheck,
  Sun,
  Trash,
  X,
} from '@phosphor-icons/react';
import type { DiaryNote, IPair } from '@etis-pwa/core';
import {
  PALETTE_COLORS,
  resolveTheme,
  type AccentConfig,
  type ThemeMode,
} from '../features/theme';
import type {
  CustomPairItem,
  PairOverride,
  RebornLocalData,
  RebornSettings,
} from '../features/store';
import { decryptE2EE, encryptE2EE } from '../features/crypto';

function IosToggle({ checked, onChange }: { checked: boolean; onChange: (val: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`ios-toggle ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="ios-toggle-knob" />
    </button>
  );
}

/* ==================== SETTINGS MODAL (ТОЧНО КАК IMAGE 1!) ==================== */
interface SettingsModalProps {
  localData: RebornLocalData;
  onUpdateSettings: (patch: Partial<RebornSettings>) => void;
  onRestoreData: (restored: RebornLocalData) => void;
  onClose: () => void;
}

type SettingsSection =
  | 'general'
  | 'timetable'
  | 'marks'
  | 'appearance'
  | 'study'
  | 'sync'
  | 'updates';

const THEME_CYCLE: ThemeMode[] = ['auto', 'light', 'dark', 'night'];

function getThemeDisplayLabel(mode: ThemeMode): string {
  if (mode === 'auto') {
    const actual = resolveTheme('auto') === 'light' ? 'Светлая' : 'Ночная';
    return `Системная (${actual})`;
  }
  if (mode === 'light') return 'Светлая';
  if (mode === 'dark') return 'Тёмная';
  return 'OLED (Ночная)';
}

export function SettingsModal({
  localData,
  onUpdateSettings,
  onRestoreData,
  onClose,
}: SettingsModalProps) {
  const [section, setSection] = useState<SettingsSection>('appearance');
  const [paletteTarget, setPaletteTarget] = useState<'light' | 'dark'>('dark');
  const [nextSlot, setNextSlot] = useState<0 | 1 | 2>(0);

  // E2EE Sync state
  const [passphrase, setPassphrase] = useState('');
  const [syncBlob, setSyncBlob] = useState('');
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const { settings } = localData;
  const { accent } = settings;

  const updateAccent = (patch: Partial<AccentConfig>) => {
    onUpdateSettings({ accent: { ...accent, ...patch } });
  };

  const activeColors =
    accent.separateThemeColors && paletteTarget === 'dark'
      ? accent.darkColors
      : accent.lightColors;

  const maxSlots = !accent.useGradient ? 1 : accent.threeColors ? 3 : 2;

  const handlePickColor = (hex: string) => {
    const nextTuple: [string, string, string] = [...activeColors] as [string, string, string];
    const slot = nextSlot % maxSlots;
    nextTuple[slot] = hex;

    if (accent.separateThemeColors && paletteTarget === 'dark') {
      updateAccent({ darkColors: nextTuple });
    } else if (accent.separateThemeColors) {
      updateAccent({ lightColors: nextTuple });
    } else {
      updateAccent({ lightColors: nextTuple, darkColors: nextTuple });
    }

    setNextSlot(((slot + 1) % maxSlots) as 0 | 1 | 2);
  };

  const handleRandomizeColors = () => {
    const pick = () => PALETTE_COLORS[Math.floor(Math.random() * PALETTE_COLORS.length)];
    const randomTuple: [string, string, string] = [pick(), pick(), pick()];
    if (accent.separateThemeColors && paletteTarget === 'dark') {
      updateAccent({ darkColors: randomTuple });
    } else if (accent.separateThemeColors) {
      updateAccent({ lightColors: randomTuple });
    } else {
      updateAccent({ lightColors: randomTuple, darkColors: randomTuple });
    }
  };

  const cycleTheme = () => {
    const next = THEME_CYCLE[(THEME_CYCLE.indexOf(settings.theme) + 1) % THEME_CYCLE.length];
    onUpdateSettings({ theme: next });
  };

  const handleEncrypt = async () => {
    if (passphrase.length < 4) {
      setSyncStatus('Введите парольную фразу (минимум 4 символа)');
      return;
    }
    const token = await encryptE2EE(localData, passphrase);
    setSyncBlob(token);
    setSyncStatus('Зашифровано локально (AES-GCM-256 + PBKDF2).');
  };

  const handleDecrypt = async () => {
    if (!passphrase || !syncBlob.trim()) {
      setSyncStatus('Введите парольную фразу и вставьте токен');
      return;
    }
    try {
      const restored = await decryptE2EE<RebornLocalData>(syncBlob, passphrase);
      onRestoreData(restored);
      setSyncStatus('Данные и настройки успешно восстановлены!');
    } catch {
      setSyncStatus('Ошибка расшифровки: проверьте пароль.');
    }
  };

  const copyBlob = async () => {
    if (!syncBlob) return;
    await navigator.clipboard.writeText(syncBlob);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const navItems: { id: SettingsSection; label: string; icon: React.ReactNode }[] = [
    { id: 'general', label: 'Общие', icon: <Gear size={18} /> },
    { id: 'timetable', label: 'Расписание', icon: <CalendarBlank size={18} /> },
    { id: 'marks', label: 'Оценки', icon: <ChartLineUp size={18} /> },
    { id: 'appearance', label: 'Внешний вид', icon: <Palette size={18} weight={section === 'appearance' ? 'fill' : 'regular'} /> },
    { id: 'study', label: 'Обучение', icon: <Books size={18} /> },
    { id: 'sync', label: 'Синхронизация', icon: <ShieldCheck size={18} /> },
    { id: 'updates', label: 'Обновление', icon: <ArrowCircleDown size={18} /> },
  ];

  const sectionTitle = navItems.find((i) => i.id === section)?.label ?? 'Настройки';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="evolved-modal-shell" onClick={(e) => e.stopPropagation()}>
        <aside className="modal-sidebar">
          <div className="modal-sidebar-title">Настройки</div>
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`modal-nav-btn ${section === item.id ? 'active' : ''}`}
              onClick={() => setSection(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </aside>

        <section className="modal-content-pane">
          <div className="modal-pane-header">
            <h3 className="modal-pane-title">{sectionTitle}</h3>
            <button className="btn" style={{ padding: 7 }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>

          {section === 'appearance' && (
            <>
              <div className="modal-group-card">
                <button
                  type="button"
                  className="modal-row"
                  style={{ width: '100%', border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left' }}
                  onClick={cycleTheme}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Palette size={20} color="#5856D6" />
                    <span className="modal-row-title">Тема интерфейса</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-text-secondary)', fontSize: '0.88rem' }}>
                    <span>{getThemeDisplayLabel(settings.theme)}</span>
                    <CaretRight size={14} />
                  </div>
                </button>
              </div>

              <div className="modal-group-card">
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Раздельные цвета для тем</div>
                    <div className="modal-row-sub">Настроить разные акценты для светлой и тёмной темы</div>
                  </div>
                  <IosToggle
                    checked={accent.separateThemeColors}
                    onChange={(v) => updateAccent({ separateThemeColors: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Градиент</div>
                    <div className="modal-row-sub">Использовать плавный перелив цветов</div>
                  </div>
                  <IosToggle
                    checked={accent.useGradient}
                    onChange={(v) => updateAccent({ useGradient: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">3 цвета</div>
                    <div className="modal-row-sub">Создать градиент из трёх оттенков</div>
                  </div>
                  <IosToggle
                    checked={accent.threeColors}
                    onChange={(v) => updateAccent({ threeColors: v })}
                  />
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Эффект стекла</div>
                    <div className="modal-row-sub">Размытие для капсул и кнопок</div>
                  </div>
                  <IosToggle
                    checked={settings.glassmorphism}
                    onChange={(v) => onUpdateSettings({ glassmorphism: v })}
                  />
                </div>
              </div>

              <div className="modal-group-card" style={{ padding: '14px 16px 8px' }}>
                {accent.separateThemeColors && (
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}>
                    <div className="segmented-capsule" style={{ padding: 3, background: 'var(--color-highlight)', boxShadow: 'none', width: 240 }}>
                      <button
                        type="button"
                        className={`segment-btn ${paletteTarget === 'light' ? 'active' : ''}`}
                        style={{ padding: '6px 12px', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                        onClick={() => setPaletteTarget('light')}
                      >
                        <Sun size={15} /> Светлая
                      </button>
                      <button
                        type="button"
                        className={`segment-btn ${paletteTarget === 'dark' ? 'active' : ''}`}
                        style={{ padding: '6px 12px', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                        onClick={() => setPaletteTarget('dark')}
                      >
                        <MoonStars size={15} /> Ночная
                      </button>
                    </div>
                  </div>
                )}

                <div className="color-grid-6x10">
                  {PALETTE_COLORS.map((hex) => {
                    const activeIndex = activeColors
                      .slice(0, maxSlots)
                      .findIndex((c) => c.toLowerCase() === hex.toLowerCase());
                    return (
                      <button
                        key={hex}
                        type="button"
                        className={`color-swatch-btn ${activeIndex >= 0 ? 'selected' : ''}`}
                        style={{ background: hex }}
                        onClick={() => handlePickColor(hex)}
                        title={hex}
                      >
                        {activeIndex >= 0 ? activeIndex + 1 : ''}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="modal-row"
                  style={{ width: '100%', border: 'none', borderTop: '1px solid var(--color-divider)', background: 'transparent', cursor: 'pointer', textAlign: 'left', marginTop: 6 }}
                  onClick={handleRandomizeColors}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <DiceFive size={19} color="var(--color-text-secondary)" />
                    <span className="modal-row-title">Случайные цвета</span>
                  </div>
                  <CaretRight size={14} color="var(--color-text-secondary)" />
                </button>
              </div>
            </>
          )}

          {section === 'general' && (
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Тема интерфейса</div>
                  <div className="modal-row-sub">Автоматически следует системной теме устройства</div>
                </div>
                <button className="btn" onClick={cycleTheme}>{getThemeDisplayLabel(settings.theme)}</button>
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Компактный режим</div>
                  <div className="modal-row-sub">Уменьшает отступы в таблицах и списках</div>
                </div>
                <IosToggle
                  checked={settings.compactMode}
                  onChange={(v) => onUpdateSettings({ compactMode: v })}
                />
              </div>
            </div>
          )}

          {section === 'timetable' && (
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Затемнять прошедшие пары</div>
                  <div className="modal-row-sub">Снижает яркость уже закончившихся занятий</div>
                </div>
                <IosToggle
                  checked={settings.dimPastPairs}
                  onChange={(v) => onUpdateSettings({ dimPastPairs: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Показывать «Окна» между парами</div>
                  <div className="modal-row-sub">Капсула «Окно: 1 пара» и индикатор текущего времени</div>
                </div>
                <IosToggle
                  checked={settings.showWindows}
                  onChange={(v) => onUpdateSettings({ showWindows: v })}
                />
              </div>
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Объединять выходные дни</div>
                  <div className="modal-row-sub">Схлопывает подряд идущие выходные в одну карточку</div>
                </div>
                <IosToggle
                  checked={settings.mergeDaysOff}
                  onChange={(v) => onUpdateSettings({ mergeDaysOff: v })}
                />
              </div>
            </div>
          )}

          {section === 'marks' && (
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Показывать бейджи GPA</div>
                  <div className="modal-row-sub">Средний балл в заголовке каждого семестра</div>
                </div>
                <IosToggle
                  checked={settings.showGpaBadges}
                  onChange={(v) => onUpdateSettings({ showGpaBadges: v })}
                />
              </div>
            </div>
          )}

          {section === 'study' && (
            <div className="modal-group-card" style={{ padding: 16 }}>
              <div className="modal-row-title" style={{ marginBottom: 6 }}>Быстрые подсказки ЕТИС EVOLVED</div>
              <div className="muted" style={{ lineHeight: 1.55 }}>
                • Нажмите на любую пару в расписании, чтобы добавить заметку, поставить напоминание или изменить данные пары.<br />
                • Нажмите <strong>Cmd / Ctrl + K</strong> для мгновенного поиска по парам, оценкам и дневнику.<br />
                • На смартфоне свайпайте расписание влево/вправо для переключения недель.
              </div>
            </div>
          )}

          {section === 'sync' && (
            <div className="modal-group-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--color-green)', fontWeight: 700 }}>
                <ShieldCheck size={19} />
                <span>Сквозное шифрование (AES-GCM-256)</span>
              </div>
              <div className="muted">
                Все заметки, дневник, свои пары, консультации, правки расписания и настройки шифруются на устройстве.
              </div>
              <input
                className="input"
                style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                type="password"
                placeholder="Секретная фраза для шифрования / расшифровки"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-gradient" onClick={handleEncrypt}>
                  <LockSimple size={15} /> Зашифровать
                </button>
                <button className="btn" onClick={handleDecrypt}>
                  <DownloadSimple size={15} /> Восстановить
                </button>
                {syncBlob && (
                  <button className="btn" onClick={copyBlob}>
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                  </button>
                )}
              </div>
              <textarea
                className="textarea"
                style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                rows={4}
                placeholder="Токен ETIS-E2EE-v1:..."
                value={syncBlob}
                onChange={(e) => setSyncBlob(e.target.value)}
              />
              {syncStatus && <div className="muted">{syncStatus}</div>}
            </div>
          )}

          {section === 'updates' && (
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">ЕТИС EVOLVED PWA</div>
                  <div className="modal-row-sub">Версия 1.0.0 · Автообновление Service Worker активно</div>
                </div>
                <span className="grade-badge g5">Актуально</span>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* ==================== PAIR MODAL (ТОЧНО КАК IMAGE 8!) ==================== */
interface PairModalProps {
  pair: IPair;
  existingNote?: DiaryNote;
  existingOverride?: PairOverride;
  onSaveNote: (text: string, dueDate: string, details?: string, carryOver?: boolean) => void;
  onDeleteNote: (id: string) => void;
  onSaveOverride: (override: PairOverride) => void;
  onResetOverride: () => void;
  onClose: () => void;
}

export function PairModal({
  pair,
  existingNote,
  existingOverride,
  onSaveNote,
  onDeleteNote,
  onSaveOverride,
  onResetOverride,
  onClose,
}: PairModalProps) {
  const [tab, setTab] = useState<'note' | 'reminder' | 'edit'>('note');
  const [noteText, setNoteText] = useState(existingNote?.text ?? '');
  const [noteDetails, setNoteDetails] = useState(existingNote?.details ?? '');
  const [carryOver, setCarryOver] = useState(Boolean(existingNote?.carryOver));
  const [reminderEnabled, setReminderEnabled] = useState(Boolean(existingNote?.dueDate));
  const [dueDate, setDueDate] = useState(
    existingNote?.dueDate && existingNote.dueDate.includes('-')
      ? existingNote.dueDate.slice(0, 10)
      : '',
  );
  const [dueTime, setDueTime] = useState(
    existingNote?.dueDate?.match(/\d{2}:\d{2}/)?.[0] ?? '18:00',
  );

  const [subject, setSubject] = useState(existingOverride?.subject ?? pair.subject);
  const [teacher, setTeacher] = useState(existingOverride?.teacher ?? pair.teacher);
  const [audience, setAudience] = useState(existingOverride?.audience ?? pair.audience);
  const [timeStart, setTimeStart] = useState(existingOverride?.timeStart ?? pair.timeStart);
  const [timeEnd, setTimeEnd] = useState(existingOverride?.timeEnd ?? pair.timeEnd);

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim() && !noteDetails.trim()) return;
    const due = reminderEnabled && dueDate ? `${dueDate} ${dueTime}` : 'К ближайшей паре';
    onSaveNote(noteText.trim() || 'Заметка к паре', due, noteDetails.trim(), carryOver);
    onClose();
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveOverride({
      subject: subject.trim() || pair.subject,
      teacher: teacher.trim(),
      audience: audience.trim(),
      timeStart,
      timeEnd,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 620, padding: 22 }} onClick={(e) => e.stopPropagation()}>
        {/* Точно как Image 8: сразу верхняя капсула [Заметка | Напоминание | Настройки] */}
        <div className="segmented-capsule" style={{ marginBottom: 18 }}>
          <button className={`segment-btn ${tab === 'note' ? 'active' : ''}`} onClick={() => setTab('note')}>
            Заметка
          </button>
          {tab !== 'note' && tab !== 'reminder' && <span className="tab-sep" />}
          <button className={`segment-btn ${tab === 'reminder' ? 'active' : ''}`} onClick={() => setTab('reminder')}>
            Напоминание
          </button>
          {tab !== 'reminder' && tab !== 'edit' && <span className="tab-sep" />}
          <button className={`segment-btn ${tab === 'edit' ? 'active' : ''}`} onClick={() => setTab('edit')}>
            Настройки
          </button>
        </div>

        {tab === 'note' && (
          <form onSubmit={handleSaveNote} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <div className="pair-modal-label">ЧТО НУЖНО СДЕЛАТЬ:</div>
              <textarea
                className="pair-modal-textarea"
                rows={2}
                placeholder="Кратко о задании…"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <div className="pair-modal-label">САМО ЗАДАНИЕ:</div>
              <textarea
                className="pair-modal-textarea"
                rows={3}
                placeholder="Условия, номера задач, полезные ссылки..."
                value={noteDetails}
                onChange={(e) => setNoteDetails(e.target.value)}
              />
            </div>

            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">На следующую пару</div>
                  <div className="modal-row-sub">Перенести заметку к следующему занятию</div>
                </div>
                <IosToggle checked={carryOver} onChange={setCarryOver} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, marginTop: 4 }}>
              {existingNote && (
                <button
                  type="button"
                  className="btn btn-danger-solid"
                  onClick={() => {
                    onDeleteNote(existingNote.id);
                    onClose();
                  }}
                >
                  Удалить
                </button>
              )}
              <button type="submit" className="btn btn-gradient" style={{ padding: '9px 20px' }}>
                Сохранить
              </button>
            </div>
          </form>
        )}

        {tab === 'reminder' && (
          <form onSubmit={handleSaveNote} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="modal-group-card">
              <div className="modal-row">
                <div>
                  <div className="modal-row-title">Напомнить о паре</div>
                  <div className="modal-row-sub">Отобразится в колокольчике и разделе «Дневник»</div>
                </div>
                <IosToggle checked={reminderEnabled} onChange={setReminderEnabled} />
              </div>
            </div>

            <div>
              <div className="pair-modal-label">ТЕКСТ НАПОМИНАНИЯ:</div>
              <input
                className="input"
                placeholder="Например: сдать отчёт по лабораторной"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div className="pair-modal-label">ДАТА:</div>
                <input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
              <div>
                <div className="pair-modal-label">ВРЕМЯ:</div>
                <input className="input" type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              <button type="button" className="btn" onClick={onClose}>Закрыть</button>
              <button type="submit" className="btn btn-gradient" style={{ padding: '9px 20px' }}>
                Сохранить
              </button>
            </div>
          </form>
        )}

        {tab === 'edit' && (
          <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <div className="pair-modal-label">НАЗВАНИЕ ПРЕДМЕТА:</div>
              <input className="input" placeholder="Название предмета" value={subject} onChange={(e) => setSubject(e.target.value)} required />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div className="pair-modal-label">АУДИТОРИЯ:</div>
                <input className="input" placeholder="Напр. 309/2" value={audience} onChange={(e) => setAudience(e.target.value)} />
              </div>
              <div>
                <div className="pair-modal-label">ПРЕПОДАВАТЕЛЬ:</div>
                <input className="input" placeholder="ФИО преподавателя" value={teacher} onChange={(e) => setTeacher(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div className="pair-modal-label">НАЧАЛО:</div>
                <input className="input" type="time" value={timeStart} onChange={(e) => setTimeStart(e.target.value)} />
              </div>
              <div>
                <div className="pair-modal-label">ОКОНЧАНИЕ:</div>
                <input className="input" type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              {existingOverride && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    onResetOverride();
                    onClose();
                  }}
                >
                  <ArrowCounterClockwise size={15} /> Сбросить
                </button>
              )}
              <button type="submit" className="btn btn-gradient" style={{ padding: '9px 20px' }}>
                Сохранить
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ==================== CUSTOM PAIR MODAL ==================== */
interface CustomPairModalProps {
  onAdd: (item: CustomPairItem) => void;
  onClose: () => void;
}

const WEEKDAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

export function CustomPairModal({ onAdd, onClose }: CustomPairModalProps) {
  const [weekday, setWeekday] = useState('Вторник');
  const [subject, setSubject] = useState('');
  const [timeStart, setTimeStart] = useState('15:15');
  const [timeEnd, setTimeEnd] = useState('16:50');
  const [audience, setAudience] = useState('');
  const [teacher, setTeacher] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    const id = `custom-${crypto.randomUUID()}`;
    const pair: IPair = {
      id,
      position: 0,
      timeStart,
      timeEnd,
      subject: subject.trim(),
      type: 'custom',
      typeLabel: 'Своя пара',
      shortType: 'СВОЯ',
      teacher: teacher.trim() || 'Личное событие',
      audience: audience.trim() || 'Своя запись',
      building: '',
      isCustom: true,
      source: 'custom',
    };
    onAdd({ id, weekday, pair });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-panel" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="modal-header" style={{ marginBottom: 2 }}>
          <h3 className="modal-pane-title">Добавить свою пару</h3>
          <button type="button" className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        <select className="select" value={weekday} onChange={(e) => setWeekday(e.target.value)}>
          {WEEKDAYS.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>

        <input className="input" placeholder="Название пары или события" value={subject} onChange={(e) => setSubject(e.target.value)} required />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <input className="input" type="time" value={timeStart} onChange={(e) => setTimeStart(e.target.value)} />
          <input className="input" type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <input className="input" placeholder="Аудитория (напр. 309/2)" value={audience} onChange={(e) => setAudience(e.target.value)} />
          <input className="input" placeholder="Преподаватель / заметка" value={teacher} onChange={(e) => setTeacher(e.target.value)} />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button type="submit" className="btn btn-gradient">Добавить</button>
        </div>
      </form>
    </div>
  );
}

/* ==================== GLOBAL SEARCH MODAL ==================== */
interface GlobalSearchModalProps {
  items: { kind: string; title: string; subtitle: string; onSelect: () => void }[];
  onClose: () => void;
}

export function GlobalSearchModal({ items, onClose }: GlobalSearchModalProps) {
  const [q, setQ] = useState('');
  const norm = q.trim().toLowerCase();
  const filtered = norm
    ? items.filter((i) => i.title.toLowerCase().includes(norm) || i.subtitle.toLowerCase().includes(norm))
    : items.slice(0, 6);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="pill-search-box" style={{ height: 44 }}>
          <MagnifyingGlass size={17} color="var(--color-text-secondary)" />
          <input autoFocus placeholder="Поиск по парам, оценкам, заметкам, разделам…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button style={{ border: 'none', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer' }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-group-card" style={{ padding: 6, maxHeight: 340, overflowY: 'auto' }}>
          {filtered.length === 0 ? (
            <div className="muted" style={{ padding: 14, textAlign: 'center' }}>Ничего не найдено</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={idx}
                className="popover-item"
                style={{ justifyContent: 'space-between', padding: '10px 12px' }}
                onClick={() => {
                  item.onSelect();
                  onClose();
                }}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>{item.title}</div>
                  <div className="muted">{item.subtitle}</div>
                </div>
                <span className="grade-badge g4" style={{ fontSize: '0.72rem', height: 24 }}>{item.kind}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* ==================== NOTIFICATIONS MODAL ==================== */
interface NotificationsModalProps {
  notes: DiaryNote[];
  unreadMessages: number;
  onClose: () => void;
}

export function NotificationsModal({ notes, unreadMessages, onClose }: NotificationsModalProps) {
  const activeNotes = notes.filter((n) => !n.done);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Уведомления</h3>
          <button className="btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="modal-group-card">
          {unreadMessages > 0 && (
            <div className="modal-row">
              <div>
                <div className="modal-row-title">Новые сообщения в ЕТИС: {unreadMessages}</div>
                <div className="modal-row-sub">Проверьте папку «Сообщения»</div>
              </div>
            </div>
          )}

          {activeNotes.length > 0 ? (
            activeNotes.map((n) => (
              <div key={n.id} className="modal-row">
                <div>
                  <div className="modal-row-title">{n.subject}</div>
                  <div style={{ fontSize: '0.86rem', marginTop: 2 }}>{n.text}</div>
                  <div className="modal-row-sub">Напоминание: {n.dueDate}</div>
                </div>
              </div>
            ))
          ) : (
            <div className="modal-row muted">Активных напоминаний нет</div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ==================== LOGIN MODAL ==================== */
interface LoginModalProps {
  onLogin: (username: string, password: string) => Promise<void>;
  onClose: () => void;
}

export function LoginModal({ onLogin, onClose }: LoginModalProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await onLogin(username, password);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-panel" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Вход в ЕТИС ПГНИУ</h3>
          <button type="button" className="btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="muted">
          Логин и пароль отправляются на student.psu.ru через ваш прокси; сессия хранится в HttpOnly-cookie.
        </div>
        <input className="input" placeholder="Логин (фамилия / email)" value={username} onChange={(e) => setUsername(e.target.value)} required />
        <input className="input" type="password" placeholder="Пароль" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <div style={{ color: 'var(--color-red)', fontSize: '0.88rem' }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button type="submit" className="btn btn-gradient" disabled={loading}>
            {loading ? 'Входим…' : 'Войти'}
          </button>
        </div>
      </form>
    </div>
  );
}
