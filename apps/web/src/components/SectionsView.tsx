import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowSquareOut,
  ChatsCircle,
  MagnifyingGlass,
  Megaphone,
  Paperclip,
  X,
} from '@phosphor-icons/react';
import type { GenericPageBlock, IMessage } from '@etis-pwa/core';
import type { PageId } from './Sidebar';
import {
  fetchGenericEtisPage,
  fetchLiveTeachPlan,
  getEtisFileUrl,
} from '../api/client';

interface SectionsViewProps {
  page: Exclude<PageId, 'timetable' | 'marks'>;
  messages: IMessage[];
  messagesLoading?: boolean;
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
  onNavigateHref?: (href: string) => void;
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
                                onClick={() => onNavigateHref?.(cell.href!)}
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
                        onClick={() => onNavigateHref?.(link.href)}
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

export function SectionsView({ page, messages, messagesLoading }: SectionsViewProps) {
  const [query, setQuery] = useState('');
  const [tpMode, setTpMode] = useState('short');
  const [tpSearchOpen, setTpSearchOpen] = useState(false);
  const [subHref, setSubHref] = useState<string | undefined>(undefined);

  useEffect(() => {
    setQuery('');
    setSubHref(undefined);
  }, [page]);

  const isTeachPlan = page === 'teach-plan';
  const isFeed = page === 'announces' || page === 'messages';
  const isGenericEtis = !isTeachPlan && !isFeed;

  const teachPlanQuery = useQuery({
    queryKey: ['live-teach-plan', tpMode],
    queryFn: () => fetchLiveTeachPlan(tpMode),
    enabled: isTeachPlan,
  });

  const genericQuery = useQuery({
    queryKey: ['live-etis-page', page, subHref],
    queryFn: () => fetchGenericEtisPage(page, subHref),
    enabled: isGenericEtis,
  });

  const q = query.trim().toLowerCase();

  /* ==================== 1. МОЙ УЧЕБНЫЙ ПЛАН (ТОЧНО КАК IMAGE 6!) ==================== */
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
      <div className="reborn-main">
        {/* Единая капсула: подвкладки + кнопка поиска справа (как на Image 6!) */}
        <div className="semester-unified-bar">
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
          <div className="semester-actions-group">
            <button
              onClick={() => setTpSearchOpen((v) => !v)}
              title="Поиск по учебному плану"
              style={{ color: tpSearchOpen ? 'var(--color-accent-primary)' : undefined }}
            >
              <MagnifyingGlass size={16} />
            </button>
          </div>
        </div>

        {tpSearchOpen && (
          <div className="pill-search-box">
            <MagnifyingGlass size={17} color="var(--color-text-secondary)" />
            <input
              autoFocus
              placeholder="Поиск дисциплины…"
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
        )}

        {teachPlanQuery.isLoading && <div className="reborn-card muted">Загружаем учебный план…</div>}
        {teachPlanQuery.error && (
          <div className="reborn-card muted">Ошибка: {(teachPlanQuery.error as Error).message}</div>
        )}

        {!teachPlanQuery.isLoading && filteredSemesters.length > 0 &&
          filteredSemesters.map((sem) => (
            <section key={sem.id} className="subject-block">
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
                            <span className="topic-link">{row.subject}</span>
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
            <RenderGenericBlocks blocks={teachPlanQuery.data.generic.blocks} query={query} />
          )}
      </div>
    );
  }

  /* ==================== 2. ОБЪЯВЛЕНИЯ И СООБЩЕНИЯ (ТОЧНО КАК IMAGE 4!) ==================== */
  if (isFeed) {
    const filtered = useMemo(
      () =>
        messages.filter(
          (m) =>
            !q ||
            m.author.toLowerCase().includes(q) ||
            m.subject.toLowerCase().includes(q) ||
            m.text.toLowerCase().includes(q),
        ),
      [messages, q],
    );

    return (
      <div className="reborn-main">
        <div className="pill-search-box">
          <MagnifyingGlass size={18} color="var(--color-text-secondary)" />
          <input
            placeholder="Поиск"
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

        {messagesLoading && (
          <div className="reborn-card muted">
            Загружаем {page === 'announces' ? 'объявления' : 'сообщения'}…
          </div>
        )}

        {!messagesLoading && filtered.length === 0 && (
          <div className="reborn-card muted">
            {page === 'announces' ? 'Объявлений не найдено.' : 'Сообщений от преподавателей нет.'}
          </div>
        )}

        {filtered.map((m) => (
          <article key={m.id} className="reborn-card announce-card">
            <div className="announce-header-row">
              <div className="announce-author">
                {page === 'announces' ? <Megaphone size={18} /> : <ChatsCircle size={18} />}
                <span>{m.author}</span>
              </div>
              {m.date && <span className="announce-date">{m.date}</span>}
            </div>

            {m.subject && m.subject !== 'Объявление' && (
              <div className="announce-subject">{m.subject}</div>
            )}

            <div className="announce-divider" />

            <div className="announce-body">
              {(m.paragraphs?.length ? m.paragraphs : [m.text]).map((p, pi) => (
                <p key={pi} className="announce-paragraph">
                  {p}
                </p>
              ))}
            </div>

            {m.attachments && m.attachments.length > 0 && (
              <div className="announce-attachments">
                {m.attachments.map((att, ai) => (
                  <a
                    key={ai}
                    href={getEtisFileUrl(att.url)}
                    target="_blank"
                    rel="noreferrer"
                    className="attachment-pill"
                  >
                    <Paperclip size={15} />
                    <span>{att.name}</span>
                  </a>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    );
  }

  /* ==================== 3. ВСЕ ОСТАЛЬНЫЕ 20+ ВКЛАДОК ЕТИС (ЖИВОЙ ПАРСИНГ!) ==================== */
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

      {genericQuery.isLoading && <div className="reborn-card muted">Загружаем раздел из ЕТИС…</div>}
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
