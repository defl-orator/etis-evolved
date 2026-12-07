import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowSquareOut,
  BookOpen,
  ChatText,
  CheckCircle,
  Clock,
  FileText,
  Flag,
  Flask,
  ListBullets,
  ListChecks,
  Paperclip,
  Question,
  Timer,
  User,
  UsersThree,
  Wrench,
} from '@phosphor-icons/react';
import type {
  IPair,
  ISubjectDetailPage,
  ISubjectIndicatorItem,
  ISubjectSection,
  ISubjectWorkloadItem,
  ITimeTable,
} from '@etis-pwa/core';
import { fetchSubjectDetails, getEtisFileUrl } from '../api/client';

interface SubjectPageViewProps {
  pair?: IPair;
  initialHref?: string;
  initialTitle?: string;
  timetable?: ITimeTable;
  demoMode?: boolean;
  onOpenEval?: (url: string, title: string, subtitle?: string) => void;
  onThemeChange?: (theme: { href: string; title: string } | null) => void;
  popThemeSignal?: number;
  onBack: () => void;
}

function toFullEtisUrl(href: string): string {
  if (href.startsWith('http://') || href.startsWith('https://')) return href;
  return `https://student.psu.ru/pls/stu_cus_et/${href.replace(/^\/+/, '')}`;
}

function getBadgeTone(shortType: string): { bg: string; color: string } {
  const t = shortType.toLowerCase();
  if (t.includes('лек')) return { bg: 'var(--color-blue-soft)', color: 'var(--color-blue)' };
  if (t.includes('практ')) return { bg: 'var(--color-green-soft)', color: 'var(--color-green)' };
  if (t.includes('лаб')) return { bg: 'var(--color-warning-soft)', color: 'var(--color-warning)' };
  if (t.includes('экз')) return { bg: 'var(--color-purple-soft)', color: 'var(--color-purple)' };
  return { bg: 'var(--color-highlight)', color: 'var(--color-text-secondary)' };
}

function getIndicatorToneStyle(tone: ISubjectIndicatorItem['tone']): { bg: string; color: string } {
  switch (tone) {
    case 'red':
      return { bg: 'rgba(255, 59, 48, 0.14)', color: 'var(--color-red)' };
    case 'orange':
      return { bg: 'rgba(255, 149, 0, 0.15)', color: 'var(--color-warning)' };
    case 'blue':
      return { bg: 'rgba(0, 122, 255, 0.14)', color: 'var(--color-blue)' };
    case 'green':
      return { bg: 'rgba(52, 199, 89, 0.14)', color: 'var(--color-green)' };
    case 'gold':
      return { bg: 'rgba(255, 184, 0, 0.18)', color: '#D99B00' };
    default:
      return { bg: 'transparent', color: 'var(--color-text-primary)' };
  }
}

function renderWorkloadIcon(kind: ISubjectWorkloadItem['kind']) {
  switch (kind) {
    case 'lecture':
      return <BookOpen size={19} color="var(--color-blue)" />;
    case 'practice':
      return <Wrench size={19} color="var(--color-green)" />;
    case 'lab':
      return <Flask size={19} color="var(--color-warning)" />;
    case 'self':
      return <User size={19} color="var(--color-purple)" />;
    case 'control':
      return <ListChecks size={19} color="var(--color-red)" />;
    default:
      return <Clock size={19} color="var(--color-text-secondary)" />;
  }
}

function getWorkloadPillStyle(kind: ISubjectWorkloadItem['kind']): { bg: string; color: string } {
  switch (kind) {
    case 'lecture':
      return { bg: 'rgba(0, 122, 255, 0.13)', color: 'var(--color-blue)' };
    case 'practice':
      return { bg: 'rgba(52, 199, 89, 0.14)', color: 'var(--color-green)' };
    case 'lab':
      return { bg: 'rgba(255, 149, 0, 0.15)', color: 'var(--color-warning)' };
    case 'self':
      return { bg: 'rgba(175, 82, 222, 0.15)', color: 'var(--color-purple)' };
    case 'control':
      return { bg: 'rgba(255, 59, 48, 0.14)', color: 'var(--color-red)' };
    default:
      return { bg: 'var(--color-card)', color: 'var(--color-text-secondary)' };
  }
}

function renderSectionIcon(icon: ISubjectSection['icon']) {
  const color = 'var(--color-accent-primary)';
  switch (icon) {
    case 'workload':
      return <Clock size={18} color={color} />;
    case 'annotation':
      return <FileText size={18} color={color} />;
    case 'control':
      return <ListChecks size={18} color={color} />;
    case 'questions':
      return <Question size={18} color={color} />;
    case 'indicators':
      return <ListChecks size={18} color={color} />;
    case 'outcome':
      return <Flag size={18} color={color} />;
    case 'literature':
      return <BookOpen size={18} color={color} />;
    default:
      return <ListBullets size={18} color={color} />;
  }
}

function buildDemoSubjectPage(title: string, isTheme: boolean): ISubjectDetailPage {
  if (isTheme) {
    return {
      kind: 'theme',
      eyebrow: 'Тема',
      title,
      themes: [],
      sections: [
        {
          title: 'Трудоемкость',
          icon: 'workload',
          workload: [
            { type: 'Лекции', hours: '2 часа', kind: 'lecture' },
            { type: 'Самостоятельная работа', hours: '20 часов', kind: 'self' },
            { type: 'Практики', hours: '4 часа', kind: 'practice' },
          ],
          paragraphs: [],
          links: [],
        },
        {
          title: 'Аннотация',
          icon: 'annotation',
          paragraphs: [
            'В реальном аккаунте здесь отображается подробная аннотация темы из ЕТИС, контролируемые элементы и критерии начисления баллов.',
          ],
          links: [],
        },
        {
          title: 'Контроль',
          icon: 'control',
          control: {
            workType: 'Практики',
            eventTitle: 'Письменное контрольное мероприятие',
            hours: '1 час',
            maxScore: '30',
            ratingScore: '30',
            passScore: '13',
            controlledElements: ['Знание теоретических основ и умение применять методы анализа'],
            criteria: [
              { score: '15', tone: 'neutral', desc: 'Теоретическая полнота и точность формулировок' },
              { score: '15', tone: 'neutral', desc: 'Практическое применение методики на примере' },
            ],
            files: [],
            paragraphs: [],
          },
          paragraphs: [],
          links: [],
        },
      ],
    };
  }

  return {
    kind: 'umk',
    eyebrow: 'Учебно-методический комплекс по дисциплине',
    title,
    themesTitle: 'Темы',
    themes: [
      { title, hours: '(144 часа, в т.ч. 24 ауд.часа)', isModuleHeader: true },
      {
        title: 'Введение и методологические основы',
        hours: '(36 часов, в т.ч. 8 ауд.часов)',
        controlBadge: 'контроль',
        href: 'demo:theme:1',
      },
      {
        title: 'Практические методы и кейс-анализ',
        hours: '(108 часов, в т.ч. 16 ауд.часов)',
        controlBadge: 'контроль',
        href: 'demo:theme:2',
      },
    ],
    sections: [
      {
        title: 'Показатели оценивания',
        icon: 'indicators',
        metaLines: [
          { label: 'Промежуточный контроль', value: `${title}. Экзамен` },
          { label: 'Способ проведения', value: 'Защищаемое контрольное мероприятие' },
        ],
        indicators: [
          { score: '2', tone: 'red', desc: 'Работа не представлена или не соответствует базовым требованиям.' },
          { score: '3', tone: 'orange', desc: 'Минимальные требования выполнены, имеются существенные замечания.' },
          { score: '4', tone: 'blue', desc: 'Работа выполнена качественно с незначительными недочётами.' },
          { score: '5', tone: 'green', desc: 'Полное и самостоятельное раскрытие темы без замечаний.' },
        ],
        paragraphs: [],
        links: [],
      },
    ],
  };
}

export function SubjectPageView({
  pair,
  initialHref,
  initialTitle,
  timetable,
  demoMode,
  onOpenEval,
  onThemeChange,
  popThemeSignal,
  onBack,
}: SubjectPageViewProps) {
  const rootHref = pair?.subjectLink ?? initialHref;
  const fallbackTitle = pair?.subject ?? initialTitle ?? 'Дисциплина';

  const [hrefStack, setHrefStack] = useState<{ href: string; title?: string }[]>(() =>
    rootHref ? [{ href: rootHref, title: fallbackTitle }] : [],
  );
  const [data, setData] = useState<ISubjectDetailPage | null>(null);
  const [loading, setLoading] = useState(Boolean(rootHref));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHrefStack(rootHref ? [{ href: rootHref, title: fallbackTitle }] : []);
  }, [rootHref, fallbackTitle]);

  useEffect(() => {
    if (!popThemeSignal) return;
    setHrefStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, [popThemeSignal]);

  useEffect(() => {
    if (!onThemeChange) return;
    if (hrefStack.length > 1) {
      const top = hrefStack[hrefStack.length - 1];
      onThemeChange({ href: top.href, title: top.title || 'Тема' });
    } else {
      onThemeChange(null);
    }
  }, [hrefStack, onThemeChange]);

  const currentEntry = hrefStack[hrefStack.length - 1];
  const currentHref = currentEntry?.href;

  // Собираем преподавателей по этой дисциплине из расписания (как getCachedTeachersForSubject в Reborn!)
  const teachers = useMemo(() => {
    const map = new Map<string, { name: string; types: Set<string> }>();
    const normalizeSubject = (s: string) =>
      s
        .replace(/[«»"']/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

    const targetNorm = normalizeSubject(pair?.subject ?? data?.title ?? fallbackTitle);

    const addTeacher = (name?: string, shortType?: string) => {
      const clean = (name ?? '')
        .replace(/оценить|занятие/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean) return;
      const key = clean.replace(/\.\s*/g, '.').toLowerCase();
      if (!map.has(key)) map.set(key, { name: clean, types: new Set() });
      const t = (shortType ?? '').trim().toUpperCase();
      if (t && t !== 'ВЫХ' && t !== 'КОНС') {
        map.get(key)!.types.add(t);
      }
    };

    const scanTimetable = (tt?: ITimeTable | null) => {
      if (!tt || !targetNorm || !Array.isArray(tt.days)) return;
      for (const d of tt.days) {
        for (const p of d.pairs ?? []) {
          if (normalizeSubject(p.subject) === targetNorm) {
            addTeacher(p.teacher, p.shortType);
          }
        }
      }
    };

    if (pair) addTeacher(pair.teacher, pair.shortType);
    scanTimetable(timetable);

    // Сканируем все оффлайн-закэшированные недели расписания и список преподавателей
    // (чтобы блок «Преподаватель» отображался и при открытии УМК из Учебного плана / Оценок)
    if (targetNorm) {
      try {
        for (let i = 0; i < localStorage.length; i += 1) {
          const k = localStorage.key(i);
          if (!k) continue;
          if (k.startsWith('etis_evolved_cache_v1:week:') && !k.endsWith(':week:latest') && !k.endsWith(':week:current')) {
            const raw = localStorage.getItem(k);
            if (!raw) continue;
            const parsed = JSON.parse(raw) as { data?: { timetable?: ITimeTable } };
            scanTimetable(parsed?.data?.timetable);
          } else if (k === 'etis_evolved_cache_v1:teachers') {
            const raw = localStorage.getItem(k);
            if (!raw) continue;
            const parsed = JSON.parse(raw) as {
              data?: {
                teachers?: { name?: string; subject?: string; type?: string; lessonType?: string }[];
              };
            };
            const list = parsed?.data?.teachers;
            if (Array.isArray(list)) {
              for (const item of list) {
                if (item.subject && normalizeSubject(item.subject) === targetNorm) {
                  const rawType = (item.lessonType || item.type || '').toLowerCase();
                  const shortType = rawType.includes('лек')
                    ? 'ЛЕК'
                    : rawType.includes('практ') || rawType.includes('семин')
                      ? 'ПРАКТ'
                      : rawType.includes('лаб')
                        ? 'ЛАБ'
                        : rawType.includes('экз')
                          ? 'ЭКЗАМЕН'
                          : rawType.includes('зач')
                            ? 'ЗАЧЕТ'
                            : undefined;
                  addTeacher(item.name, shortType);
                }
              }
            }
          }
        }
      } catch {
        // ignore storage parse errors
      }
    }

    const order = ['ЭКЗАМЕН', 'ЗАЧЕТ', 'ЗАЧЁТ', 'ЛЕК', 'ПРАКТ', 'ЛАБ'];
    return Array.from(map.values()).map((entry) => ({
      name: entry.name,
      types: Array.from(entry.types).sort((a, b) => {
        const ia = order.indexOf(a);
        const ib = order.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      }),
    }));
  }, [pair, timetable, data?.title, fallbackTitle]);

  useEffect(() => {
    if (!currentHref) {
      setLoading(false);
      return;
    }

    const isThemeHref = currentHref.toLowerCase().includes('stu.theme') || currentHref.startsWith('demo:theme');

    if (demoMode || currentHref.startsWith('demo:')) {
      setData(buildDemoSubjectPage(currentEntry?.title || fallbackTitle, isThemeHref));
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchSubjectDetails(currentHref)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Не удалось загрузить страницу из ЕТИС');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentHref, currentEntry?.title, demoMode, fallbackTitle]);

  const handleBack = () => {
    if (hrefStack.length > 1) {
      setHrefStack((prev) => prev.slice(0, -1));
    } else {
      onBack();
    }
  };

  const navigateInternal = (href: string, title?: string) => {
    setHrefStack((prev) => [...prev, { href, title }]);
  };

  const estimateHrefRaw = data?.estimateHref ?? pair?.evalLink;
  const estimateUrl = estimateHrefRaw ? toFullEtisUrl(estimateHrefRaw) : undefined;

  const isUmk = (data?.kind ?? (currentHref?.toLowerCase().includes('stu.theme') ? 'theme' : 'umk')) === 'umk';

  return (
    <div key={currentHref || fallbackTitle} className="tpr-page reborn-stagger">
      <div className="tpr-top-bar">
        <button type="button" className="tpr-back-btn primary" onClick={handleBack}>
          <ArrowLeft size={18} weight="bold" />
          <span>Назад</span>
        </button>

        {estimateHrefRaw &&
          (onOpenEval ? (
            <button
              type="button"
              className="tpr-action-pill"
              onClick={() =>
                onOpenEval(
                  estimateHrefRaw,
                  data?.title || currentEntry?.title || fallbackTitle,
                  pair?.teacher,
                )
              }
            >
              <ChatText size={17} color="var(--color-accent-primary)" />
              <span>Оставить отзыв</span>
            </button>
          ) : (
            <a
              href={estimateUrl}
              target="_blank"
              rel="noreferrer"
              className="tpr-action-pill"
            >
              <ChatText size={17} color="var(--color-accent-primary)" />
              <span>Оставить отзыв</span>
            </a>
          ))}
      </div>

      {/* Hero-карточка дисциплины или темы */}
      <section className="tpr-hero-card">
        <div className="tpr-hero-eyebrow">
          {(data?.eyebrow || (isUmk ? 'Учебно-методический комплекс по дисциплине' : 'Тема')).toUpperCase()}
        </div>
        <h1 className="tpr-hero-title">{data?.title || currentEntry?.title || fallbackTitle}</h1>
      </section>

      {/* Карточка преподавателей (только для УМК, 1-в-1 как на скриншоте 5) */}
      {isUmk && teachers.length > 0 && (
        <section className="tpr-section-card">
          <div className="tpr-card-header">
            <div className="tpr-card-title">
              <UsersThree size={19} color="var(--color-accent-primary)" />
              <span>{teachers.length > 1 ? 'ПРЕПОДАВАТЕЛИ' : 'ПРЕПОДАВАТЕЛЬ'}</span>
            </div>
          </div>
          <div className="tpr-teachers-clean">
            {teachers.map((t, idx) => (
              <div
                key={t.name}
                className={`tpr-teacher-clean-row ${idx > 0 ? 'has-border' : ''}`}
              >
                <div className="tpr-teacher-clean-name">
                  <User size={18} color="var(--color-accent-primary)" />
                  <span>{t.name}</span>
                </div>
                {t.types.length > 0 && (
                  <div className="tpr-type-badges">
                    {t.types.map((tp) => {
                      const tone = getBadgeTone(tp);
                      return (
                        <span
                          key={tp}
                          className="tpr-type-pill"
                          style={{ background: tone.bg, color: tone.color }}
                        >
                          {tp}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Загрузка */}
      {loading && (
        <section className="tpr-section-card">
          <div className="skeleton-stack">
            <div className="skeleton-line" style={{ width: '40%', height: 14 }} />
            <div className="skeleton-line" style={{ width: '92%', height: 14 }} />
            <div className="skeleton-line" style={{ width: '78%', height: 14 }} />
            <div className="skeleton-line" style={{ width: '64%', height: 14 }} />
          </div>
        </section>
      )}

      {!loading && error && (
        <section className="tpr-section-card" style={{ color: 'var(--color-red)' }}>
          {error}
        </section>
      )}

      {/* Карточка ТЕМЫ (для УМК — скриншот 5) */}
      {!loading && !error && data && data.themes.length > 0 && (
        <section className="tpr-section-card">
          <div className="tpr-card-header">
            <div className="tpr-card-title">
              <ListBullets size={19} color="var(--color-accent-primary)" />
              <span>{(data.themesTitle || 'Темы').toUpperCase()}</span>
            </div>
            <span className="tpr-count-pill">{data.themes.length} тем</span>
          </div>

          <div className="tpr-themes-list">
            {data.themes.map((item, idx) => {
              const clickable = Boolean(item.href && !item.isModuleHeader);
              return (
                <div
                  key={`${item.title}-${idx}`}
                  className={`tpr-theme-row ${item.isModuleHeader ? 'is-module' : ''} ${clickable ? 'is-clickable' : ''}`}
                  onClick={() => {
                    if (clickable && item.href) {
                      navigateInternal(item.href, item.title);
                    }
                  }}
                >
                  <div className="tpr-theme-title">{item.title}</div>
                  {(item.hours || item.controlBadge) && (
                    <div className="tpr-theme-pills">
                      {item.hours && (
                        <span className={`tpr-hour-pill ${item.isModuleHeader ? 'on-gray' : ''}`}>
                          {item.hours}
                        </span>
                      )}
                      {item.controlBadge && (
                        <span className="tpr-ctl-pill">{item.controlBadge.toUpperCase()}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Все секции УМК и Темы (Трудоемкость, Аннотация, Контроль, Вопросы, Показатели оценивания) */}
      {!loading &&
        !error &&
        data?.sections.map((sec, sIdx) => (
          <section key={`${sec.title}-${sIdx}`} className="tpr-section-card">
            <div className="tpr-card-header">
              <div className="tpr-card-title">
                {renderSectionIcon(sec.icon)}
                <span>{sec.title.toUpperCase()}</span>
              </div>
            </div>

            {/* 1. Трудоемкость (скриншот 7) */}
            {sec.workload && sec.workload.length > 0 && (
              <div className="tpr-workload-list">
                {sec.workload.map((w, wi) => {
                  const pill = getWorkloadPillStyle(w.kind);
                  return (
                    <div key={`${w.type}-${wi}`} className="tpr-workload-row">
                      <div className="tpr-workload-left">
                        {renderWorkloadIcon(w.kind)}
                        <span>{w.type}</span>
                      </div>
                      <span
                        className="tpr-workload-pill"
                        style={{ background: pill.bg, color: pill.color }}
                      >
                        {w.hours}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 2. Блок Контроль (скриншот 7) */}
            {sec.control && (
              <div className="tpr-control-wrap">
                {(sec.control.workType || sec.control.eventTitle) && (
                  <div className="tpr-control-banner">
                    <div className="tpr-control-banner-left">
                      {sec.control.workType && (
                        <span className="tpr-ctl-pill">{sec.control.workType.toUpperCase()}</span>
                      )}
                      {sec.control.eventTitle && (
                        <span className="tpr-control-event-title">{sec.control.eventTitle}</span>
                      )}
                    </div>
                    {sec.control.hours && (
                      <div className="tpr-control-hours">
                        <Timer size={16} color="var(--color-accent-primary)" />
                        <span>{sec.control.hours}</span>
                      </div>
                    )}
                  </div>
                )}

                {(sec.control.maxScore || sec.control.ratingScore || sec.control.passScore) && (
                  <div className="tpr-scores-grid">
                    {sec.control.maxScore && (
                      <div className="tpr-score-box blue">
                        <div className="tpr-score-num">{sec.control.maxScore}</div>
                        <div className="tpr-score-lbl">МАКСИМУМ</div>
                      </div>
                    )}
                    {sec.control.ratingScore && (
                      <div className="tpr-score-box accent">
                        <div className="tpr-score-num">{sec.control.ratingScore}</div>
                        <div className="tpr-score-lbl">В РЕЙТИНГ</div>
                      </div>
                    )}
                    {sec.control.passScore && (
                      <div className="tpr-score-box green">
                        <div className="tpr-score-num">{sec.control.passScore}</div>
                        <div className="tpr-score-lbl">ПРОХОДНОЙ</div>
                      </div>
                    )}
                  </div>
                )}

                {sec.control.controlledElements.length > 0 && (
                  <div className="tpr-subblock">
                    <div className="tpr-subhead">
                      <ListChecks size={17} color="var(--color-accent-primary)" />
                      <span>Контролируемые элементы</span>
                    </div>
                    <div className="tpr-elements-list">
                      {sec.control.controlledElements.map((el, ei) => (
                        <div key={ei} className="tpr-element-row">
                          <CheckCircle size={17} color="var(--color-accent-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{el}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {sec.control.criteria.length > 0 && (
                  <div className="tpr-subblock">
                    <div className="tpr-subhead">
                      <ListBullets size={17} color="var(--color-accent-primary)" />
                      <span>Критерии начисления баллов</span>
                    </div>
                    <div className="tpr-indicators-list">
                      {sec.control.criteria.map((cr, ci) => {
                        const toneStyle = getIndicatorToneStyle(cr.tone);
                        return (
                          <div key={ci} className="tpr-indicator-card">
                            <span
                              className={`tpr-indicator-badge ${cr.tone === 'neutral' ? 'plain' : ''}`}
                              style={{ background: toneStyle.bg, color: toneStyle.color }}
                            >
                              {cr.score}
                            </span>
                            <div className="tpr-indicator-desc">{cr.desc}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {sec.control.files.length > 0 && (
                  <div className="announce-attachments" style={{ marginTop: 12 }}>
                    {sec.control.files.map((f, fi) => (
                      <a
                        key={fi}
                        href={getEtisFileUrl(f.href)}
                        target="_blank"
                        rel="noreferrer"
                        className="attachment-pill"
                      >
                        <Paperclip size={15} />
                        <span>{f.name}</span>
                      </a>
                    ))}
                  </div>
                )}

                {sec.control.paragraphs.map((p, pi) => (
                  <p key={pi} className="tpr-body-p">
                    {p}
                  </p>
                ))}
              </div>
            )}

            {/* 3. Мета-строки (Показатели оценивания — скриншот 5) */}
            {sec.metaLines && sec.metaLines.length > 0 && (
              <div className="tpr-meta-lines">
                {sec.metaLines.map((m, mi) => (
                  <div key={mi} className="tpr-meta-line">
                    <strong>{m.label}</strong> : {m.value}
                  </div>
                ))}
              </div>
            )}

            {/* 4. Параграфы (Аннотация и пр.) */}
            {sec.paragraphs.length > 0 && (
              <div className="tpr-body-text">
                {sec.paragraphs.map((p, pi) => (
                  <p key={pi} className="tpr-body-p">
                    {p}
                  </p>
                ))}
              </div>
            )}

            {/* 5. Карточки показателей оценивания (2 / 3 / 4 / 5) */}
            {sec.indicators && sec.indicators.length > 0 && (
              <>
                {sec.icon === 'outcome' && (
                  <div className="tpr-subhead" style={{ marginTop: 14, marginBottom: 10 }}>
                    <ListBullets size={17} color="var(--color-accent-primary)" />
                    <span>Критерии оценивания</span>
                  </div>
                )}
                <div className="tpr-indicators-list">
                  {sec.indicators.map((ind, ii) => {
                    const toneStyle = getIndicatorToneStyle(ind.tone);
                    return (
                      <div key={ii} className="tpr-indicator-card">
                        <span
                          className={`tpr-indicator-badge ${ind.tone === 'neutral' ? 'plain' : ''}`}
                          style={{ background: toneStyle.bg, color: toneStyle.color }}
                        >
                          {ind.score}
                        </span>
                        <div className="tpr-indicator-desc">{ind.desc}</div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* 6. Ссылки (Вопросы промежуточной аттестации и пр.) */}
            {sec.links.length > 0 && (
              <div className="tpr-links-list">
                {sec.links.map((link, li) =>
                  link.isDownload ? (
                    <a
                      key={li}
                      href={getEtisFileUrl(link.href)}
                      target="_blank"
                      rel="noreferrer"
                      className="attachment-pill"
                    >
                      <Paperclip size={14} />
                      <span>{link.text}</span>
                    </a>
                  ) : link.href.startsWith('http') && !link.href.includes('student.psu.ru') ? (
                    <a
                      key={li}
                      href={link.href}
                      target="_blank"
                      rel="noreferrer"
                      className="tpr-inline-link"
                    >
                      <span>{link.text}</span>
                      <ArrowSquareOut size={14} />
                    </a>
                  ) : (
                    <button
                      key={li}
                      type="button"
                      className="tpr-inline-link"
                      onClick={() => navigateInternal(link.href, link.text)}
                    >
                      {link.text}
                    </button>
                  ),
                )}
              </div>
            )}

            {/* 7. Обычные таблицы */}
            {sec.tables &&
              sec.tables.map((tbl, ti) => (
                <div key={ti} className="grades-table-card" style={{ overflowX: 'auto', marginTop: 10 }}>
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
                      {tbl.rows.map((row, ri) => (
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
                                    <Paperclip size={13} /> {cell.text}
                                  </a>
                                ) : (
                                  <button
                                    type="button"
                                    className="inline-etis-link"
                                    onClick={() => navigateInternal(cell.href!, cell.text)}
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
              ))}
          </section>
        ))}
    </div>
  );
}
