import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEstimatedGpa,
  encodeWindows1251Form,
  estimateGrade,
  formatAppDocumentTitle,
  getAppRoutePath,
  inferActualWeekFromTimetable,
  parseAnnounces,
  parseBlankFormsPage,
  parseEduStandardPage,
  parseFeedbackPage,
  parseMarksDiplomaPage,
  parseMarksRatingPage,
  parseMenu,
  parsePointUpdates,
  parsePortfolioPage,
  parsePublicTimetableHtml,
  parseSessionHistory,
  parseSessionMarks,
  parseSpecialSurveysPage,
  parseTeachPlan,
  parseTimeTable,
  buildEtisMcpSnapshot,
  diffEtisMcpSnapshots,
  resolveAppRouteFromPath,
} from '../src/index.ts';

describe('@etis-pwa/core parsers & helpers', () => {
  it('parses timetable HTML with pairs, week info and day off', () => {
    const html = `
      <html><body>
        <div class="span9">
          <div class="week-select">
            <div class="weeks">
              <span class="week"><a href="stu.timetable?p_week=1">1</a></span>
              <span class="week current">2</span>
              <span class="week"><a href="stu.timetable?p_week=3">3</a></span>
            </div>
            <div>с 09.09.2026 по 15.09.2026</div>
          </div>
          <div class="day">
            <h3>Понедельник, 9 сентября</h3>
            <table class="common">
              <tr>
                <td class="pair_num">1 пара<span class="eval">08:00</span></td>
                <td class="pair_info">
                  <div>
                    <span class="dis"><a href="stu.subject?id=1">Алгоритмы и структуры данных (лек)</a></span>
                    <span class="aud">ауд. 514/2</span>
                    <span class="teacher"><a href="#">Иванов И. И.</a></span>
                  </div>
                </td>
              </tr>
              <tr>
                <td class="pair_num">2 пара<span class="eval">09:45</span></td>
                <td class="pair_info">
                  <div>
                    <span class="dis">Математический анализ (практ)</span>
                    <span class="aud">ауд. 312/1</span>
                    <span class="teacher">Петрова А. С.</span>
                  </div>
                </td>
              </tr>
            </table>
          </div>
          <div class="day">
            <h3>Вторник, 10 сентября</h3>
            <div class="no_pairs">Пар нет</div>
          </div>
        </div>
      </body></html>
    `;

    const tt = parseTimeTable(html);
    assert.equal(tt.weekInfo.selected, 2);
    assert.equal(tt.weekInfo.first, 1);
    assert.equal(tt.weekInfo.last, 3);
    assert.equal(tt.dateRange, '09.09 - 15.09');
    assert.equal(tt.days.length, 2);
    assert.equal(tt.days[0].weekday, 'Понедельник');
    assert.equal(tt.days[0].pairs.length, 2);
    assert.equal(tt.days[0].pairs[0].type, 'lecture');
    assert.equal(tt.days[0].pairs[0].timeStart, '08:00');
    assert.equal(tt.days[0].pairs[0].teacher, 'Иванов И. И.');
    assert.equal(tt.days[0].pairs[1].type, 'practice');
    assert.equal(tt.days[1].pairs.length, 0);
  });

  it('parses session marks and computes estimated GPA', () => {
    const html = `
      <html><body>
        <div class="span9">
          <div class="submenu">
            <span class="submenu-item"><a href="stu.signs?p_term=1">1 семестр</a></span>
            <span class="submenu-item">2 семестр</span>
          </div>
          <h3>Линейная алгебра</h3>
          <table class="common">
            <tr><th>Тема</th><th>Вид работы</th><th>Вид контроля</th><th>Оценка</th><th>Проходной</th><th>Текущий</th><th>Макс.</th><th>Дата</th><th>Преподаватель</th></tr>
            <tr><td>Матрицы</td><td>практ</td><td>КМ</td><td>45</td><td>20</td><td>45</td><td>50</td><td>10.10.2026</td><td>Смирнов А. А.</td></tr>
            <tr><td>Определители</td><td>практ</td><td>КМ</td><td>42</td><td>20</td><td>42</td><td>50</td><td>25.10.2026</td><td>Смирнов А. А.</td></tr>
          </table>
          <h3>Философия</h3>
          <table class="common">
            <tr><th>Тема</th><th>Вид работы</th><th>Вид контроля</th><th>Оценка</th><th>Проходной</th><th>Текущий</th><th>Макс.</th><th>Дата</th><th>Преподаватель</th></tr>
            <tr><td>Эссе</td><td>практ</td><td>КМ</td><td>70</td><td>41</td><td>70</td><td>100</td><td>12.11.2026</td><td>Орлова Е. В.</td></tr>
          </table>
        </div>
      </body></html>
    `;

    const marks = parseSessionMarks(html);
    assert.equal(marks.currentSession, 2);
    assert.equal(marks.latestSession, 2);
    assert.equal(marks.subjects.length, 2);
    assert.equal(marks.subjects[0].name, 'Линейная алгебра');
    assert.equal(marks.subjects[0].totalPoints, 87);
    assert.equal(estimateGrade(87, false), 'Отлично (5)');
    assert.equal(estimateGrade(70, false), 'Хорошо (4)');
    assert.equal(calculateEstimatedGpa(marks.subjects), 4.5);
  });

  it('parses session history with grades, pass and debts', () => {
    const html = `
      <html><body>
        <div class="span9">
          <table class="common">
            <tr><th>Дисциплина</th><th>Оценка</th><th>Дата</th><th>Преподаватель</th></tr>
            <tr><th colspan="4">1 семестр, 1 курс</th></tr>
            <tr><td>Программирование</td><td>5</td><td>20.01.2026</td><td>Козлов П. П.</td></tr>
            <tr><td>История России</td><td>4</td><td>22.01.2026</td><td>Сидорова М. И.</td></tr>
            <tr><td>Физкультура</td><td>зачет</td><td>15.01.2026</td><td>Волков Д. В.</td></tr>
          </table>
        </div>
      </body></html>
    `;

    const history = parseSessionHistory(html);
    assert.equal(history.length, 1);
    assert.equal(history[0].semester, 1);
    assert.equal(history[0].grades.length, 3);
    assert.equal(history[0].gpa, 4.5);
  });

  it('parses rating and diploma pages with stats and debts', () => {
    const ratingHtml = `
      <html><body>
        <div class="span9">
          <table class="common">
            <tr><th>Совокупность студентов</th><th>Место в рейтинге</th></tr>
            <tr><td>Группа ПМИ-1</td><td>1 из 25</td></tr>
            <tr><td>Курс</td><td>12 из 100</td></tr>
          </table>
        </div>
      </body></html>
    `;
    const rating = parseMarksRatingPage(ratingHtml);
    assert.equal(rating.rows.length, 2);
    assert.equal(rating.rows[0].group, 'Группа ПМИ-1');
    assert.equal(rating.rows[0].currentRank, 1);
    assert.equal(rating.rows[0].totalCount, 25);

    const diplomaHtml = `
      <html><body>
        <div class="span9">
          <table class="common">
            <tr><th>Дисциплина</th><th>Оценка</th></tr>
            <tr><td>Математический анализ</td><td>отлично</td></tr>
            <tr><td>Алгебра</td><td>отлично</td></tr>
            <tr><td>Физика</td><td>отлично</td></tr>
            <tr><td>Информатика</td><td>хорошо</td></tr>
            <tr><td>Правоведение</td><td>зачет</td></tr>
          </table>
        </div>
      </body></html>
    `;
    const diploma = parseMarksDiplomaPage(diplomaHtml);
    assert.equal(diploma.rows.length, 5);
    assert.equal(diploma.fiveCount, 3);
    assert.equal(diploma.fourCount, 1);
    assert.equal(diploma.passCount, 1);
    assert.equal(diploma.hasDebts, false);
    assert.equal(diploma.gpa, 4.75);
    assert.equal(diploma.redDiplomaEligible, true);
  });

  it('parses blank forms, edu standard, portfolio, feedback, special surveys and teach plan', () => {
    const blanks = parseBlankFormsPage(`
      <div class="span9">
        <h3>Учебные заявления</h3>
        <ul>
          <li><a href="files/transfer.docx">Заявление на перевод</a></li>
          <li><a href="files/retake.pdf">График пересдач</a></li>
        </ul>
      </div>
    `);
    assert.equal(blanks.sections.length, 1);
    assert.equal(blanks.sections[0].items.length, 2);
    assert.equal(blanks.sections[0].items[0].fileType, 'word');
    assert.equal(blanks.sections[0].items[1].fileType, 'pdf');

    const standard = parseEduStandardPage(`
      <div class="span9">
        <h2>01.03.02 Прикладная математика и информатика</h2>
        <p>Текст стандарта: <a href="files/fgos_010302.pdf">Скачать ФГОС ВО (PDF)</a></p>
        <h3>Универсальные компетенции</h3>
        <ul>
          <li>УК-1 — Способен осуществлять критический анализ проблемных ситуаций</li>
        </ul>
      </div>
    `);
    assert.ok(standard.pdfHref);
    assert.equal(standard.groups.length, 1);
    assert.ok(standard.groups[0].items[0].includes('УК-1'));

    const portfolio = parsePortfolioPage(`
      <div class="span9">
        <h3><a class="dashed" onclick="show('pub')">Научная деятельность <span id="pub_cnt">(1)</span></a></h3>
        <div id="pub">
          <table class="common">
            <tr><th>Название</th><th>Год</th><th>Документ</th></tr>
            <tr><td>Статья в журнале</td><td>2026</td><td><a href="load_doc?id=5">Скачать</a></td></tr>
          </table>
        </div>
      </div>
    `);
    assert.equal(portfolio.sections.length, 1);
    assert.equal(portfolio.sections[0].rows.length, 1);

    const feedback = parseFeedbackPage(`
      <div class="span9">
        <div class="submenu">
          <span class="submenu-item"><b>Комментарии</b></span>
          <span class="submenu-item"><a href="est_pkg.show_list?p_mode=rating">Рейтинг</a></span>
        </div>
        <div class="msg">
          <div class="msg-title">Иванов И. И. · Алгоритмы</div>
          <div class="msg-date">12.05.2026</div>
          <p>Отличные лекции и понятные примеры!</p>
        </div>
      </div>
    `);
    assert.equal(feedback.activeTab, 'comments');
    assert.equal(feedback.tabs.length, 2);

    const surveys = parseSpecialSurveysPage(`
      <div class="span9">
        <div class="warning">Пожалуйста, пройдите опрос</div>
        <ul class="nav answ">
          <li>Опрос качества обучения</li>
          <li>
            <form name="estimate_1" action="stu.special_est_action" method="post">
              <input type="hidden" name="p_id" value="42" />
              <div class="question">
                <p>Оцените качество курса</p>
                <label><input type="radio" name="q1" value="5" /> Отлично</label>
                <label><input type="radio" name="q1" value="4" /> Хорошо</label>
              </div>
            </form>
          </li>
        </ul>
      </div>
    `);
    assert.equal(surveys.warnings[0], 'Пожалуйста, пройдите опрос');
    assert.equal(surveys.surveys.length, 1);
    assert.equal(surveys.surveys[0].meta?.p_id, '42');

    const tp = parseTeachPlan(`
      <div class="span9">
        <h3>1 семестр</h3>
        <table class="common">
          <tr><th>Дисциплина</th><th>Отчетность</th><th>Аудиторных</th><th>Всего</th></tr>
          <tr><td>Информатика</td><td>экзамен</td><td>72</td><td>144</td></tr>
        </table>
      </div>
    `);
    assert.equal(tp.length, 1);
    assert.equal(tp[0].sections[0].rows[0].subject, 'Информатика');
  });

  it('parses public PSU slimtab_nice teacher timetable matrix', () => {
    const html = `
      <html><body>
        <table class="slimtab_nice">
          <tr>
            <th>Преподаватель</th><th>Время</th>
            <th>ПН</th><th>ВТ</th><th>СР</th><th>ЧТ</th><th>ПТ</th><th>СБ</th>
          </tr>
          <tr>
            <td rowspan="2"><b>Иванов И. И.</b></td>
            <td>09:45</td>
            <td></td>
            <td>
              <p><i>Методы анализа текстов (лек)</i><br/>
              <a href="ctl_chk.diagram_list?p_twb_id=1&p_fullname=ПТ-1-2024">ПТ-1-2024</a><br/>
              14 н. ауд.310/5</p>
            </td>
            <td></td><td></td><td></td><td></td>
          </tr>
          <tr>
            <td>11:30</td>
            <td></td><td></td><td></td><td></td><td></td><td></td>
          </tr>
        </table>
      </body></html>
    `;
    const tt = parsePublicTimetableHtml(html, 14);
    assert.equal(tt.week, 14);
    const tuesday = tt.days.find((d) => d.weekday === 'Вторник');
    assert.ok(tuesday);
    assert.equal(tuesday.pairs.length, 1);
    assert.equal(tuesday.pairs[0].subject, 'Методы анализа текстов');
    assert.equal(tuesday.pairs[0].type, 'lecture');
    assert.equal(tuesday.pairs[0].timeStart, '09:45');
    assert.ok(tuesday.pairs[0].audience.includes('310/5'));
    assert.ok(tuesday.pairs[0].teacher.includes('ПТ-1-2024'));
  });

  it('encodes Windows-1251 form payloads properly for Cyrillic strings', () => {
    const encoded = encodeWindows1251Form({ p_txt: 'Привет' });
    assert.equal(encoded, 'p_txt=%CF%F0%E8%E2%E5%F2');
  });

  it('resolves /app/* routes and formats browser tab titles', () => {
    const sched = resolveAppRouteFromPath('/app/schedule');
    assert.equal(sched?.id, 'timetable');
    assert.equal(sched?.title, 'Расписание');
    assert.equal(getAppRoutePath('timetable'), '/app/schedule');
    assert.equal(formatAppDocumentTitle(sched?.title), 'Расписание — ЕТИС EVOLVED');

    const alias = resolveAppRouteFromPath('/app/grades/');
    assert.equal(alias?.id, 'marks');
    assert.equal(getAppRoutePath('marks'), '/app/marks');

    assert.equal(resolveAppRouteFromPath('/app/diary')?.kind, 'modal');
    assert.equal(resolveAppRouteFromPath('/app/'), null);
  });

  it('infers actual current week from any loaded week dates including Sunday', () => {
    const week16 = {
      week: 16,
      dateRange: '14.12 - 20.12',
      weekInfo: { first: 1, last: 18, selected: 16 },
      days: [
        { weekday: 'Понедельник', dateLabel: '14 декабря', isoDate: '2026-12-14', pairs: [] },
      ],
    };
    // Friday of Week 14 (2026-12-04) -> 14
    assert.equal(inferActualWeekFromTimetable(week16, new Date(2026, 11, 4)), 14);
    // Sunday of Week 14 (2026-12-06, not in Mon-Sat ETIS HTML) -> still 14
    assert.equal(inferActualWeekFromTimetable(week16, new Date(2026, 11, 6)), 14);
  });

  it('parses holiday weeks from week-select classes and titles', () => {
    const html = `
      <html><body>
        <div id="resources">
          <div id="calendar"><input type="text" id="textbox" value="https://ical.psu.ru/calendars/DEMO_TOKEN" /></div>
        </div>
        <a class="estimate_tt" href="cust.estimate_tt_form?p_tfg_id=396948">Отзыв о расписании</a>
        <div class="week-select">
          <div class="weeks">
            <span class="week">1</span>
            <span class="week holiday" title="Каникулы">2</span>
            <span class="week current">3</span>
          </div>
          <span>01.09.2026 - 07.09.2026</span>
        </div>
      </body></html>
    `;
    const tt = parseTimeTable(html);
    assert.deepEqual(tt.weekInfo.holidayWeeks, [2]);
    assert.equal(tt.weekInfo.selected, 3);
    assert.equal(tt.feedbackUrl, 'cust.estimate_tt_form?p_tfg_id=396948');
    assert.equal(tt.icalUrl, 'https://ical.psu.ru/calendars/DEMO_TOKEN');
  });

  it('computes snapshot diffs for marks, schedule, announces and messages', () => {
    const base = buildEtisMcpSnapshot({
      capturedAt: '2026-12-04T08:00:00.000Z',
      marks: {
        sessionName: '1 триместр',
        currentSession: 1,
        latestSession: 1,
        subjects: [
          {
            id: 's1',
            name: 'Алгебра',
            totalPoints: 20,
            maxPoints: 100,
            currentGrade: 'удовл.',
            isCredit: false,
            checkpoints: [{ theme: 'КТ 1', type: 'тест', points: 20, passScore: 15, maxScore: 30, isPassed: true }],
          },
        ],
      },
      timetable: {
        week: 14,
        dateRange: '30.11 - 06.12',
        weekInfo: { first: 1, last: 18, selected: 14 },
        days: [
          {
            weekday: 'Пятница',
            dateLabel: '4 декабря',
            pairs: [
              {
                id: 'p1',
                position: 1,
                timeStart: '08:00',
                timeEnd: '09:35',
                subject: 'Алгебра',
                type: 'lecture',
                typeLabel: 'Лекция',
                shortType: 'ЛЕК',
                teacher: 'Иванов И.И.',
                audience: '101/1',
                building: '1',
              },
            ],
          },
        ],
      },
      announces: [{ id: 'a1', author: 'Деканат', role: '', date: '04.12', subject: 'Старое объявление', paragraphs: [], text: 'old' }],
      messages: [],
    });

    const firstDiff = diffEtisMcpSnapshots(null, base);
    assert.equal(firstDiff.isFirstBaseline, true);
    assert.equal(firstDiff.hasAnyChanges, false);

    const updated = buildEtisMcpSnapshot({
      capturedAt: '2026-12-04T10:00:00.000Z',
      marks: {
        sessionName: '1 триместр',
        currentSession: 1,
        latestSession: 1,
        subjects: [
          {
            id: 's1',
            name: 'Алгебра',
            totalPoints: 35,
            maxPoints: 100,
            currentGrade: 'хорошо',
            isCredit: false,
            checkpoints: [
              { theme: 'КТ 1', type: 'тест', points: 20, passScore: 15, maxScore: 30, isPassed: true },
              { theme: 'КТ 2', type: 'работа', points: 15, passScore: 10, maxScore: 20, isPassed: true },
            ],
          },
        ],
      },
      timetable: {
        week: 14,
        dateRange: '30.11 - 06.12',
        weekInfo: { first: 1, last: 18, selected: 14 },
        days: [
          {
            weekday: 'Пятница',
            dateLabel: '4 декабря',
            pairs: [
              {
                id: 'p1',
                position: 1,
                timeStart: '08:00',
                timeEnd: '09:35',
                subject: 'Алгебра',
                type: 'lecture',
                typeLabel: 'Лекция',
                shortType: 'ЛЕК',
                teacher: 'Иванов И.И.',
                audience: '202/2',
                building: '2',
              },
            ],
          },
        ],
      },
      announces: [
        { id: 'a2', author: 'Деканат', role: '', date: '04.12', subject: 'Новое объявление', paragraphs: [], text: 'new' },
        { id: 'a1', author: 'Деканат', role: '', date: '04.12', subject: 'Старое объявление', paragraphs: [], text: 'old' },
      ],
      messages: [{ id: 'm1', author: 'Петров П.П.', role: '', date: '04.12', subject: 'Зачёт', paragraphs: [], text: 'hi' }],
    });

    const diff = diffEtisMcpSnapshots(base, updated);
    assert.equal(diff.hasAnyChanges, true);
    assert.equal(diff.marksChanges.length, 1);
    assert.equal(diff.marksChanges[0].delta, 15);
    assert.equal(diff.scheduleChanges.length, 1);
    assert.equal(diff.scheduleChanges[0].kind, 'updated');
    assert.equal(diff.newAnnounces.length, 1);
    assert.equal(diff.newMessages.length, 1);
  });

  it('detects available pages and unknown extra nav links in parseMenu', () => {
    const html = `
      <div class="span12">Иванов Иван (01.01.2004 г.р.)\nИТ\nочная\n2023</div>
      <div class="span3">
        <ul class="nav">
          <li><a href="stu.timetable">Мое расписание</a></li>
          <li><a href="stu.signs">Мои оценки</a></li>
          <li><a href="stu_ann.announces">Объявления (2)</a></li>
          <li><a href="stu.starosta?p_grp=123">Журнал старосты</a></li>
          <li><a href="stu.logout">Выход</a></li>
        </ul>
      </div>
    `;
    const info = parseMenu(html);
    assert.equal(info.announceCount, 2);
    assert.ok(info.availablePages?.includes('timetable'));
    assert.ok(info.availablePages?.includes('marks'));
    assert.equal(info.availablePages?.includes('pe-slots'), false);
    assert.equal(info.extraNavLinks?.length, 1);
    assert.equal(info.extraNavLinks?.[0].href, 'stu.starosta');
    assert.equal(info.extraNavLinks?.[0].title, 'Журнал старосты');
  });

  it('does not confuse entrance test (maxScore=0) with 1st checkpoint sharing the same theme', () => {
    const makeSnap = (capturedAt: string) =>
      buildEtisMcpSnapshot({
        capturedAt,
        marks: {
          sessionName: '2 семестр',
          currentSession: 2,
          latestSession: 2,
          subjects: [
            {
              id: 's-soc',
              name: 'Методы социологических исследований',
              totalPoints: 27,
              maxPoints: 30,
              currentGrade: '',
              isCredit: false,
              checkpoints: [
                { theme: 'Фокус-группы: методология и техники', type: 'входной', points: 5, passScore: 0, maxScore: 0, isPassed: true },
                { theme: 'Фокус-группы: методология и техники', type: 'текущий', points: 27, passScore: 15, maxScore: 30, isPassed: true },
              ],
            },
          ],
        },
        timetable: { week: 15, dateRange: '07.12 - 13.12', weekInfo: { first: 1, last: 25, selected: 15 }, days: [] },
        announces: [],
        messages: [],
      });

    const diff = diffEtisMcpSnapshots(
      makeSnap('2026-12-09T08:00:00.000Z'),
      makeSnap('2026-12-09T20:00:00.000Z'),
    );
    assert.equal(diff.hasAnyChanges, false);
    assert.equal(diff.marksChanges.length, 0);
  });

  it('matches announces by stable content signature when a new announce shifts ann-0..ann-N indices', () => {
    const emptyMarks = { sessionName: '2 семестр', currentSession: 2, latestSession: 2, subjects: [] };
    const emptyTt = { week: 15, dateRange: '07.12 - 13.12', weekInfo: { first: 1, last: 25, selected: 15 }, days: [] };
    const prev = buildEtisMcpSnapshot({
      capturedAt: '2026-12-09T08:00:00.000Z',
      marks: emptyMarks,
      timetable: emptyTt,
      announces: [
        { id: 'ann-0', date: '01.12.2026', author: 'Деканат', subject: 'Старое 1', text: 'Текст 1' },
        { id: 'ann-1', date: '20.11.2026', author: 'Деканат', subject: 'Старое 2', text: 'Текст 2' },
      ],
      messages: [],
    });
    const curr = buildEtisMcpSnapshot({
      capturedAt: '2026-12-10T08:00:00.000Z',
      marks: emptyMarks,
      timetable: emptyTt,
      announces: [
        { id: 'ann-0', date: '10.12.2026', author: 'Деканат', subject: 'Новое объявление', text: 'Новое' },
        { id: 'ann-1', date: '01.12.2026', author: 'Деканат', subject: 'Старое 1', text: 'Текст 1' },
        { id: 'ann-2', date: '20.11.2026', author: 'Деканат', subject: 'Старое 2', text: 'Текст 2' },
      ],
      messages: [],
    });
    const diff = diffEtisMcpSnapshots(prev, curr);
    assert.equal(diff.newAnnounces.length, 1);
    assert.equal(diff.newAnnounces[0]?.subject, 'Новое объявление');
  });

  it('ignores ancient announces that slide into the bottom of page 1 after newer items are removed', () => {
    const emptyMarks = { sessionName: '1 семестр', currentSession: 1, latestSession: 1, subjects: [] };
    const emptyTt = { week: 16, dateRange: '14.12 - 20.12', weekInfo: { first: 1, last: 25, selected: 16 }, days: [] };
    const prev = buildEtisMcpSnapshot({
      capturedAt: '2026-12-17T09:50:00.000Z',
      marks: emptyMarks,
      timetable: emptyTt,
      announces: [
        { id: 'a0', date: '15 декабря, 10:00', author: 'Деканат', subject: 'Удалённое', text: '' },
        { id: 'a1', date: '11 декабря, 11:24', author: 'Деканат', subject: 'Декабрьское', text: '' },
        { id: 'a2', date: '2 ноября, 10:19', author: 'Деканат', subject: 'Ноябрьское', text: '' },
      ],
      messages: [],
    });
    const curr = buildEtisMcpSnapshot({
      capturedAt: '2026-12-17T09:55:00.000Z',
      marks: emptyMarks,
      timetable: emptyTt,
      announces: [
        { id: 'a1', date: '11 декабря, 11:24', author: 'Деканат', subject: 'Декабрьское', text: '' },
        { id: 'a2', date: '2 ноября, 10:19', author: 'Деканат', subject: 'Ноябрьское', text: '' },
        { id: 'a3', date: '14 октября, 12:41', author: 'Деканат', subject: 'Октябрьское из хвоста', text: '' },
      ],
      messages: [],
    });
    const diff = diffEtisMcpSnapshots(prev, curr);
    assert.equal(diff.newAnnounces.length, 0);
    assert.equal(diff.hasAnyChanges, false);
  });

  it('keeps stable announce IDs when a new announce is prepended and does not treat .answ as unread', () => {
    const oldHtml = `
      <div class="span9">
        <ul class="answ">
          <li><font color="#808080">01.12.2026 10:00</font> <b>Старое объявление 1</b></li>
          <li>Текст первого объявления</li>
        </ul>
        <ul class="unread">
          <li><font color="#808080">20.11.2026 09:00</font> <b>Старое объявление 2</b></li>
          <li>Текст второго объявления</li>
        </ul>
      </div>
    `;
    const newHtml = `
      <div class="span9">
        <ul class="unread">
          <li><font color="#808080">11.12.2026 14:00</font> <b>Свежее объявление</b></li>
          <li>Текст нового объявления</li>
        </ul>
        <ul class="answ">
          <li><font color="#808080">01.12.2026 10:00</font> <b>Старое объявление 1</b></li>
          <li>Текст первого объявления</li>
        </ul>
        <ul>
          <li><font color="#808080">20.11.2026 09:00</font> <b>Старое объявление 2</b></li>
          <li>Текст второго объявления</li>
        </ul>
      </div>
    `;

    const before = parseAnnounces(oldHtml);
    const after = parseAnnounces(newHtml);

    assert.equal(before.length, 2);
    assert.equal(before[0]?.unread, false); // .answ не считается непрочитанным
    assert.equal(before[1]?.unread, true);  // .unread считается непрочитанным

    assert.equal(after.length, 3);
    assert.equal(after[0]?.subject, 'Свежее объявление');
    assert.equal(after[1]?.id, before[0]?.id);
    assert.equal(after[2]?.id, before[1]?.id);
    assert.notEqual(after[0]?.id, before[0]?.id);
    assert.notEqual(after[0]?.id, before[1]?.id);
  });

  it('parses ETIS point updates with spaces inside quotes and split timestamp lines', () => {
    const html = `
      <div>" 22 "(21.11.2026) поставил(а): Назукина М.В.<br>21.11.2026 14:33:48</div>
      <div>" н "(21.11.2026) поставил(а): Назукина М.В.<br>21.11.2026 14:33:44</div>
      <div>" н "(07.11.2026) поставил(а): Назукина М.В.<br>15.11.2026 16:39:16</div>
    `;
    const list = parsePointUpdates(html);
    assert.equal(list.length, 3);
    assert.deepEqual(list[0], {
      date: '21.11.2026 14:33:48',
      points: '22',
      teacher: 'Назукина М.В.',
      comment: undefined,
    });
    assert.deepEqual(list[1], {
      date: '21.11.2026 14:33:44',
      points: 'н',
      teacher: 'Назукина М.В.',
      comment: undefined,
    });
    assert.deepEqual(list[2], {
      date: '15.11.2026 16:39:16',
      points: 'н',
      teacher: 'Назукина М.В.',
      comment: 'За 07.11.2026',
    });
  });
});
