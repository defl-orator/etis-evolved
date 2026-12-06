import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCenterActiveTab } from '../features/centerActiveTab';
import { fetchWithOfflineCache } from '../features/offlineCache';
import {
  AirplaneTakeoff,
  ArrowLeft,
  ArrowSquareOut,
  ArrowsLeftRight,
  Article,
  BookOpen,
  Books,
  CaretRight,
  CheckCircle,
  ClipboardText,
  CopySimple,
  FilePdf,
  FileText,
  Flask,
  GraduationCap,
  HardHat,
  Info,
  ListChecks,
  Medal,
  PauseCircle,
  PenNib,
  PlayCircle,
  Receipt,
  User,
  Wallet,
} from '@phosphor-icons/react';
import type {
  IAboutPage,
  IAbsencesPage,
  IAdviceItem,
  IContractDetailPage,
  IContractsPage,
  IElectronicResourcesPage,
  IOrderItem,
  IVisitsJournalItem,
  IVisitsJournalPage,
  IVisitsPairPage,
} from '@etis-pwa/core';
import {
  fetchAbout,
  fetchAdvice,
  fetchContractDetail,
  fetchContracts,
  fetchElectronicResources,
  fetchLiveAbsences,
  fetchOrders,
  fetchVisitsJournal,
  fetchVisitsPair,
  getEtisFileUrl,
} from '../api/client';
import { emitPush } from '../features/push';
import { AnnounceSkeletonList, MarksSkeletonList } from './Skeletons';
import { RebornEmptyState } from './RebornEmptyState';

function resolveExternalOrEtisFile(href: string): string {
  if (!href) return '#';
  if (/^https?:\/\//i.test(href) && !href.includes('student.psu.ru')) {
    return href;
  }
  return getEtisFileUrl(href);
}

function toEtisPageUrl(href: string): string {
  if (/^https?:\/\//i.test(href)) return href;
  return `https://student.psu.ru/pls/stu_cus_et/${href.replace(/^\/+/, '')}`;
}

/* ==================== DEMO DATA ==================== */
const DEMO_ABSENCES_PAGE: IAbsencesPage = {
  terms: [
    { label: 'осенний семестр', term: '1', active: true },
    { label: 'весенний семестр', term: '2', active: false },
  ],
  rows: [
    {
      id: 'demo-abs-1',
      index: '1',
      dates: [
        { date: '03.10.2026', valid: false, title: 'Неуважительная причина' },
        { date: '10.10.2026', valid: false, title: 'Неуважительная причина' },
      ],
      subject: 'Алгоритмы и структуры данных',
      workType: 'Проведение лекционных занятий',
      teacher: 'Русаков Сергей Владимирович',
    },
    {
      id: 'demo-abs-2',
      index: '2',
      dates: [{ date: '24.10.2026', valid: true, title: 'Уважительная причина' }],
      subject: 'Операционные системы',
      workType: 'Проведение практических занятий, семинаров',
      teacher: 'Иванов Николай Васильевич',
    },
  ],
  total: 3,
  valid: 1,
  invalid: 2,
};

const DEMO_VISITS_JOURNAL: IVisitsJournalPage = {
  groupTitle: 'ПМИ-3-2026',
  items: [
    { id: 'dj-1', title: 'Алгоритмы и структуры данных', type: 'lek', badge: 'ЛЕК', href: 'demo:jour:1' },
    { id: 'dj-2', title: 'Алгоритмы и структуры данных', type: 'pract', badge: 'ПРАКТ', href: 'demo:jour:2' },
    { id: 'dj-3', title: 'Операционные системы', type: 'lab', badge: 'ЛАБ', href: 'demo:jour:3' },
  ],
};

const DEMO_VISITS_PAIR: IVisitsPairPage = {
  group: 'ПМИ-3-2026',
  subject: 'Алгоритмы и структуры данных (лек)',
  teacher: 'Русаков Сергей Владимирович',
  department: 'Кафедра прикладной математики и информатики',
  headers: ['Дата', 'Время', 'Статус'],
  rows: [
    ['02.11.2026', '09:45', 'Присутствовал'],
    ['09.11.2026', '09:45', 'Присутствовал'],
    ['16.11.2026', '09:45', 'Присутствовал'],
  ],
};

const DEMO_ELECTRONIC_RESOURCES: IElectronicResourcesPage = {
  groups: [
    {
      id: 'der-1',
      title: 'ОТЕЧЕСТВЕННЫЕ РЕСУРСЫ',
      items: [
        {
          id: 'der-r1',
          name: 'Цифровая библиотека ПГНИУ ELiS',
          href: 'http://elis.psu.ru',
          login: 'StudentDemo',
          password: 'DemoPass2026',
          copyableLogin: true,
          copyablePassword: true,
        },
        {
          id: 'der-r2',
          name: 'ЭБС IPR Smart',
          href: 'https://www.iprbookshop.ru',
          login: 'psu',
          password: 'TsHjjddB',
          copyableLogin: true,
          copyablePassword: true,
        },
        {
          id: 'der-r3',
          name: 'ЭБС BOOK.RU',
          href: 'https://www.book.ru',
          mergedNote: 'Код доступа УЗ: F9E5-5075-D510-E53D',
          copyableLogin: false,
        },
      ],
    },
    {
      id: 'der-2',
      title: 'ЗАРУБЕЖНЫЕ РЕСУРСЫ',
      items: [
        {
          id: 'der-r4',
          name: 'Платформа EBSCOhost',
          href: 'https://search.ebscohost.com',
          login: 'psu-db',
          password: 'Database!123!!',
          copyableLogin: true,
          copyablePassword: true,
        },
      ],
    },
  ],
  libraryInfo: {
    text: 'Полный перечень доступных ПГНИУ электронных образовательных и научных информационных ресурсов, инструкции, списки доступных изданий, условия и сроки доступа размещены в группе научной библиотеки ВКонтакте.',
    linkText: 'научной библиотеки ВКонтакте',
    linkHref: 'https://vk.com/biblioteka_pgniu',
  },
};

const DEMO_ORDERS: IOrderItem[] = [
  {
    id: 'do-1',
    meta: '№2107 от 16.09.2026',
    title: 'Назначить государственную академическую стипендию',
    href: '#',
    kind: 'default',
  },
  {
    id: 'do-2',
    meta: '№1773 от 25.08.2026',
    title: 'Зачислить',
    href: '#',
    kind: 'enroll',
  },
];

const DEMO_CONTRACTS: IContractsPage = {
  items: [
    {
      id: 'dc-1',
      title: 'Договор об оплате образовательных услуг',
      meta: '№8/2024-ИП/О от 19.02.2024',
      status: 'Действует',
      statusKind: 'active',
      href: 'demo:contract:1',
    },
    {
      id: 'dc-2',
      title: 'Договор найма специализированного жилого помещения',
      meta: '№1292/23 от 12.03.2024',
      status: 'Завершен',
      statusKind: 'completed',
      href: 'demo:contract:2',
    },
  ],
  instruction: { title: 'Краткая инструкция (PDF)', href: '#' },
};

const DEMO_CONTRACT_DETAIL: IContractDetailPage = {
  title: 'Договор об оплате образовательных услуг №8/2024-ИП/О от 19.02.2024',
  balance: 'Задолженность отсутствует (0.00 руб.)',
  notice: 'Платежи поступают в систему в течение 1–3 рабочих дней.',
  tables: [
    {
      title: 'Информация о платежах',
      headers: ['Дата', 'Сумма, руб.', 'Назначение'],
      rows: [
        [{ text: '28.08.2026' }, { text: '84 500.00' }, { text: 'Оплата осеннего семестра' }],
      ],
    },
  ],
  etisHref: 'stu_pay.contract_list',
};

const DEMO_ADVICE: IAdviceItem[] = [
  { id: 'da-1', title: 'Памятка первокурсника', href: 'demo.pdf', fileKind: 'pdf' },
  {
    id: 'da-2',
    title: 'Как обратиться и написать письмо преподавателю, сотруднику деканата',
    href: 'demo2.pdf',
    fileKind: 'pdf',
  },
  {
    id: 'da-3',
    title: 'Управляй своим временем или тайм-менеджмент для студентов',
    href: 'demo3.pdf',
    fileKind: 'pdf',
  },
];

const DEMO_ABOUT: IAboutPage = {
  blocks: [
    {
      type: 'paragraph',
      text: 'Данный ресурс предназначен для того, чтобы обеспечить обратную связь между потребителем образовательных услуг и вузом, который эти образовательные услуги предоставляет.',
    },
    {
      type: 'paragraph',
      text: 'Поступая в вуз, вы вправе рассчитывать на то, что ваши знания, умения и навыки будут сформированы в соответствии с образовательными стандартами и учебным планом ПГНИУ.',
    },
  ],
};

/* ==================== 1. ПРОПУЩЕННЫЕ ЗАНЯТИЯ (stu.absence) ==================== */
export function AbsencesSection({ demoMode }: { demoMode?: boolean }) {
  const [selectedTerm, setSelectedTerm] = useState<string | undefined>(undefined);

  const absQuery = useQuery({
    queryKey: ['live-absences-v2', demoMode ? 'demo' : 'live', selectedTerm ?? 'default'],
    queryFn: () =>
      demoMode
        ? Promise.resolve(DEMO_ABSENCES_PAGE)
        : fetchWithOfflineCache(`absences:${selectedTerm ?? 'default'}`, () =>
            fetchLiveAbsences(selectedTerm),
          ),
  });

  const data = absQuery.data;
  const terms = data?.terms ?? [];
  const rows = data?.rows ?? [];
  const absTermsRef = useCenterActiveTab([selectedTerm, terms.length]);

  return (
    <div className="reborn-main reborn-stagger">
      {terms.length > 0 && (
        <div className="absence-terms-bar" ref={absTermsRef}>
          {terms.map((t, idx) => {
            const isActive =
              absQuery.isFetching && selectedTerm !== undefined
                ? t.term === selectedTerm
                : t.active;
            return (
              <button
                key={`${t.label}-${idx}`}
                type="button"
                className={`absence-term-btn ${isActive ? 'active' : ''}`}
                onClick={() => {
                  if (!isActive) setSelectedTerm(t.term);
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      )}

      <h2 className="section-page-h2">Пропущенные занятия</h2>

      {absQuery.isLoading && <MarksSkeletonList />}
      {absQuery.error && (
        <div className="reborn-card muted">Ошибка: {(absQuery.error as Error).message}</div>
      )}

      {!absQuery.isLoading && !absQuery.error && rows.length === 0 && (
        <RebornEmptyState
          icon={<CheckCircle size={44} color="var(--color-green)" weight="regular" />}
          title="Пропусков нет"
          subtitle="За выбранный учебный период у вас нет зафиксированных пропусков занятий. Так держать!"
        />
      )}

      {!absQuery.isLoading && rows.length > 0 && (
        <>
          <div className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
            <table className="evolved-table absence-table">
              <thead>
                <tr>
                  <th style={{ width: 46 }}>№</th>
                  <th className="col-center" style={{ minWidth: 138 }}>ДАТА ЗАНЯТИЯ</th>
                  <th>ДИСЦИПЛИНА</th>
                  <th>ВИД РАБОТЫ</th>
                  <th>ПРЕПОДАВАТЕЛЬ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="muted">{row.index}</td>
                    <td className="col-center">
                      <div className="absence-dates-stack">
                        {row.dates.map((d, dIdx) => (
                          <span
                            key={dIdx}
                            className={`absence-capsule ${d.valid ? 'valid' : 'invalid'}`}
                            title={d.title}
                          >
                            {d.date}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="col-primary">{row.subject}</td>
                    <td>{row.workType}</td>
                    <td>{row.teacher}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="absence-summary">
            <div className="absence-stat">
              <span className="absence-stat-val">{data?.total ?? 0}</span>
              <span className="absence-stat-label">Всего пропущено</span>
            </div>
            <div className="absence-stat valid">
              <span className="absence-stat-val">{data?.valid ?? 0}</span>
              <span className="absence-stat-label">Уважительные</span>
            </div>
            <div className="absence-stat invalid">
              <span className="absence-stat-val">{data?.invalid ?? 0}</span>
              <span className="absence-stat-label">Неуважительные</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ==================== 2. ЖУРНАЛ ПОСЕЩЕНИЙ (stu_jour.group_tt / tt_pair) ==================== */
function renderJournalIcon(type: IVisitsJournalItem['type']) {
  if (type === 'lek') return <BookOpen size={20} weight="duotone" />;
  if (type === 'pract') return <HardHat size={20} weight="duotone" />;
  if (type === 'lab') return <Flask size={20} weight="duotone" />;
  return <ListChecks size={20} weight="duotone" />;
}

export function VisitsJournalSection({ demoMode }: { demoMode?: boolean }) {
  const [selectedPair, setSelectedPair] = useState<IVisitsJournalItem | null>(null);

  const listQuery = useQuery({
    queryKey: ['live-visits-journal', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode
        ? Promise.resolve(DEMO_VISITS_JOURNAL)
        : fetchWithOfflineCache('visits-journal', fetchVisitsJournal),
  });

  const pairQuery = useQuery({
    queryKey: ['live-visits-pair', demoMode ? 'demo' : 'live', selectedPair?.href ?? ''],
    queryFn: () =>
      demoMode
        ? Promise.resolve({ ...DEMO_VISITS_PAIR, subject: selectedPair?.title ?? DEMO_VISITS_PAIR.subject })
        : fetchVisitsPair(selectedPair!.href),
    enabled: Boolean(selectedPair),
  });

  if (selectedPair) {
    const pData = pairQuery.data;
    return (
      <div className="reborn-main reborn-stagger">
        <button
          type="button"
          className="reborn-back-pill"
          onClick={() => setSelectedPair(null)}
        >
          <ArrowLeft size={17} weight="bold" />
          <span>Назад</span>
        </button>

        {pairQuery.isLoading && <MarksSkeletonList />}
        {pairQuery.error && (
          <div className="reborn-card muted">Ошибка: {(pairQuery.error as Error).message}</div>
        )}

        {pData && (
          <>
            <div className="reborn-card jour-info-card">
              {pData.group && <div className="jour-info-group">{pData.group}</div>}
              <div className="jour-info-subject">{pData.subject}</div>
              {pData.teacher && (
                <div className="jour-info-teacher">
                  <span className="jour-teacher-icon">
                    <User size={18} />
                  </span>
                  <div>
                    <strong>{pData.teacher}</strong>
                    {pData.department && <span>{pData.department}</span>}
                  </div>
                </div>
              )}
            </div>

            {pData.rows.length > 0 ? (
              <div className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
                <table className="evolved-table">
                  {pData.headers.length > 0 && (
                    <thead>
                      <tr>
                        {pData.headers.map((h, i) => (
                          <th key={i}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {pData.rows.map((r, ri) => (
                      <tr key={ri}>
                        {r.map((cell, ci) => (
                          <td key={ci} className={ci === 0 ? 'col-primary' : ''}>
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <RebornEmptyState
                icon={<ListChecks size={44} weight="regular" />}
                title="Журнал пуст"
                subtitle="У вас нет доступных записей в журнале посещений по этой дисциплине."
              />
            )}
          </>
        )}
      </div>
    );
  }

  const data = listQuery.data;

  return (
    <div className="reborn-main reborn-stagger">
      {data?.groupTitle && <h2 className="section-page-h2">{data.groupTitle}</h2>}

      {listQuery.isLoading && <AnnounceSkeletonList />}
      {listQuery.error && (
        <div className="reborn-card muted">Ошибка: {(listQuery.error as Error).message}</div>
      )}

      {!listQuery.isLoading && !listQuery.error && (data?.items.length ?? 0) === 0 && (
        <div className="reborn-card muted">Дисциплины в журнале посещений не найдены.</div>
      )}

      <div className="jour-container">
        {(data?.items ?? []).map((item) => (
          <button
            key={item.id}
            type="button"
            className="jour-card"
            onClick={() => setSelectedPair(item)}
          >
            <span className={`jour-icon-box jour-tone-${item.type}`}>
              {renderJournalIcon(item.type)}
            </span>
            <span className="jour-title">{item.title}</span>
            {item.badge && (
              <span className={`jour-badge jour-tone-${item.type}`}>{item.badge}</span>
            )}
            <CaretRight size={17} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
          </button>
        ))}
      </div>
    </div>
  );
}

/* ==================== 3. ЭЛЕКТРОННЫЕ РЕСУРСЫ ПГНИУ (stu.electr) ==================== */
export function ElectronicResourcesSection({ demoMode }: { demoMode?: boolean }) {
  const [copiedCell, setCopiedCell] = useState<string | null>(null);

  const resQuery = useQuery({
    queryKey: ['live-electronic-resources', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode ? Promise.resolve(DEMO_ELECTRONIC_RESOURCES) : fetchElectronicResources(),
  });

  const handleCopy = (cellKey: string, value?: string) => {
    if (!value) return;
    navigator.clipboard
      ?.writeText(value)
      .then(() => {
        setCopiedCell(cellKey);
        emitPush('Скопировано', value, 'success');
        window.setTimeout(() => {
          setCopiedCell((cur) => (cur === cellKey ? null : cur));
        }, 900);
      })
      .catch(() => {});
  };

  const data = resQuery.data;

  return (
    <div className="reborn-main reborn-stagger">
      {resQuery.isLoading && <MarksSkeletonList />}
      {resQuery.error && (
        <div className="reborn-card muted">Ошибка: {(resQuery.error as Error).message}</div>
      )}

      {(data?.groups ?? []).map((grp) => (
        <section key={grp.id} className="reborn-card resource-block-card">
          <div className="resource-block-header">{grp.title}</div>
          <div className="resource-table-scroll">
            <table className="evolved-table resource-table">
              <tbody>
                {grp.items.map((row) => {
                  const loginKey = `${row.id}:login`;
                  const passKey = `${row.id}:pass`;
                  return (
                    <tr key={row.id}>
                      <td className="resource-col-name">
                        {row.href ? (
                          <a
                            href={row.href}
                            target="_blank"
                            rel="noreferrer"
                            className="resource-link"
                          >
                            {row.name}
                          </a>
                        ) : (
                          <span>{row.name}</span>
                        )}
                      </td>

                      {row.mergedNote !== undefined ? (
                        <td
                          colSpan={2}
                          className={`resource-col-merged ${row.copyableLogin ? 'copyable-cred' : ''}`}
                          onClick={
                            row.copyableLogin
                              ? () => handleCopy(loginKey, row.mergedNote)
                              : undefined
                          }
                          title={row.copyableLogin ? 'Нажмите, чтобы скопировать' : undefined}
                        >
                          {copiedCell === loginKey ? (
                            <span className="cred-copied-txt">Скопировано!</span>
                          ) : (
                            row.mergedNote
                          )}
                        </td>
                      ) : (
                        <>
                          <td
                            className={`resource-col-login ${row.copyableLogin ? 'copyable-cred' : ''}`}
                            onClick={
                              row.copyableLogin
                                ? () => handleCopy(loginKey, row.login)
                                : undefined
                            }
                            title={row.copyableLogin ? 'Нажмите, чтобы скопировать логин' : undefined}
                          >
                            {copiedCell === loginKey ? (
                              <span className="cred-copied-txt">Скопировано!</span>
                            ) : (
                              row.login ?? ''
                            )}
                          </td>
                          <td
                            className={`resource-col-pass ${row.copyablePassword ? 'copyable-cred' : ''}`}
                            onClick={
                              row.copyablePassword
                                ? () => handleCopy(passKey, row.password)
                                : undefined
                            }
                            title={
                              row.copyablePassword ? 'Нажмите, чтобы скопировать пароль' : undefined
                            }
                          >
                            {copiedCell === passKey ? (
                              <span className="cred-copied-txt">Скопировано!</span>
                            ) : (
                              row.password ?? ''
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {data?.libraryInfo && (
        <div className="reborn-card resource-lib-info">
          <div className="resource-lib-info-title">
            <Books size={20} color="var(--color-accent-primary)" weight="duotone" />
            <span>Научная библиотека</span>
          </div>
          <p className="resource-lib-info-text">
            {data.libraryInfo.text}{' '}
            {data.libraryInfo.linkHref && (
              <a
                href={data.libraryInfo.linkHref}
                target="_blank"
                rel="noreferrer"
                className="resource-link"
              >
                {data.libraryInfo.linkText || 'Открыть'}
              </a>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

/* ==================== 4. ПРИКАЗЫ (stu.orders) ==================== */
function renderOrderIcon(kind: IOrderItem['kind']) {
  switch (kind) {
    case 'gratitude':
      return <Medal size={20} weight="duotone" />;
    case 'enroll':
      return <GraduationCap size={20} weight="duotone" />;
    case 'transfer':
      return <ArrowsLeftRight size={20} weight="bold" />;
    case 'academic_leave':
      return <PauseCircle size={20} weight="duotone" />;
    case 'return':
      return <PlayCircle size={20} weight="duotone" />;
    case 'trip':
      return <AirplaneTakeoff size={20} weight="duotone" />;
    case 'advisor':
      return <PenNib size={20} weight="duotone" />;
    case 'duplicate':
      return <CopySimple size={20} weight="duotone" />;
    default:
      return <ClipboardText size={20} weight="duotone" />;
  }
}

export function OrdersSection({ demoMode }: { demoMode?: boolean }) {
  const ordersQuery = useQuery({
    queryKey: ['live-orders', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode ? Promise.resolve(DEMO_ORDERS) : fetchWithOfflineCache('orders', fetchOrders),
  });

  const items = ordersQuery.data ?? [];

  return (
    <div className="reborn-main reborn-stagger">
      {ordersQuery.isLoading && <AnnounceSkeletonList />}
      {ordersQuery.error && (
        <div className="reborn-card muted">Ошибка: {(ordersQuery.error as Error).message}</div>
      )}

      {!ordersQuery.isLoading && !ordersQuery.error && items.length === 0 && (
        <RebornEmptyState
          icon={<ClipboardText size={44} weight="regular" />}
          title="Приказов пока нет"
          subtitle="В личном кабинете ЕТИС пока не опубликовано ни одного приказа."
        />
      )}

      <div className="orders-container">
        {items.map((ord) => (
          <a
            key={ord.id}
            href={demoMode ? undefined : resolveExternalOrEtisFile(ord.href)}
            target={demoMode ? undefined : '_blank'}
            rel="noreferrer"
            className={`order-card ${ord.kind === 'gratitude' ? 'is-gratitude' : ''}`}
            onClick={(e) => {
              if (demoMode) {
                e.preventDefault();
                emitPush('Демо-режим', 'В реальном ЕТИС здесь откроется PDF приказа', 'info');
              }
            }}
          >
            <span className="order-icon-box">{renderOrderIcon(ord.kind)}</span>
            <span className="order-info">
              {ord.meta && <span className="order-meta">{ord.meta}</span>}
              <span className="order-title">{ord.title}</span>
            </span>
            <ArrowSquareOut size={18} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
          </a>
        ))}
      </div>
    </div>
  );
}

/* ==================== 5. ДОГОВОРЫ (stu_pay.contract_list и детализация) ==================== */
export function ContractsSection({ demoMode }: { demoMode?: boolean }) {
  const [selectedHref, setSelectedHref] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['live-contracts', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode
        ? Promise.resolve(DEMO_CONTRACTS)
        : fetchWithOfflineCache('contracts', fetchContracts),
  });

  const detailQuery = useQuery({
    queryKey: ['live-contract-detail', demoMode ? 'demo' : 'live', selectedHref ?? ''],
    queryFn: () =>
      demoMode ? Promise.resolve(DEMO_CONTRACT_DETAIL) : fetchContractDetail(selectedHref!),
    enabled: Boolean(selectedHref),
  });

  if (selectedHref) {
    const detail = detailQuery.data;
    return (
      <div className="reborn-main reborn-stagger">
        <button
          type="button"
          className="reborn-back-pill"
          onClick={() => setSelectedHref(null)}
        >
          <ArrowLeft size={17} weight="bold" />
          <span>Назад к договорам</span>
        </button>

        {detailQuery.isLoading && <MarksSkeletonList />}
        {detailQuery.error && (
          <div className="reborn-card muted">Ошибка: {(detailQuery.error as Error).message}</div>
        )}

        {detail && (
          <>
            <div className="reborn-card contract-detail-hero">
              <div className="contract-detail-title">{detail.title}</div>
              {detail.balance && (
                <div className="contract-balance-chip">
                  <Wallet size={17} color="var(--color-text-secondary)" />
                  <span>{detail.balance}</span>
                </div>
              )}
              {!demoMode && (
                <div>
                  <a
                    href={toEtisPageUrl(detail.etisHref)}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-soft"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <span>Оплата и форма СберПэй в ЕТИС</span>
                    <ArrowSquareOut size={15} />
                  </a>
                </div>
              )}
            </div>

            {detail.notice && (
              <div className="reborn-card contract-green-notice">
                <Info size={20} color="var(--color-green)" style={{ flexShrink: 0 }} />
                <span>{detail.notice}</span>
              </div>
            )}

            {detail.tables.map((tbl, ti) => (
              <section key={ti} className="subject-block">
                {tbl.title && <h3 className="section-page-h2" style={{ fontSize: '1.05rem' }}>{tbl.title}</h3>}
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
                      {tbl.rows.map((r, ri) => (
                        <tr key={ri}>
                          {r.map((cell, ci) => (
                            <td key={ci} className={ci === 0 ? 'col-primary' : ''}>
                              {cell.href ? (
                                <a
                                  href={resolveExternalOrEtisFile(cell.href)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="contract-receipt-btn"
                                >
                                  <Receipt size={15} />
                                  <span>{cell.text}</span>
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
              </section>
            ))}

            {detail.pdfInstruction && (
              <a
                href={demoMode ? undefined : resolveExternalOrEtisFile(detail.pdfInstruction.href)}
                target="_blank"
                rel="noreferrer"
                className="contract-card instruction-footer"
              >
                <FilePdf size={20} color="var(--color-red)" />
                <span className="contract-content">
                  <span className="contract-title">{detail.pdfInstruction.title}</span>
                </span>
                <ArrowSquareOut size={17} color="var(--color-text-secondary)" />
              </a>
            )}
          </>
        )}
      </div>
    );
  }

  const data = listQuery.data;
  const items = data?.items ?? [];

  return (
    <div className="reborn-main reborn-stagger">
      {listQuery.isLoading && <AnnounceSkeletonList />}
      {listQuery.error && (
        <div className="reborn-card muted">Ошибка: {(listQuery.error as Error).message}</div>
      )}

      {!listQuery.isLoading && !listQuery.error && items.length === 0 && (
        <div className="reborn-card muted">Договоры с ПГНИУ не найдены.</div>
      )}

      <div className="contracts-container">
        {items.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`contract-card status-${c.statusKind}`}
            onClick={() => setSelectedHref(c.href)}
          >
            <span className="contract-icon-wrap">
              <FileText size={22} weight="duotone" />
            </span>
            <span className="contract-content">
              <span className="contract-title">{c.title}</span>
              {c.meta && <span className="contract-meta">{c.meta}</span>}
            </span>
            {c.status && <span className="contract-status">{c.status}</span>}
          </button>
        ))}
      </div>

      {data?.instruction && (
        <>
          <div className="contracts-footer-sep" />
          <a
            href={demoMode ? undefined : resolveExternalOrEtisFile(data.instruction.href)}
            target={demoMode ? undefined : '_blank'}
            rel="noreferrer"
            className="contract-card instruction-footer"
            onClick={(e) => {
              if (demoMode) {
                e.preventDefault();
                emitPush('Демо-режим', 'В реальном ЕТИС здесь откроется PDF-инструкция', 'info');
              }
            }}
          >
            <Info size={20} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
            <span className="contract-content">
              <span className="contract-title" style={{ color: 'var(--color-text-secondary)' }}>
                {data.instruction.title}
              </span>
            </span>
            <ArrowSquareOut size={17} color="var(--color-text-secondary)" style={{ flexShrink: 0 }} />
          </a>
        </>
      )}
    </div>
  );
}

/* ==================== 6. РЕКОМЕНДАЦИИ И СОВЕТЫ (stu_plus.advice) ==================== */
export function AdviceSection({ demoMode }: { demoMode?: boolean }) {
  const adviceQuery = useQuery({
    queryKey: ['live-advice', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode ? Promise.resolve(DEMO_ADVICE) : fetchWithOfflineCache('advice', fetchAdvice),
  });

  const items = adviceQuery.data ?? [];

  return (
    <div className="reborn-main reborn-stagger">
      {adviceQuery.isLoading && <AnnounceSkeletonList />}
      {adviceQuery.error && (
        <div className="reborn-card muted">Ошибка: {(adviceQuery.error as Error).message}</div>
      )}

      {!adviceQuery.isLoading && !adviceQuery.error && items.length === 0 && (
        <div className="reborn-card muted">Материалы в этом разделе не найдены.</div>
      )}

      <div className="advice-container">
        {items.map((item) => (
          <a
            key={item.id}
            href={demoMode ? undefined : resolveExternalOrEtisFile(item.href)}
            target={demoMode ? undefined : '_blank'}
            rel="noreferrer"
            className="advice-card"
            onClick={(e) => {
              if (demoMode) {
                e.preventDefault();
                emitPush('Демо-режим', 'В реальном ЕТИС откроется документ или PDF', 'info');
              }
            }}
          >
            <span className={`advice-icon-box kind-${item.fileKind}`}>
              {item.fileKind === 'pdf' ? (
                <FilePdf size={20} weight="duotone" />
              ) : item.fileKind === 'video' ? (
                <PlayCircle size={20} weight="duotone" />
              ) : (
                <Article size={20} weight="duotone" />
              )}
            </span>
            <span className="advice-label">{item.title}</span>
            <ArrowSquareOut
              size={18}
              color="var(--color-blue)"
              style={{ flexShrink: 0, opacity: 0.85 }}
            />
          </a>
        ))}
      </div>
    </div>
  );
}

/* ==================== 7. О РЕСУРСЕ (stu.about) ==================== */
export function AboutSection({ demoMode }: { demoMode?: boolean }) {
  const aboutQuery = useQuery({
    queryKey: ['live-about', demoMode ? 'demo' : 'live'],
    queryFn: () =>
      demoMode ? Promise.resolve(DEMO_ABOUT) : fetchWithOfflineCache('about', fetchAbout),
  });

  const blocks = aboutQuery.data?.blocks ?? [];
  let firstParagraphSeen = false;

  return (
    <div className="reborn-main reborn-stagger">
      {aboutQuery.isLoading && <AnnounceSkeletonList />}
      {aboutQuery.error && (
        <div className="reborn-card muted">Ошибка: {(aboutQuery.error as Error).message}</div>
      )}

      {!aboutQuery.isLoading && blocks.length > 0 && (
        <article className="reborn-card about-card">
          {blocks.map((block, idx) => {
            if (block.type === 'heading') {
              return (
                <h2 key={idx} className="about-heading">
                  {block.text}
                </h2>
              );
            }
            const isLead = !firstParagraphSeen;
            firstParagraphSeen = true;
            return (
              <p key={idx} className={isLead ? 'about-lead-quote' : 'about-paragraph'}>
                {block.text}
              </p>
            );
          })}
        </article>
      )}
    </div>
  );
}
