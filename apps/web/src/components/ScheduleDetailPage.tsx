import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowSquareOut,
  CalendarBlank,
  CaretLeft,
  CaretRight,
  SpinnerGap,
} from '@phosphor-icons/react';
import type { GenericPageBlock, ITimeTable } from '@etis-pwa/core';
import { fetchGenericEtisPage } from '../api/client';

interface ScheduleDetailPageProps {
  initialWeek: number;
  firstWeek?: number;
  lastWeek?: number;
  timetable?: ITimeTable;
  demoMode?: boolean;
  onBack: () => void;
}

export function ScheduleDetailPage({
  initialWeek,
  firstWeek = 1,
  lastWeek = 47,
  timetable,
  demoMode = false,
  onBack,
}: ScheduleDetailPageProps) {
  const [week, setWeek] = useState(initialWeek);
  const etisHref = `stu.schedule_detail?p_week=${week}`;
  const externalUrl = `https://student.psu.ru/pls/stu_cus_et/${etisHref}`;

  const query = useQuery({
    queryKey: ['schedule-detail', week],
    queryFn: () => fetchGenericEtisPage('schedule-detail', etisHref),
    enabled: !demoMode,
    staleTime: 1000 * 60 * 5,
  });

  const renderBlock = (block: GenericPageBlock, idx: number) => {
    if (block.type === 'heading') {
      return (
        <div key={idx} style={{ fontWeight: 800, fontSize: '1.05rem', padding: '4px 4px 0' }}>
          {block.text}
        </div>
      );
    }
    if (block.type === 'notice') {
      return (
        <div key={idx} className="reborn-card" style={{ padding: '14px 18px', fontSize: '0.9rem' }}>
          {block.text}
        </div>
      );
    }
    if (block.type === 'table') {
      return (
        <div key={idx} className="reborn-card" style={{ padding: '16px 18px', overflowX: 'auto' }}>
          <table className="marks-table" style={{ width: '100%', minWidth: 520 }}>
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
                    <td key={ci}>
                      {cell.href ? (
                        <a
                          href={
                            cell.href.startsWith('http')
                              ? cell.href
                              : `https://student.psu.ru/pls/stu_cus_et/${cell.href.replace(/^\/+/, '')}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: 'var(--color-accent-primary)', textDecoration: 'none' }}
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
      );
    }
    if (block.type === 'card') {
      return (
        <div key={idx} className="reborn-card" style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {block.title && <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{block.title}</div>}
          {block.paragraphs.map((p, pi) => (
            <p key={pi} style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.5 }}>
              {p}
            </p>
          ))}
          {block.links.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
              {block.links.map((ln, li) => (
                <a
                  key={li}
                  href={
                    ln.href.startsWith('http')
                      ? ln.href
                      : `https://student.psu.ru/pls/stu_cus_et/${ln.href.replace(/^\/+/, '')}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="attachment-pill"
                >
                  <span>{ln.text}</span>
                  <ArrowSquareOut size={14} />
                </a>
              ))}
            </div>
          )}
        </div>
      );
    }
    return null;
  };

  return (
    <div className="reborn-stagger" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="reborn-card" style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <button
            type="button"
            className="btn-soft-accent"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px' }}
            onClick={onBack}
          >
            <ArrowLeft size={16} weight="bold" />
            <span>К расписанию</span>
          </button>
          <a
            href={externalUrl}
            target="_blank"
            rel="noreferrer"
            className="btn"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', textDecoration: 'none' }}
            title="Открыть оригинальную страницу в ЕТИС"
          >
            <span>В ЕТИС</span>
            <ArrowSquareOut size={15} />
          </a>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <button
            type="button"
            className="round-icon-btn"
            disabled={week <= firstWeek || query.isFetching}
            onClick={() => setWeek((w) => Math.max(firstWeek, w - 1))}
            title="Предыдущая неделя"
          >
            <CaretLeft size={18} weight="bold" />
          </button>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, textAlign: 'center' }}>
            <CalendarBlank size={18} color="var(--color-accent-primary)" />
            <span style={{ fontWeight: 800, fontSize: '1.02rem' }}>
              Подробное расписание · {week} неделя
            </span>
          </div>
          <button
            type="button"
            className="round-icon-btn"
            disabled={week >= lastWeek || query.isFetching}
            onClick={() => setWeek((w) => Math.min(lastWeek, w + 1))}
            title="Следующая неделя"
          >
            <CaretRight size={18} weight="bold" />
          </button>
        </div>
      </div>

      {demoMode ? (
        <div className="reborn-card" style={{ padding: '16px 18px', overflowX: 'auto' }}>
          <div style={{ fontWeight: 700, fontSize: '0.96rem', marginBottom: 10 }}>
            Демо-режим · Расписание на {week} неделю ({timetable?.dateRange ?? ''})
          </div>
          <table className="marks-table" style={{ width: '100%', minWidth: 500 }}>
            <thead>
              <tr>
                <th>День</th>
                <th>Время</th>
                <th>Дисциплина</th>
                <th>Вид</th>
                <th>Аудитория</th>
                <th>Преподаватель</th>
              </tr>
            </thead>
            <tbody>
              {(timetable?.days ?? []).flatMap((d) =>
                d.pairs.map((p) => (
                  <tr key={p.id}>
                    <td>{d.weekday}</td>
                    <td>
                      {p.timeStart}
                      {p.timeEnd ? `–${p.timeEnd}` : ''}
                    </td>
                    <td>{p.subject}</td>
                    <td>{p.typeLabel || p.shortType}</td>
                    <td>{p.audience || '—'}</td>
                    <td>{p.teacher || '—'}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      ) : query.isLoading ? (
        <div className="reborn-card muted" style={{ padding: 36, textAlign: 'center' }}>
          <SpinnerGap size={24} className="spin-icon" style={{ marginBottom: 8 }} />
          <div>Загружаем подробное расписание из ЕТИС…</div>
        </div>
      ) : query.error ? (
        <div className="reborn-card muted" style={{ padding: 20, textAlign: 'center' }}>
          Не удалось загрузить страницу подробного расписания:{' '}
          {query.error instanceof Error ? query.error.message : 'Ошибка соединения'}
        </div>
      ) : query.data && query.data.blocks.length > 0 ? (
        query.data.blocks.map((block, i) => renderBlock(block, i))
      ) : (
        <div className="reborn-card muted" style={{ padding: 24, textAlign: 'center' }}>
          На {week}-й неделе подробных данных не найдено.
        </div>
      )}
    </div>
  );
}
