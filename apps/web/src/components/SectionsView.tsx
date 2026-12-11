import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowBendUpLeft,
  ArrowSquareOut,
  BookOpenText,
  CalendarBlank,
  CalendarPlus,
  Check,
  CheckCircle,
  CopySimple,
  DownloadSimple,
  EnvelopeSimple,
  Export,
  FilePdf,
  Image as ImageIcon,
  Info,
  LockSimple,
  MagnifyingGlass,
  Megaphone,
  Paperclip,
  PaperPlaneTilt,
  ShareNetwork,
  SpinnerGap,
  Star,
  User,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type {
  DiaryNote,
  GenericPageBlock,
  IMessage,
  IMessagesPage,
  ITeachPlanExtraData,
  StudentInfo,
} from '@etis-pwa/core';
import type { PageId } from './Sidebar';
import {
  changeAccountEmail,
  changeAccountPassword,
  fetchGenericEtisPage,
  fetchLiveTeachPlan,
  fetchPersonalRecords,
  getEtisFileUrl,
  replyToTeacherMessage,
  submitTeachPlanChoice,
  switchPersonalRecord,
} from '../api/client';
import {
  DEMO_PERSONAL_RECORDS,
  DEMO_TEACH_PLAN,
} from '../features/demoData';
import { readOfflineCache, writeOfflineCache } from '../features/offlineCache';
import { useCenterActiveTab } from '../features/centerActiveTab';
import { useI18n, useTranslateBatch } from '../features/i18n';
import { emitPush } from '../features/push';
import { parseConsultationsDocx } from '../features/docx';
import { parseEventLinks, type ParsedEventMatch } from '../features/eventLinks';
import { renderMessageToPngBlob } from '../features/scheduleImage';
import { resolveTheme } from '../features/theme';
import { DirectionIcon } from '../features/direction';
import type { ConsultationItem, CustomPairItem, RebornSettings } from '../features/store';
import {
  CertificatesSection,
  PeSlotsSection,
  QuestionnairesSection,
} from './RecordsSections';
import { LibrarySection, TeachersSection } from './TeachersLibrarySections';
import {
  AboutSection,
  AbsencesSection,
  AdviceSection,
  ContractsSection,
  ElectronicResourcesSection,
  OrdersSection,
  VisitsJournalSection,
} from './ExtraRebornSections';
import {
  BlankFormsSection,
  EduStandardSection,
  FeedbackSection,
  PortfolioSection,
  SpecialSurveysSection,
} from './RemainingRebornSections';
import { AnnounceSkeletonList, MarksSkeletonList } from './Skeletons';
import { RebornEmptyState } from './RebornEmptyState';

interface SectionsViewProps {
  page: Exclude<PageId, 'timetable' | 'marks'>;
  activeSubTab?: string | null;
  onSubTabChange?: (subTab: string) => void;
  messagesPage?: IMessagesPage;
  announces: IMessage[];
  messagesLoading?: boolean;
  messagesPageNum: number;
  onSelectMessagesPage: (p: number) => void;
  onRefreshMessages: () => void;
  onPersonalRecordSwitched?: (student: StudentInfo | null) => void;
  onOpenSubject?: (href: string, title: string) => void;
  onOpenEval?: (url: string, title: string, subtitle?: string) => void;
  onOpenTeacherTimetable?: (teacherName: string) => void;
  onAddCustomPair?: (item: CustomPairItem) => void;
  onAddNote?: (note: Omit<DiaryNote, 'id' | 'done' | 'createdAt'>) => void;
  settings?: RebornSettings;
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
  activeSubTab,
  onSubTabChange,
  messagesPage,
  announces,
  messagesLoading,
  messagesPageNum,
  onSelectMessagesPage,
  onRefreshMessages,
  onPersonalRecordSwitched,
  onOpenSubject,
  onOpenEval,
  onOpenTeacherTimetable,
  onAddCustomPair,
  onAddNote,
  settings,
  consultations = [],
  onImportConsultations,
  demoMode,
}: SectionsViewProps) {
  const queryClient = useQueryClient();
  const { lang, t, formatAuthorName, getTranslated, translateGrade } = useI18n();
  const [showOriginalMap, setShowOriginalMap] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');

  // Локально запоминаем просмотренные посты (объявления/сообщения), чтобы красная точка убиралась после просмотра
  const SEEN_FEED_STORAGE_KEY = 'etis_seen_feed_items_v1';
  const getFeedSig = (m: IMessage): string =>
    `${(m.date || '').trim()}|${(m.author || '').trim()}|${(m.subject || '').trim()}|${(m.text || '').trim().slice(0, 100)}`.toLowerCase();

  const [seenFeedSigs, setSeenFeedSigs] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem(SEEN_FEED_STORAGE_KEY);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    if (demoMode) return;
    if (page !== 'announces' && page !== 'messages') return;
    const list = page === 'announces' ? announces : (messagesPage?.items ?? []);
    const unreadSigs = list.filter((m) => m.unread).map(getFeedSig);
    if (unreadSigs.length === 0) return;

    const markAllSeen = () => {
      setSeenFeedSigs((prev) => {
        const missing = unreadSigs.filter((s) => !prev.has(s));
        if (missing.length === 0) return prev;
        const nextArr = [...Array.from(prev), ...missing].slice(-250);
        try {
          localStorage.setItem(SEEN_FEED_STORAGE_KEY, JSON.stringify(nextArr));
        } catch {
          // ignore
        }
        return new Set(nextArr);
      });
    };

    const timer = window.setTimeout(markAllSeen, 3000);
    return () => {
      window.clearTimeout(timer);
      markAllSeen();
    };
  }, [page, announces, messagesPage, demoMode]);

  const translatableFeedTexts = useMemo(() => {
    const out: string[] = [];
    const list = page === 'announces' ? announces : page === 'messages' ? (messagesPage?.items ?? []) : [];
    for (const m of list.slice(0, 30)) {
      if (m.author) out.push(m.author);
      const hasSubj = Boolean(m.subject && m.subject !== 'Объявление');
      const subjFull = hasSubj ? `${m.subject}${m.theme ? ` · ${m.theme}` : ''}` : '';
      if (subjFull) out.push(subjFull);
      const paras = (m.paragraphs?.length ? m.paragraphs : [m.text]).filter(Boolean);
      for (const p of paras.slice(0, 10)) out.push(p);
    }
    return out;
  }, [page, announces, messagesPage]);
  useTranslateBatch(translatableFeedTexts);
  const validTpIds = useMemo(() => new Set(TEACH_PLAN_MODES.map((m) => m.id)), []);
  const resolvedTpMode =
    page === 'teach-plan' && activeSubTab && validTpIds.has(activeSubTab) ? activeSubTab : null;
  const [localTpMode, setLocalTpMode] = useState(resolvedTpMode ?? 'short');
  const tpMode = resolvedTpMode ?? localTpMode;
  const setTpMode = (next: string) => {
    setLocalTpMode(next);
    if (page === 'teach-plan') onSubTabChange?.(next);
  };
  useEffect(() => {
    if (resolvedTpMode && resolvedTpMode !== localTpMode) {
      setLocalTpMode(resolvedTpMode);
    }
  }, [resolvedTpMode, localTpMode]);
  const [tpSearchOpen, setTpSearchOpen] = useState(false);
  const [subHref, setSubHref] = useState<string | undefined>(undefined);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tpTrackRef = useCenterActiveTab([tpMode, tpSearchOpen, page]);
  const genericTabsRef = useCenterActiveTab([subHref, page]);

  // Ответ на сообщение преподавателя
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [openReplyIds, setOpenReplyIds] = useState<Record<string, boolean>>({});
  const [replySending, setReplySending] = useState<Record<string, boolean>>({});
  const [localDemoReplies, setLocalDemoReplies] = useState<Record<string, string[]>>({});
  const [importingConsUrl, setImportingConsUrl] = useState<Record<string, 'loading' | 'error'>>({});
  const [sharingMsgId, setSharingMsgId] = useState<string | null>(null);
  const [sharePreview, setSharePreview] = useState<{
    blob: Blob;
    url: string;
    fileName: string;
    title: string;
    text: string;
  } | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [eventModal, setEventModal] = useState<{
    event: ParsedEventMatch;
    title: string;
    author: string;
  } | null>(null);

  useEffect(() => {
    const url = sharePreview?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [sharePreview?.url]);
  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const feedItemsLookupRef = useRef<Map<string, IMessage>>(new Map());
  const feedSwipeHandlersRef = useRef<{
    share: (msg: IMessage) => void;
    copy: (msg: IMessage) => void;
  } | null>(null);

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
    setOpenReplyIds({});
  }, [page]);

  // Нативные непассивные свайпы для карточек объявлений и сообщений (влево — PNG, вправо — копировать)
  useEffect(() => {
    if (page !== 'announces' && page !== 'messages') return;
    const zone = feedContainerRef.current;
    if (!zone) return;

    let bubble = document.getElementById('swipe-action-bubble');
    if (!bubble) {
      bubble = document.createElement('div');
      bubble.id = 'swipe-action-bubble';
      document.body.appendChild(bubble);
    }

    const FEED_SWIPE_ICONS: Record<string, string> = {
      share:
        '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>',
      copy:
        '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    };

    let currentCard: HTMLElement | null = null;
    let startX = 0;
    let startY = 0;
    let originalRect: DOMRect | null = null;
    let isSwiping = false;
    let isScrollDetermined = false;
    let swipeAction: 'share' | 'copy' | '' = '';
    let lastDiffX = 0;
    let vibrated = false;
    const THRESHOLD = 65;

    const onTouchStart = (e: TouchEvent) => {
      if (window.innerWidth > 960 && !window.matchMedia('(pointer: coarse)').matches) return;
      const raw = e.target as HTMLElement | null;
      if (!raw || raw.closest('button, a, input, textarea, select, .attachment-pill')) return;
      const card = raw.closest('.announce-card[data-msg-id]') as HTMLElement | null;
      if (!card) return;
      const t = e.touches[0];
      if (!t) return;

      currentCard = card;
      startX = t.clientX;
      startY = t.clientY;
      originalRect = card.getBoundingClientRect();
      isSwiping = false;
      isScrollDetermined = false;
      swipeAction = '';
      lastDiffX = 0;
      vibrated = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!currentCard || !originalRect) return;
      const t = e.touches[0];
      if (!t) return;

      const diffX = t.clientX - startX;
      const diffY = t.clientY - startY;

      if (!isScrollDetermined) {
        if (Math.abs(diffX) < 10 && Math.abs(diffY) < 10) return;
        isScrollDetermined = true;
        if (Math.abs(diffY) >= Math.abs(diffX)) {
          currentCard = null;
          return;
        }
        isSwiping = true;
        currentCard.style.setProperty('transition', 'none', 'important');
        bubble!.className = '';
      }

      if (!isSwiping) return;
      if (e.cancelable) e.preventDefault();
      lastDiffX = diffX;

      const nextAction: 'share' | 'copy' = diffX < 0 ? 'share' : 'copy';
      if (swipeAction !== nextAction) {
        swipeAction = nextAction;
        bubble!.innerHTML = FEED_SWIPE_ICONS[nextAction];
      }

      let moveX = diffX;
      if (Math.abs(moveX) > THRESHOLD) {
        moveX = (moveX > 0 ? 1 : -1) * (THRESHOLD + (Math.abs(moveX) - THRESHOLD) * 0.25);
      }
      currentCard.style.setProperty('transform', `translateX(${moveX}px)`, 'important');

      const rect = currentCard.getBoundingClientRect();
      bubble!.style.top = `${rect.top + rect.height / 2 - 15}px`;
      bubble!.style.left =
        diffX < 0
          ? `${originalRect.right + moveX / 2 - 15}px`
          : `${originalRect.left + moveX / 2 - 15}px`;
      bubble!.style.opacity = Math.abs(diffX) < 18 ? '0' : String(Math.min((Math.abs(diffX) - 18) / 36, 1));

      if (Math.abs(diffX) >= THRESHOLD) {
        bubble!.className = `active-threshold ${nextAction === 'share' ? 'action-share' : 'action-add'}`;
        if (!vibrated) {
          vibrated = true;
          navigator.vibrate?.(15);
        }
      } else {
        bubble!.className = '';
        vibrated = false;
      }
    };

    const resetSwipe = (e: TouchEvent) => {
      if (!currentCard || !isSwiping) {
        currentCard = null;
        isSwiping = false;
        return;
      }

      const endTouch = e.changedTouches?.[0];
      const endDiffX = endTouch ? endTouch.clientX - startX : lastDiffX;
      const finalDiff = Math.abs(endDiffX) > Math.abs(lastDiffX) ? endDiffX : lastDiffX;
      const target = currentCard;
      const action = swipeAction;
      const msgId = target.dataset.msgId;

      target.style.setProperty(
        'transition',
        'transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
        'important',
      );
      target.style.setProperty('transform', 'translateX(0px)', 'important');
      window.setTimeout(() => {
        target.style.removeProperty('transform');
        target.style.removeProperty('transition');
      }, 310);

      bubble!.style.opacity = '0';
      bubble!.className = '';
      currentCard = null;
      isSwiping = false;
      swipeAction = '';

      if (Math.abs(finalDiff) >= THRESHOLD && msgId) {
        const msg = feedItemsLookupRef.current.get(msgId);
        if (msg && feedSwipeHandlersRef.current) {
          if (action === 'share') feedSwipeHandlersRef.current.share(msg);
          else if (action === 'copy') feedSwipeHandlersRef.current.copy(msg);
        }
      }
    };

    zone.addEventListener('touchstart', onTouchStart, { passive: true });
    zone.addEventListener('touchmove', onTouchMove, { passive: false });
    zone.addEventListener('touchend', resetSwipe, { passive: true });
    zone.addEventListener('touchcancel', resetSwipe, { passive: true });

    return () => {
      zone.removeEventListener('touchstart', onTouchStart);
      zone.removeEventListener('touchmove', onTouchMove);
      zone.removeEventListener('touchend', resetSwipe);
      zone.removeEventListener('touchcancel', resetSwipe);
    };
  }, [page, messagesPageNum, messagesLoading]);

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

  const [tpChoiceValues, setTpChoiceValues] = useState<Record<string, string>>({});
  const [tpSubmitting, setTpSubmitting] = useState(false);

  const isTeachPlan = page === 'teach-plan';
  const isFeed = page === 'announces' || page === 'messages';
  const isAttendance = page === 'attendance';
  const isVisitsJournal = page === 'visits-journal';
  const isResources = page === 'resources';
  const isOrders = page === 'orders';
  const isContracts = page === 'contracts';
  const isAdvice = page === 'advice';
  const isAbout = page === 'about';
  const isFeedback = page === 'feedback';
  const isBlankForms = page === 'blank-forms';
  const isEduStandard = page === 'edu-standard';
  const isPortfolio = page === 'portfolio';
  const isSurveys = page === 'surveys';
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
    !isVisitsJournal &&
    !isResources &&
    !isOrders &&
    !isContracts &&
    !isAdvice &&
    !isAbout &&
    !isFeedback &&
    !isBlankForms &&
    !isEduStandard &&
    !isPortfolio &&
    !isSurveys &&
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
        const demoExtra: ITeachPlanExtraData =
          tpMode === 'advanced'
            ? {
                mode: 'advanced',
                calendarTerms: [
                  {
                    title: 'ОСЕННИЙ СЕМЕСТР',
                    events: [
                      { dateRange: '01.09.2026 - 20.12.2026', desc: 'Теоретическое обучение' },
                      { dateRange: '21.12.2026 - 17.01.2027', desc: 'Экзаменационная сессия' },
                    ],
                  },
                  {
                    title: 'ВЕСЕННИЙ СЕМЕСТР',
                    events: [
                      { dateRange: '08.02.2027 - 30.05.2027', desc: 'Теоретическое обучение' },
                      { dateRange: '31.05.2027 - 27.06.2027', desc: 'Экзаменационная сессия' },
                    ],
                  },
                ],
              }
            : tpMode === 'fcl'
              ? {
                  mode: 'fcl',
                  fclTitle: 'Факультативы 2026/2027',
                  fclRules: [
                    '1.1. Факультативные дисциплины осваиваются сверх объёма образовательной программы.',
                    '1.2. Запись осуществляется в установленные сроки голосования.',
                  ],
                  fclVotingStatus: 'Голосование закрыто',
                  fclVotingClosed: true,
                }
              : tpMode === 'ebl'
                ? {
                    mode: 'ebl',
                    eblNotice: 'Запись на элективные курсы для вашего курса сейчас не требуется.',
                  }
                : tpMode === 'choose_dis'
                  ? {
                      mode: 'choose_dis',
                      planNumber: '2026-ПМИ',
                    }
                  : { mode: 'short' };
        return {
          mode: tpMode,
          semesters: tpMode === 'short' ? DEMO_TEACH_PLAN : [],
          extra: demoExtra,
          generic: { title: 'Учебный план', submenu: [], blocks: [] },
        };
      }
      const res = await fetchLiveTeachPlan(tpMode);
      writeOfflineCache(`teach-plan-v3:${tpMode}`, res);
      return res;
    },
    initialData: () =>
      demoMode
        ? undefined
        : readOfflineCache<Awaited<ReturnType<typeof fetchLiveTeachPlan>>>(`teach-plan-v3:${tpMode}`)?.data,
    enabled: isTeachPlan,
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

  const translatableTeachPlanTexts = useMemo(() => {
    if (!isTeachPlan) return [];
    const sems = teachPlanQuery.data?.semesters ?? [];
    return sems.flatMap((sem) => sem.sections.flatMap((sec) => sec.rows.map((r) => r.subject)));
  }, [isTeachPlan, teachPlanQuery.data]);
  useTranslateBatch(translatableTeachPlanTexts);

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
              <div className="semester-inner-track" ref={tpTrackRef} style={{ overflowX: 'auto' }}>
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
                {teachPlanQuery.data?.extra?.evalPlanHref && onOpenEval && (
                  <div style={{ display: 'contents' }}>
                    {tpMode !== TEACH_PLAN_MODES[TEACH_PLAN_MODES.length - 1].id && (
                      <span className="tab-sep" />
                    )}
                    <button
                      type="button"
                      className="semester-seg-btn"
                      style={{ whiteSpace: 'nowrap' }}
                      onClick={() =>
                        onOpenEval(
                          teachPlanQuery.data!.extra!.evalPlanHref!,
                          'Оценка учебного плана',
                        )
                      }
                    >
                      Оценить учебный план
                    </button>
                  </div>
                )}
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
                                data-i18n-managed="1"
                                onClick={() =>
                                  onOpenSubject?.(row.href ?? `demo:umk:${row.id}`, row.subject)
                                }
                              >
                                {renderHighlightedText(
                                  getTranslated(row.subject, { withOriginal: true }),
                                  query,
                                )}
                              </button>
                            ) : (
                              <span className="topic-link" data-i18n-managed="1">
                                {renderHighlightedText(
                                  getTranslated(row.subject, { withOriginal: true }),
                                  query,
                                )}
                              </span>
                            )}
                          </td>
                          <td className="col-center">
                            <span className={`reporting-pill ${getReportingClass(row.reporting)}`}>
                              {translateGrade(row.reporting).toUpperCase()}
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
          (() => {
            const extra = teachPlanQuery.data?.extra;
            const hasStructuredExtra =
              Boolean(extra?.calendarTerms && extra.calendarTerms.length > 0) ||
              Boolean(extra?.fclRules && extra.fclRules.length > 0) ||
              Boolean(extra?.fclVotingStatus) ||
              Boolean(extra?.eblNotice) ||
              Boolean(extra?.planNumber) ||
              Boolean(extra?.tables && extra.tables.length > 0) ||
              Boolean(extra?.formFields && extra.formFields.some((f) => f.type !== 'hidden'));

            const handleChoiceSubmit = async (e: React.FormEvent) => {
              e.preventDefault();
              if (!extra?.formAction) return;
              if (demoMode) {
                emitPush('Выбор сохранён (демо)', 'Учебный план обновлён', 'success');
                return;
              }
              setTpSubmitting(true);
              try {
                const payload: Record<string, string> = {};
                for (const f of extra.formFields ?? []) {
                  if (f.type === 'hidden') payload[f.name] = f.value;
                  else if (f.name in tpChoiceValues) payload[f.name] = tpChoiceValues[f.name];
                  else if (f.type === 'select') payload[f.name] = f.value;
                  else if ((f.type === 'checkbox' || f.type === 'radio') && f.checked) {
                    payload[f.name] = f.value;
                  }
                }
                await submitTeachPlanChoice(extra.formAction, payload);
                emitPush('Выбор сохранён', 'Данные отправлены в ЕТИС', 'success');
                void teachPlanQuery.refetch();
              } catch (err) {
                emitPush(
                  'Ошибка сохранения',
                  err instanceof Error ? err.message : 'Не удалось сохранить выбор',
                  'error',
                );
              } finally {
                setTpSubmitting(false);
              }
            };

            return (
              <>
                {extra?.planNumber && (
                  <div className="tp-plan-head-row">
                    <h2 className="section-page-h2" style={{ margin: 0 }}>
                      Блоки дисциплин по выбору
                    </h2>
                    <span className="tp-plan-num-pill">
                      <Info size={14} /> План №{extra.planNumber}
                    </span>
                  </div>
                )}

                {extra?.calendarTerms && extra.calendarTerms.length > 0 && (
                  <section className="subject-block">
                    <h2 className="section-page-h2">Календарный учебный график</h2>
                    <div className="tp-calendar-grid">
                      {extra.calendarTerms.map((term, ti) => (
                        <div key={ti} className="reborn-card tp-calendar-card">
                          <div className="tp-calendar-title">{term.title}</div>
                          <div className="tp-calendar-events">
                            {term.events.map((ev, ei) => (
                              <div key={ei} className="tp-calendar-event">
                                {ev.dateRange && (
                                  <span className="tp-calendar-date">{ev.dateRange}</span>
                                )}
                                <span className="tp-calendar-desc">{ev.desc}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {(extra?.fclTitle || (extra?.fclRules && extra.fclRules.length > 0)) && (
                  <div className="reborn-card tp-fcl-card">
                    <div className="tp-fcl-head">
                      <div>
                        <div className="tp-fcl-title">{extra.fclTitle || 'Факультативы'}</div>
                        <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
                          Порядок освоения факультативных дисциплин в ПГНИУ
                        </div>
                      </div>
                      {extra.fclPdfHref && (
                        <a
                          href={getEtisFileUrl(extra.fclPdfHref)}
                          target="_blank"
                          rel="noreferrer"
                          className="attachment-pill"
                        >
                          <FilePdf size={15} color="var(--color-red)" />
                          <span>Текст Положения</span>
                        </a>
                      )}
                    </div>
                    {extra.fclRules && extra.fclRules.length > 0 && (
                      <div className="tp-fcl-rules">
                        {extra.fclRules.map((rule, ri) => (
                          <div key={ri} className="tp-fcl-rule-row">
                            <span className="tp-fcl-bullet">•</span>
                            <span>{rule}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {extra?.fclVotingStatus && (
                  <div
                    className={`reborn-card tp-status-banner ${extra.fclVotingClosed ? 'is-closed' : 'is-open'}`}
                  >
                    <span className="tp-status-icon">
                      {extra.fclVotingClosed ? (
                        <LockSimple size={20} />
                      ) : (
                        <CheckCircle size={20} color="var(--color-green)" />
                      )}
                    </span>
                    <div>
                      <div className="modal-row-title">{extra.fclVotingStatus}</div>
                      <div className="modal-row-sub">
                        {extra.fclVotingClosed
                          ? 'Сроки подачи заявок на выбор факультативов истекли.'
                          : 'Вы можете выбрать интересующие вас дисциплины из списка.'}
                      </div>
                    </div>
                  </div>
                )}

                {extra?.eblNotice && (
                  <div className="reborn-card tp-status-banner is-closed">
                    <span className="tp-status-icon">
                      <CalendarBlank size={20} />
                    </span>
                    <div>
                      <div className="modal-row-title">{extra.eblNotice}</div>
                      <div className="modal-row-sub">
                        Запись на элективные курсы для вашего курса и направления сейчас не требуется.
                      </div>
                    </div>
                  </div>
                )}

                {extra?.formFields &&
                  extra.formFields.some((f) => f.type !== 'hidden') &&
                  extra.formAction && (
                    <form
                      className="reborn-card"
                      onSubmit={handleChoiceSubmit}
                      style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}
                    >
                      {extra.formFields
                        .filter((f) => f.type !== 'hidden')
                        .map((field, fi) => (
                          <div key={`${field.name}-${fi}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {field.type === 'select' && field.options ? (
                              <>
                                <label className="pair-modal-label">{field.label}</label>
                                <select
                                  className="select"
                                  value={tpChoiceValues[field.name] ?? field.value}
                                  onChange={(e) =>
                                    setTpChoiceValues((prev) => ({
                                      ...prev,
                                      [field.name]: e.target.value,
                                    }))
                                  }
                                >
                                  {field.options.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </>
                            ) : (
                              <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: '0.9rem' }}>
                                <input
                                  type={field.type === 'radio' ? 'radio' : 'checkbox'}
                                  name={field.name}
                                  checked={
                                    field.name in tpChoiceValues
                                      ? tpChoiceValues[field.name] === field.value
                                      : Boolean(field.checked)
                                  }
                                  onChange={(e) => {
                                    setTpChoiceValues((prev) => {
                                      const next = { ...prev };
                                      if (e.target.checked) next[field.name] = field.value;
                                      else delete next[field.name];
                                      return next;
                                    });
                                  }}
                                />
                                <span>{field.label}</span>
                              </label>
                            )}
                          </div>
                        ))}
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button type="submit" className="btn btn-gradient" disabled={tpSubmitting}>
                          {tpSubmitting ? 'Сохраняем…' : extra.submitLabel || 'Сохранить выбор'}
                        </button>
                      </div>
                    </form>
                  )}

                {extra?.tables && extra.tables.length > 0 ? (
                  extra.tables.map((tbl, ti) => {
                    const filteredRows = tbl.rows.filter(
                      (r) => !q || r.some((cell) => cell.text.toLowerCase().includes(q)),
                    );
                    if (filteredRows.length === 0) return null;
                    return (
                      <section key={ti} className="subject-block">
                        {tbl.title &&
                          !(
                            extra?.planNumber &&
                            tbl.title.trim().toLowerCase() === 'блоки дисциплин по выбору'
                          ) && (
                            <h3 className="section-page-h2" style={{ fontSize: '1.05rem' }}>
                              {tbl.title}
                            </h3>
                          )}
                        <div className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
                          <table className="evolved-table">
                            {tbl.headers.length > 0 && (
                              <thead>
                                <tr>
                                  {tbl.headers.map((h, hi) => (
                                    <th key={hi}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                            )}
                            <tbody>
                              {filteredRows.map((row, ri) => (
                                <tr key={ri}>
                                  {row.map((cell, ci) => (
                                    <td key={ci} className={ci === 0 ? 'col-primary' : ''}>
                                      {cell.href ? (
                                        <button
                                          type="button"
                                          className="topic-link topic-link-btn"
                                          onClick={() => onOpenSubject?.(cell.href!, cell.text)}
                                        >
                                          {renderHighlightedText(cell.text, query)}
                                        </button>
                                      ) : (
                                        renderHighlightedText(cell.text, query)
                                      )}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    );
                  })
                ) : !hasStructuredExtra && teachPlanQuery.data?.generic ? (
                  <RenderGenericBlocks
                    blocks={teachPlanQuery.data.generic.blocks}
                    query={query}
                    onNavigateHref={(href, label) => {
                      onOpenSubject?.(href, label || 'Дисциплина');
                    }}
                  />
                ) : null}
              </>
            );
          })()}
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

    const handleShareMessagePng = async (msg: IMessage) => {
      setSharingMsgId(msg.id);
      try {
        const resolved = settings
          ? resolveTheme(settings.theme, {
              themeSwitchMode: settings.themeSwitchMode,
              oledNight: settings.oledNight,
              manualTheme: settings.manualTheme,
              scheduleStart: settings.themeScheduleStart,
              scheduleEnd: settings.themeScheduleEnd,
            })
          : 'light';
        const isDark = resolved !== 'light';
        const isOled = resolved === 'night';
        const palette =
          settings && settings.accent.separateThemeColors && isDark
            ? settings.accent.darkColors
            : (settings?.accent.lightColors ?? ['#5856D6', '#8E8CF0']);

        const hasSubj = Boolean(msg.subject && msg.subject !== 'Объявление');
        const subjFull = hasSubj ? `${msg.subject}${msg.theme ? ` · ${msg.theme}` : ''}` : undefined;
        const cleanParagraphs = (msg.paragraphs?.length ? msg.paragraphs : [msg.text]).filter(
          (p) => !/^прикрепл[её]нные\s+файлы:?\s*$/i.test(p.trim()),
        );
        const bodyText = cleanParagraphs.join('\n');
        const blob = await renderMessageToPngBlob({
          author: msg.author,
          date: msg.date || '',
          title: subjFull,
          body: bodyText,
          isAnnounce: page === 'announces',
          attachments: msg.attachments,
          watermark: settings?.screenshotWatermark ?? false,
          isDark,
          isOled,
          accentPrimary: palette[0],
        });

        const fileName = `etis-${page === 'announces' ? 'announce' : 'message'}-${msg.id.slice(-6)}.png`;
        const url = URL.createObjectURL(blob);
        const fullText = [
          `${msg.author}${msg.date ? ` (${msg.date})` : ''}`,
          subjFull ?? '',
          bodyText,
        ]
          .filter(Boolean)
          .join('\n\n');

        setShareFeedback(null);
        setSharePreview({
          blob,
          url,
          fileName,
          title: subjFull || msg.author || 'Объявление ЕТИС',
          text: fullText,
        });
      } catch {
        emitPush('Не удалось создать скриншот', undefined, 'error');
      } finally {
        setSharingMsgId(null);
      }
    };

    const handleDownloadSharePreview = () => {
      if (!sharePreview) return;
      const a = document.createElement('a');
      a.href = sharePreview.url;
      a.download = sharePreview.fileName;
      a.click();
      setShareFeedback('Сохранено');
      window.setTimeout(() => setShareFeedback(null), 1800);
    };

    const handleSharePreviewAction = async () => {
      if (!sharePreview) return;
      const file = new File([sharePreview.blob], sharePreview.fileName, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: sharePreview.title,
          });
          setShareFeedback('Отправлено');
          window.setTimeout(() => setShareFeedback(null), 1800);
          return;
        } catch {
          // fallback к буферу обмена
        }
      }
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': sharePreview.blob })]);
          setShareFeedback('Скопировано');
          window.setTimeout(() => setShareFeedback(null), 1800);
          return;
        } catch {
          // fallback к тексту
        }
      }
      try {
        await navigator.clipboard.writeText(sharePreview.text);
        setShareFeedback('Текст скопирован');
        window.setTimeout(() => setShareFeedback(null), 1800);
      } catch {
        emitPush('Не удалось поделиться', undefined, 'error');
      }
    };

    const handleCopyMessageText = async (msg: IMessage) => {
      const bodyText = (msg.paragraphs?.length ? msg.paragraphs : [msg.text]).join('\n');
      const full = [
        `${msg.author}${msg.date ? ` (${msg.date})` : ''}`,
        msg.subject && msg.subject !== 'Объявление' ? msg.subject : '',
        bodyText,
      ]
        .filter(Boolean)
        .join('\n\n');
      try {
        await navigator.clipboard.writeText(full);
        emitPush('Текст скопирован', msg.author, 'success');
      } catch {
        emitPush('Не удалось скопировать текст', undefined, 'error');
      }
    };

    // Заполняем актуальный справочник сообщений и обработчики свайпов
    feedItemsLookupRef.current.clear();
    for (const item of filteredFeed) feedItemsLookupRef.current.set(item.id, item);
    feedSwipeHandlersRef.current = {
      share: (msg) => void handleShareMessagePng(msg),
      copy: (msg) => void handleCopyMessageText(msg),
    };

    const renderSmartDateParagraph = (
      rawText: string,
      fallbackTitle: string,
      authorName: string,
    ) => {
      const segments = parseEventLinks(rawText);
      return segments.map((seg, si) =>
        seg.type === 'text' ? (
          <span key={si}>{renderHighlightedText(seg.text, query)}</span>
        ) : (
          <button
            key={si}
            type="button"
            className="event-date-pill"
            onClick={() =>
              setEventModal({
                event: seg.event,
                title: fallbackTitle,
                author: authorName,
              })
            }
            title={`Добавить событие (${seg.event.dateLabel}, ${seg.event.timeStart})`}
          >
            {renderHighlightedText(seg.text, query)}
          </button>
        ),
      );
    };

    const totalPages = page === 'messages' ? (messagesPage?.lastPage ?? 1) : 1;

    return (
      <div
        key={`feed-${page}-${messagesPageNum}`}
        ref={feedContainerRef}
        className="reborn-main reborn-stagger"
      >
        {feedMessages.length > 0 && (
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
        )}

        {messagesLoading && <AnnounceSkeletonList count={3} />}

        {!messagesLoading && filteredFeed.length === 0 && (
          <RebornEmptyState
            icon={
              q ? (
                <MagnifyingGlass size={44} weight="regular" />
              ) : page === 'announces' ? (
                <Megaphone size={44} weight="regular" />
              ) : (
                <EnvelopeSimple size={44} weight="regular" />
              )
            }
            title={
              q
                ? 'Ничего не нашлось'
                : page === 'announces'
                  ? 'Объявлений пока нет'
                  : 'Сообщений пока нет'
            }
            subtitle={
              q
                ? `По запросу «${query.trim()}» ничего не найдено.`
                : page === 'announces'
                  ? 'В этом разделе ещё не опубликовано ни одного официального объявления.'
                  : 'У вас нет входящих сообщений от преподавателей.'
            }
          />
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
          const subjectFull = hasSubject ? `${m.subject}${m.theme ? ` · ${m.theme}` : ''}` : '';
          const bodyParagraphs = (m.paragraphs?.length ? m.paragraphs : [m.text]).filter(
            (p) => !/^прикрепл[её]нные\s+файлы:?\s*$/i.test(p.trim()),
          );
          const hasReplyBtn = page === 'messages' && Boolean(m.answerID);
          const hasAttachments = Boolean(m.attachments && m.attachments.length > 0);
          const isReplyOpen = Boolean(openReplyIds[m.id]);

          const isShowingOriginal = Boolean(showOriginalMap[m.id]);
          const shouldTranslateCard = lang !== 'ru' && !isShowingOriginal;
          const displayAuthor = shouldTranslateCard ? formatAuthorName(m.author) : m.author;
          const displaySubject = shouldTranslateCard
            ? getTranslated(subjectFull, { withOriginal: page === 'messages' })
            : subjectFull;

          return (
            <article
              key={m.id}
              className="reborn-card announce-card"
              data-msg-id={m.id}
              data-i18n-managed={isShowingOriginal ? '1' : undefined}
            >
              <div className={`announce-header-row ${!hasSubject ? 'has-bottom-border' : ''}`}>
                <div className="announce-author">
                  {page === 'announces' ? (
                    <Megaphone size={19} weight="regular" />
                  ) : (
                    <User size={19} weight="regular" />
                  )}
                  <span>{renderHighlightedText(displayAuthor, query)}</span>
                </div>
                <div className="announce-date-wrap">
                  {lang !== 'ru' && (
                    <button
                      type="button"
                      className="announce-translate-toggle-btn"
                      data-i18n-managed="1"
                      onClick={() =>
                        setShowOriginalMap((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                      }
                      title={isShowingOriginal ? t('common.showTranslation') : t('common.showOriginal')}
                    >
                      {isShowingOriginal ? t('common.showTranslation') : t('common.showOriginal')}
                    </button>
                  )}
                  {m.date && <span className="announce-date">{m.date}</span>}
                  {m.unread && !seenFeedSigs.has(getFeedSig(m)) && <span className="msg-unread-dot" />}
                  <button
                    type="button"
                    className="announce-action-icon-btn"
                    onClick={() => void handleCopyMessageText(m)}
                    title="Скопировать текст"
                  >
                    <CopySimple size={15} />
                  </button>
                  <button
                    type="button"
                    className="announce-action-icon-btn"
                    onClick={() => void handleShareMessagePng(m)}
                    disabled={sharingMsgId === m.id}
                    title="Поделиться карточкой (PNG)"
                  >
                    {sharingMsgId === m.id ? (
                      <SpinnerGap size={15} className="spin-icon" />
                    ) : (
                      <Export size={15} />
                    )}
                  </button>
                </div>
              </div>

              {hasSubject && (
                <div
                  className="announce-subject"
                  data-i18n-managed={page === 'messages' ? '1' : undefined}
                >
                  {renderSmartDateParagraph(displaySubject, displaySubject, m.author)}
                </div>
              )}

              <div className="announce-body">
                {bodyParagraphs.map((p, pi) => {
                  const displayParagraph = shouldTranslateCard ? getTranslated(p) : p;
                  return (
                    <p key={pi} className="announce-paragraph">
                      {renderSmartDateParagraph(
                        displayParagraph,
                        (hasSubject ? m.subject : '') || p.slice(0, 72).trim() || 'Событие из объявления',
                        m.author,
                      )}
                    </p>
                  );
                })}
              </div>

              {(hasReplyBtn || hasAttachments) && (
                <div className={page === 'messages' ? 'msg-footer' : 'announce-attachments'}>
                  {hasReplyBtn && (
                    <button
                      type="button"
                      className="btn btn-gradient msg-reply-toggle-btn"
                      onClick={() =>
                        setOpenReplyIds((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                      }
                    >
                      <ArrowBendUpLeft size={16} weight="bold" />
                      <span>Ответить</span>
                    </button>
                  )}

                  {hasAttachments && (
                    <div className={page === 'messages' ? 'msg-attachments-scroll' : 'announce-attachments-inner'} style={page === 'messages' ? undefined : { display: 'contents' }}>
                      {m.attachments!.map((att, ai) => {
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

              {hasReplyBtn && isReplyOpen && (
                <form
                  className="message-reply-box"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendReply(m);
                  }}
                >
                  <textarea
                    placeholder="Написать ответ преподавателю…"
                    value={replyDrafts[m.id] ?? ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))
                    }
                    disabled={Boolean(replySending[m.id])}
                    autoFocus
                  />
                  <div className="message-reply-box-footer">
                    <span className="message-reply-hint">
                      Ответ будет отправлен преподавателю в ЕТИС
                    </span>
                    <button
                      type="submit"
                      className="btn btn-gradient"
                      disabled={Boolean(replySending[m.id]) || !(replyDrafts[m.id] ?? '').trim()}
                    >
                      <PaperPlaneTilt size={15} weight="fill" />
                      <span>{replySending[m.id] ? 'Отправка…' : 'Отправить'}</span>
                    </button>
                  </div>
                </form>
              )}
            </article>
          );
        })}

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

        {sharePreview && (
          <div className="modal-backdrop" onClick={() => setSharePreview(null)}>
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
                <button
                  type="button"
                  className="modal-sheet-close-btn"
                  onClick={() => setSharePreview(null)}
                  title="Закрыть"
                >
                  <X size={21} />
                </button>
              </div>

              <div className="share-preview-body">
                <div className="share-preview-frame">
                  <img
                    src={sharePreview.url}
                    alt={sharePreview.title}
                    className="share-preview-img"
                  />
                </div>
              </div>

              <div className="share-preview-actions">
                <button
                  type="button"
                  className="share-download-pill"
                  onClick={handleDownloadSharePreview}
                >
                  <DownloadSimple size={18} weight="bold" />
                  <span>Скачать</span>
                </button>
                <button
                  type="button"
                  className="share-secondary-pill"
                  onClick={() => void handleSharePreviewAction()}
                >
                  <ShareNetwork size={17} />
                  <span>{shareFeedback ?? 'Поделиться'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {eventModal && (
          <div className="modal-backdrop" onClick={() => setEventModal(null)}>
            <div
              className="modal-panel"
              style={{ maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 14 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="drawer-handle modal-sheet-handle" />
              <div className="modal-header" style={{ marginBottom: 0 }}>
                <div>
                  <h3 className="modal-pane-title">Добавить событие</h3>
                  <div className="muted" style={{ fontSize: '0.84rem', marginTop: 2 }}>
                    {eventModal.event.weekday}, {eventModal.event.dateLabel} · {eventModal.event.timeStart}
                    {eventModal.event.audience ? ` · ${eventModal.event.audience}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="modal-sheet-close-btn"
                  onClick={() => setEventModal(null)}
                >
                  <X size={20} />
                </button>
              </div>

              <div className="modal-group-card">
                <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                  <div className="modal-row-title">{eventModal.title}</div>
                  <div className="modal-row-sub">{eventModal.author}</div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {onAddCustomPair && (
                  <button
                    type="button"
                    className="btn btn-gradient"
                    style={{ width: '100%', padding: '12px 16px' }}
                    onClick={() => {
                      onAddCustomPair({
                        id: `ev-${Date.now()}`,
                        weekday: eventModal.event.weekday,
                        pair: {
                          id: `ev-pair-${Date.now()}`,
                          position: 0,
                          timeStart: eventModal.event.timeStart,
                          timeEnd: eventModal.event.timeEnd,
                          subject: eventModal.title,
                          type: 'custom',
                          typeLabel: 'Событие',
                          shortType: 'СОБ',
                          audience: eventModal.event.audience,
                          building: '',
                          teacher: eventModal.author,
                          source: 'custom',
                        },
                      });
                      emitPush(
                        'Событие добавлено в расписание',
                        `${eventModal.event.weekday}, ${eventModal.event.timeStart}`,
                        'success',
                        { icon: 'calendar' },
                      );
                      setEventModal(null);
                    }}
                  >
                    <CalendarPlus size={18} weight="bold" />
                    <span>Добавить в расписание</span>
                  </button>
                )}

                {onAddNote && (
                  <button
                    type="button"
                    className="btn"
                    style={{ width: '100%', padding: '12px 16px' }}
                    onClick={() => {
                      onAddNote({
                        subject: eventModal.title,
                        text: `Событие из объявления (${eventModal.author})`,
                        dueDate: `${eventModal.event.isoDate} ${eventModal.event.timeStart}`,
                        reminder: '1h',
                      });
                      emitPush(
                        'Добавлено в дедлайны дневника',
                        `${eventModal.event.dateLabel} · ${eventModal.event.timeStart}`,
                        'success',
                      );
                      setEventModal(null);
                    }}
                  >
                    <BookOpenText size={18} />
                    <span>Добавить в дневник (дедлайн)</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  /* ==================== 3. СПЕЦИАЛИЗИРОВАННЫЕ РАЗДЕЛЫ REBORN ==================== */
  if (isAttendance) {
    return <AbsencesSection demoMode={demoMode} />;
  }
  if (isVisitsJournal) {
    return <VisitsJournalSection demoMode={demoMode} />;
  }
  if (isResources) {
    return <ElectronicResourcesSection demoMode={demoMode} />;
  }
  if (isOrders) {
    return <OrdersSection demoMode={demoMode} />;
  }
  if (isContracts) {
    return <ContractsSection demoMode={demoMode} />;
  }
  if (isAdvice) {
    return <AdviceSection demoMode={demoMode} />;
  }
  if (isAbout) {
    return <AboutSection demoMode={demoMode} />;
  }
  if (isFeedback) {
    return <FeedbackSection demoMode={demoMode} />;
  }
  if (isBlankForms) {
    return <BlankFormsSection demoMode={demoMode} />;
  }
  if (isEduStandard) {
    return <EduStandardSection demoMode={demoMode} />;
  }
  if (isPortfolio) {
    return <PortfolioSection demoMode={demoMode} />;
  }
  if (isSurveys) {
    return <SpecialSurveysSection demoMode={demoMode} />;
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
      <div className="reborn-main reborn-stagger">
        <h2 className="section-page-h2">Смена личной записи</h2>
        {personalRecordsQuery.isLoading && (
          <div className="reborn-card muted" style={{ padding: 20 }}>
            Загружаем личные записи…
          </div>
        )}
        {!personalRecordsQuery.isLoading && records.length === 0 && (
          <RebornEmptyState
            icon={<User size={44} weight="regular" />}
            title="Личных записей нет"
            subtitle="В вашем аккаунте не найдено дополнительных учебных профилей."
          />
        )}
        {records.map((rec) => (
          <article
            key={rec.index}
            className="reborn-card"
            style={{
              padding: '18px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              border: rec.isCurrent
                ? '1.5px solid color-mix(in srgb, var(--color-accent-primary) 45%, transparent)'
                : undefined,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
              <span
                className="data-icon-box"
                style={{
                  background: rec.isCurrent
                    ? 'var(--color-accent-active)'
                    : 'var(--color-highlight)',
                  color: rec.isCurrent
                    ? 'var(--color-accent-primary)'
                    : 'var(--color-text-secondary)',
                  flexShrink: 0,
                }}
              >
                <DirectionIcon direction={rec.speciality || rec.faculty} size={22} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '1.02rem', lineHeight: 1.3 }}>
                    {rec.speciality}
                  </div>
                  <span
                    className={`grade-badge ${rec.isCurrent ? 'g5' : 'pass'}`}
                    style={{ fontSize: '0.76rem', padding: '4px 10px' }}
                  >
                    {rec.isCurrent ? 'Текущая' : rec.status}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: '0.86rem', marginTop: 6, lineHeight: 1.45 }}>
                  {rec.faculty}
                </div>
                <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
                  {rec.educationForm} · набор {rec.year}
                </div>
              </div>
            </div>

            {!rec.isCurrent && rec.id && (
              <button
                type="button"
                className="btn btn-gradient"
                style={{ width: '100%', padding: '11px 16px', justifyContent: 'center' }}
                disabled={switchingRecordId === rec.id}
                onClick={() => handleSwitch(rec.id!)}
              >
                {switchingRecordId === rec.id ? 'Переключаем…' : 'Выбрать эту запись'}
              </button>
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
      <div className="reborn-main reborn-stagger">
        <h2 className="section-page-h2">Смена пароля ЕТИС</h2>
        <form
          className="reborn-card"
          onSubmit={handlePasswordSubmit}
          style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '20px 20px 22px', maxWidth: 520 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 2 }}>
            <span
              className="data-icon-box"
              style={{ background: 'var(--color-accent-active)', color: 'var(--color-accent-primary)' }}
            >
              <LockSimple size={21} weight="duotone" />
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>Обновление пароля</div>
              <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
                Минимум 6 символов. Пароль изменится в системе ЕТИС ПГНИУ.
              </div>
            </div>
          </div>

          <div className="reborn-pill-field">
            <LockSimple size={17} color="var(--color-text-secondary)" />
            <input
              type="password"
              placeholder="Текущий пароль"
              value={oldPass}
              onChange={(e) => setOldPass(e.target.value)}
              required
            />
          </div>
          <div className="reborn-pill-field">
            <LockSimple size={17} color="var(--color-text-secondary)" />
            <input
              type="password"
              placeholder="Новый пароль"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              required
            />
          </div>
          <div className="reborn-pill-field">
            <Check size={17} color="var(--color-text-secondary)" />
            <input
              type="password"
              placeholder="Повторите новый пароль"
              value={confirmPass}
              onChange={(e) => setConfirmPass(e.target.value)}
              required
            />
          </div>
          {formStatus && (
            <div className={formStatus.ok ? 'login-success-box' : 'login-error-box'}>
              {formStatus.ok ? <CheckCircle size={17} weight="fill" /> : <WarningCircle size={17} weight="fill" />}
              <span>{formStatus.text}</span>
            </div>
          )}
          <button
            type="submit"
            className="btn btn-gradient"
            style={{ width: '100%', padding: '12px 16px', justifyContent: 'center', marginTop: 2 }}
            disabled={formBusy}
          >
            {formBusy ? 'Сохраняем…' : 'Сменить пароль'}
          </button>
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
      <div className="reborn-main reborn-stagger">
        <h2 className="section-page-h2">Указать электронную почту</h2>
        <form
          className="reborn-card"
          onSubmit={handleEmailSubmit}
          style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '20px 20px 22px', maxWidth: 520 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 2 }}>
            <span
              className="data-icon-box"
              style={{ background: 'var(--color-accent-active)', color: 'var(--color-accent-primary)' }}
            >
              <EnvelopeSimple size={21} weight="duotone" />
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>Электронная почта</div>
              <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2, lineHeight: 1.4 }}>
                После отправки на указанный адрес придёт письмо со ссылкой подтверждения от ЕТИС ПГНИУ.
              </div>
            </div>
          </div>

          <div className="reborn-pill-field">
            <EnvelopeSimple size={17} color="var(--color-text-secondary)" />
            <input
              type="email"
              placeholder="student@psu.ru"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              required
            />
          </div>
          {formStatus && (
            <div className={formStatus.ok ? 'login-success-box' : 'login-error-box'}>
              {formStatus.ok ? <CheckCircle size={17} weight="fill" /> : <WarningCircle size={17} weight="fill" />}
              <span>{formStatus.text}</span>
            </div>
          )}
          <button
            type="submit"
            className="btn btn-gradient"
            style={{ width: '100%', padding: '12px 16px', justifyContent: 'center', marginTop: 2 }}
            disabled={formBusy}
          >
            {formBusy ? 'Отправляем…' : 'Сохранить email'}
          </button>
        </form>
      </div>
    );
  }

  /* ==================== 6.1 ПРЕПОДАВАТЕЛИ, БИБЛИОТЕКА, СПРАВКИ, ФИЗКУЛЬТУРА, АНКЕТИРОВАНИЕ ==================== */
  if (isTeachers) {
    return (
      <TeachersSection
        demoMode={demoMode}
        onOpenTeacherTimetable={onOpenTeacherTimetable}
      />
    );
  }
  if (isLibrary) {
    const libMode =
      activeSubTab === 'recommend' || activeSubTab === 'catalog' || activeSubTab === 'history'
        ? activeSubTab
        : null;
    return (
      <LibrarySection
        demoMode={demoMode}
        activeMode={libMode}
        onModeChange={(next) => onSubTabChange?.(next)}
      />
    );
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
        <div className="segmented-capsule" ref={genericTabsRef}>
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
