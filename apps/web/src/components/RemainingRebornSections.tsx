import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowSquareOut,
  CaretDown,
  ChatCenteredText,
  CheckCircle,
  ClipboardText,
  Clock,
  FileDoc,
  FilePdf,
  FileXls,
  FolderOpen,
  Info,
  PaperPlaneTilt,
  Question,
  WarningCircle,
} from '@phosphor-icons/react';
import type {
  IBlankFormsPage,
  IEduStandardPage,
  IFeedbackPage,
  IPortfolioPage,
  ISpecialSurveyItem,
  ISpecialSurveysPage,
  ITeacherStatsPage,
} from '@etis-pwa/core';
import {
  fetchBlankForms,
  fetchEduStandard,
  fetchFeedback,
  fetchPortfolio,
  fetchSpecialSurveys,
  fetchTeacherStats,
  getEtisFileUrl,
  submitSpecialSurvey,
} from '../api/client';
import { emitPush } from '../features/push';
import { useCenterActiveTab } from '../features/centerActiveTab';
import { fetchWithOfflineCache } from '../features/offlineCache';
import { AnnounceSkeletonList, MarksSkeletonList } from './Skeletons';
import { RebornEmptyState } from './RebornEmptyState';

function resolveFileLink(href: string): string {
  if (!href) return '#';
  if (/^https?:\/\//i.test(href) && !href.includes('student.psu.ru')) return href;
  return getEtisFileUrl(href);
}

/* ==================== DEMO DATA ==================== */
const DEMO_FEEDBACK: IFeedbackPage = {
  activeTab: 'rating',
  tabs: [
    { label: 'Комментарии', href: 'demo:comments', active: false },
    { label: 'Рейтинг', href: 'demo:rating', active: true },
  ],
  comments: [
    {
      id: 'dfb-1',
      date: '14 ноября, 12:40',
      subject: 'Кафедра прикладной математики и информатики · Русаков С. В.',
      body: 'Спасибо за структурированные лекции и подробные разборы задач на семинарах.',
    },
  ],
  ratingTitle: 'Индекс удовлетворенности качеством преподавания (демо)',
  ratingGroups: [
    {
      facultyName: 'Институт компьютерных наук и технологий',
      columns: ['ИКНТ', 'ММФ', 'Все'],
      overallCells: [
        { text: '4.68', isLow: false },
        { text: '4.52', isLow: false },
        { text: '4.64', isLow: false },
      ],
      departments: [
        {
          name: 'Кафедра прикладной математики и информатики',
          cells: [
            { text: '4.74', isLow: false },
            { text: '4.60', isLow: false },
            { text: '4.71', isLow: false },
          ],
        },
        {
          name: 'Кафедра программной инженерии',
          cells: [
            { text: '4.62', isLow: false },
            { text: '', isLow: false },
            { text: '4.62', isLow: false },
          ],
        },
      ],
    },
  ],
};

const DEMO_BLANK_FORMS: IBlankFormsPage = {
  sections: [
    {
      id: 'dbf-1',
      title: 'Учебные заявления',
      items: [
        {
          id: 'dbf-i1',
          title: 'Заявление на перевод на индивидуальный учебный план',
          href: '#',
          fileType: 'word',
          extensions: [
            { label: 'DOC', href: '#' },
            { label: 'PDF', href: '#' },
          ],
        },
        {
          id: 'dbf-i2',
          title: 'Заявление о предоставлении академического отпуска',
          href: '#',
          fileType: 'pdf',
          extensions: [{ label: 'PDF', href: '#' }],
        },
        {
          id: 'dbf-i3',
          title: 'Ведомость индивидуального графика пересдач',
          href: '#',
          fileType: 'excel',
          extensions: [{ label: 'XLS', href: '#' }],
        },
      ],
    },
  ],
};

const DEMO_EDU_STANDARD: IEduStandardPage = {
  majorName: '01.03.02 Прикладная математика и информатика (бакалавриат)',
  pdfLabel: 'Текст образовательного стандарта ПГНИУ (PDF)',
  pdfHref: '#',
  groups: [
    {
      id: 'des-1',
      title: 'Универсальные компетенции (УК)',
      items: [
        'УК-1: Способен осуществлять поиск, критический анализ и синтез информации, применять системный подход.',
        'УК-2: Способен определять круг задач в рамках поставленной цели и выбирать оптимальные способы их решения.',
      ],
      paragraphs: [],
    },
    {
      id: 'des-2',
      title: 'Общепрофессиональные компетенции (ОПК)',
      items: [
        'ОПК-1: Способен применять фундаментальные знания в области математических и естественных наук.',
        'ОПК-2: Способен разрабатывать алгоритмы и программные комплексы для решения прикладных задач.',
      ],
      paragraphs: [],
    },
  ],
};

const DEMO_PORTFOLIO: IPortfolioPage = {
  heading: 'Научное и учебное портфолио студента',
  sections: [
    {
      id: 'dp-pub',
      key: 'pub',
      title: 'Публикации',
      count: 1,
      headers: ['Год', 'Наименование публикации', 'Издание'],
      rows: [
        [
          { text: '2026' },
          { text: 'Оптимизация мобильных PWA-клиентов для вузовских ИС' },
          { text: 'Вестник ПГНИУ' },
        ],
      ],
    },
    {
      id: 'dp-saw',
      key: 'saw',
      title: 'Награды и достижения',
      count: 0,
      headers: [],
      rows: [],
      emptyText: 'Записей в этом разделе пока нет.',
    },
  ],
};

const DEMO_SPECIAL_SURVEYS: ISpecialSurveysPage = {
  warnings: [],
  introTitle: 'Уважаемый студент!',
  introBody:
    'Ваше мнение о преподавателях и организации учебного процесса помогает университету повышать качество образования.',
  surveys: [
    {
      id: 'dss-1',
      title: 'Оценка цифровой среды и сервисов ПГНИУ (демо)',
      status: 'completed',
      completedDate: '12.11.2026 14:22:10',
      results: [
        { question: 'Удобство личного кабинета', answer: 'Отлично (5 из 5)' },
        { question: 'Актуальность расписания', answer: 'Хорошо (4 из 5)' },
      ],
    },
  ],
};

const DEMO_TEACHER_STATS: ITeacherStatsPage = {
  title: 'Статистика сдачи экзаменов и зачетов',
  headers: ['Преподаватель', 'Дисциплина', 'Ср. балл', 'Сдано с 1 раза'],
  rows: [
    ['Русаков Сергей Владимирович', 'Алгоритмы и структуры данных', '4.35', '86%'],
    ['Назукина Мария Викторовна', 'Анализ политических текстов', '4.62', '94%'],
  ],
  footnotes: [
    'Статистика сформирована на основе результатов последних двух экзаменационных сессий.',
  ],
};

/* ==================== 1. ОБРАТНАЯ СВЯЗЬ (est_pkg.show_list) ==================== */
export function FeedbackSection({ demoMode }: { demoMode?: boolean }) {
  const [tabHref, setTabHref] = useState<string | undefined>(undefined);

  const query = useQuery({
    queryKey: ['live-feedback', demoMode ? 'demo' : 'live', tabHref ?? 'default'],
    queryFn: () => {
      if (demoMode) {
        const isComments = tabHref === 'demo:comments';
        return Promise.resolve<IFeedbackPage>({
          ...DEMO_FEEDBACK,
          activeTab: isComments ? 'comments' : 'rating',
          tabs: DEMO_FEEDBACK.tabs.map((t) => ({
            ...t,
            active: isComments ? t.href === 'demo:comments' : t.href === 'demo:rating',
          })),
        });
      }
      return fetchWithOfflineCache(`feedback:${tabHref ?? 'default'}`, () => fetchFeedback(tabHref));
    },
  });

  const data = query.data;
  const feedbackTabsRef = useCenterActiveTab([tabHref, data?.activeTab]);

  return (
    <div className="reborn-main reborn-stagger">
      {data && data.tabs.length > 0 && (
        <div className="segmented-capsule" ref={feedbackTabsRef}>
          {data.tabs.map((tab, idx) => {
            const prevActive = idx > 0 && data.tabs[idx - 1].active;
            const showSep = idx > 0 && !tab.active && !prevActive;
            return (
              <div key={`${tab.label}-${idx}`} style={{ display: 'contents' }}>
                {showSep && <span className="tab-sep" />}
                <button
                  type="button"
                  className={`segment-btn ${tab.active ? 'active' : ''}`}
                  onClick={() => {
                    if (!tab.active && tab.href) setTabHref(tab.href);
                  }}
                >
                  {tab.label}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {query.isLoading && <AnnounceSkeletonList count={3} />}
      {query.error && (
        <div className="reborn-card muted">Ошибка: {(query.error as Error).message}</div>
      )}

      {!query.isLoading && data?.activeTab === 'comments' && (
        <>
          {data.comments.length === 0 ? (
            <div className="reborn-card reborn-empty-state">
              <ChatCenteredText size={38} color="var(--color-text-secondary)" weight="duotone" />
              <div className="reborn-empty-title">Отзывов и комментариев пока нет</div>
            </div>
          ) : (
            data.comments.map((item) => (
              <article key={item.id} className="reborn-card announce-card">
                <div className="announce-header-row">
                  <div className="announce-author">
                    <ChatCenteredText size={19} />
                    <span>Отзыв</span>
                  </div>
                  {item.date && <span className="announce-date">{item.date}</span>}
                </div>
                {item.subject && <div className="announce-subject">{item.subject}</div>}
                {item.body && (
                  <div className="announce-body">
                    {item.body.split('\n').map((line, i) => (
                      <p key={i} className="announce-paragraph">
                        {line}
                      </p>
                    ))}
                  </div>
                )}
                {item.tableRows && item.tableRows.length > 0 && (
                  <div style={{ overflowX: 'auto', marginTop: 8 }}>
                    <table className="evolved-table">
                      {item.tableHeaders && item.tableHeaders.length > 0 && (
                        <thead>
                          <tr>
                            {item.tableHeaders.map((h, i) => (
                              <th key={i}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                      )}
                      <tbody>
                        {item.tableRows.map((row, ri) => (
                          <tr key={ri}>
                            {row.map((cell, ci) => (
                              <td key={ci}>{cell}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            ))
          )}
        </>
      )}

      {!query.isLoading && data?.activeTab === 'rating' && (
        <>
          {data.ratingTitle && <h2 className="section-page-h2">{data.ratingTitle}</h2>}

          {data.ratingGroups.length > 0 ? (
            <>
              <div className="reborn-card fb-help-card">
                <div className="fb-help-title">
                  <Question size={20} color="var(--color-accent-primary)" weight="duotone" />
                  <span>Как читать таблицы?</span>
                </div>
                <ul className="fb-help-list">
                  <li>
                    <strong>Строки</strong> — кафедры и факультеты, работу которых оценивали.
                  </li>
                  <li>
                    <strong>Столбцы (аббревиатуры)</strong> — факультеты студентов, оставлявших отзыв.
                    Столбец <strong>«Все»</strong> — средний балл по всему университету.
                  </li>
                  <li>
                    <strong>Оценки</strong> — средний индекс (макс. 5.0).{' '}
                    <span className="fb-low-badge">Красным</span> выделены оценки ниже 4.0.
                  </li>
                </ul>
              </div>

              {data.ratingGroups.map((grp, gIdx) => (
                <div
                  key={`${grp.facultyName}-${gIdx}`}
                  className="reborn-card grades-table-card"
                  style={{ overflowX: 'auto' }}
                >
                  <table className="evolved-table fb-rating-table">
                    <thead>
                      <tr>
                        <th>{grp.facultyName}</th>
                        {grp.columns.map((col, ci) => (
                          <th key={ci} className="col-center">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="fb-overall-row">
                        <td className="col-primary">
                          <strong>В целом по факультету</strong>
                        </td>
                        {grp.overallCells.map((cell, ci) => (
                          <td key={ci} className="col-center" title={cell.tooltip}>
                            {!cell.text ? (
                              <span className="muted">—</span>
                            ) : cell.isLow ? (
                              <span className="fb-low-badge">{cell.text}</span>
                            ) : (
                              <strong>{cell.text}</strong>
                            )}
                          </td>
                        ))}
                      </tr>
                      {grp.departments.map((dep, di) => (
                        <tr key={di}>
                          <td className="col-primary">{dep.name}</td>
                          {dep.cells.map((cell, ci) => (
                            <td key={ci} className="col-center" title={cell.tooltip}>
                              {!cell.text ? (
                                <span className="muted">—</span>
                              ) : cell.isLow ? (
                                <span className="fb-low-badge">{cell.text}</span>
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
              ))}
            </>
          ) : (
            <div className="reborn-card reborn-empty-state">
              <Info size={38} color="var(--color-text-secondary)" weight="duotone" />
              <div className="reborn-empty-title">Данных рейтинга пока нет</div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ==================== 2. БЛАНКИ ФОРМ И ДОКУМЕНТОВ (stu_plus.blank_forms) ==================== */
export function BlankFormsSection({ demoMode }: { demoMode?: boolean }) {
  const query = useQuery({
    queryKey: ['live-blank-forms', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode
        ? Promise.resolve(DEMO_BLANK_FORMS)
        : fetchWithOfflineCache('blank-forms', fetchBlankForms),
  });

  const sections = query.data?.sections ?? [];

  return (
    <div className="reborn-main reborn-stagger">
      {query.isLoading && <AnnounceSkeletonList count={3} />}
      {query.error && (
        <div className="reborn-card muted">Ошибка: {(query.error as Error).message}</div>
      )}
      {!query.isLoading && !query.error && sections.length === 0 && (
        <RebornEmptyState
          icon={<FolderOpen size={44} weight="regular" />}
          title="Бланков документов не найдено"
          subtitle="В этом разделе ЕТИС сейчас нет доступных бланков и заявлений."
        />
      )}

      {sections.map((sec) => (
        <section key={sec.id} className="subject-block">
          <h2 className="section-page-h2">{sec.title}</h2>
          <div className="blank-forms-grid">
            {sec.items.map((item) => (
              <div key={item.id} className="reborn-card blank-form-card">
                <a
                  href={demoMode ? undefined : resolveFileLink(item.href)}
                  target={demoMode ? undefined : '_blank'}
                  rel="noreferrer"
                  className="blank-form-main"
                  onClick={(e) => {
                    if (demoMode) {
                      e.preventDefault();
                      emitPush('Демо-режим', 'В реальном ЕТИС скачается файл бланка', 'info');
                    }
                  }}
                >
                  <span className={`blank-form-icon tone-${item.fileType}`}>
                    {item.fileType === 'pdf' ? (
                      <FilePdf size={22} weight="duotone" />
                    ) : item.fileType === 'excel' ? (
                      <FileXls size={22} weight="duotone" />
                    ) : (
                      <FileDoc size={22} weight="duotone" />
                    )}
                  </span>
                  <span className="blank-form-title">{item.title}</span>
                </a>
                <div className="blank-form-badges">
                  {item.extensions.map((ext, i) => (
                    <a
                      key={i}
                      href={demoMode ? undefined : resolveFileLink(ext.href)}
                      target={demoMode ? undefined : '_blank'}
                      rel="noreferrer"
                      className={`blank-ext-pill tone-${ext.label.toLowerCase()}`}
                      onClick={(e) => {
                        if (demoMode) {
                          e.preventDefault();
                          emitPush('Демо-режим', `Скачивание ${ext.label} доступно в ЕТИС`, 'info');
                        }
                      }}
                    >
                      {ext.label}
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ==================== 3. ОБРАЗОВАТЕЛЬНЫЙ СТАНДАРТ (stu.ses) ==================== */
export function EduStandardSection({ demoMode }: { demoMode?: boolean }) {
  const query = useQuery({
    queryKey: ['live-edu-standard', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode
        ? Promise.resolve(DEMO_EDU_STANDARD)
        : fetchWithOfflineCache('edu-standard', fetchEduStandard),
  });

  const data = query.data;

  return (
    <div className="reborn-main reborn-stagger">
      {query.isLoading && <AnnounceSkeletonList count={3} />}
      {query.error && (
        <div className="reborn-card muted">Ошибка: {(query.error as Error).message}</div>
      )}

      {data && (
        <>
          {(data.groups ?? []).map((grp) => (
            <section key={grp.id} className="reborn-card resource-block-card">
              <div className="resource-block-header">{grp.title}</div>
              <div className="edu-comp-body">
                {grp.items.length > 0 && (
                  <ul className="edu-comp-list">
                    {grp.items.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}
                {grp.paragraphs.map((p, idx) => (
                  <p key={idx} className="announce-paragraph">
                    {p}
                  </p>
                ))}
              </div>
            </section>
          ))}

          {(data.majorName || data.pdfHref) && (
            <div className="reborn-card edu-standard-footer">
              {data.majorName && <div className="edu-major-title">{data.majorName}</div>}
              {data.pdfHref && (
                <a
                  href={demoMode ? undefined : resolveFileLink(data.pdfHref)}
                  target={demoMode ? undefined : '_blank'}
                  rel="noreferrer"
                  className="attachment-pill"
                  onClick={(e) => {
                    if (demoMode) {
                      e.preventDefault();
                      emitPush('Демо-режим', 'PDF стандарта доступен в реальном ЕТИС', 'info');
                    }
                  }}
                >
                  <FilePdf size={16} color="var(--color-red)" />
                  <span>{data.pdfLabel || 'Текст образовательного стандарта'}</span>
                  <ArrowSquareOut size={14} />
                </a>
              )}
            </div>
          )}

          {data.groups.length === 0 && !data.majorName && (
            <div className="reborn-card muted">Данные образовательного стандарта не найдены.</div>
          )}
        </>
      )}
    </div>
  );
}

/* ==================== 4. ПОРТФОЛИО (stu.sc_portfolio) ==================== */
export function PortfolioSection({ demoMode }: { demoMode?: boolean }) {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  const query = useQuery({
    queryKey: ['live-portfolio', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode
        ? Promise.resolve(DEMO_PORTFOLIO)
        : fetchWithOfflineCache('portfolio', fetchPortfolio),
  });

  const data = query.data;
  const toggle = (id: string) => setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="reborn-main reborn-stagger">
      {data?.heading && <h2 className="section-page-h2">{data.heading}</h2>}

      {query.isLoading && <AnnounceSkeletonList count={3} />}
      {query.error && (
        <div className="reborn-card muted">Ошибка: {(query.error as Error).message}</div>
      )}

      {!query.isLoading && data && data.sections.length === 0 && (
        <div className="reborn-card reborn-empty-state">
          <FolderOpen size={38} color="var(--color-text-secondary)" weight="duotone" />
          <div className="reborn-empty-title">Разделы портфолио не найдены</div>
        </div>
      )}

      <div className="portfolio-stack">
        {(data?.sections ?? []).map((sec) => {
          const isOpen = Boolean(openIds[sec.id]);
          return (
            <div key={sec.id} className="reborn-card portfolio-accordion">
              <button
                type="button"
                className={`portfolio-acc-header ${isOpen ? 'is-open' : ''}`}
                onClick={() => toggle(sec.id)}
              >
                <span className="portfolio-acc-title">{sec.title}</span>
                <span className="portfolio-acc-right">
                  <span className="portfolio-count-badge">{sec.count}</span>
                  <CaretDown size={18} className="portfolio-acc-caret" />
                </span>
              </button>

              {isOpen && (
                <div className="portfolio-acc-body">
                  {sec.rows.length > 0 ? (
                    <div style={{ overflowX: 'auto' }}>
                      <table className="evolved-table">
                        {sec.headers.length > 0 && (
                          <thead>
                            <tr>
                              {sec.headers.map((h, hi) => (
                                <th key={hi}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                        )}
                        <tbody>
                          {sec.rows.map((row, ri) => (
                            <tr key={ri}>
                              {row.map((cell, ci) => (
                                <td key={ci} className={ci === 0 ? 'col-primary' : ''}>
                                  {cell.href ? (
                                    <a
                                      href={resolveFileLink(cell.href)}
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
                  ) : (
                    <div className="muted" style={{ padding: '14px 18px', fontSize: '0.88rem' }}>
                      {sec.emptyText || 'Записей в этом разделе нет.'}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ==================== 5. СПЕЦИАЛЬНЫЕ ОПРОСЫ (stu.special_est_list) ==================== */
function SpecialSurveyCard({
  survey,
  demoMode,
  onSubmitted,
}: {
  survey: ISpecialSurveyItem;
  demoMode?: boolean;
  onSubmitted: () => void;
}) {
  const [open, setOpen] = useState(survey.status !== 'completed');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [textAnswer, setTextAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const questions = survey.questions ?? [];
  const answeredCount = questions.filter((q) => {
    const name = q.options[0]?.name;
    return name && answers[name] !== undefined;
  }).length;

  const handleSubmitRadio = async (reject = false) => {
    setError(null);
    if (!reject && answeredCount < questions.length) {
      setError('Пожалуйста, ответьте на все вопросы перед отправкой.');
      return;
    }
    if (demoMode) {
      emitPush(reject ? 'Опрос отложен (демо)' : 'Ответы отправлены (демо)', survey.title, 'success');
      onSubmitted();
      return;
    }

    const payload: Record<string, string> = { ...(survey.meta ?? {}) };
    if (reject) {
      if (survey.usesQueStr) payload.p_que_str = '';
    } else if (survey.usesQueStr) {
      payload.p_que_str = Object.entries(answers)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&');
    } else {
      Object.assign(payload, answers);
    }
    if (survey.commentFieldName && textAnswer.trim()) {
      payload[survey.commentFieldName] = textAnswer.trim();
    }

    setBusy(true);
    try {
      await submitSpecialSurvey(payload, survey.formAction);
      emitPush(reject ? 'Опрос отложен' : 'Опрос отправлен', survey.title, 'success');
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка отправки опроса');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textAnswer.trim()) {
      setError('Введите текст ответа');
      return;
    }
    if (demoMode) {
      emitPush('Ответ отправлен (демо)', survey.title, 'success');
      onSubmitted();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, string> = {
        ...(survey.meta ?? {}),
        [survey.textareaName || 'p_answer']: textAnswer.trim(),
      };
      await submitSpecialSurvey(payload, survey.formAction);
      emitPush('Ответ отправлен', survey.title, 'success');
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка отправки ответа');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="reborn-card portfolio-accordion">
      <button
        type="button"
        className={`portfolio-acc-header ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="portfolio-acc-title">{survey.title}</span>
        <span className="portfolio-acc-right">
          {survey.status === 'completed' ? (
            <span className="grade-badge g5">Пройден</span>
          ) : (
            <span className="grade-badge g4">Активен</span>
          )}
          <CaretDown size={18} className="portfolio-acc-caret" />
        </span>
      </button>

      {open && (
        <div className="special-survey-body">
          {survey.status === 'active_radio' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {questions.map((q, qi) => (
                <div key={qi} className="special-survey-qbox">
                  <div className="survey-question-title">{q.text}</div>
                  <div className="survey-options-list">
                    {q.options.map((opt, oi) => {
                      const selected = answers[opt.name] === opt.value;
                      return (
                        <button
                          key={oi}
                          type="button"
                          className={`survey-option-pill ${selected ? 'selected' : ''}`}
                          onClick={() =>
                            setAnswers((prev) => ({ ...prev, [opt.name]: opt.value }))
                          }
                        >
                          {opt.label || opt.value}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {survey.commentFieldName && (
                <textarea
                  className="reborn-diary-textarea"
                  style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                  rows={3}
                  placeholder="Комментарий (необязательно)…"
                  value={textAnswer}
                  onChange={(e) => setTextAnswer(e.target.value)}
                />
              )}

              {error && (
                <div className="login-error-box">
                  <WarningCircle size={17} weight="fill" />
                  <span>{error}</span>
                </div>
              )}

              <div className="special-survey-actions">
                <span className="survey-progress-pill">
                  Отвечено: {answeredCount} из {questions.length}
                </span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {survey.canReject && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => void handleSubmitRadio(true)}
                    >
                      <Clock size={15} /> Отложить
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-gradient"
                    disabled={busy || (questions.length > 0 && answeredCount < questions.length)}
                    onClick={() => void handleSubmitRadio(false)}
                  >
                    <PaperPlaneTilt size={15} weight="fill" />
                    {busy ? 'Отправляем…' : survey.submitLabel || 'Отправить'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {survey.status === 'active_text' && (
            <form onSubmit={handleSubmitText} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <textarea
                className="reborn-diary-textarea"
                style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                rows={4}
                placeholder={survey.textareaLabel || 'Введите ваш ответ…'}
                value={textAnswer}
                onChange={(e) => setTextAnswer(e.target.value)}
              />
              {error && (
                <div className="login-error-box">
                  <WarningCircle size={17} weight="fill" />
                  <span>{error}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-gradient" disabled={busy}>
                  <PaperPlaneTilt size={15} weight="fill" />
                  {busy ? 'Отправляем…' : survey.submitLabel || 'Отправить'}
                </button>
              </div>
            </form>
          )}

          {survey.status === 'completed' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {survey.completedDate && (
                <div className="muted" style={{ fontSize: '0.82rem', paddingBottom: 8, borderBottom: '1px solid var(--color-divider)' }}>
                  Пройдено: {survey.completedDate}
                </div>
              )}
              {(survey.results ?? []).length > 0 ? (
                survey.results!.map((res, ri) => (
                  <div key={ri} className="special-survey-result-row">
                    <div className="special-survey-result-q">{res.question}</div>
                    <div className="special-survey-result-a">{res.answer}</div>
                  </div>
                ))
              ) : (
                <div className="muted" style={{ fontSize: '0.88rem' }}>
                  Ответы по этому опросу уже отправлены.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function SpecialSurveysSection({ demoMode }: { demoMode?: boolean }) {
  const query = useQuery({
    queryKey: ['live-special-surveys', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode
        ? Promise.resolve(DEMO_SPECIAL_SURVEYS)
        : fetchWithOfflineCache('special-surveys', fetchSpecialSurveys),
  });

  const data = query.data;

  return (
    <div className="reborn-main reborn-stagger">
      {query.isLoading && <AnnounceSkeletonList count={3} />}
      {query.error && (
        <div className="reborn-card muted">Ошибка: {(query.error as Error).message}</div>
      )}

      {(data?.warnings ?? []).map((w, i) => (
        <div key={i} className="reborn-card special-warning-card">
          <WarningCircle size={20} color="var(--color-warning)" weight="fill" style={{ flexShrink: 0 }} />
          <span>{w}</span>
        </div>
      ))}

      {(data?.introTitle || data?.introBody) && (
        <section className="reborn-card survey-intro-card">
          <div className="survey-intro-head">
            <ClipboardText size={22} color="var(--color-accent-primary)" />
            <h3>{data.introTitle || 'Опрос об учебном процессе'}</h3>
          </div>
          {data.introBody && <p className="survey-intro-p">{data.introBody}</p>}
        </section>
      )}

      {!query.isLoading && !query.error && (data?.surveys.length ?? 0) === 0 && (
        <div className="reborn-card reborn-empty-state">
          <CheckCircle size={40} color="var(--color-green)" weight="duotone" />
          <div className="reborn-empty-title">Активных специальных опросов сейчас нет</div>
        </div>
      )}

      {(data?.surveys ?? []).map((s) => (
        <SpecialSurveyCard
          key={s.id}
          survey={s}
          demoMode={demoMode}
          onSubmitted={() => void query.refetch()}
        />
      ))}
    </div>
  );
}

/* ==================== 6. СТАТИСТИКА ПРЕПОДАВАТЕЛЕЙ (встроенная из TeachersSection) ==================== */
export function TeacherStatsView({
  href,
  demoMode,
  onBack,
}: {
  href: string;
  demoMode?: boolean;
  onBack: () => void;
}) {
  const query = useQuery({
    queryKey: ['live-teacher-stats', demoMode ? 'demo' : href],
    queryFn: () =>
      demoMode || href.startsWith('demo:')
        ? Promise.resolve(DEMO_TEACHER_STATS)
        : fetchTeacherStats(href),
  });

  const data = query.data;

  return (
    <div className="reborn-main reborn-stagger">
      <button type="button" className="reborn-back-pill" onClick={onBack}>
        <ArrowLeft size={17} weight="bold" />
        <span>Назад к преподавателям</span>
      </button>

      <h2 className="section-page-h2">{data?.title || 'Статистика сдачи экзаменов и зачетов'}</h2>

      {query.isLoading && <MarksSkeletonList />}
      {query.error && (
        <div className="reborn-card muted">Ошибка: {(query.error as Error).message}</div>
      )}

      {!query.isLoading && data && data.rows.length === 0 && (
        <div className="reborn-card reborn-empty-state">
          <Info size={38} color="var(--color-text-secondary)" weight="duotone" />
          <div className="reborn-empty-title">Статистика за последние 2 сессии пока отсутствует</div>
        </div>
      )}

      {!query.isLoading && data && data.rows.length > 0 && (
        <div className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
          <table className="evolved-table">
            {data.headers.length > 0 && (
              <thead>
                <tr>
                  {data.headers.map((h, i) => (
                    <th key={i}>{h}</th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {data.rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} className={ci === 0 ? 'col-primary' : ''}>
                      {cell || '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.footnotes.length > 0 && (
        <div className="reborn-card muted" style={{ lineHeight: 1.55, fontSize: '0.86rem' }}>
          {data.footnotes.map((line, i) => (
            <p key={i} style={{ margin: i === 0 ? 0 : '8px 0 0' }}>
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
