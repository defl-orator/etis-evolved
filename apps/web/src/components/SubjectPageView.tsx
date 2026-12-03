import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowSquareOut,
  ChatText,
  Paperclip,
  User,
  Users,
} from '@phosphor-icons/react';
import type { GenericEtisPage, IPair, ITimeTable } from '@etis-pwa/core';
import { fetchSubjectDetails, getEtisFileUrl } from '../api/client';
import { AnnounceSkeletonList } from './Skeletons';

interface SubjectPageViewProps {
  pair: IPair;
  timetable?: ITimeTable;
  demoMode?: boolean;
  onBack: () => void;
}

function getTypePillColors(raw: string): { bg: string; color: string; label: string } {
  const t = raw.trim().toLowerCase();
  if (t.startsWith('лек')) return { bg: 'rgba(0, 122, 255, 0.12)', color: 'var(--color-blue)', label: 'ЛЕК' };
  if (t.startsWith('практ')) return { bg: 'rgba(52, 199, 89, 0.12)', color: 'var(--color-green)', label: 'ПРАКТ' };
  if (t.startsWith('лаб')) return { bg: 'rgba(255, 149, 0, 0.12)', color: 'var(--color-warning)', label: 'ЛАБ' };
  if (t.includes('зач')) return { bg: 'rgba(85, 197, 209, 0.15)', color: '#008B8B', label: 'ЗАЧЁТ' };
  if (t.includes('экз')) return { bg: 'rgba(175, 82, 222, 0.15)', color: '#AF52DE', label: 'ЭКЗАМЕН' };
  return { bg: 'var(--color-highlight)', color: 'var(--color-text-secondary)', label: raw.toUpperCase() };
}

function normalizeEtisExternalUrl(href: string): string {
  if (/^https?:\/\//i.test(href)) return href;
  return `https://student.psu.ru/pls/stu_cus_et/${href.replace(/^\/+/, '').replace(/^pls\/stu_cus_et\//i, '')}`;
}

export function SubjectPageView({
  pair,
  timetable,
  demoMode,
  onBack,
}: SubjectPageViewProps) {
  const [hrefStack, setHrefStack] = useState<string[]>(() =>
    pair.subjectLink ? [pair.subjectLink] : [],
  );
  const currentHref = hrefStack[hrefStack.length - 1];

  const [loading, setLoading] = useState(Boolean(currentHref && !demoMode));
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<GenericEtisPage | null>(null);

  useEffect(() => {
    setHrefStack(pair.subjectLink ? [pair.subjectLink] : []);
  }, [pair.id, pair.subjectLink]);

  useEffect(() => {
    if (!currentHref || demoMode) {
      setLoading(false);
      setPage(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    fetchSubjectDetails(currentHref)
      .then((res) => {
        if (active) setPage(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Не удалось загрузить страницу дисциплины');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentHref, demoMode]);

  // Собираем преподавателей этой дисциплины из текущего расписания (как в Reborn theme.js!)
  const teachersList = useMemo(() => {
    const map = new Map<string, { name: string; types: Set<string> }>();
    const normSubj = pair.subject.trim().toLowerCase();

    const addEntry = (teacherName: string, shortType: string) => {
      const cleanName = teacherName.trim();
      if (!cleanName) return;
      const key = cleanName.replace(/\.\s*/g, '.').toLowerCase();
      if (!map.has(key)) map.set(key, { name: cleanName, types: new Set() });
      if (shortType) map.get(key)!.types.add(shortType);
    };

    addEntry(pair.teacher, pair.shortType);
    for (const day of timetable?.days ?? []) {
      for (const p of day.pairs) {
        if (p.subject.trim().toLowerCase() === normSubj) {
          addEntry(p.teacher, p.shortType);
        }
      }
    }
    return Array.from(map.values()).map((t) => ({ name: t.name, types: Array.from(t.types) }));
  }, [pair, timetable]);

  // Ищем ссылку «Оставить отзыв» (estimate_tpr_form / estimate_tt_form)
  const estimateHref = useMemo(() => {
    if (page) {
      for (const b of page.blocks) {
        if (b.type === 'card') {
          const found = b.links.find((l) => /estimate_(tpr|tt)_form/i.test(l.href));
          if (found) return normalizeEtisExternalUrl(found.href);
        }
      }
    }
    if (pair.evalLink) return normalizeEtisExternalUrl(pair.evalLink);
    return undefined;
  }, [page, pair.evalLink]);

  const isSubTheme = hrefStack.length > 1 || Boolean(page?.title?.toLowerCase().startsWith('тема'));
  const heroEyebrow = isSubTheme ? 'ТЕМА' : 'УЧЕБНО-МЕТОДИЧЕСКИЙ КОМПЛЕКС ПО ДИСЦИПЛИНЕ';
  const heroTitle =
    (page?.title && !/^учебно-методический комплекс/i.test(page.title)
      ? page.title.replace(/^Тема\s*/i, '').replace(/[«»]/g, '').trim()
      : '') || pair.subject;

  const handleBackClick = () => {
    if (hrefStack.length > 1) {
      setHrefStack((prev) => prev.slice(0, -1));
    } else {
      onBack();
    }
  };

  return (
    <div className="reborn-main tpr-page-root">
      {/* Верхняя панель (как в Reborn theme.js!) */}
      <div className="tpr-top-bar">
        <button type="button" className="btn btn-gradient tpr-back-btn" onClick={handleBackClick}>
          <ArrowLeft size={17} weight="bold" />
          <span>Назад</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {estimateHref && (
            <a
              href={estimateHref}
              target="_blank"
              rel="noreferrer"
              className="tpr-action-pill"
            >
              <ChatText size={17} color="var(--color-accent-primary)" />
              <span>Оставить отзыв</span>
            </a>
          )}
          {currentHref && (
            <a
              href={normalizeEtisExternalUrl(currentHref)}
              target="_blank"
              rel="noreferrer"
              className="tpr-action-pill"
              title="Открыть оригинал в ЕТИС"
            >
              <ArrowSquareOut size={16} color="var(--color-accent-primary)" />
              <span>В ЕТИС</span>
            </a>
          )}
        </div>
      </div>

      {/* Hero-карточка дисциплины */}
      <section className="reborn-card tpr-hero-card">
        <div className="tpr-hero-eyebrow">{heroEyebrow}</div>
        <h1 className="tpr-hero-title">{heroTitle}</h1>
      </section>

      {/* Карточка преподавателей с цветными бейджами видов занятий */}
      {!isSubTheme && teachersList.length > 0 && (
        <section className="reborn-card tpr-section-card">
          <div className="tpr-section-head">
            <Users size={20} color="var(--color-accent-primary)" />
            <span>{teachersList.length > 1 ? 'Преподаватели' : 'Преподаватель'}</span>
          </div>
          <div className="tpr-teachers-list">
            {teachersList.map((t, idx) => (
              <div key={t.name} className={`tpr-teacher-row ${idx > 0 ? 'has-sep' : ''}`}>
                <div className="tpr-teacher-name">
                  <User size={19} color="var(--color-accent-primary)" />
                  <span>{t.name}</span>
                </div>
                <div className="tpr-type-badges">
                  {t.types.map((tp) => {
                    const st = getTypePillColors(tp);
                    return (
                      <span
                        key={tp}
                        className="marks-work-pill"
                        style={{ background: st.bg, color: st.color }}
                      >
                        {st.label}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Содержимое страницы stu.tpr из ЕТИС */}
      {loading && <AnnounceSkeletonList count={2} />}

      {error && (
        <div className="reborn-card" style={{ color: 'var(--color-red)' }}>
          {error}
        </div>
      )}

      {demoMode && (
        <div className="reborn-card muted">
          В демо-режиме полная страница УМК и тем дисциплины недоступна. Войдите в свой аккаунт ЕТИС, чтобы просматривать программу курса, темы, критерии оценивания и методические материалы прямо здесь.
        </div>
      )}

      {!loading && page && page.blocks.length === 0 && (
        <div className="reborn-card muted">На странице дисциплины в ЕТИС нет дополнительных материалов.</div>
      )}

      {!loading &&
        page &&
        page.blocks.map((block, idx) => {
          if (block.type === 'heading') {
            return (
              <h2 key={idx} className="section-page-h2">
                {block.text}
              </h2>
            );
          }

          if (block.type === 'notice') {
            return (
              <div key={idx} className="reborn-card muted">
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
                                  onClick={() => setHrefStack((prev) => [...prev, cell.href!])}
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
            const visibleLinks = block.links.filter(
              (l) => !/estimate_(tpr|tt)_form/i.test(l.href),
            );
            return (
              <article key={idx} className="reborn-card announce-card">
                {block.title && <div className="announce-subject">{block.title}</div>}
                {block.paragraphs.map((p, pi) => (
                  <p key={pi} className="announce-paragraph">
                    {p}
                  </p>
                ))}
                {visibleLinks.length > 0 && (
                  <div className="announce-attachments">
                    {visibleLinks.map((link, li) =>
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
                          onClick={() => setHrefStack((prev) => [...prev, link.href])}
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
    </div>
  );
}
