import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowSquareOut,
  CaretRight,
  Check,
  Clock,
  CloudArrowDown,
  CloudArrowUp,
  Copy,
  DownloadSimple,
  EnvelopeSimple,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  MagnifyingGlass,
  MapPin,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  ShareNetwork,
  Trash,
  UploadSimple,
  UserPlus,
  X,
} from '@phosphor-icons/react';
import type { IPair, ITimeTable, ITimeTableDay } from '@etis-pwa/core';
import { fetchExternalIcs } from '../api/client';
import type {
  ConsultationItem,
  CustomPairItem,
  ExternalCalendarSource,
  PairOverride,
  RebornSettings,
} from '../features/store';
import {
  exportTimetableToIcs,
  parseIcsCalendar,
  type ImportedCalendarEvent,
} from '../features/ics';
import { parseConsultationsDocx } from '../features/docx';
import { getConsultationPairsForDay } from '../features/consultationsSchedule';
import { BELL_SCHEDULES } from '../features/bellSchedule';
import { renderScheduleToPngBlob } from '../features/scheduleImage';
import { resolveTheme } from '../features/theme';
import { useCenterActiveTab } from '../features/centerActiveTab';

function IosSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`ios-toggle ${checked ? 'on' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span className="ios-toggle-knob" />
    </button>
  );
}

/* ==================== 1. КОНСУЛЬТАЦИИ (Reborn 2-col modal: ЕТИС / Создать / Вкладки кафедр) ==================== */
interface ConsultationsModalProps {
  timetable?: ITimeTable;
  consultations: ConsultationItem[];
  hiddenTabs: string[];
  onAdd: (item: Omit<ConsultationItem, 'id'>) => void;
  onAddMany: (items: Omit<ConsultationItem, 'id'>[]) => void;
  onUpdate: (id: string, patch: Partial<Omit<ConsultationItem, 'id'>>) => void;
  onDelete: (id: string) => void;
  onRenameTab: (oldName: string, newName: string) => void;
  onDeleteTab: (tabName: string) => void;
  onToggleTabVisible: (tabName: string, visible: boolean) => void;
  onOpenAnnounces?: () => void;
  onClose: () => void;
}

const DEFAULT_TAB_NAME = 'Мой список';
const CONS_EMPTY_TABS_KEY = 'etis_cons_empty_tabs_v1';

function readStoredEmptyTabs(): string[] {
  try {
    const raw = localStorage.getItem(CONS_EMPTY_TABS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function getConcreteScheduleSlots(schedule: string): string[] {
  if (!schedule) return [];
  return schedule
    .split(/\s*;\s*/)
    .map((s) => s.trim())
    .filter((slot) => {
      if (!slot) return false;
      if (/^по\s+(договор[её]нности|электронной\s+почте|эл\.?\s*почте)$/i.test(slot)) return false;
      if (/консультац\w*\s+(по|строго)|предварительн\w*\s+запис|эл\.?\s*почт|@/i.test(slot)) {
        return /\d{1,2}[:.]\d{2}/.test(slot);
      }
      return true;
    });
}

export function ConsultationsModal({
  timetable,
  consultations,
  hiddenTabs,
  onAdd,
  onAddMany,
  onUpdate,
  onDelete,
  onRenameTab,
  onDeleteTab,
  onToggleTabVisible,
  onOpenAnnounces,
  onClose,
}: ConsultationsModalProps) {
  const [emptyTabs, setEmptyTabs] = useState<string[]>(() => readStoredEmptyTabs());
  const [manualListOpen, setManualListOpen] = useState(false);
  const [manualListName, setManualListName] = useState('');

  const persistEmptyTabs = (next: string[]) => {
    setEmptyTabs(next);
    try {
      localStorage.setItem(CONS_EMPTY_TABS_KEY, JSON.stringify(next));
    } catch {
      // silent
    }
  };

  const tabs = useMemo(() => {
    const names = new Set<string>(emptyTabs);
    for (const c of consultations) {
      names.add(c.tabName?.trim() || DEFAULT_TAB_NAME);
    }
    return Array.from(names);
  }, [consultations, emptyTabs]);

  const [activeView, setActiveView] = useState<'etis' | 'create' | string>(() =>
    tabs.length > 0 ? tabs[0] : 'etis',
  );
  const [mobileAtRoot, setMobileAtRoot] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 960 : false,
  );
  const [search, setSearch] = useState('');

  // Импорт DOCX и создание вкладки
  const [docxMsg, setDocxMsg] = useState<string | null>(null);
  const [docxError, setDocxError] = useState<string | null>(null);
  const [parsingDocx, setParsingDocx] = useState(false);
  const [newTabTitle, setNewTabTitle] = useState('');

  // Форма добавления / редактирования преподавателя внутри вкладки
  const [teacherFormOpen, setTeacherFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [teacher, setTeacher] = useState('');
  const [department, setDepartment] = useState('');
  const [schedule, setSchedule] = useState('');
  const [room, setRoom] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');

  // Переименование вкладки
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  // Если текущая вкладка была удалена — возвращаемся в 'etis' или первую вкладку
  useEffect(() => {
    if (activeView !== 'etis' && activeView !== 'create' && !tabs.includes(activeView)) {
      setActiveView(tabs[0] ?? 'etis');
    }
  }, [tabs, activeView]);

  const etisConsultations = useMemo(() => {
    if (!timetable) return [];
    const list: { day: string; time: string; subject: string; teacher: string; audience: string }[] = [];
    for (const day of timetable.days) {
      for (const p of day.pairs) {
        const isCons =
          p.shortType.toLowerCase().includes('конс') ||
          p.typeLabel.toLowerCase().includes('консульт') ||
          p.subject.toLowerCase().includes('консультац');
        if (isCons) {
          list.push({
            day: `${day.weekday}, ${day.dateLabel}`,
            time: `${p.timeStart}–${p.timeEnd}`,
            subject: p.subject,
            teacher: p.teacher,
            audience: p.audience,
          });
        }
      }
    }
    return list;
  }, [timetable]);

  const activeTabItems = useMemo(() => {
    if (activeView === 'etis' || activeView === 'create') return [];
    const q = search.trim().toLowerCase();
    const tabVisible = !hiddenTabs.includes(activeView);
    const filtered = consultations
      .filter((c) => (c.tabName?.trim() || DEFAULT_TAB_NAME) === activeView)
      .filter((c) => {
        if (!q) return true;
        return (
          c.teacher.toLowerCase().includes(q) ||
          c.department.toLowerCase().includes(q) ||
          c.schedule.toLowerCase().includes(q) ||
          c.room.toLowerCase().includes(q) ||
          (c.email ?? '').toLowerCase().includes(q)
        );
      });
    if (!tabVisible) return filtered;
    return filtered.slice().sort((a, b) => Number(b.isActive === true) - Number(a.isActive === true));
  }, [consultations, activeView, search, hiddenTabs]);

  const processDocxSelectedFile = async (file: File) => {
    setParsingDocx(true);
    setDocxMsg(null);
    setDocxError(null);
    try {
      const parsed = await parseConsultationsDocx(file);
      if (parsed.length === 0) {
        setDocxError(`В файле «${file.name}» не удалось распознать строки с расписанием консультаций.`);
      } else {
        const cleanFileName = file.name.replace(/\.docx$/i, '').replace(/[_]+/g, ' ').trim();
        const targetTab = newTabTitle.trim() || cleanFileName || `График ${new Date().getFullYear()}`;
        onAddMany(parsed.map((item) => ({ ...item, tabName: targetTab })));
        setNewTabTitle('');
        setDocxMsg(`Добавлено преподавателей: ${parsed.length} во вкладку «${targetTab}».`);
        setActiveView(targetTab);
        setMobileAtRoot(false);
      }
    } catch (err) {
      setDocxError(err instanceof Error ? err.message : 'Ошибка чтения .docx файла');
    } finally {
      setParsingDocx(false);
    }
  };

  const handleDocxFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processDocxSelectedFile(file);
  };

  const [docxDragging, setDocxDragging] = useState(false);

  const openAddTeacher = (tabName?: string) => {
    setEditingId(null);
    setTeacher('');
    setDepartment('');
    setSchedule('');
    setRoom('');
    setEmail('');
    setNote('');
    if (tabName) setActiveView(tabName);
    setTeacherFormOpen(true);
  };

  const openEditTeacher = (c: ConsultationItem) => {
    setEditingId(c.id);
    setTeacher(c.teacher);
    setDepartment(c.department);
    setSchedule(c.schedule);
    setRoom(c.room);
    setEmail(c.email ?? '');
    setNote(c.note ?? '');
    setTeacherFormOpen(true);
  };

  const submitTeacher = (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacher.trim() || !schedule.trim()) return;
    const targetTab =
      activeView !== 'etis' && activeView !== 'create'
        ? activeView
        : newTabTitle.trim() || DEFAULT_TAB_NAME;

    if (editingId) {
      onUpdate(editingId, {
        teacher: teacher.trim(),
        department: department.trim() || 'Преподаватель кафедры',
        schedule: schedule.trim(),
        room: room.trim(),
        email: email.trim() || undefined,
        note: note.trim() || undefined,
      });
    } else {
      onAdd({
        tabName: targetTab,
        teacher: teacher.trim(),
        department: department.trim() || 'Преподаватель кафедры',
        schedule: schedule.trim(),
        room: room.trim(),
        email: email.trim() || undefined,
        note: note.trim() || undefined,
      });
      setActiveView(targetTab);
    }
    setTeacherFormOpen(false);
    setEditingId(null);
  };

  const isCustomTab = activeView !== 'etis' && activeView !== 'create';
  const isTabVisible = isCustomTab ? !hiddenTabs.includes(activeView) : false;

  const paneTitle =
    activeView === 'etis'
      ? 'Расписание ЕТИС'
      : activeView === 'create'
        ? 'Добавить / Создать'
        : activeView;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`evolved-modal-shell ${mobileAtRoot ? 'mobile-at-root' : 'mobile-in-detail'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-handle modal-sheet-handle" />

        <aside className="modal-sidebar">
          <div className="modal-sidebar-head-row">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={onClose}
                title="Назад"
              >
                <ArrowLeft size={21} />
              </button>
              <div className="modal-sidebar-title">Консультации</div>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-only"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>

          <div className="modal-sidebar-list">
            <button
              type="button"
              className={`modal-nav-btn ${activeView === 'etis' ? 'active' : ''}`}
              onClick={() => {
                setActiveView('etis');
                setTeacherFormOpen(false);
                setRenaming(false);
                setMobileAtRoot(false);
              }}
            >
              <span className="modal-nav-icon">
                <GraduationCap size={20} weight={activeView === 'etis' ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Расписание ЕТИС</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>

            <button
              type="button"
              className={`modal-nav-btn ${activeView === 'create' ? 'active' : ''}`}
              onClick={() => {
                setActiveView('create');
                setTeacherFormOpen(false);
                setRenaming(false);
                setMobileAtRoot(false);
              }}
            >
              <span className="modal-nav-icon">
                <UploadSimple size={20} weight={activeView === 'create' ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Добавить / Создать</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>

            {tabs.map((tabName) => {
              const active = activeView === tabName;
              return (
                <button
                  key={tabName}
                  type="button"
                  className={`modal-nav-btn ${active ? 'active' : ''}`}
                  onClick={() => {
                    setActiveView(tabName);
                    setTeacherFormOpen(false);
                    setRenaming(false);
                    setSearch('');
                    setMobileAtRoot(false);
                  }}
                >
                  <span className="modal-nav-icon">
                    <FileText size={20} weight={active ? 'fill' : 'regular'} />
                  </span>
                  <span className="modal-nav-label">{tabName}</span>
                  <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
                </button>
              );
            })}
          </div>
        </aside>

        <section className="modal-content-pane">
          <div className="modal-pane-header">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={() => setMobileAtRoot(true)}
                title="Назад к разделам"
              >
                <ArrowLeft size={21} />
              </button>
              <h3 className="modal-pane-title">{paneTitle}</h3>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-close"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>

          {activeView === 'etis' && (
            <div className="modal-group-card">
              {etisConsultations.length === 0 ? (
                <div className="modal-row muted" style={{ padding: '20px 18px' }}>
                  На выбранной неделе в официальном расписании ЕТИС консультаций нет. Вы можете загрузить график кафедры (.docx) во вкладке «Добавить / Создать».
                </div>
              ) : (
                etisConsultations.map((item, idx) => (
                  <div key={`${item.subject}-${idx}`} className="modal-row">
                    <div>
                      <div className="modal-row-title">{item.teacher || item.subject}</div>
                      <div className="modal-row-sub">
                        {item.day} · {item.time}
                        {item.audience ? ` · ${item.audience}` : ''}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeView === 'create' && (
            <>
              {/* Создание собственного пустого списка (как в ЕТИС REBORN) */}
              <div className="modal-group-card">
                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => setManualListOpen((v) => !v)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <span
                      className="data-icon-box"
                      style={{
                        background: 'var(--color-accent-active)',
                        color: 'var(--color-accent-primary)',
                      }}
                    >
                      <Plus size={20} weight="bold" />
                    </span>
                    <div>
                      <div className="modal-row-title">Создать список вручную</div>
                      <div className="modal-row-sub">Создать вкладку и добавить своих преподавателей</div>
                    </div>
                  </div>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </button>

                {manualListOpen && (
                  <form
                    className="modal-row"
                    style={{ gap: 8 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = manualListName.trim() || `Мой список ${tabs.length + 1}`;
                      if (!tabs.includes(trimmed)) {
                        persistEmptyTabs([...emptyTabs, trimmed]);
                      }
                      setManualListName('');
                      setManualListOpen(false);
                      setActiveView(trimmed);
                      setMobileAtRoot(false);
                    }}
                  >
                    <input
                      className="input"
                      style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                      placeholder="Название вкладки (напр. Кафедра ПМИ)"
                      value={manualListName}
                      onChange={(e) => setManualListName(e.target.value)}
                      autoFocus
                    />
                    <button type="submit" className="btn btn-gradient" style={{ flexShrink: 0 }}>
                      Создать
                    </button>
                  </form>
                )}
              </div>

              <div className="modal-group-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="modal-row-title" style={{ fontSize: '1.02rem' }}>
                  Загрузка файла .docx
                </div>
                <div className="modal-row-sub" style={{ lineHeight: 1.55, margin: 0 }}>
                  Зайдите в{' '}
                  <a
                    href="https://student.psu.ru/pls/stu_cus_et/stu_ann.announces"
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--color-accent-primary)', fontWeight: 800, textDecoration: 'none' }}
                    onClick={(e) => {
                      if (onOpenAnnounces) {
                        e.preventDefault();
                        onOpenAnnounces();
                      }
                    }}
                  >
                    Объявления
                  </a>
                  , впишите в поиск{' '}
                  <button
                    type="button"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      color: 'var(--color-text-primary)',
                      font: 'inherit',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                    title="Нажмите, чтобы скопировать слово «консультаций»"
                    onClick={() => {
                      void navigator.clipboard?.writeText('консультаций').catch(() => {});
                      setDocxMsg('Слово «консультаций» скопировано в буфер обмена');
                    }}
                  >
                    &quot;консультаций&quot;
                  </button>
                  , нажмите &quot;В расписание&quot;, либо скачайте DOCX-файл и перетащите в поле ниже:
                </div>

                <label
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    padding: '32px 18px',
                    borderRadius: 18,
                    border: `2px dashed ${docxDragging ? 'var(--color-accent-primary)' : 'color-mix(in srgb, var(--color-accent-primary) 55%, transparent)'}`,
                    background: docxDragging ? 'var(--color-accent-active)' : 'var(--color-highlight)',
                    textAlign: 'center',
                    cursor: parsingDocx ? 'wait' : 'pointer',
                    transition: 'border-color 0.16s ease, background 0.16s ease',
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!docxDragging) setDocxDragging(true);
                  }}
                  onDragLeave={() => setDocxDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDocxDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void processDocxSelectedFile(file);
                  }}
                >
                  <CloudArrowUp size={40} color="var(--color-accent-primary)" weight="regular" />
                  <div style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                    {parsingDocx ? 'Распознаём файл…' : 'Нажмите или перетащите файл сюда'}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                    Поддерживаются файлы .docx
                  </div>
                  <input type="file" accept=".docx" hidden disabled={parsingDocx} onChange={handleDocxFile} />
                </label>

                {docxMsg && (
                  <div style={{ color: 'var(--color-green)', fontSize: '0.86rem', fontWeight: 600 }}>
                    {docxMsg}
                  </div>
                )}
                {docxError && (
                  <div style={{ color: 'var(--color-red)', fontSize: '0.86rem' }}>
                    {docxError}
                  </div>
                )}
              </div>
            </>
          )}

          {isCustomTab && (
            <>
              <div className="modal-group-card">
                <div className="modal-row">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span className="modal-row-title">Отображать в расписании</span>
                    {isTabVisible && activeTabItems.length > 0 && (
                      <span className="modal-row-sub">
                        Выберите преподавателей ниже (выбрано:{' '}
                        {activeTabItems.filter((item) => item.isActive === true).length})
                      </span>
                    )}
                  </div>
                  <IosSwitch
                    checked={isTabVisible}
                    onChange={(v) => onToggleTabVisible(activeView, v)}
                  />
                </div>

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => openAddTeacher(activeView)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <UserPlus size={19} color="var(--color-accent-primary)" />
                    <span className="modal-row-title">Добавить преподавателя</span>
                  </div>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </button>

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => {
                    setRenameDraft(activeView);
                    setRenaming((v) => !v);
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <PencilSimple size={19} color="var(--color-text-secondary)" />
                    <span className="modal-row-title">Переименовать вкладку</span>
                  </div>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </button>

                {renaming && (
                  <div className="modal-row" style={{ gap: 8 }}>
                    <input
                      className="input"
                      style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      placeholder="Новое название вкладки"
                      autoFocus
                    />
                    <button
                      type="button"
                      className="btn btn-gradient"
                      onClick={() => {
                        const trimmed = renameDraft.trim();
                        if (trimmed && trimmed !== activeView) {
                          onRenameTab(activeView, trimmed);
                          if (emptyTabs.includes(activeView)) {
                            persistEmptyTabs(emptyTabs.map((t) => (t === activeView ? trimmed : t)));
                          }
                          setActiveView(trimmed);
                        }
                        setRenaming(false);
                      }}
                    >
                      OK
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => {
                    if (window.confirm(`Удалить вкладку «${activeView}» со всеми преподавателями?`)) {
                      onDeleteTab(activeView);
                      if (emptyTabs.includes(activeView)) {
                        persistEmptyTabs(emptyTabs.filter((t) => t !== activeView));
                      }
                      setActiveView('etis');
                    }
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Trash size={19} color="var(--color-red)" />
                    <span className="modal-row-title" style={{ color: 'var(--color-red)' }}>
                      Удалить вкладку
                    </span>
                  </div>
                </button>
              </div>

              {teacherFormOpen && (
                <form
                  className="modal-group-card"
                  onSubmit={submitTeacher}
                  style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}
                >
                  <div className="modal-row-title">
                    {editingId ? 'Редактировать преподавателя' : 'Новый преподаватель'}
                  </div>
                  <div className="reborn-cp-row-2">
                    <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                      <input
                        placeholder="ФИО преподавателя *"
                        value={teacher}
                        onChange={(e) => setTeacher(e.target.value)}
                        required
                        autoFocus
                      />
                    </div>
                    <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                      <input
                        placeholder="Должность / степень"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="reborn-cp-row-2">
                    <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                      <input
                        placeholder="Время (напр. Вторник 17:00-18:00) *"
                        value={schedule}
                        onChange={(e) => setSchedule(e.target.value)}
                        required
                      />
                    </div>
                    <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                      <input
                        placeholder="Аудитория (напр. ауд. 302/8)"
                        value={room}
                        onChange={(e) => setRoom(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="reborn-cp-row-2">
                    <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                      <input
                        placeholder="Email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                    <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                      <input
                        placeholder="Примечание"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setTeacherFormOpen(false);
                        setEditingId(null);
                      }}
                    >
                      Отмена
                    </button>
                    <button type="submit" className="btn btn-gradient">
                      {editingId ? 'Сохранить' : 'Добавить'}
                    </button>
                  </div>
                </form>
              )}

              <div className="pill-search-box">
                <MagnifyingGlass size={18} color="var(--color-text-secondary)" />
                <input
                  placeholder="Поиск преподавателя..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              {activeTabItems.length === 0 ? (
                <div className="cons-teacher-card muted" style={{ textAlign: 'center', padding: 26 }}>
                  {search.trim()
                    ? 'Ничего не найдено'
                    : 'В этом списке пока нет преподавателей. Нажмите «Добавить преподавателя» выше.'}
                </div>
              ) : (
                <div className="cons-cards-list">
                  {activeTabItems.map((c) => {
                    const scheduleSlots = getConcreteScheduleSlots(c.schedule);
                    const isTeacherActive = c.isActive === true;
                    const cardOpacity = !isTabVisible || isTeacherActive ? 1 : 0.48;
                    return (
                      <article
                        key={c.id}
                        className="cons-teacher-card"
                        style={{
                          opacity: cardOpacity,
                          transition: 'opacity 0.2s ease',
                          cursor: isTabVisible ? 'pointer' : undefined,
                        }}
                        onClick={(e) => {
                          if (!isTabVisible) return;
                          const target = e.target as HTMLElement | null;
                          if (target?.closest('button, a, input, label')) return;
                          onUpdate(c.id, { isActive: !isTeacherActive });
                        }}
                      >
                        <div className="cons-card-top">
                          <div style={{ minWidth: 0 }}>
                            <div className="cons-teacher-name">{c.teacher}</div>
                            {c.department && <div className="cons-teacher-dept">{c.department}</div>}
                          </div>
                          <div className="cons-card-actions">
                            <button
                              type="button"
                              className="cons-icon-btn"
                              title="Редактировать"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditTeacher(c);
                              }}
                            >
                              <PencilSimple size={17} />
                            </button>
                            <button
                              type="button"
                              className="cons-icon-btn danger"
                              title="Удалить"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDelete(c.id);
                              }}
                            >
                              <Trash size={17} />
                            </button>
                            {isTabVisible && (
                              <div style={{ marginLeft: 4, display: 'inline-flex', alignItems: 'center' }}>
                                <IosSwitch
                                  checked={isTeacherActive}
                                  onChange={(v) => onUpdate(c.id, { isActive: v })}
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        {scheduleSlots.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {scheduleSlots.map((slot, sIdx) => (
                              <span key={sIdx} className="cons-time-pill">
                                {slot}
                              </span>
                            ))}
                          </div>
                        )}

                        {(c.room || c.email) && (
                          <div className="cons-meta-list">
                            {c.room && (
                              <div className="cons-meta-row">
                                <MapPin size={15} />
                                <span>{c.room}</span>
                              </div>
                            )}
                            {c.email && (
                              <div className="cons-meta-row">
                                <EnvelopeSimple size={15} />
                                <a href={`mailto:${c.email}`}>{c.email}</a>
                              </div>
                            )}
                          </div>
                        )}

                        {c.note && <div className="cons-note-box">{c.note}</div>}
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/* ==================== 2. СИНХРОНИЗАЦИЯ КАЛЕНДАРЕЙ (Reborn 2-col: Экспорт / Импорт webcal) ==================== */
interface CalendarSyncModalProps {
  timetable: ITimeTable;
  existingCount: number;
  externalCalendars: ExternalCalendarSource[];
  onImport: (events: ImportedCalendarEvent[]) => void;
  onAddCalendarUrl: (source: ExternalCalendarSource, events: ImportedCalendarEvent[]) => void;
  onRemoveCalendarUrl: (sourceId: string) => void;
  onClear: () => void;
  onClose: () => void;
}

const CAL_DOT_COLORS = ['#00B4D8', '#FF2D55', '#5856D6', '#34C759', '#FF9500', '#AF52DE'];

function formatShortCalUrl(url: string): string {
  if (url.length <= 36) return url;
  return `${url.slice(0, 22)}...${url.slice(-9)}`;
}

export function CalendarSyncModal({
  timetable,
  existingCount,
  externalCalendars,
  onAddCalendarUrl,
  onRemoveCalendarUrl,
  onClear,
  onClose,
}: CalendarSyncModalProps) {
  const [section, setSection] = useState<'export' | 'import'>('export');
  const [mobileAtRoot, setMobileAtRoot] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 960 : false,
  );
  const [urlInput, setUrlInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedIcal, setCopiedIcal] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDownloadIcs = () => {
    const content = exportTimetableToIcs(timetable);
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `etis-week-${timetable.week}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    setError(null);
    setStatus(`Скачан файл etis-week-${timetable.week}.ics — откройте его в Apple, Google или Outlook Calendar.`);
  };

  const handleCopyIcalLink = async () => {
    if (!timetable.icalUrl) return;
    try {
      await navigator.clipboard.writeText(timetable.icalUrl);
      setCopiedIcal(true);
      setError(null);
      window.setTimeout(() => setCopiedIcal(false), 2000);
    } catch {
      setError('Не удалось скопировать ссылку');
    }
  };

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const icsText = await fetchExternalIcs(raw);
      const parsed = parseIcsCalendar(icsText);
      const color = CAL_DOT_COLORS[externalCalendars.length % CAL_DOT_COLORS.length];
      const source: ExternalCalendarSource = {
        id: crypto.randomUUID(),
        url: raw,
        color,
        count: parsed.length,
      };
      onAddCalendarUrl(source, parsed);
      setUrlInput('');
      setStatus(
        parsed.length > 0
          ? `Календарь подключён — добавлено событий: ${parsed.length}.`
          : 'Календарь подключён, но активных событий VEVENT пока не найдено.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить календарь по ссылке');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`evolved-modal-shell ${mobileAtRoot ? 'mobile-at-root' : 'mobile-in-detail'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-handle modal-sheet-handle" />

        <aside className="modal-sidebar">
          <div className="modal-sidebar-head-row">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={onClose}
                title="Назад"
              >
                <ArrowLeft size={21} />
              </button>
              <div className="modal-sidebar-title">Синхронизация</div>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-only"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>

          <div className="modal-sidebar-list">
            <button
              type="button"
              className={`modal-nav-btn ${section === 'export' ? 'active' : ''}`}
              onClick={() => {
                setSection('export');
                setMobileAtRoot(false);
              }}
            >
              <span className="modal-nav-icon">
                <CloudArrowUp size={20} weight={section === 'export' ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Экспорт (Из ЕТИС)</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>

            <button
              type="button"
              className={`modal-nav-btn ${section === 'import' ? 'active' : ''}`}
              onClick={() => {
                setSection('import');
                setMobileAtRoot(false);
              }}
            >
              <span className="modal-nav-icon">
                <CloudArrowDown size={20} weight={section === 'import' ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Импорт (В ЕТИС)</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>
          </div>
        </aside>

        <section className="modal-content-pane">
          <div className="modal-pane-header">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={() => setMobileAtRoot(true)}
                title="Назад"
              >
                <ArrowLeft size={21} />
              </button>
              <h3 className="modal-pane-title">
                {section === 'export' ? 'Экспорт в календарь' : 'Импорт из календаря'}
              </h3>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-close"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>

          {section === 'export' && (
            <>
              <div className="cal-info-card">
                <div className="cal-info-title">
                  Чтобы подключить расписание к сервисам календарей (Google, iOS, Яндекс):
                </div>
                <div
                  className="cal-info-sub"
                  style={{ marginTop: 10, color: 'var(--color-text-primary)', lineHeight: 1.55 }}
                >
                  1. Нажмите &quot;Скопировать ссылку&quot;.
                  <br />
                  2. В настройках вашего календаря найдите &quot;Добавить по URL&quot; или &quot;Подписаться&quot;.
                  <br />
                  3. Вставьте ссылку и сохраните.{' '}
                  <span style={{ color: 'var(--color-text-secondary)' }}>
                    Синхронизация может занимать до 24 часов на стороне вашего календаря.
                  </span>
                </div>
              </div>

              <div className="modal-group-card">
                {timetable.icalUrl ? (
                  <>
                    <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                      <div className="modal-row-title">Ссылка iCalendar из ЕТИС</div>
                      <div
                        className="modal-row-sub"
                        style={{ fontFamily: 'monospace', wordBreak: 'break-all' }}
                      >
                        {timetable.icalUrl}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="modal-row modal-row-clickable"
                      onClick={() => void handleCopyIcalLink()}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        {copiedIcal ? (
                          <Check size={19} color="var(--color-green)" weight="bold" />
                        ) : (
                          <Copy size={19} color="var(--color-accent-primary)" />
                        )}
                        <span
                          className="modal-row-title"
                          style={copiedIcal ? { color: 'var(--color-green)' } : undefined}
                        >
                          {copiedIcal ? 'Скопировано!' : 'Скопировать ссылку'}
                        </span>
                      </div>
                      <CaretRight size={16} color="var(--color-text-secondary)" />
                    </button>
                  </>
                ) : (
                  <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                    <div className="modal-row-title">Ссылка iCalendar в ЕТИС не найдена</div>
                    <div className="modal-row-sub">
                      Активируйте экспорт календаря в разделе «Синхронизация календаря» на student.psu.ru, либо скачайте расписание недели в .ics ниже.
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={handleDownloadIcs}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <DownloadSimple size={19} color="var(--color-text-secondary)" />
                    <span className="modal-row-title">Скачать текущую неделю (.ics)</span>
                  </div>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </button>
              </div>
            </>
          )}

          {section === 'import' && (
            <>
              <div className="cal-info-card">
                <div className="cal-info-title">
                  Вставьте ссылку на ваш публичный календарь в формате .ics, чтобы видеть личные события в расписании ЕТИС.
                </div>
                <div className="cal-info-sub">
                  В Apple Calendar: нажмите иконку «i» у календаря → Включите «Публичный календарь» → Поделиться ссылкой → Вставить сюда.
                </div>
              </div>

              <form className="cal-url-row" onSubmit={handleAddUrl}>
                <input
                  className="cal-url-input"
                  placeholder="webcal://... или https://..."
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="cal-add-btn"
                  disabled={busy || !urlInput.trim()}
                >
                  <Plus size={16} weight="bold" />
                  <span>{busy ? 'Загрузка…' : 'Добавить'}</span>
                </button>
              </form>

              {externalCalendars.length > 0 && (
                <div className="cal-linked-list">
                  {externalCalendars.map((cal) => (
                    <div key={cal.id} className="cal-linked-item">
                      <div className="cal-linked-left">
                        <span className="cal-color-dot" style={{ background: cal.color }} />
                        <span className="cal-linked-url" title={cal.url}>
                          {formatShortCalUrl(cal.url)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="cons-icon-btn danger"
                        title="Удалить календарь"
                        onClick={() => onRemoveCalendarUrl(cal.id)}
                      >
                        <Trash size={18} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {existingCount > 0 && externalCalendars.length === 0 && (
                <div className="modal-group-card">
                  <button
                    type="button"
                    className="modal-row modal-row-clickable"
                    onClick={onClear}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <Trash size={18} color="var(--color-red)" />
                      <span className="modal-row-title" style={{ color: 'var(--color-red)' }}>
                        Очистить события ({existingCount})
                      </span>
                    </div>
                  </button>
                </div>
              )}
            </>
          )}

          {status && <div style={{ color: 'var(--color-green)', fontSize: '0.86rem', fontWeight: 600, padding: '0 4px' }}>{status}</div>}
          {error && <div style={{ color: 'var(--color-red)', fontSize: '0.86rem', padding: '0 4px' }}>{error}</div>}
        </section>
      </div>
    </div>
  );
}

/* ==================== 3. НЕДЕЛЬНАЯ СВОДКА (Reborn 1-to-1: Текущая неделя + Среднее) ==================== */
interface WeeklySummaryModalProps {
  timetable: ITimeTable;
  onClose: () => void;
}

function formatStudyMinutes(totalMinutes: number): string {
  const rounded = Math.round(totalMinutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) return `${mins} мин`;
  if (mins === 0) return `${hours} ч`;
  return `${hours} ч ${mins} мин`;
}

function pluralPairsAccusative(diff: number): string {
  const abs = Math.abs(diff);
  const rounded = Math.round(abs * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) > 0.01) {
    return `${rounded.toFixed(1)} пару`;
  }
  const n = Math.round(rounded);
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} пару`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} пары`;
  return `${n} пар`;
}

function getCachedWeeksPairCounts(currentTimetable: ITimeTable): number[] {
  const counts = new Map<number, number>();
  const currentTotal = currentTimetable.days.reduce((sum, d) => sum + d.pairs.length, 0);
  counts.set(currentTimetable.week, currentTotal);

  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('etis_offline_cache_v1:week:')) continue;
      if (k.endsWith(':week:latest')) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { data?: { timetable?: ITimeTable } };
      const tt = parsed?.data?.timetable;
      if (tt && typeof tt.week === 'number' && Array.isArray(tt.days)) {
        const cnt = tt.days.reduce((sum, d) => sum + (d.pairs?.length ?? 0), 0);
        if (!counts.has(tt.week)) {
          counts.set(tt.week, cnt);
        }
      }
    }
  } catch {
    // ignore storage parse errors
  }

  return Array.from(counts.values());
}

export function WeeklySummaryModal({ timetable, onClose }: WeeklySummaryModalProps) {
  const stats = useMemo(() => {
    const allPairs = timetable.days.flatMap((d) => d.pairs);
    const total = allPairs.length;
    const lectures = allPairs.filter((p) => p.type === 'lecture').length;
    const practices = allPairs.filter((p) => p.type === 'practice').length;
    const labs = allPairs.filter((p) => p.type === 'lab').length;
    const other = total - lectures - practices - labs;
    const minutes = total * 90;

    const weekCounts = getCachedWeeksPairCounts(timetable);
    const weeksSample = weekCounts.length;
    const avgPairs =
      weeksSample > 0 ? weekCounts.reduce((a, b) => a + b, 0) / weeksSample : total;
    const avgMinutes = avgPairs * 90;
    const diff = total - avgPairs;

    return {
      total,
      minutes,
      lectures,
      practices,
      labs,
      other,
      weeksSample,
      avgPairs,
      avgMinutes,
      diff,
    };
  }, [timetable]);

  const diffLabel =
    stats.weeksSample > 1 && Math.abs(stats.diff) >= 0.1
      ? stats.diff < 0
        ? `(ниже на ${pluralPairsAccusative(stats.diff)})`
        : `(выше на ${pluralPairsAccusative(stats.diff)})`
      : null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel reborn-summary-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-handle modal-sheet-handle" />
        <div className="modal-header" style={{ marginBottom: 4 }}>
          <h3 className="modal-pane-title">Итоги недели</h3>
          <button
            type="button"
            className="modal-sheet-close-btn modal-mobile-close"
            onClick={onClose}
            title="Закрыть"
          >
            <X size={20} />
          </button>
        </div>

        <div className="summary-section-head">
          <span className="summary-section-label">ЗА ТЕКУЩУЮ НЕДЕЛЮ</span>
          {diffLabel && (
            <span
              className={`summary-diff-tag ${stats.diff < 0 ? 'lighter' : 'heavier'}`}
            >
              {diffLabel}
            </span>
          )}
        </div>

        <div className="summary-grid-2">
          <div className="summary-stat-card">
            <div className="summary-stat-eyebrow">УЧЕБНЫХ ПАР</div>
            <div className="summary-stat-value">{stats.total}</div>
          </div>
          <div className="summary-stat-card">
            <div className="summary-stat-eyebrow">ВРЕМЕНИ НА УЧЕБЕ</div>
            <div className="summary-stat-value accent">{formatStudyMinutes(stats.minutes)}</div>
          </div>
        </div>

        <div className="summary-type-pills">
          {stats.lectures > 0 && (
            <span className="summary-type-pill lec">Лекции: {stats.lectures}</span>
          )}
          {stats.practices > 0 && (
            <span className="summary-type-pill prac">Практики: {stats.practices}</span>
          )}
          {stats.labs > 0 && (
            <span className="summary-type-pill lab">Лабораторные: {stats.labs}</span>
          )}
          {stats.other > 0 && (
            <span className="summary-type-pill other">Другое: {stats.other}</span>
          )}
          {stats.total === 0 && (
            <span className="summary-type-pill prac">Свободная неделя</span>
          )}
        </div>

        <div className="summary-section-head" style={{ marginTop: 18 }}>
          <span className="summary-section-label">В СРЕДНЕМ ЗА НЕДЕЛЮ</span>
          <span className="summary-sample-note">(на основе {stats.weeksSample} нед.)</span>
        </div>

        <div className="summary-grid-2">
          <div className="summary-stat-card">
            <div className="summary-stat-eyebrow">УЧЕБНЫХ ПАР</div>
            <div className="summary-stat-value">
              {stats.weeksSample > 1 ? stats.avgPairs.toFixed(1) : stats.total}
            </div>
          </div>
          <div className="summary-stat-card">
            <div className="summary-stat-eyebrow">ВРЕМЕНИ НА УЧЕБЕ</div>
            <div className="summary-stat-value accent">
              {formatStudyMinutes(stats.avgMinutes)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==================== 4. ШЕРИНГ РАСПИСАНИЯ (Reborn "Предпросмотр" с живой PNG-картинкой) ==================== */
interface ShareScheduleModalProps {
  timetable: ITimeTable;
  initialScope?: string;
  settings: RebornSettings;
  customPairs?: CustomPairItem[];
  icsEvents?: ImportedCalendarEvent[];
  consultations?: ConsultationItem[];
  consultationTabsHidden?: string[];
  pairOverrides?: Record<string, PairOverride>;
  onClose: () => void;
}

export function ShareScheduleModal({
  timetable,
  initialScope,
  settings,
  customPairs = [],
  icsEvents = [],
  consultations = [],
  consultationTabsHidden = [],
  pairOverrides = {},
  onClose,
}: ShareScheduleModalProps) {
  const [scope, setScope] = useState<'week' | string>(initialScope || 'week');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const enrichedDays = useMemo<ITimeTableDay[]>(() => {
    const toM = (t?: string) => {
      if (!t) return -1;
      const m = t.match(/(\d{1,2}):(\d{2})/);
      return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
    };
    return timetable.days
      .filter((day) => settings.showSunday || !day.weekday.toLowerCase().includes('воскрес'))
      .map((day) => {
        const extraCustom: IPair[] = customPairs
          .filter((c) => c.weekday === day.weekday)
          .map((c) => c.pair);
        const extraIcs: IPair[] = icsEvents
          .filter((e) => e.weekday === day.weekday)
          .map((e) => e.pair);
        const extraConsultations: IPair[] = getConsultationPairsForDay(
          consultations,
          consultationTabsHidden,
          timetable.week,
          day.weekday,
        );

        const merged = [...day.pairs, ...extraCustom, ...extraIcs, ...extraConsultations]
          .map((p) => {
            const ov = pairOverrides[p.id];
            return ov ? { ...p, ...ov } : p;
          })
          .sort((a, b) => {
            const ma = toM(a.timeStart);
            const mb = toM(b.timeStart);
            if (ma >= 0 && mb >= 0 && ma !== mb) return ma - mb;
            return (a.position || 99) - (b.position || 99);
          });
        return { ...day, pairs: merged };
      });
  }, [
    timetable.days,
    timetable.week,
    settings.showSunday,
    customPairs,
    icsEvents,
    consultations,
    consultationTabsHidden,
    pairOverrides,
  ]);

  const selectedDays = useMemo(
    () => (scope === 'week' ? enrichedDays : enrichedDays.filter((d) => d.weekday === scope)),
    [enrichedDays, scope],
  );

  const formattedText = useMemo(() => {
    const header = `Расписание ЕТИС — ${timetable.week} неделя (${timetable.dateRange})\n`;
    const body = selectedDays
      .map((d) => {
        if (d.pairs.length === 0) return `\n${d.weekday} (${d.dateLabel}): Выходной`;
        const rows = d.pairs
          .map(
            (p) =>
              `  • ${p.timeStart} [${p.shortType}] ${p.subject}${p.audience ? ` — ${p.audience}` : ''}${p.teacher ? ` (${p.teacher})` : ''}`,
          )
          .join('\n');
        return `\n${d.weekday} (${d.dateLabel}):\n${rows}`;
      })
      .join('\n');
    return `${header}${body}`;
  }, [timetable, selectedDays]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setRendering(true);
    setRenderError(null);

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

    renderScheduleToPngBlob({
      timetable,
      days: selectedDays,
      scopeLabel: scope === 'week' ? undefined : scope,
      watermark: settings.screenshotWatermark,
      includeOnlineQrNote: settings.generateQrCode,
      isDark,
      isOled,
      accentPrimary: palette[0],
      accentSecondary: settings.accent.useGradient ? palette[1] : palette[0],
    })
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setPreviewBlob(blob);
        setPreviewUrl(createdUrl);
        setRendering(false);
      })
      .catch((err) => {
        if (!active) return;
        setRenderError(err instanceof Error ? err.message : 'Не удалось создать скриншот');
        setRendering(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [timetable, selectedDays, settings, scope]);

  const fileName = `etis-week-${timetable.week}-${scope === 'week' ? 'all' : scope.toLowerCase()}.png`;

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement('a');
    a.href = previewUrl;
    a.download = fileName;
    a.click();
    setShareFeedback('Сохранено');
    setTimeout(() => setShareFeedback(null), 1800);
  };

  const handleShare = async () => {
    if (previewBlob) {
      const file = new File([previewBlob], fileName, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `Расписание ЕТИС · ${timetable.week} неделя`,
          });
          setShareFeedback('Отправлено');
          setTimeout(() => setShareFeedback(null), 1800);
          return;
        } catch {
          // fallback к копированию
        }
      }
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': previewBlob })]);
          setShareFeedback('Скопировано');
          setTimeout(() => setShareFeedback(null), 1800);
          return;
        } catch {
          // fallback к тексту
        }
      }
    }
    await navigator.clipboard.writeText(formattedText);
    setShareFeedback('Текст скопирован');
    setTimeout(() => setShareFeedback(null), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel share-preview-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-handle modal-sheet-handle" />

        <div className="share-preview-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ImageIcon size={22} weight="duotone" color="var(--color-accent-primary)" />
            <h3 className="modal-pane-title">Предпросмотр</h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <select
              className="share-scope-select"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="week">Вся неделя</option>
              {enrichedDays.map((d) => (
                <option key={d.weekday} value={d.weekday}>
                  {d.weekday}
                </option>
              ))}
            </select>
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

        <div className="share-preview-body">
          <div className="share-preview-frame">
            {rendering ? (
              <div className="muted" style={{ padding: 48, textAlign: 'center' }}>
                Готовим предпросмотр…
              </div>
            ) : renderError || !previewUrl ? (
              <div className="muted" style={{ padding: 36, textAlign: 'center', color: 'var(--color-red)' }}>
                {renderError ?? 'Не удалось построить скриншот'}
              </div>
            ) : (
              <img
                src={previewUrl}
                alt={`Расписание ${timetable.dateRange}`}
                className="share-preview-img"
              />
            )}
          </div>
        </div>

        <div className="share-preview-actions">
          <button
            type="button"
            className="share-download-pill"
            onClick={handleDownload}
            disabled={rendering || !previewUrl}
          >
            <DownloadSimple size={18} weight="bold" />
            <span>Скачать</span>
          </button>
          <button
            type="button"
            className="share-secondary-pill"
            onClick={handleShare}
            disabled={rendering}
          >
            <ShareNetwork size={17} />
            <span>{shareFeedback ?? 'Поделиться'}</span>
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
        <div className="drawer-handle modal-sheet-handle" />
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Подробное расписание ({timetable.week} неделя)</h3>
          <button className="modal-sheet-close-btn modal-mobile-close" onClick={onClose}><X size={20} /></button>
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

/* ==================== 6. РАСПИСАНИЕ ЗВОНКОВ ПГНИУ (со светофором без фона на строке) ==================== */
interface BellScheduleModalProps {
  onClose: () => void;
}

function formatBellRemaining(mins: number): string {
  const m = Math.max(1, Math.round(mins));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} мин`;
  if (rem === 0) return `${h} ч`;
  return `${h} ч ${rem} мин`;
}

export function BellScheduleModal({ onClose }: BellScheduleModalProps) {
  const [groupId, setGroupId] = useState<'university' | 'lyceum' | 'skibase'>('university');
  const bellTabsRef = useCenterActiveTab([groupId]);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const activeGroup = BELL_SCHEDULES.find((g) => g.id === groupId) ?? BELL_SCHEDULES[0];

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const now = new Date(nowTick);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const toM = (s: string) => {
    const [h, m] = s.split(':').map(Number);
    return h * 60 + m;
  };

  const trafficInfo = useMemo(() => {
    const slots = activeGroup.slots;
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      const start = toM(slot.start);
      const end = toM(slot.end);
      if (nowMins >= start && nowMins < end) {
        return {
          kind: 'live' as const,
          activeNum: slot.number,
          breakAfterNum: null as number | null,
          nextNum: slots[i + 1]?.number ?? null,
          title: `Идёт ${slot.number} пара`,
          subtitle: `закончится в ${slot.end} (через ${formatBellRemaining(end - nowMins)})`,
        };
      }
      if (nowMins < start) {
        const prevSlot = i > 0 ? slots[i - 1] : null;
        if (prevSlot) {
          const isLunch = (prevSlot.breakAfter ?? '').toLowerCase().includes('обед');
          return {
            kind: 'break' as const,
            activeNum: null as number | null,
            breakAfterNum: prevSlot.number,
            nextNum: slot.number,
            title: isLunch ? 'Большая перемена (обед)' : 'Перемена',
            subtitle: `${slot.number} пара начнётся в ${slot.start} (через ${formatBellRemaining(start - nowMins)})`,
          };
        }
        return {
          kind: 'before' as const,
          activeNum: null as number | null,
          breakAfterNum: null as number | null,
          nextNum: slot.number,
          title: `До начала ${slot.number} пары`,
          subtitle: `начнётся в ${slot.start} (через ${formatBellRemaining(start - nowMins)})`,
        };
      }
    }
    return {
      kind: 'after' as const,
      activeNum: null as number | null,
      breakAfterNum: null as number | null,
      nextNum: null as number | null,
      title: 'Пары на сегодня закончились',
      subtitle: slots[0] ? `1 пара завтра начнётся в ${slots[0].start}` : '',
    };
  }, [activeGroup, nowMins]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel bell-schedule-modal" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-handle modal-sheet-handle" />
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Clock size={22} color="var(--color-accent-primary)" />
            <div>
              <h3 className="modal-pane-title">Расписание звонков</h3>
              <div className="muted">{activeGroup.subtitle}</div>
            </div>
          </div>
          <button className="modal-sheet-close-btn modal-mobile-close" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="segmented-capsule bell-segmented-capsule" ref={bellTabsRef} style={{ padding: 4 }}>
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

        {/* Индикатор светофора (как в расписании) */}
        <div className={`bell-traffic-banner ${trafficInfo.kind}`}>
          <span className={`bell-traffic-dot ${trafficInfo.kind}`} />
          <div className="bell-traffic-text">
            <strong>{trafficInfo.title}</strong>
            {trafficInfo.subtitle && <span>{trafficInfo.subtitle}</span>}
          </div>
        </div>

        <div className="modal-group-card">
          {activeGroup.slots.map((slot) => {
            const start = toM(slot.start);
            const end = toM(slot.end);
            const isNow = trafficInfo.activeNum === slot.number;
            const isNext = trafficInfo.nextNum === slot.number;
            const isBreakNow = trafficInfo.breakAfterNum === slot.number;
            const isPast = nowMins >= end && !isBreakNow;
            return (
              <div
                key={slot.number}
                className="modal-row"
                style={isPast ? { opacity: 0.56 } : undefined}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                  <span className={`grade-badge ${isNow ? 'g5' : 'g4'}`} style={{ minWidth: 32 }}>
                    {slot.number}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="bell-slot-top">
                      <span className="modal-row-title">
                        {slot.start} — {slot.end}
                      </span>
                      {isNow && (
                        <span className="bell-live-green-badge">
                          <span className="bell-live-green-dot" />
                          Идёт · ещё {formatBellRemaining(end - nowMins)}
                        </span>
                      )}
                      {isNext && !isNow && (
                        <span className="live-timer-pill">
                          через {formatBellRemaining(start - nowMins)}
                        </span>
                      )}
                    </div>
                    {slot.breakAfter && (
                      <div className="bell-break-row">
                        <span className="modal-row-sub">Перемена после пары: {slot.breakAfter}</span>
                        {isBreakNow && (
                          <span className="live-pair-badge">
                            <span className="live-red-dot" />
                            сейчас
                          </span>
                        )}
                      </div>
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

/* ==================== 7. НАШЛИ ОШИБКУ (КОНТАКТЫ) ==================== */
interface FeedbackModalProps {
  onClose: () => void;
}

export function FeedbackModal({ onClose }: FeedbackModalProps) {
  const [copiedEmail, setCopiedEmail] = useState(false);

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText('bdengerr@gmail.com');
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel"
        onClick={(e) => e.stopPropagation()}
        style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 460 }}
      >
        <div className="drawer-handle modal-sheet-handle" />
        <div className="modal-header" style={{ marginBottom: 0 }}>
          <h3 className="modal-pane-title">Нашли ошибку?</h3>
          <button
            type="button"
            className="modal-sheet-close-btn modal-mobile-close"
            onClick={onClose}
            title="Закрыть"
          >
            <X size={20} />
          </button>
        </div>

        <p className="muted" style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.48 }}>
          Если что-то работает некорректно или есть предложение по улучшению — напишите разработчику напрямую:
        </p>

        <div className="modal-group-card">
          <a
            href="https://t.me/perdyash"
            target="_blank"
            rel="noreferrer"
            className="modal-row modal-row-clickable"
            style={{ textDecoration: 'none', color: 'inherit' }}
          >
            <div className="modal-row-leading">
              <PaperPlaneTilt size={20} color="var(--color-accent-primary)" />
              <div>
                <div className="modal-row-title">Telegram</div>
                <div className="modal-row-sub">@perdyash</div>
              </div>
            </div>
            <ArrowSquareOut size={17} color="var(--color-text-secondary)" />
          </a>

          <div className="modal-row">
            <a
              href="mailto:bdengerr@gmail.com"
              className="modal-row-leading"
              style={{ textDecoration: 'none', color: 'inherit', flex: 1, minWidth: 0 }}
            >
              <EnvelopeSimple size={20} color="var(--color-accent-primary)" />
              <div>
                <div className="modal-row-title">Почта</div>
                <div className="modal-row-sub">bdengerr@gmail.com</div>
              </div>
            </a>
            <button
              type="button"
              className="btn-soft-accent"
              style={{ padding: '6px 11px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={copyEmail}
            >
              {copiedEmail ? <Check size={14} /> : <Copy size={14} />}
              {copiedEmail ? 'Скопировано' : 'Копировать'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
