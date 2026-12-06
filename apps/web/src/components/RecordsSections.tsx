import { Fragment, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowSquareOut,
  CheckCircle,
  ClipboardText,
  FileText,
  Info,
  MapPin,
  PaperPlaneTilt,
  PlusCircle,
  SneakerMove,
  Timer,
  User,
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
import { AnnounceSkeletonList } from './Skeletons';

/* ==================== 1. ЗАКАЗ СПРАВОК (cert_pkg.stu_certif — Reborn 1-в-1, Скриншот 7) ==================== */
const DEMO_CERTIFICATES: ICertificatesPage = {
  available: [
    { id: '5', name: 'Справка в Сбербанк', maxQuantity: 3 },
    { id: '13', name: 'Справка, подтверждающая факт обучения в ПГНИУ', maxQuantity: 3 },
    { id: '14', name: 'Справка, подтверждающая факт обучения в ПГНИУ (только для студентов колледжа)', maxQuantity: 3 },
    { id: '7', name: 'Справка-вызов (без оплаты)', requiresPlace: true, maxQuantity: 1 },
  ],
  certificates: [],
};

function getCertStatusClass(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('готов') || s.includes('выдан')) return 'g5';
  if (s.includes('отклон') || s.includes('отмен')) return 'g2';
  return 'g4';
}

export function CertificatesSection({ demoMode }: { demoMode?: boolean }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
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

  const handleOrder = async (e: React.FormEvent, certId: string, certName: string) => {
    e.preventDefault();
    setFeedback(null);

    if (demoMode) {
      const next = {
        id: String(Math.floor(10000 + Math.random() * 89999)),
        date: new Date().toLocaleDateString('ru-RU'),
        name: certName,
        status: 'В обработке (демо)',
      };
      setDemoList((prev) => ({ ...prev, certificates: [next, ...prev.certificates] }));
      setPlace('');
      setNote('');
      setExpandedId(null);
      emitPush('Справка заказана (демо)', certName, 'success');
      return;
    }

    setSubmitting(true);
    try {
      await orderCertificate({
        certificateId: certId,
        quantity,
        delivery: '1',
        place,
        note,
      });
      setPlace('');
      setNote('');
      setExpandedId(null);
      setFeedback({ ok: true, text: `Заявка на «${certName}» отправлена в ЕТИС!` });
      emitPush('Справка заказана', certName, 'success');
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
    <div className="reborn-main reborn-stagger">
      {query.isLoading && !demoMode && <AnnounceSkeletonList count={3} />}
      {query.error && !demoMode && (
        <div className="reborn-card muted">Ошибка: {(query.error as Error).message}</div>
      )}

      {feedback && (
        <div className={feedback.ok ? 'login-success-box' : 'login-error-box'}>
          {feedback.ok ? <CheckCircle size={17} weight="fill" /> : <WarningCircle size={17} weight="fill" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Доступные справки — отдельные белые карточки с (+) слева как в Reborn */}
      {available.length > 0 && (
        <div className="cert-cards-stack">
          {available.map((cert) => {
            const isOpen = expandedId === cert.id;
            return (
              <div key={cert.id} className="reborn-card cert-action-card">
                <button
                  type="button"
                  className="cert-card-trigger"
                  onClick={() => {
                    setExpandedId(isOpen ? null : cert.id);
                    setQuantity('1');
                    setPlace('');
                    setNote('');
                    setFeedback(null);
                  }}
                >
                  <PlusCircle size={22} color="var(--color-accent-primary)" />
                  <span className="cert-card-name">{cert.name}</span>
                </button>

                {isOpen && (
                  <form
                    className="cert-order-form"
                    onSubmit={(e) => handleOrder(e, cert.id, cert.name)}
                  >
                    <div className="reborn-cp-row-2">
                      <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                        <select
                          value={quantity}
                          onChange={(e) => setQuantity(e.target.value)}
                          disabled={submitting}
                        >
                          {Array.from({ length: cert.maxQuantity ?? 3 }, (_, i) => i + 1).map((n) => (
                            <option key={n} value={String(n)}>
                              Количество: {n} экз.
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                        <input value="Лично в ОКО (корп. 8, каб. 214)" readOnly />
                      </div>
                    </div>

                    {cert.requiresPlace && (
                      <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                        <input
                          placeholder="Место предъявления (обязательно)"
                          value={place}
                          onChange={(e) => setPlace(e.target.value)}
                          required
                        />
                      </div>
                    )}

                    <div className="reborn-pill-field" style={{ background: 'var(--color-input)', boxShadow: 'none' }}>
                      <input
                        placeholder="Примечание (например, ФИО доверенного лица)"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setExpandedId(null)}
                      >
                        Отмена
                      </button>
                      <button type="submit" className="btn btn-gradient" disabled={submitting}>
                        <FileText size={16} />
                        {submitting ? 'Отправляем…' : 'Заказать'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Заказанные справки — отображаются только если есть заявки */}
      {(data?.certificates ?? []).length > 0 && (
        <div className="reborn-card grades-table-card">
          <div className="grades-table-head">
            <span>ЗАКАЗАННЫЕ СПРАВКИ</span>
            <span>СТАТУС</span>
          </div>
          {(data?.certificates ?? []).map((cert) => (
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
          ))}
        </div>
      )}

      {/* Две информационные карточки рядом + зелёный инфо-блок (1-в-1 со скриншотом 7) */}
      <div className="cert-info-grid">
        <div className="reborn-card cert-info-card">
          <Timer size={22} color="var(--color-accent-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="cert-info-body">
            <div>
              Справки готовятся в течение <strong>3 рабочих дней</strong>.
              <br />
              Готовые документы выдаются в отделе кадров обучающихся (ОКО).
            </div>
            <div className="cert-info-muted">
              Важно: не путайте с отделом кадров сотрудников.
            </div>
          </div>
        </div>

        <div className="reborn-card cert-info-card">
          <MapPin size={22} color="var(--color-accent-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="cert-info-body">
            <div>
              Корпус №8 ПГНИУ, <strong>каб. 214</strong>
              <br />
              Пн – Чт: 8:30 – 17:30 (Пт до 16:30)
              <br />
              Тел: (342) 2-396-135
            </div>
            <div className="cert-info-muted">
              Суббота и воскресенье — выходные дни.
            </div>
          </div>
        </div>
      </div>

      <div className="cert-green-notice">
        <div className="cert-green-row">
          <Info size={20} color="var(--color-green)" style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            Справки выдаются лично заявителю, либо доверенному лицу, если его ФИО будет написано в
            «Примечаниях» при заказе справки.
          </span>
        </div>
        <div className="cert-green-divider" />
        <div className="cert-green-row strong">
          <CheckCircle size={20} color="var(--color-green)" style={{ flexShrink: 0 }} />
          <span>Просим отслеживать статус заявки в личном кабинете</span>
        </div>
      </div>
    </div>
  );
}

/* ==================== 2. ЗАПИСЬ НА ФИЗКУЛЬТУРУ (stu_phs.show_slots) ==================== */
const DEMO_PE_SLOTS: IPeSlotsPage = {
  title: 'Учебный период и количество занятий',
  tableHeaders: ['Неделя', 'План', 'Посещено', 'Статус'],
  tableRows: [['Осенний семестр', '16', '12/16', 'Активно']],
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
    <div className="reborn-main reborn-stagger">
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

/* ==================== 3. УНИВЕРСАЛЬНАЯ ФОРМА АНКЕТЫ / ОЦЕНКИ (Reborn 1-в-1, Скриншот 11) ==================== */
const DEMO_QUESTIONNAIRE_FORM: IQuestionnaireForm = {
  meta: { p_demo: '1' },
  introTitle: 'Анкетирование',
  introParagraphs: [
    'Уважаемый студент! Просим оценить качество преподавания дисциплины. Материалы исследования помогут нам в совершенствовании учебного процесса. Чтобы заполнить анкету, оцените каждый пункт.',
    'Мы гарантируем полную конфиденциальность полученной информации. Все результаты опроса будут проанализированы только в обобщенном виде.',
  ],
  themes: [
    {
      title: '',
      answerTitles: [],
      questions: [
        {
          text: 'Преподаватель даёт необходимый для освоения тем учебный материал в достаточном объёме.',
          options: ['Отлично', 'Хорошо', 'Средне', 'Неудовлетворительно', 'Очень плохо'].map(
            (label, i) => ({ name: 'q_material', value: String(5 - i), label }),
          ),
        },
        {
          text: 'Преподаватель проводит занятия в соответствии с расписанием.',
          options: ['Отлично', 'Хорошо', 'Средне', 'Неудовлетворительно', 'Очень плохо'].map(
            (label, i) => ({ name: 'q_schedule', value: String(5 - i), label }),
          ),
        },
      ],
    },
  ],
  commentFieldName: 'p_comment',
};

interface QuestionnaireFormViewProps {
  url: string;
  title?: string;
  subtitle?: string;
  demoMode?: boolean;
  onBack: () => void;
  onSubmitted?: () => void;
}

export function QuestionnaireFormView({
  url,
  title,
  subtitle,
  demoMode,
  onBack,
  onSubmitted,
}: QuestionnaireFormViewProps) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const formQuery = useQuery({
    queryKey: ['live-questionnaire-form', demoMode ? 'demo' : url],
    queryFn: () =>
      demoMode || url.startsWith('demo:')
        ? Promise.resolve(DEMO_QUESTIONNAIRE_FORM)
        : fetchQuestionnaireForm(url),
    enabled: Boolean(url),
  });

  const form = formQuery.data;
  const allQuestions = form?.themes.flatMap((t) => t.questions) ?? [];
  const answeredCount = allQuestions.filter((q) => {
    const qName = q.options[0]?.name;
    return qName && answers[qName] !== undefined;
  }).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setStatusMsg(null);

    const payload: Record<string, string> = { ...form.meta };
    if (form.usesQueStr) {
      payload.p_que_str = Object.entries(answers)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&');
    } else {
      Object.assign(payload, answers);
    }
    if (form.commentFieldName && comment.trim()) {
      payload[form.commentFieldName] = comment.trim();
    }

    if (demoMode || url.startsWith('demo:')) {
      emitPush('Отзыв отправлен', title || 'Спасибо за оценку!', 'success');
      onSubmitted?.();
      onBack();
      return;
    }

    setSubmitting(true);
    try {
      await submitQuestionnaire(payload, form.formAction);
      emitPush('Отзыв отправлен', title || 'Спасибо за оценку!', 'success');
      onSubmitted?.();
      onBack();
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Ошибка отправки анкеты',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="reborn-main reborn-stagger">
      <div className="tpr-top-bar">
        <button type="button" className="tpr-back-btn primary" onClick={onBack}>
          <ArrowLeft size={18} weight="bold" />
          <span>Назад</span>
        </button>
        {allQuestions.length > 0 && (
          <span className="survey-progress-pill">
            Отвечено: {answeredCount} из {allQuestions.length}
          </span>
        )}
      </div>

      {formQuery.isLoading && <AnnounceSkeletonList count={3} />}
      {formQuery.error && (
        <div className="reborn-card muted">Ошибка: {(formQuery.error as Error).message}</div>
      )}

      {form && (() => {
        const isFreeFormReview = allQuestions.length === 0 && Boolean(form.commentFieldName);
        const formattedTitleLines = (form.introTitle || 'Анкетирование')
          .replace(/([»)])\s*(УМК\s+по\s+дисциплине)/gi, '$1\n$2')
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        const titleAlreadyContainsSubject =
          Boolean(title) &&
          formattedTitleLines.join(' ').toLowerCase().includes(title!.trim().toLowerCase());

        return (
        <form onSubmit={handleSubmit} className="survey-form-stack reborn-stagger">
          {isFreeFormReview ? (
            <div className="survey-freeform-header">
              {formattedTitleLines.map((line, idx) => (
                <div key={idx} className="survey-freeform-title-line">
                  {line}
                </div>
              ))}
              {((title && !titleAlreadyContainsSubject) || subtitle) && (
                <div className="survey-intro-subject" style={{ marginTop: 6 }}>
                  {title && !titleAlreadyContainsSubject && <strong>{title}</strong>}
                  {subtitle && (
                    <span className="muted">
                      {title && !titleAlreadyContainsSubject ? ' · ' : ''}
                      {subtitle}
                    </span>
                  )}
                </div>
              )}
              {form.introParagraphs?.map((p, idx) => (
                <p key={idx} className="survey-intro-p" style={{ marginTop: 8 }}>
                  {p}
                </p>
              ))}
            </div>
          ) : (
            <section className="reborn-card survey-intro-card">
              <div className="survey-intro-head">
                <ClipboardText size={22} color="var(--color-accent-primary)" style={{ flexShrink: 0 }} />
                <h3>
                  {formattedTitleLines.map((line, idx) => (
                    <Fragment key={idx}>
                      {idx > 0 && <br />}
                      {line}
                    </Fragment>
                  ))}
                </h3>
              </div>
              {((title && !titleAlreadyContainsSubject) || subtitle) && (
                <div className="survey-intro-subject">
                  {title && !titleAlreadyContainsSubject && <strong>{title}</strong>}
                  {subtitle && (
                    <span className="muted">
                      {title && !titleAlreadyContainsSubject ? ' · ' : ''}
                      {subtitle}
                    </span>
                  )}
                </div>
              )}
              {form.introParagraphs?.map((p, idx) => (
                <p key={idx} className="survey-intro-p">
                  {p}
                </p>
              ))}
            </section>
          )}

          {allQuestions.length === 0 && !form.commentFieldName && (
            <div className="reborn-card muted" style={{ padding: 20 }}>
              Вопросы для этой формы не найдены или оценка уже была отправлена ранее.
            </div>
          )}

          {form.themes.map((theme, tIdx) => (
            <div key={tIdx} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {theme.title && <h3 className="subject-heading">{theme.title}</h3>}
              {theme.questions.map((q, qIdx) => (
                <section key={`${tIdx}-${qIdx}`} className="reborn-card survey-question-card">
                  <div className="survey-question-title">{q.text}</div>
                  <div className="survey-options-list">
                    {q.options.map((opt, oIdx) => {
                      const checked = answers[opt.name] === opt.value;
                      const label = opt.label || theme.answerTitles[oIdx] || opt.value;
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          className={`survey-option-pill ${checked ? 'selected' : ''}`}
                          onClick={() =>
                            setAnswers((prev) => ({ ...prev, [opt.name]: opt.value }))
                          }
                        >
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          ))}

          {form.commentFieldName && (
            <section className="reborn-card survey-question-card">
              <div className="survey-question-title">
                {isFreeFormReview ? 'Отзыв в свободной форме' : 'Комментарий (необязательно)'}
              </div>
              <textarea
                className="reborn-diary-textarea"
                style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                rows={isFreeFormReview ? 5 : 3}
                placeholder={isFreeFormReview ? '' : 'Ваши пожелания или отзыв…'}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </section>
          )}

          {statusMsg && (
            <div className={statusMsg.ok ? 'login-success-box' : 'login-error-box'}>
              <WarningCircle size={17} weight="fill" />
              <span>{statusMsg.text}</span>
            </div>
          )}

          {(allQuestions.length > 0 || isFreeFormReview) && (
            <div style={{ display: 'flex', justifyContent: isFreeFormReview ? 'flex-start' : 'flex-end' }}>
              <button
                type="submit"
                className="btn btn-gradient"
                style={{ padding: '11px 22px', fontSize: '0.93rem' }}
                disabled={
                  submitting ||
                  (isFreeFormReview ? comment.trim().length === 0 : answeredCount < allQuestions.length)
                }
              >
                <PaperPlaneTilt size={16} weight="fill" />
                {submitting
                  ? 'Отправляем…'
                  : isFreeFormReview
                    ? 'Отправить'
                    : 'Отправить анкету'}
              </button>
            </div>
          )}
        </form>
        );
      })()}
    </div>
  );
}

/* ==================== 4. АНКЕТИРОВАНИЕ ПО СЕМЕСТРУ (stu.term_test — Reborn 1-в-1, Скриншот 9) ==================== */
const DEMO_QUESTIONNAIRES: IQuestionnaireLink[] = [
  {
    id: 'dq-1',
    name: 'Количественные и качественные методы анализа политических текстов (лек, практ) (Назукина М. В.)',
    subject: 'Количественные и качественные методы анализа политических текстов',
    teacher: 'Назукина М. В.',
    types: ['лек', 'практ'],
    url: 'demo:q1',
    completed: false,
  },
  {
    id: 'dq-2',
    name: 'Научно-исследовательский семинар по политическим исследованиям (практ) (Сулимов К. А.)',
    subject: 'Научно-исследовательский семинар по политическим исследованиям',
    teacher: 'Сулимов К. А.',
    types: ['практ'],
    url: 'demo:q2',
    completed: false,
  },
];

function getReviewTypeColor(types?: string[]): string {
  const main = types?.[0]?.toLowerCase() ?? '';
  if (main === 'лек') return 'var(--color-blue)';
  if (main === 'практ') return 'var(--color-green)';
  if (main === 'лаб') return 'var(--color-warning)';
  if (main === 'экз') return 'var(--color-red)';
  return 'var(--color-blue)';
}

function getReviewBadgeStyle(t: string): { bg: string; color: string; label: string } {
  const low = t.toLowerCase();
  if (low === 'лек') return { bg: 'rgba(0, 122, 255, 0.12)', color: 'var(--color-blue)', label: 'ЛЕК' };
  if (low === 'практ') return { bg: 'rgba(52, 199, 89, 0.12)', color: 'var(--color-green)', label: 'ПРАКТ' };
  if (low === 'лаб') return { bg: 'rgba(255, 149, 0, 0.12)', color: 'var(--color-warning)', label: 'ЛАБ' };
  if (low === 'экз') return { bg: 'rgba(255, 59, 48, 0.12)', color: 'var(--color-red)', label: 'ЗАЧ/ЭКЗ' };
  return { bg: 'var(--color-highlight)', color: 'var(--color-text-secondary)', label: t.toUpperCase() };
}

export function QuestionnairesSection({ demoMode }: { demoMode?: boolean }) {
  const [activeLink, setActiveLink] = useState<IQuestionnaireLink | null>(null);
  const [doneIds, setDoneIds] = useState<string[]>([]);

  const listQuery = useQuery({
    queryKey: ['live-questionnaires'],
    queryFn: () => (demoMode ? Promise.resolve(DEMO_QUESTIONNAIRES) : fetchQuestionnaires()),
  });

  if (activeLink?.url) {
    return (
      <QuestionnaireFormView
        url={activeLink.url}
        title={activeLink.subject || activeLink.name}
        subtitle={activeLink.teacher}
        demoMode={demoMode}
        onBack={() => setActiveLink(null)}
        onSubmitted={() => {
          setDoneIds((prev) => [...prev, activeLink.id]);
          void listQuery.refetch();
        }}
      />
    );
  }

  const list = (listQuery.data ?? []).filter((item) => !item.completed && !doneIds.includes(item.id));

  return (
    <div className="reborn-main reborn-stagger">
      {listQuery.isLoading && <AnnounceSkeletonList count={3} />}
      {listQuery.error && (
        <div className="reborn-card muted">Ошибка: {(listQuery.error as Error).message}</div>
      )}
      {!listQuery.isLoading && list.length === 0 && (
        <div className="reborn-card muted" style={{ padding: 20 }}>
          Активных анкет для прохождения сейчас нет.
        </div>
      )}

      {list.length > 0 && (
        <div className="reborn-card review-list-card">
          {list.map((item) => {
            const titleColor = getReviewTypeColor(item.types);
            return (
              <button
                key={item.id}
                type="button"
                className="review-list-row"
                disabled={!item.url}
                onClick={() => item.url && setActiveLink(item)}
              >
                <div className="review-row-left">
                  <div className="review-row-title" style={{ color: titleColor }}>
                    {item.subject || item.name}
                  </div>
                  {item.types && item.types.length > 0 && (
                    <div className="review-row-badges">
                      {item.types.map((tp, idx) => {
                        const b = getReviewBadgeStyle(tp);
                        return (
                          <span
                            key={`${tp}-${idx}`}
                            className="review-type-pill"
                            style={{ background: b.bg, color: b.color }}
                          >
                            {b.label}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                {item.teacher && (
                  <div className="review-row-teacher">
                    <User size={16} />
                    <span>{item.teacher}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
