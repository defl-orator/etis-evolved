import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowSquareOut,
  CheckCircle,
  FileText,
  Info,
  PaperPlaneTilt,
  Plus,
  SneakerMove,
  WarningCircle,
} from '@phosphor-icons/react';
import type {
  ICertificatesPage,
  IPeSlotsPage,
  IQuestionnaireForm,
  IQuestionnaireLink,
} from '@etis-pwa/core';
import {
  fetchCertificates,
  fetchPeSlots,
  fetchQuestionnaireForm,
  fetchQuestionnaires,
  getCertificateViewUrl,
  orderCertificate,
  savePeSlots,
  submitQuestionnaire,
} from '../api/client';
import { emitPush } from '../features/push';

/* ==================== 1. ЗАКАЗ СПРАВОК (cert_pkg.stu_certif) ==================== */
const DEMO_CERTIFICATES: ICertificatesPage = {
  headerNotice: 'Справки изготавливаются в течение 3 рабочих дней в деканате или МФЦ ПГНИУ.',
  available: [
    { id: '13', name: 'Справка об обучении (по месту требования)', maxQuantity: 3 },
    { id: '5', name: 'Справка для Сбербанка (образовательный кредит)', maxQuantity: 3 },
    { id: '7', name: 'Справка-вызов на сессию', requiresPlace: true, maxQuantity: 1 },
    { id: '12', name: 'Справка для оформления карты МИР', maxQuantity: 1 },
  ],
  certificates: [
    { id: '10482', date: '24.11.2026', name: 'Справка об обучении', status: 'Готова к выдаче' },
  ],
};

function getCertStatusClass(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('готов') || s.includes('выдан')) return 'g5';
  if (s.includes('отклон') || s.includes('отмен')) return 'g2';
  return 'g4';
}

export function CertificatesSection({ demoMode }: { demoMode?: boolean }) {
  const [selectedId, setSelectedId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [place, setPlace] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [demoList, setDemoList] = useState(DEMO_CERTIFICATES);

  const query = useQuery({
    queryKey: ['live-certificates'],
    queryFn: () => (demoMode ? Promise.resolve(demoList) : fetchCertificates()),
  });

  const data = demoMode ? demoList : query.data;
  const available = data?.available ?? [];

  useEffect(() => {
    if (!selectedId && available.length > 0) {
      setSelectedId(available[0].id);
    }
  }, [available, selectedId]);

  const activeCert = available.find((c) => c.id === selectedId);

  const handleOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setFeedback(null);

    if (demoMode) {
      const next = {
        id: String(Math.floor(10000 + Math.random() * 89999)),
        date: new Date().toLocaleDateString('ru-RU'),
        name: activeCert?.name ?? 'Справка',
        status: 'В обработке (демо)',
      };
      setDemoList((prev) => ({ ...prev, certificates: [next, ...prev.certificates] }));
      setPlace('');
      setNote('');
      setFeedback({ ok: true, text: 'Демо-заявка на справку добавлена в список.' });
      return;
    }

    setSubmitting(true);
    try {
      await orderCertificate({
        certificateId: selectedId,
        quantity,
        delivery: '1',
        place,
        note,
      });
      setPlace('');
      setNote('');
      setFeedback({ ok: true, text: 'Заявка на справку успешно отправлена в ЕТИС!' });
      emitPush('Справка заказана', activeCert?.name, 'success');
      await query.refetch();
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Не удалось заказать справку',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="reborn-main">
      <h2 className="section-page-h2">Заказ справок</h2>

      {data?.headerNotice && (
        <div className="reborn-card muted" style={{ lineHeight: 1.5 }}>
          {data.headerNotice}
        </div>
      )}

      {query.isLoading && !demoMode && <div className="reborn-card muted">Загружаем справки из ЕТИС…</div>}
      {query.error && !demoMode && (
        <div className="reborn-card muted">Ошибка: {(query.error as Error).message}</div>
      )}

      {available.length > 0 && (
        <form className="reborn-card" onSubmit={handleOrder} style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.98rem' }}>
            <Plus size={18} color="var(--color-accent-primary)" weight="bold" />
            <span>Заказать новую справку</span>
          </div>

          <select
            className="select"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            disabled={submitting}
          >
            {available.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <div className="pair-modal-label">КОЛИЧЕСТВО ЭКЗЕМПЛЯРОВ:</div>
              <select
                className="select"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                disabled={submitting}
              >
                {Array.from({ length: activeCert?.maxQuantity ?? 3 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={String(n)}>
                    {n} экз.
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="pair-modal-label">ПОЛУЧЕНИЕ:</div>
              <input className="input" value="Лично в деканате / МФЦ" readOnly />
            </div>
          </div>

          {activeCert?.requiresPlace && (
            <input
              className="input"
              placeholder="Место предъявления (обязательно для справки-вызова)"
              value={place}
              onChange={(e) => setPlace(e.target.value)}
              required
            />
          )}

          <input
            className="input"
            placeholder="Примечание к заказу (необязательно)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />

          {feedback && (
            <div className={feedback.ok ? 'login-success-box' : 'login-error-box'}>
              {feedback.ok ? <CheckCircle size={17} weight="fill" /> : <WarningCircle size={17} weight="fill" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-gradient" disabled={submitting}>
              <FileText size={16} /> {submitting ? 'Отправляем…' : 'Заказать справку'}
            </button>
          </div>
        </form>
      )}

      <div className="reborn-card grades-table-card">
        <div className="grades-table-head">
          <span>ЗАКАЗАННЫЕ СПРАВКИ</span>
          <span>СТАТУС</span>
        </div>
        {(data?.certificates ?? []).length === 0 ? (
          <div className="grades-row muted">Заказанных справок пока нет.</div>
        ) : (
          (data?.certificates ?? []).map((cert) => (
            <div key={cert.id} className="grades-row">
              <div>
                <div style={{ fontWeight: 700 }}>{cert.name}</div>
                <div className="muted" style={{ fontSize: '0.8rem' }}>
                  {cert.date} · Запрос #{cert.id}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className={`grade-badge ${getCertStatusClass(cert.status)}`}>{cert.status}</span>
                {!demoMode && (
                  <a
                    href={getCertificateViewUrl(cert.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="btn"
                    style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                    title="Открыть печатную форму"
                  >
                    <ArrowSquareOut size={14} />
                  </a>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {data?.footerNotice && (
        <div className="reborn-card muted" style={{ fontSize: '0.84rem', lineHeight: 1.5 }}>
          {data.footerNotice}
        </div>
      )}
    </div>
  );
}

/* ==================== 2. ЗАПИСЬ НА ФИЗКУЛЬТУРУ (stu_phs.show_slots) ==================== */
const DEMO_PE_SLOTS: IPeSlotsPage = {
  title: 'Учебный период и количество занятий',
  tableHeaders: ['Неделя', 'План', 'Посещено', 'Статус'],
  tableRows: [
    ['Осенний семестр', '16', '12/16', 'Активно'],
  ],
  rules: [
    'Запись на занятия открывается каждую неделю на доступные спортивные секции и залы.',
    'Для получения зачёта необходимо посетить установленное количество занятий в семестре.',
  ],
  formAction: 'stu_phs.save_slots',
  formFields: [
    {
      name: 'p_slot_1',
      label: 'Секция / Направление',
      kind: 'select',
      value: 'gym',
      options: [
        { value: 'gym', label: 'Тренажёрный зал (корп. 10) — Вт 15:15' },
        { value: 'swim', label: 'Плавание — Чт 13:30' },
        { value: 'game', label: 'Волейбол / Баскетбол — Пт 15:15' },
      ],
    },
  ],
  submitLabel: 'Сохранить запись',
};

function renderSlotPill(cell: string) {
  const m = cell.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!m) return cell;
  const cur = Number.parseInt(m[1], 10);
  const tot = Number.parseInt(m[2], 10);
  const cls = cur === 0 ? 'pass' : cur >= tot ? 'g5' : 'g4';
  return <span className={`grade-badge ${cls}`}>{cell}</span>;
}

export function PeSlotsSection({ demoMode }: { demoMode?: boolean }) {
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const query = useQuery({
    queryKey: ['live-pe-slots'],
    queryFn: () => (demoMode ? Promise.resolve(DEMO_PE_SLOTS) : fetchPeSlots()),
  });

  const data = query.data;

  useEffect(() => {
    if (!data?.formFields) return;
    const init: Record<string, string> = {};
    for (const f of data.formFields) {
      if (f.kind === 'checkbox') {
        if (f.checked) init[f.name] = f.value || '1';
      } else {
        init[f.name] = f.value;
      }
    }
    setFieldValues(init);
  }, [data]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setStatusMsg(null);
    if (demoMode) {
      setStatusMsg({ ok: true, text: 'Выбор слота сохранён (демо-режим).' });
      emitPush('Запись на физкультуру', 'Слот сохранён (демо)', 'success');
      return;
    }

    setSaving(true);
    try {
      await savePeSlots(data.formAction, fieldValues);
      setStatusMsg({ ok: true, text: 'Запись на физкультуру успешно сохранена в ЕТИС!' });
      emitPush('Физкультура', 'Запись сохранена', 'success');
      await query.refetch();
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Ошибка сохранения записи',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="reborn-main">
      <h2 className="section-page-h2">{data?.title ?? 'Запись на физкультуру'}</h2>

      {query.isLoading && <div className="reborn-card muted">Загружаем слоты физкультуры…</div>}
      {query.error && (
        <div className="reborn-card muted">Ошибка: {(query.error as Error).message}</div>
      )}

      {data?.notice && (
        <div className="reborn-card" style={{ borderLeft: '4px solid var(--color-warning)', padding: 14 }}>
          {data.notice}
        </div>
      )}

      {data && data.tableRows.length > 0 && (
        <div className="reborn-card grades-table-card" style={{ overflowX: 'auto' }}>
          <table className="evolved-table">
            {data.tableHeaders.length > 0 && (
              <thead>
                <tr>
                  {data.tableHeaders.map((h, i) => (
                    <th key={i} className="col-center">{h}</th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {data.tableRows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="col-center">
                      {renderSlotPill(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.formFields.some((f) => f.kind !== 'hidden') && (
        <form className="reborn-card" onSubmit={handleSave} style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <SneakerMove size={19} color="var(--color-accent-primary)" />
            <span>Выбор слота занятий</span>
          </div>

          {data.formFields
            .filter((f) => f.kind !== 'hidden')
            .map((field) => (
              <div key={field.name} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label className="pair-modal-label">{field.label}</label>
                {field.kind === 'select' && field.options ? (
                  <select
                    className="select"
                    value={fieldValues[field.name] ?? field.value}
                    onChange={(e) =>
                      setFieldValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                    }
                  >
                    {field.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : field.kind === 'checkbox' ? (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(fieldValues[field.name])}
                      onChange={(e) =>
                        setFieldValues((prev) => {
                          const next = { ...prev };
                          if (e.target.checked) next[field.name] = field.value || '1';
                          else delete next[field.name];
                          return next;
                        })
                      }
                    />
                    <span>{field.label}</span>
                  </label>
                ) : (
                  <input
                    className="input"
                    value={fieldValues[field.name] ?? ''}
                    onChange={(e) =>
                      setFieldValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                    }
                  />
                )}
              </div>
            ))}

          {statusMsg && (
            <div className={statusMsg.ok ? 'login-success-box' : 'login-error-box'}>
              {statusMsg.ok ? <CheckCircle size={17} weight="fill" /> : <WarningCircle size={17} weight="fill" />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-gradient" disabled={saving}>
              {saving ? 'Сохраняем…' : data.submitLabel || 'Сохранить'}
            </button>
          </div>
        </form>
      )}

      {data && data.rules.length > 0 && (
        <div className="reborn-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>Правила записи</div>
          {data.rules.map((r, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: '0.88rem', lineHeight: 1.45 }}>
              <Info size={18} color="var(--color-green)" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{r}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ==================== 3. АНКЕТИРОВАНИЕ ПО СЕМЕСТРУ (stu.term_test) ==================== */
const DEMO_QUESTIONNAIRES: IQuestionnaireLink[] = [
  { id: 'dq-1', name: 'Алгоритмы и структуры данных — Русаков С. В.', url: 'demo://q1', completed: false },
  { id: 'dq-2', name: 'Операционные системы — Иванов Н. В.', completed: true },
];

const DEMO_QUESTIONNAIRE_FORM: IQuestionnaireForm = {
  meta: { p_demo: '1' },
  teacherName: 'Русаков С. В.',
  themes: [
    {
      title: 'Качество преподавания дисциплины',
      answerTitles: ['1', '2', '3', '4', '5'],
      questions: [
        {
          text: 'Ясность и структурированность изложения материала',
          options: [1, 2, 3, 4, 5].map((v) => ({ name: 'q_clarity', value: String(v) })),
        },
        {
          text: 'Доступность консультаций и обратной связи',
          options: [1, 2, 3, 4, 5].map((v) => ({ name: 'q_feedback', value: String(v) })),
        },
      ],
    },
  ],
  commentFieldName: 'p_comment',
};

export function QuestionnairesSection({ demoMode }: { demoMode?: boolean }) {
  const [activeLink, setActiveLink] = useState<IQuestionnaireLink | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const listQuery = useQuery({
    queryKey: ['live-questionnaires'],
    queryFn: () => (demoMode ? Promise.resolve(DEMO_QUESTIONNAIRES) : fetchQuestionnaires()),
  });

  const formQuery = useQuery({
    queryKey: ['live-questionnaire-form', activeLink?.url],
    queryFn: () =>
      demoMode
        ? Promise.resolve(DEMO_QUESTIONNAIRE_FORM)
        : fetchQuestionnaireForm(activeLink!.url!),
    enabled: Boolean(activeLink?.url),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formQuery.data || !activeLink) return;
    setStatusMsg(null);

    const payload: Record<string, string> = {
      ...formQuery.data.meta,
      ...answers,
    };
    if (formQuery.data.commentFieldName && comment.trim()) {
      payload[formQuery.data.commentFieldName] = comment.trim();
    }

    if (demoMode) {
      setDoneIds((prev) => [...prev, activeLink.id]);
      setActiveLink(null);
      setAnswers({});
      setComment('');
      emitPush('Анкета отправлена (демо)', activeLink.name, 'success');
      return;
    }

    setSubmitting(true);
    try {
      await submitQuestionnaire(payload);
      setDoneIds((prev) => [...prev, activeLink.id]);
      setActiveLink(null);
      setAnswers({});
      setComment('');
      emitPush('Анкета отправлена', activeLink.name, 'success');
      await listQuery.refetch();
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Ошибка отправки анкеты',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (activeLink) {
    const form = formQuery.data;
    return (
      <div className="reborn-main">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setActiveLink(null);
              setAnswers({});
              setComment('');
              setStatusMsg(null);
            }}
          >
            <ArrowLeft size={16} /> К списку анкет
          </button>
          <h2 className="section-page-h2" style={{ margin: 0 }}>{activeLink.name}</h2>
        </div>

        {formQuery.isLoading && <div className="reborn-card muted">Загружаем вопросы анкеты…</div>}
        {formQuery.error && (
          <div className="reborn-card muted">Ошибка: {(formQuery.error as Error).message}</div>
        )}

        {form && (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {form.teacherName && (
              <div className="reborn-card" style={{ padding: 14, fontWeight: 700 }}>
                Преподаватель: {form.teacherName}
              </div>
            )}

            {form.themes.map((theme, tIdx) => (
              <section key={tIdx} className="reborn-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>{theme.title}</div>
                {theme.questions.map((q, qIdx) => (
                  <div key={qIdx} style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: qIdx > 0 ? 10 : 0, borderTop: qIdx > 0 ? '1px solid var(--color-divider)' : 'none' }}>
                    <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>{q.text}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {q.options.map((opt, oIdx) => {
                        const checked = answers[opt.name] === opt.value;
                        const label = theme.answerTitles[oIdx] || opt.value;
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            className={`btn ${checked ? 'btn-gradient' : ''}`}
                            style={{ padding: '6px 14px', fontSize: '0.84rem' }}
                            onClick={() => setAnswers((prev) => ({ ...prev, [opt.name]: opt.value }))}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </section>
            ))}

            {form.commentFieldName && (
              <div className="reborn-card" style={{ padding: 16 }}>
                <div className="pair-modal-label">ДОПОЛНИТЕЛЬНЫЙ КОММЕНТАРИЙ (НЕОБЯЗАТЕЛЬНО):</div>
                <textarea
                  className="textarea"
                  rows={3}
                  placeholder="Ваши пожелания или отзыв о курсе…"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </div>
            )}

            {statusMsg && (
              <div className={statusMsg.ok ? 'login-success-box' : 'login-error-box'}>
                <WarningCircle size={17} weight="fill" />
                <span>{statusMsg.text}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-gradient" disabled={submitting}>
                <PaperPlaneTilt size={16} weight="fill" />
                {submitting ? 'Отправляем…' : 'Отправить анкету'}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  const list = listQuery.data ?? [];

  return (
    <div className="reborn-main">
      <h2 className="section-page-h2">Анкетирование по семестру</h2>
      {listQuery.isLoading && <div className="reborn-card muted">Загружаем список анкет…</div>}
      {listQuery.error && (
        <div className="reborn-card muted">Ошибка: {(listQuery.error as Error).message}</div>
      )}
      {!listQuery.isLoading && list.length === 0 && (
        <div className="reborn-card muted">Активных анкет для прохождения сейчас нет.</div>
      )}

      {list.length > 0 && (
        <div className="reborn-card grades-table-card">
          <div className="grades-table-head">
            <span>ДИСЦИПЛИНА / ПРЕПОДАВАТЕЛЬ</span>
            <span>СТАТУС</span>
          </div>
          {list.map((item) => {
            const isDone = item.completed || doneIds.includes(item.id);
            return (
              <div key={item.id} className="grades-row">
                <span style={{ fontWeight: 600 }}>{item.name}</span>
                {isDone || !item.url ? (
                  <span className="grade-badge g5">Пройдено</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-gradient"
                    style={{ padding: '6px 14px', fontSize: '0.82rem' }}
                    onClick={() => setActiveLink(item)}
                  >
                    Пройти
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
