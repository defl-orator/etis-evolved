import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowSquareOut,
  Check,
  CheckCircle,
  ChatsCircle,
  CopySimple,
  MagnifyingGlass,
  Megaphone,
  Paperclip,
  PaperPlaneTilt,
  SpinnerGap,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type {
  GenericPageBlock,
  IMessage,
  IMessagesPage,
  StudentInfo,
} from '@etis-pwa/core';
import type { PageId } from './Sidebar';
import {
  changeAccountEmail,
  changeAccountPassword,
  fetchGenericEtisPage,
  fetchLiveAbsences,
  fetchLiveTeachPlan,
  fetchPersonalRecords,
  getEtisFileUrl,
  replyToTeacherMessage,
  switchPersonalRecord,
} from '../api/client';
import {
  DEMO_ABSENCES,
  DEMO_PERSONAL_RECORDS,
  DEMO_TEACH_PLAN,
} from '../features/demoData';
import { readOfflineCache, writeOfflineCache } from '../features/offlineCache';
import { emitPush } from '../features/push';
import { parseConsultationsDocx } from '../features/docx';
import type { ConsultationItem } from '../features/store';
import {
  CertificatesSection,
  PeSlotsSection,
  QuestionnairesSection,
} from './RecordsSections';
import { LibrarySection, TeachersSection } from './TeachersLibrarySections';
import { AnnounceSkeletonList, MarksSkeletonList } from './Skeletons';

interface SectionsViewProps {
  page: Exclude<PageId, 'timetable' | 'marks'>;
  messagesPage?: IMessagesPage;
  announces: IMessage[];
  messagesLoading?: boolean;
  messagesPageNum: number;
  onSelectMessagesPage: (p: number) => void;
  onRefreshMessages: () => void;
  onPersonalRecordSwitched?: (student: StudentInfo | null) => void;
  onOpenSubject?: (href: string, title: string) => void;
  consultations?: ConsultationItem[];
  onImportConsultations?: (items: Omit<ConsultationItem, 'id'>[], tabTitle: string, sourceUrl: string) => void;
  demoMode?: boolean;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const re = new RegExp(`(${escapeRegExp(q)})`, 'gi');
  const parts = text.split(re);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="search-hl-mark">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

function deriveConsultationTabTitle(fileName: string, subject?: string, body?: string): string {
  const combined = `${fileName} ${subject ?? ''} ${body ?? ''}`.toLowerCase();
  const yearPairMatch = combined.match(/20(\d{2})\s*[-/]\s*20(\d{2})/);
  const singleYearMatch = combined.match(/20(\d{2})/);

  const isTrimester = combined.includes('триместр');
  const periodWord = isTrimester ? 'триместр' : 'семестр';

  let season = '';
  if (combined.includes('летн') || combined.includes('лето')) season = 'Летний';
  else if (combined.includes('осен')) season = 'Осенний';
  else if (combined.includes('весен') || combined.includes('весн')) season = 'Весенний';
  else if (combined.includes('зимн') || combined.includes('зим')) season = 'Зимний';

  if (season) {
    let academicYear = '';
    if (yearPairMatch) {
      academicYear = `20${yearPairMatch[1]}/20${yearPairMatch[2]}`;
    } else if (singleYearMatch) {
      const y = Number.parseInt(`20${singleYearMatch[1]}`, 10);
      academicYear = season === 'Осенний' ? `${y}/${y + 1}` : `${y - 1}/${y}`;
    }
    return `${season} ${periodWord}${academicYear ? ` ${academicYear}` : ''}`;
  }

  return fileName.replace(/\.docx$/i, '').replace(/[_]+/g, ' ').trim() || 'Консультации';
}

const TEACH_PLAN_MODES = [
  { id: 'advanced', label: 'Подробно' },
  { id: 'short', label: 'Кратко' },
  { id: 'fcl', label: 'Факультативы' },
  { id: 'ebl', label: 'Элективы' },
  { id: 'choose_dis', label: 'Дисциплины по выбору' },
];

function getReportingClass(rep: string): string {
  const lower = rep.toLowerCase();
  if (lower.includes('экз')) return 'exam';
  if (lower.includes('зач')) return 'credit';
  return 'other';
}

function RenderGenericBlocks({
  blocks,
  query,
  onNavigateHref,
}: {
  blocks: GenericPageBlock[];
  query: string;
  onNavigateHref?: (href: string, label?: string) => void;
}) {
  const q = query.trim().toLowerCase();

  if (blocks.length === 0) {
    return <div className="reborn-card muted">В этом разделе ЕТИС сейчас нет записей.</div>;
  }

  return (
    <>
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          return (
            <h2 key={idx} className="section-page-h2">
              {block.text}
            </h2>
          );
        }

        if (block.type === 'notice') {
          if (q && !block.text.toLowerCase().includes(q)) return null;
          return (
            <div key={idx} className="reborn-card muted" style={{ lineHeight: 1.5 }}>
              {block.text}
            </div>
          );
        }

        if (block.type === 'table') {
          const rows = block.rows.filter(
            (r) => !q || r.some((cell) => cell.text.toLowerCase().includes(q)),
          );
          if (rows.length === 0) return null;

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
                  {rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci} className={ci === 0 ? 'col-primary' : ''}>
                          {cell.href ? (
                            cell.isDownload ? (
                              <a
                                href={getEtisFileUrl(cell.href)}
                                target="_blank"
                                rel="noreferrer"
                                className="attachment-pill"
                              >
                                <Paperclip size={14} /> {cell.text}
                              </a>
                            ) : cell.href.startsWith('http') && !cell.href.includes('student.psu.ru') ? (
                              <a href={cell.href} target="_blank" rel="noreferrer" className="topic-link">
                                {cell.text} <ArrowSquareOut size={13} style={{ verticalAlign: 'middle' }} />
                              </a>
                            ) : (
                              <button
                                type="button"
                                className="inline-etis-link"
                                onClick={() => onNavigateHref?.(cell.href!, cell.text)}
                              >
                                {cell.text}
                              </button>
                            )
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

        if (block.type === 'card') {
          const textBlob = `${block.title ?? ''} ${block.paragraphs.join(' ')}`.toLowerCase();
          if (q && !textBlob.includes(q)) return null;

          return (
            <article key={idx} className="reborn-card announce-card">
              {block.title && <div className="announce-subject">{block.title}</div>}
              {block.paragraphs.map((p, pi) => (
                <p key={pi} className="announce-paragraph">
                  {p}
                </p>
              ))}
              {block.links.length > 0 && (
                <div className="announce-attachments">
                  {block.links.map((link, li) =>
                    link.isDownload ? (
                      <a
                        key={li}
                        href={getEtisFileUrl(link.href)}
                        target="_blank"
                        rel="noreferrer"
                        className="attachment-pill"
                      >
                        <Paperclip size={14} /> {link.text}
                      </a>
                    ) : link.href.startsWith('http') && !link.href.includes('student.psu.ru') ? (
                      <a
                        key={li}
                        href={link.href}
                        target="_blank"
                        rel="noreferrer"
                        className="attachment-pill"
                      >
                        <ArrowSquareOut size={14} /> {link.text}
                      </a>
                    ) : (
                      <button
                        key={li}
                        type="button"
                        className="attachment-pill"
                        onClick={() => onNavigateHref?.(link.href, link.text)}
                      >
                        {link.text}
                      </button>
                    ),
                  )}
                </div>
              )}
            </article>
          );
        }

        return null;
      })}
    </>
  );
}

export function SectionsView({
  page,
  messagesPage,
  announces,
  messagesLoading,
  messagesPageNum,
  onSelectMessagesPage,
  onRefreshMessages,
  onPersonalRecordSwitched,
  onOpenSubject,
  consultations = [],
  onImportConsultations,
  demoMode,
}: SectionsViewProps) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [tpMode, setTpMode] = useState('short');
  const [tpSearchOpen, setTpSearchOpen] = useState(false);
  const [subHref, setSubHref] = useState<string | undefined>(undefined);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Ответ на сообщение преподавателя
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replySending, setReplySending] = useState<Record<string, boolean>>({});
  const [localDemoReplies, setLocalDemoReplies] = useState<Record<string, string[]>>({});
  const [importingConsUrl, setImportingConsUrl] = useState<Record<string, 'loading' | 'error'>>({});

  // Смена пароля / email
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [formBusy, setFormBusy] = useState(false);
  const [formStatus, setFormStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [switchingRecordId, setSwitchingRecordId] = useState<string | null>(null);

  useEffect(() => {
    setQuery('');
    setTpSearchOpen(false);
    setSubHref(undefined);
    setFormStatus(null);
  }, [page]);

  // Перехват Ctrl+F / Cmd+F во всех вкладках с поиском (Учебный план, Объявления, Сообщения и др.)
  useEffect(() => {
    const hasSearchOnPage =
      page === 'teach-plan' ||
      page === 'announces' ||
      page === 'messages' ||
      (page !== 'attendance' &&
        page !== 'personal-records' &&
        page !== 'change-password' &&
        page !== 'change-email' &&
        page !== 'certificates' &&
        page !== 'pe-slots' &&
        page !== 'term-test' &&
        page !== 'surveys');
    if (!hasSearchOnPage) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (page === 'teach-plan') {
          setTpSearchOpen(true);
        }
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 10);
      } else if (e.key === 'Escape' && page === 'teach-plan' && tpSearchOpen) {
        e.preventDefault();
        e.stopPropagation();
        setTpSearchOpen(false);
        setQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [page, tpSearchOpen]);

  const isTeachPlan = page === 'teach-plan';
  const isFeed = page === 'announces' || page === 'messages';
  const isAttendance = page === 'attendance';
  const isPersonalRecords = page === 'personal-records';
  const isChangePassword = page === 'change-password';
  const isChangeEmail = page === 'change-email';
  const isCertificates = page === 'certificates';
  const isPeSlots = page === 'pe-slots';
  const isTermTest = page === 'term-test';
  const isTeachers = page === 'teachers';
  const isLibrary = page === 'library';
  const isGenericEtis =
    !isTeachPlan &&
    !isFeed &&
    !isAttendance &&
    !isPersonalRecords &&
    !isChangePassword &&
    !isChangeEmail &&
    !isCertificates &&
    !isPeSlots &&
    !isTermTest &&
    !isTeachers &&
    !isLibrary;

  const teachPlanQuery = useQuery({
    queryKey: ['live-teach-plan', tpMode],
    queryFn: async () => {
      if (demoMode) {
        return { mode: tpMode, semesters: DEMO_TEACH_PLAN, generic: { title: 'Учебный план', submenu: [], blocks: [] } };
      }
      const res = await fetchLiveTeachPlan(tpMode);
      writeOfflineCache(`teach-plan-v2:${tpMode}`, res);
      return res;
    },
    initialData: () =>
      demoMode
        ? undefined
        : readOfflineCache<Awaited<ReturnType<typeof fetchLiveTeachPlan>>>(`teach-plan-v2:${tpMode}`)?.data,
    enabled: isTeachPlan,
  });

  const absencesQuery = useQuery({
    queryKey: ['live-absences'],
    queryFn: async () => {
      if (demoMode) return DEMO_ABSENCES;
      const res = await fetchLiveAbsences();
      writeOfflineCache('absences', res);
      return res;
    },
    initialData: () =>
      demoMode ? undefined : readOfflineCache<Awaited<ReturnType<typeof fetchLiveAbsences>>>('absences')?.data,
    enabled: isAttendance,
  });

  const personalRecordsQuery = useQuery({
    queryKey: ['live-personal-records'],
    queryFn: () => (demoMode ? Promise.resolve(DEMO_PERSONAL_RECORDS) : fetchPersonalRecords()),
    enabled: isPersonalRecords,
  });

  const genericQuery = useQuery({
    queryKey: ['live-etis-page', page, subHref],
    queryFn: () => fetchGenericEtisPage(page, subHref),
    enabled: isGenericEtis && !demoMode,
  });

  const q = query.trim().toLowerCase();

  const feedMessages = page === 'announces' ? announces : (messagesPage?.items ?? []);
  const filteredFeed = useMemo(
    () =>
      feedMessages.filter(
        (m) =>
          !q ||
          m.author.toLowerCase().includes(q) ||
          m.subject.toLowerCase().includes(q) ||
          (m.theme ?? '').toLowerCase().includes(q) ||
          m.text.toLowerCase().includes(q) ||
          (m.attachments ?? []).some((a) => a.name.toLowerCase().includes(q)),
      ),
    [feedMessages, q],
  );

  /* ==================== 1. МОЙ УЧЕБНЫЙ ПЛАН ==================== */
  if (isTeachPlan) {
    const semesters = teachPlanQuery.data?.semesters ?? [];
    const filteredSemesters = semesters
      .map((sem) => ({
        ...sem,
        sections: sem.sections
          .map((sec) => ({
            ...sec,
            rows: sec.rows.filter((r) => !q || r.subject.toLowerCase().includes(q)),
          }))
          .filter((sec) => sec.rows.length > 0),
      }))
      .filter((sem) => sem.sections.length > 0);

    return (
      <div className="reborn-main reborn-stagger">
        <div className={`semester-unified-bar ${tpSearchOpen ? 'is-searching' : ''}`}>
          {tpSearchOpen ? (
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
                  setTpSearchOpen(false);
                }}
                title="Закрыть поиск (Esc)"
              >
                <X size={16} />
              </button>
            </div>
          ) : (
            <>
              <div className="semester-inner-track" style={{ overflowX: 'auto' }}>
                {TEACH_PLAN_MODES.map((m, idx) => {
                  const showSep =
                    idx > 0 && m.id !== tpMode && TEACH_PLAN_MODES[idx - 1].id !== tpMode;
                  return (
                    <div key={m.id} style={{ display: 'contents' }}>
                      {showSep && <span className="tab-sep" />}
                      <button
                        className={`semester-seg-btn ${tpMode === m.id ? 'active' : ''}`}
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={() => setTpMode(m.id)}
                      >
                        {m.label}
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="semester-actions-inner-pill single">
                <button
                  type="button"
                  onClick={() => setTpSearchOpen(true)}
                  title="Поиск по учебному плану (Ctrl+F)"
                >
                  <MagnifyingGlass size={16} />
                </button>
              </div>
            </>
          )}
        </div>

        {teachPlanQuery.isLoading && <MarksSkeletonList />}
        {teachPlanQuery.error && (
          <div className="reborn-card muted">Ошибка: {(teachPlanQuery.error as Error).message}</div>
        )}

        {!teachPlanQuery.isLoading && filteredSemesters.length > 0 &&
          filteredSemesters.map((sem) => (
            <section key={sem.id} className="subject-block teachplan-semester-block">
              <h2 className="section-page-h2">{sem.title}</h2>
              {sem.sections.map((sec) => (
                <div key={sec.id} className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
                  <table className="evolved-table teachplan-table">
                    <thead>
                      <tr>
                        <th>{sec.sectionTitle}</th>
                        <th className="col-center">ОТЧЕТНОСТЬ</th>
                        <th className="col-center">АУДИТОРНАЯ РАБОТА, Ч</th>
                        <th className="col-center">САМОСТОЯТЕЛЬНАЯ РАБОТА, Ч</th>
                        <th className="col-right">ВСЕГО, Ч</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sec.rows.map((row) => (
                        <tr key={row.id}>
                          <td className="col-primary">
                            {row.href || demoMode ? (
                              <button
                                type="button"
                                className="topic-link topic-link-btn"
                                onClick={() =>
                                  onOpenSubject?.(row.href ?? `demo:umk:${row.id}`, row.subject)
                                }
                              >
                                {renderHighlightedText(row.subject, query)}
                              </button>
                            ) : (
                              <span className="topic-link">
                                {renderHighlightedText(row.subject, query)}
                              </span>
                            )}
                          </td>
                          <td className="col-center">
                            <span className={`reporting-pill ${getReportingClass(row.reporting)}`}>
                              {row.reporting.toUpperCase()}
                            </span>
                          </td>
                          <td className="col-center">{row.classWorkHours}</td>
                          <td className="col-center">{row.soloWorkHours}</td>
                          <td className="col-right">{row.totalHours}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </section>
          ))}

        {!teachPlanQuery.isLoading &&
          filteredSemesters.length === 0 &&
          teachPlanQuery.data?.generic && (
            <RenderGenericBlocks
              blocks={teachPlanQuery.data.generic.blocks}
              query={query}
              onNavigateHref={(href, label) => {
                onOpenSubject?.(href, label || 'Дисциплина');
              }}
            />
          )}
      </div>
    );
  }

  /* ==================== 2. ОБЪЯВЛЕНИЯ И СООБЩЕНИЯ (С ВЕТКАМИ ОТВЕТОВ И ПАГИНАЦИЕЙ!) ==================== */
  if (isFeed) {
    const handleSendReply = async (msg: IMessage) => {
      if (!msg.answerID) return;
      const text = (replyDrafts[msg.id] ?? '').trim();
      if (!text) return;

      if (demoMode) {
        setLocalDemoReplies((prev) => ({
          ...prev,
          [msg.id]: [...(prev[msg.id] ?? []), text],
        }));
        setReplyDrafts((prev) => ({ ...prev, [msg.id]: '' }));
        emitPush('Ответ отправлен (демо)', msg.author, 'success');
        return;
      }

      setReplySending((prev) => ({ ...prev, [msg.id]: true }));
      try {
        await replyToTeacherMessage(msg.answerID, text);
        setReplyDrafts((prev) => ({ ...prev, [msg.id]: '' }));
        emitPush('Ответ отправлен', msg.author, 'success');
        onRefreshMessages();
      } catch (err) {
        emitPush(
          'Не удалось отправить ответ',
          err instanceof Error ? err.message : 'Ошибка ЕТИС',
          'error',
        );
      } finally {
        setReplySending((prev) => ({ ...prev, [msg.id]: false }));
      }
    };

    const handleQuickImportConsultations = async (
      att: { name: string; url: string },
      msg: IMessage,
    ) => {
      if (!onImportConsultations) return;
      const tabTitle = deriveConsultationTabTitle(att.name, msg.subject, msg.text);

      if (demoMode) {
        onImportConsultations(
          [
            {
              teacher: 'Борисова Надежда Владимировна',
              department: 'д.полит.н., профессор кафедры',
              schedule: 'По договоренности',
              room: 'ауд. 302/8',
              email: 'borisova_nv@psu.ru',
              tabName: tabTitle,
              sourceUrl: att.url,
            },
          ],
          tabTitle,
          att.url,
        );
        emitPush(tabTitle, 'Добавлено в расписание', 'success', {
          eyebrow: 'КОНСУЛЬТАЦИИ ЗАГРУЖЕНЫ',
          icon: 'calendar',
        });
        return;
      }

      setImportingConsUrl((prev) => ({ ...prev, [att.url]: 'loading' }));
      try {
        const res = await fetch(getEtisFileUrl(att.url), { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const file = new File([blob], att.name || 'consultations.docx', {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
        const parsed = await parseConsultationsDocx(file);
        if (parsed.length === 0) {
          throw new Error('В файле не удалось распознать строки консультаций');
        }
        onImportConsultations(
          parsed.map((item) => ({ ...item, tabName: tabTitle, sourceUrl: att.url })),
          tabTitle,
          att.url,
        );
        setImportingConsUrl((prev) => {
          const next = { ...prev };
          delete next[att.url];
          return next;
        });
        emitPush(tabTitle, 'Добавлено в расписание', 'success', {
          eyebrow: 'КОНСУЛЬТАЦИИ ЗАГРУЖЕНЫ',
          icon: 'calendar',
        });
      } catch (err) {
        setImportingConsUrl((prev) => ({ ...prev, [att.url]: 'error' }));
        emitPush(
          'Не удалось загрузить консультации',
          err instanceof Error ? err.message : 'Проверьте формат файла .docx',
          'error',
        );
        window.setTimeout(() => {
          setImportingConsUrl((prev) => {
            const next = { ...prev };
            delete next[att.url];
            return next;
          });
        }, 2800);
      }
    };

    const totalPages = page === 'messages' ? (messagesPage?.lastPage ?? 1) : 1;

    return (
      <div key={`feed-${page}-${messagesPageNum}`} className="reborn-main reborn-stagger">
        <div className="pill-search-box">
          <MagnifyingGlass size={18} color="var(--color-text-secondary)" />
          <input
            ref={searchInputRef}
            placeholder="Поиск"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {q && (
            <span className="search-count-badge" title="Найдено записей">
              {filteredFeed.length}
            </span>
          )}
        </div>

        {page === 'messages' && totalPages > 1 && (
          <div className="week-bar-unified">
            <div className="week-capsule-inner">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum, idx) => {
                const showSep =
                  idx > 0 && pNum !== messagesPageNum && pNum - 1 !== messagesPageNum;
                return (
                  <div key={pNum} style={{ display: 'inline-flex', alignItems: 'center' }}>
                    {showSep && <span className="week-sep" />}
                    <button
                      className={`week-btn ${pNum === messagesPageNum ? 'active' : ''}`}
                      onClick={() => onSelectMessagesPage(pNum)}
                    >
                      {pNum === messagesPageNum ? `Стр. ${pNum}` : pNum}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {messagesLoading && <AnnounceSkeletonList count={3} />}

        {!messagesLoading && filteredFeed.length === 0 && (
          <div className="reborn-card muted">
            {page === 'announces' ? 'Объявлений не найдено.' : 'Сообщений от преподавателей нет.'}
          </div>
        )}

        {filteredFeed.map((m) => {
          const allReplies = [
            ...(m.replies ?? []),
            ...(localDemoReplies[m.id] ?? []).map((txt, i) => ({
              id: `local-${i}`,
              sender: 'student' as const,
              author: 'Вы',
              date: 'Только что',
              text: txt,
            })),
          ];

          const hasSubject = Boolean(m.subject && m.subject !== 'Объявление');

          return (
            <article key={m.id} className="reborn-card announce-card">
              <div className={`announce-header-row ${!hasSubject ? 'has-bottom-border' : ''}`}>
                <div className="announce-author">
                  {page === 'announces' ? <Megaphone size={19} /> : <ChatsCircle size={19} />}
                  <span>{renderHighlightedText(m.author, query)}</span>
                </div>
                {m.date && (
                  <div className="announce-date-wrap">
                    <span className="announce-date">{m.date}</span>
                    {m.unread && <span className="msg-unread-dot" />}
                  </div>
                )}
              </div>

              {hasSubject && (
                <div className="announce-subject">
                  {renderHighlightedText(
                    `${m.subject}${m.theme ? ` · ${m.theme}` : ''}`,
                    query,
                  )}
                </div>
              )}

              <div className="announce-body">
                {(m.paragraphs?.length ? m.paragraphs : [m.text]).map((p, pi) => (
                  <p key={pi} className="announce-paragraph">
                    {renderHighlightedText(p, query)}
                  </p>
                ))}
              </div>

              {m.attachments && m.attachments.length > 0 && (
                <div className="announce-attachments">
                  {m.attachments.map((att, ai) => {
                    const lowerName = att.name.toLowerCase();
                    const isConsDocx =
                      page === 'announces' &&
                      lowerName.includes('.docx') &&
                      lowerName.includes('консультац');
                    const alreadyAdded =
                      isConsDocx && consultations.some((c) => c.sourceUrl === att.url);
                    const importState = importingConsUrl[att.url];

                    if (isConsDocx && onImportConsultations) {
                      return (
                        <div key={ai} className="attachment-pill cons-integrated-file">
                          <a
                            href={getEtisFileUrl(att.url)}
                            target="_blank"
                            rel="noreferrer"
                            className="cons-file-anchor"
                          >
                            <Paperclip size={16} style={{ flexShrink: 0 }} />
                            <span>{renderHighlightedText(att.name, query)}</span>
                          </a>
                          <button
                            type="button"
                            className={`import-cons-icon-btn ${alreadyAdded ? 'added' : ''} ${importState === 'error' ? 'error' : ''}`}
                            disabled={alreadyAdded || importState === 'loading'}
                            onClick={() => void handleQuickImportConsultations(att, m)}
                            title={
                              alreadyAdded
                                ? 'Консультации уже в расписании'
                                : 'Добавить консультации в расписание'
                            }
                          >
                            {importState === 'loading' ? (
                              <SpinnerGap size={14} className="spin-icon" weight="bold" />
                            ) : alreadyAdded ? (
                              <Check size={14} weight="bold" />
                            ) : (
                              <CopySimple size={14} weight="bold" />
                            )}
                          </button>
                        </div>
                      );
                    }

                    return (
                      <a
                        key={ai}
                        href={getEtisFileUrl(att.url)}
                        target="_blank"
                        rel="noreferrer"
                        className="attachment-pill"
                      >
                        <Paperclip size={15} />
                        <span>{renderHighlightedText(att.name, query)}</span>
                      </a>
                    );
                  })}
                </div>
              )}

              {allReplies.length > 0 && (
                <div className="message-replies-list">
                  {allReplies.map((r) => (
                    <div key={r.id} className={`message-reply-bubble ${r.sender}`}>
                      <div className="message-reply-head">
                        <strong>{r.author}</strong>
                        <span className="muted">{r.date}</span>
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{r.text}</div>
                    </div>
                  ))}
                </div>
              )}

              {page === 'messages' && m.answerID && (
                <form
                  className="message-reply-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendReply(m);
                  }}
                >
                  <input
                    className="input"
                    style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                    placeholder="Написать ответ преподавателю…"
                    value={replyDrafts[m.id] ?? ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))
                    }
                    disabled={Boolean(replySending[m.id])}
                  />
                  <button
                    type="submit"
                    className="btn btn-gradient"
                    disabled={Boolean(replySending[m.id]) || !(replyDrafts[m.id] ?? '').trim()}
                  >
                    <PaperPlaneTilt size={15} weight="fill" />
                    {replySending[m.id] ? '…' : 'Ответить'}
                  </button>
                </form>
              )}
            </article>
          );
        })}
      </div>
    );
  }

  /* ==================== 3. ПРОПУЩЕННЫЕ ЗАНЯТИЯ (реальный /api/absences + статистика) ==================== */
  if (isAttendance) {
    const items = absencesQuery.data ?? [];
    const filtered = items.filter(
      (a) =>
        !q ||
        a.subject.toLowerCase().includes(q) ||
        a.date.toLowerCase().includes(q) ||
        (a.reason ?? '').toLowerCase().includes(q),
    );
    const excusedCount = items.filter((a) => (a.reason ?? '').toLowerCase().includes('уваж')).length;

    return (
      <div className="reborn-main">
        <div className="reborn-card" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, padding: 14 }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--color-red)' }}>{items.length}</div>
            <div className="muted">Всего пропусков</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--color-green)' }}>{excusedCount}</div>
            <div className="muted">Уважительных</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '1.45rem', fontWeight: 800 }}>{items.length - excusedCount}</div>
            <div className="muted">Прочих</div>
          </div>
        </div>

        <div className="pill-search-box">
          <MagnifyingGlass size={18} color="var(--color-text-secondary)" />
          <input
            placeholder="Поиск по предмету или дате пропуска…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {absencesQuery.isLoading && <div className="reborn-card muted">Загружаем пропущенные занятия…</div>}
        {!absencesQuery.isLoading && filtered.length === 0 && (
          <div className="reborn-card muted">Пропущенных занятий не найдено.</div>
        )}

        {filtered.length > 0 && (
          <div className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
            <table className="evolved-table">
              <thead>
                <tr>
                  <th>ДАТА</th>
                  <th>ДИСЦИПЛИНА</th>
                  <th className="col-center">ВИД</th>
                  <th>ПРИЧИНА</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{item.date}</td>
                    <td className="col-primary">{item.subject}</td>
                    <td className="col-center">{item.type}</td>
                    <td>{item.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  /* ==================== 4. СМЕНА ЛИЧНОЙ ЗАПИСИ (из ETIS-mobile) ==================== */
  if (isPersonalRecords) {
    const records = personalRecordsQuery.data ?? [];
    const handleSwitch = async (id: string) => {
      if (demoMode) {
        emitPush('Демо-режим', 'Переключение личной записи доступно при входе в ЕТИС', 'info');
        return;
      }
      setSwitchingRecordId(id);
      try {
        const res = await switchPersonalRecord(id);
        onPersonalRecordSwitched?.(res.student);
        await queryClient.invalidateQueries();
        emitPush('Личная запись переключена', res.student?.faculty ?? 'Данные обновлены', 'success');
      } catch (err) {
        emitPush('Ошибка переключения', err instanceof Error ? err.message : 'Ошибка ЕТИС', 'error');
      } finally {
        setSwitchingRecordId(null);
      }
    };

    return (
      <div className="reborn-main">
        <h2 className="section-page-h2">Смена личной записи</h2>
        {personalRecordsQuery.isLoading && <div className="reborn-card muted">Загружаем личные записи…</div>}
        {!personalRecordsQuery.isLoading && records.length === 0 && (
          <div className="reborn-card muted">Личных записей не найдено.</div>
        )}
        {records.map((rec) => (
          <article key={rec.index} className="reborn-card announce-card">
            <div className="announce-header-row">
              <div className="announce-subject">{rec.speciality}</div>
              <span className={`grade-badge ${rec.isCurrent ? 'g5' : 'pass'}`}>
                {rec.isCurrent ? 'Текущая' : rec.status}
              </span>
            </div>
            <div className="muted" style={{ fontSize: '0.88rem' }}>
              {rec.faculty} · {rec.educationForm} · набор {rec.year}
            </div>
            {!rec.isCurrent && rec.id && (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-gradient"
                  disabled={switchingRecordId === rec.id}
                  onClick={() => handleSwitch(rec.id!)}
                >
                  {switchingRecordId === rec.id ? 'Переключаем…' : 'Выбрать эту запись'}
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    );
  }

  /* ==================== 5. СМЕНА ПАРОЛЯ (реальный POST /api/account/password) ==================== */
  if (isChangePassword) {
    const handlePasswordSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setFormStatus(null);
      if (newPass.length < 6) {
        setFormStatus({ ok: false, text: 'Новый пароль должен содержать минимум 6 символов' });
        return;
      }
      if (newPass !== confirmPass) {
        setFormStatus({ ok: false, text: 'Новые пароли не совпадают' });
        return;
      }
      if (demoMode) {
        setFormStatus({ ok: true, text: 'В демо-режиме пароль не изменяется.' });
        return;
      }
      setFormBusy(true);
      try {
        const res = await changeAccountPassword(oldPass, newPass);
        setOldPass('');
        setNewPass('');
        setConfirmPass('');
        setFormStatus({ ok: true, text: res.message });
      } catch (err) {
        setFormStatus({ ok: false, text: err instanceof Error ? err.message : 'Ошибка смены пароля' });
      } finally {
        setFormBusy(false);
      }
    };

    return (
      <div className="reborn-main">
        <h2 className="section-page-h2">Смена пароля ЕТИС</h2>
        <form className="reborn-card" onSubmit={handlePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 20, maxWidth: 520 }}>
          <input
            className="input"
            type="password"
            placeholder="Текущий пароль"
            value={oldPass}
            onChange={(e) => setOldPass(e.target.value)}
            required
          />
          <input
            className="input"
            type="password"
            placeholder="Новый пароль"
            value={newPass}
            onChange={(e) => setNewPass(e.target.value)}
            required
          />
          <input
            className="input"
            type="password"
            placeholder="Повторите новый пароль"
            value={confirmPass}
            onChange={(e) => setConfirmPass(e.target.value)}
            required
          />
          {formStatus && (
            <div className={formStatus.ok ? 'login-success-box' : 'login-error-box'}>
              {formStatus.ok ? <CheckCircle size={17} weight="fill" /> : <WarningCircle size={17} weight="fill" />}
              <span>{formStatus.text}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-gradient" disabled={formBusy}>
              {formBusy ? 'Сохраняем…' : 'Сменить пароль'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  /* ==================== 6. УКАЗАТЬ EMAIL (реальный POST /api/account/email) ==================== */
  if (isChangeEmail) {
    const handleEmailSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setFormStatus(null);
      if (!newEmail.trim().includes('@')) {
        setFormStatus({ ok: false, text: 'Введите корректный адрес электронной почты' });
        return;
      }
      if (demoMode) {
        setFormStatus({ ok: true, text: 'В демо-режиме email не изменяется.' });
        return;
      }
      setFormBusy(true);
      try {
        const res = await changeAccountEmail(newEmail.trim());
        setFormStatus({ ok: true, text: res.message });
        setNewEmail('');
      } catch (err) {
        setFormStatus({ ok: false, text: err instanceof Error ? err.message : 'Ошибка смены email' });
      } finally {
        setFormBusy(false);
      }
    };

    return (
      <div className="reborn-main">
        <h2 className="section-page-h2">Указать электронную почту</h2>
        <form className="reborn-card" onSubmit={handleEmailSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 20, maxWidth: 520 }}>
          <div className="muted" style={{ fontSize: '0.88rem', lineHeight: 1.45 }}>
            После отправки на указанный адрес придёт письмо со ссылкой подтверждения от ЕТИС ПГНИУ.
          </div>
          <input
            className="input"
            type="email"
            placeholder="Новый email (например, student@psu.ru)"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            required
          />
          {formStatus && (
            <div className={formStatus.ok ? 'login-success-box' : 'login-error-box'}>
              {formStatus.ok ? <CheckCircle size={17} weight="fill" /> : <WarningCircle size={17} weight="fill" />}
              <span>{formStatus.text}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-gradient" disabled={formBusy}>
              {formBusy ? 'Отправляем…' : 'Сохранить email'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  /* ==================== 6.1 ПРЕПОДАВАТЕЛИ, БИБЛИОТЕКА, СПРАВКИ, ФИЗКУЛЬТУРА, АНКЕТИРОВАНИЕ ==================== */
  if (isTeachers) {
    return <TeachersSection demoMode={demoMode} />;
  }
  if (isLibrary) {
    return <LibrarySection demoMode={demoMode} />;
  }
  if (isCertificates) {
    return <CertificatesSection demoMode={demoMode} />;
  }
  if (isPeSlots) {
    return <PeSlotsSection demoMode={demoMode} />;
  }
  if (isTermTest) {
    return <QuestionnairesSection demoMode={demoMode} />;
  }

  /* ==================== 7. ВСЕ ОСТАЛЬНЫЕ РАЗДЕЛЫ ЕТИС (ЖИВОЙ ПАРСИНГ) ==================== */
  if (demoMode) {
    return (
      <div className="reborn-main">
        <div className="reborn-card muted" style={{ padding: 20 }}>
          Этот раздел загружается напрямую с <strong>student.psu.ru</strong>. Войдите в свой аккаунт ЕТИС, чтобы открыть его с реальными данными.
        </div>
      </div>
    );
  }

  return (
    <div className="reborn-main">
      {genericQuery.data && genericQuery.data.submenu.length > 1 && (
        <div className="segmented-capsule">
          {genericQuery.data.submenu.map((item, idx) => {
            const isActive = item.active;
            const prevActive = idx > 0 && genericQuery.data.submenu[idx - 1].active;
            const showSep = idx > 0 && !isActive && !prevActive;
            return (
              <div key={`${item.label}-${idx}`} style={{ display: 'contents' }}>
                {showSep && <span className="tab-sep" />}
                <button
                  className={`segment-btn ${isActive ? 'active' : ''}`}
                  onClick={() => item.href && setSubHref(item.href)}
                >
                  {item.label}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="pill-search-box">
        <MagnifyingGlass size={18} color="var(--color-text-secondary)" />
        <input
          ref={searchInputRef}
          placeholder={`Поиск в разделе «${genericQuery.data?.title ?? 'ЕТИС'}»…`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button
            style={{ border: 'none', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer' }}
            onClick={() => setQuery('')}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {genericQuery.isLoading && <AnnounceSkeletonList count={2} />}
      {genericQuery.error && (
        <div className="reborn-card muted">
          Ошибка загрузки раздела: {(genericQuery.error as Error).message}
        </div>
      )}
      {genericQuery.data && (
        <RenderGenericBlocks
          blocks={genericQuery.data.blocks}
          query={query}
          onNavigateHref={(href) => setSubHref(href)}
        />
      )}
    </div>
  );
}
