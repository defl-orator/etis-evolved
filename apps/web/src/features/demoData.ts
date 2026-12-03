import type {
  IAbsenceItem,
  IMessage,
  IMessagesPage,
  IPersonalRecord,
  ISemesterHistory,
  ISessionMarks,
  ITeachPlanSemester,
  ITimeTable,
  StudentInfo,
} from '@etis-pwa/core';

/**
 * Реалистичный демо-набор данных (как в ETIS-mobile demoClient и ETIS Reborn demo-mode),
 * позволяющий полноценно протестировать ЕТИС EVOLVED без учётной записи ПГНИУ.
 */
function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function getCurrentWeekDates(): { iso: string; label: string; isToday: boolean }[] {
  const months = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
  ];
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const monOffset = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - monOffset);

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return {
      iso,
      label: `${d.getDate()} ${months[d.getMonth()]}`,
      isToday: iso === todayIso,
    };
  });
}

export const DEMO_STUDENT: StudentInfo = {
  name: 'Соколов Артём Дмитриевич',
  group: 'ПМИ-2-2024',
  faculty: 'Прикладная математика и информатика',
  educationForm: 'очная',
  year: '2024',
  course: 2,
  recordBook: '24-ПМИ-0142',
  email: 'demo@student.psu.ru',
  announceCount: 2,
  messageCount: 1,
};

export function buildDemoTimetable(week = 12): { timetable: ITimeTable; student: StudentInfo } {
  const dates = getCurrentWeekDates();
  const firstD = dates[0].iso.slice(8) + '.' + dates[0].iso.slice(5, 7);
  const lastD = dates[6].iso.slice(8) + '.' + dates[6].iso.slice(5, 7);

  return {
    student: DEMO_STUDENT,
    timetable: {
      week,
      dateRange: `${firstD} - ${lastD}`,
      weekInfo: { first: 1, last: 18, selected: 12, sessionWeeks: [17, 18] },
      days: [
        {
          weekday: 'Понедельник',
          dateLabel: dates[0].label,
          isoDate: dates[0].iso,
          isToday: dates[0].isToday,
          pairs: [
            {
              id: `demo-${week}-0-1`,
              position: 1,
              timeStart: '08:00',
              timeEnd: '09:35',
              subject: 'Алгоритмы и структуры данных',
              type: 'lecture',
              typeLabel: 'Лекция',
              shortType: 'ЛЕК',
              teacher: 'Русаков С. В.',
              audience: '514/2',
              building: '',
              source: 'etis',
            },
            {
              id: `demo-${week}-0-3`,
              position: 3,
              timeStart: '11:30',
              timeEnd: '13:05',
              subject: 'Операционные системы',
              type: 'lab',
              typeLabel: 'Лабораторная',
              shortType: 'ЛАБ',
              teacher: 'Иванов Н. В.',
              audience: '417/2',
              building: '',
              source: 'etis',
            },
            {
              id: `demo-${week}-0-4`,
              position: 4,
              timeStart: '13:30',
              timeEnd: '15:05',
              subject: 'Базы данных',
              type: 'practice',
              typeLabel: 'Практика',
              shortType: 'ПРАКТ',
              teacher: 'Сидорова К. П.',
              audience: '309/2',
              building: '',
              source: 'etis',
            },
          ],
        },
        {
          weekday: 'Вторник',
          dateLabel: dates[1].label,
          isoDate: dates[1].iso,
          isToday: dates[1].isToday,
          pairs: [
            {
              id: `demo-${week}-1-2`,
              position: 2,
              timeStart: '09:45',
              timeEnd: '11:20',
              subject: 'Математический анализ',
              type: 'lecture',
              typeLabel: 'Лекция',
              shortType: 'ЛЕК',
              teacher: 'Петрова Е. А.',
              audience: '205/1',
              building: '',
              source: 'etis',
            },
            {
              id: `demo-${week}-1-3`,
              position: 3,
              timeStart: '11:30',
              timeEnd: '13:05',
              subject: 'Математический анализ',
              type: 'practice',
              typeLabel: 'Практика',
              shortType: 'ПРАКТ',
              teacher: 'Петрова Е. А.',
              audience: '312/1',
              building: '',
              source: 'etis',
            },
          ],
        },
        {
          weekday: 'Среда',
          dateLabel: dates[2].label,
          isoDate: dates[2].iso,
          isToday: dates[2].isToday,
          pairs: [
            {
              id: `demo-${week}-2-2`,
              position: 2,
              timeStart: '09:45',
              timeEnd: '11:20',
              subject: 'Веб-разработка и современные интерфейсы',
              type: 'lecture',
              typeLabel: 'Лекция',
              shortType: 'ЛЕК',
              teacher: 'Кузнецов М. А.',
              audience: 'Дистанционно (BBB)',
              building: '',
              isDistance: true,
              onlineLink: 'https://bbb.psu.ru/demo-room',
              source: 'etis',
            },
            {
              id: `demo-${week}-2-4`,
              position: 4,
              timeStart: '13:30',
              timeEnd: '15:05',
              subject: 'Иностранный язык (английский)',
              type: 'practice',
              typeLabel: 'Практика',
              shortType: 'ПРАКТ',
              teacher: 'Смирнова О. И.',
              audience: '215/5',
              building: '',
              source: 'etis',
            },
          ],
        },
        {
          weekday: 'Четверг',
          dateLabel: dates[3].label,
          isoDate: dates[3].iso,
          isToday: dates[3].isToday,
          pairs: [],
        },
        {
          weekday: 'Пятница',
          dateLabel: dates[4].label,
          isoDate: dates[4].iso,
          isToday: dates[4].isToday,
          pairs: [
            {
              id: `demo-${week}-4-3`,
              position: 3,
              timeStart: '11:30',
              timeEnd: '13:05',
              subject: 'Теория вероятностей и матстатистика',
              type: 'lecture',
              typeLabel: 'Лекция',
              shortType: 'ЛЕК',
              teacher: 'Волков А. С.',
              audience: '422/2',
              building: '',
              source: 'etis',
            },
            {
              id: `demo-${week}-4-4`,
              position: 4,
              timeStart: '13:30',
              timeEnd: '15:05',
              subject: 'Операционные системы',
              type: 'practice',
              typeLabel: 'Практика',
              shortType: 'ПРАКТ',
              teacher: 'Иванов Н. В.',
              audience: '417/2',
              building: '',
              source: 'etis',
            },
          ],
        },
        {
          weekday: 'Суббота',
          dateLabel: dates[5].label,
          isoDate: dates[5].iso,
          isToday: dates[5].isToday,
          pairs: [],
        },
        {
          weekday: 'Воскресенье',
          dateLabel: dates[6].label,
          isoDate: dates[6].iso,
          isToday: dates[6].isToday,
          pairs: [],
        },
      ],
    },
  };
}

export const DEMO_MARKS: ISessionMarks = {
  sessionName: '3 семестр',
  currentSession: 3,
  latestSession: 3,
  subjects: [
    {
      id: 'demo-subj-1',
      name: 'Алгоритмы и структуры данных (экзамен)',
      totalPoints: 74,
      maxPoints: 80,
      currentGrade: 'Хорошо (4)',
      isCredit: false,
      checkpoints: [
        {
          theme: 'КТ1: Асимптотика, сортировки и кучи',
          type: 'Лаб',
          controlType: 'Текущий контроль',
          points: 25,
          passScore: 12,
          currentScore: 25,
          maxScore: 25,
          date: '14.10.2026',
          teacher: 'Русаков С. В.',
          isPassed: true,
        },
        {
          theme: 'КТ2: Деревья поиска и графы',
          type: 'Лаб',
          controlType: 'Текущий контроль',
          points: 29,
          passScore: 15,
          currentScore: 30,
          maxScore: 30,
          date: '08.11.2026',
          teacher: 'Русаков С. В.',
          isPassed: true,
        },
        {
          theme: 'КТ3: Динамическое программирование',
          type: 'Контр.',
          controlType: 'Итоговый контроль',
          points: 20,
          passScore: 12,
          currentScore: 25,
          maxScore: 25,
          date: '26.11.2026',
          teacher: 'Русаков С. В.',
          isPassed: true,
        },
        {
          theme: 'Экзаменационная работа',
          type: 'Экз',
          controlType: 'Итоговое КМ',
          points: 0,
          passScore: 8,
          currentScore: 0,
          maxScore: 20,
          date: '—',
          teacher: 'Русаков С. В.',
          isPassed: false,
          isUnknown: true,
        },
      ],
    },
    {
      id: 'demo-subj-2',
      name: 'Операционные системы (зачёт)',
      totalPoints: 58,
      maxPoints: 70,
      currentGrade: 'Зачёт',
      isCredit: true,
      checkpoints: [
        {
          theme: 'Процессы, потоки и планировщик Linux',
          type: 'Лаб',
          controlType: 'Текущий контроль',
          points: 28,
          passScore: 14,
          currentScore: 30,
          maxScore: 30,
          date: '19.10.2026',
          teacher: 'Иванов Н. В.',
          isPassed: true,
        },
        {
          theme: 'Синхронизация потоков и мьютексы',
          type: 'Лаб',
          controlType: 'Текущий контроль',
          points: 30,
          passScore: 16,
          currentScore: 40,
          maxScore: 40,
          date: '18.11.2026',
          teacher: 'Иванов Н. В.',
          isPassed: true,
        },
      ],
    },
    {
      id: 'demo-subj-3',
      name: 'Базы данных (экзамен)',
      totalPoints: 86,
      maxPoints: 100,
      currentGrade: 'Отлично (5)',
      isCredit: false,
      checkpoints: [
        {
          theme: 'ER-моделирование и нормальные формы',
          type: 'Практ',
          controlType: 'Текущий контроль',
          points: 42,
          passScore: 20,
          currentScore: 45,
          maxScore: 45,
          date: '22.10.2026',
          teacher: 'Сидорова К. П.',
          isPassed: true,
        },
        {
          theme: 'SQL-запросы, индексы и транзакции',
          type: 'Лаб',
          controlType: 'Итоговый контроль',
          points: 44,
          passScore: 21,
          currentScore: 55,
          maxScore: 55,
          date: '25.11.2026',
          teacher: 'Сидорова К. П.',
          isPassed: true,
        },
      ],
    },
  ],
};

export const DEMO_HISTORY: ISemesterHistory[] = [
  {
    id: 'demo-sem-1',
    title: '1 СЕМЕСТР, 1 КУРС',
    semester: 1,
    course: 1,
    gpa: 4.67,
    grades: [
      { id: 'dh-1', subject: 'Математический анализ', grade: '5', numericValue: 5 },
      { id: 'dh-2', subject: 'Линейная алгебра и аналитическая геометрия', grade: '4', numericValue: 4 },
      { id: 'dh-3', subject: 'Программирование на C++', grade: '5', numericValue: 5 },
      { id: 'dh-4', subject: 'История России', grade: 'зачет' },
    ],
  },
  {
    id: 'demo-sem-2',
    title: '2 СЕМЕСТР, 1 КУРС',
    semester: 2,
    course: 1,
    gpa: 5.0,
    grades: [
      { id: 'dh-5', subject: 'Дискретная математика', grade: '5', numericValue: 5 },
      { id: 'dh-6', subject: 'Объектно-ориентированное программирование', grade: '5', numericValue: 5 },
      { id: 'dh-7', subject: 'Архитектура ЭВМ', grade: '5', numericValue: 5 },
      { id: 'dh-8', subject: 'Физическая культура', grade: 'зачет' },
    ],
  },
];

export const DEMO_ANNOUNCES: IMessage[] = [
  {
    id: 'demo-ann-1',
    author: 'Деканат мехмата ПГНИУ',
    role: 'Деканат / Администрация',
    date: '1 декабря, 10:30',
    subject: 'График зимней экзаменационной сессии',
    paragraphs: [
      'Уважаемые студенты! Опубликовано предварительное расписание консультаций и экзаменов зимней сессии.',
      'Проверьте допуски по контрольным точкам в разделе «Мои оценки» до 15 декабря.',
    ],
    text: 'Уважаемые студенты! Опубликовано предварительное расписание консультаций и экзаменов зимней сессии.',
    unread: true,
  },
  {
    id: 'demo-ann-2',
    author: 'Учебный отдел ПГНИУ',
    role: 'Деканат / Администрация',
    date: '27 ноября, 14:15',
    subject: 'Повышенная государственная академическая стипендия',
    paragraphs: [
      'Открыт приём заявлений и подтверждающих достижений в разделе «Портфолио» до 20 декабря.',
    ],
    text: 'Открыт приём заявлений и подтверждающих достижений в разделе «Портфолио» до 20 декабря.',
  },
];

export const DEMO_MESSAGES_PAGE: IMessagesPage = {
  page: 1,
  lastPage: 1,
  items: [
    {
      id: 'demo-msg-1',
      author: 'Иванов Н. В.',
      role: 'Сообщение преподавателя',
      date: '29 ноября, 18:10',
      subject: 'Операционные системы',
      theme: 'Защита лабораторной №3',
      paragraphs: ['Добрый день! Защита третьей лабораторной по синхронизации потоков состоится в пятницу в 417/2.'],
      text: 'Добрый день! Защита третьей лабораторной по синхронизации потоков состоится в пятницу в 417/2.',
      answerID: 'demo-answer-1',
      replies: [
        {
          id: 'demo-r-1',
          sender: 'student',
          author: 'Вы',
          date: '29 ноября, 18:45',
          text: 'Спасибо! Подготовлю отчёт и исходники к пятнице.',
        },
      ],
    },
  ],
};

export const DEMO_TEACH_PLAN: ITeachPlanSemester[] = [
  {
    id: 'demo-tp-3',
    title: '3 семестр',
    sections: [
      {
        id: 'demo-tp-sec-1',
        sectionTitle: 'ПРОГРАММЫ ДИСЦИПЛИН',
        rows: [
          { id: 'tp-1', subject: 'Алгоритмы и структуры данных', reporting: 'Экзамен', classWorkHours: 72, soloWorkHours: 72, totalHours: 144, href: 'demo:umk:tp-1' },
          { id: 'tp-2', subject: 'Операционные системы', reporting: 'Зачет', classWorkHours: 54, soloWorkHours: 54, totalHours: 108, href: 'demo:umk:tp-2' },
          { id: 'tp-3', subject: 'Базы данных', reporting: 'Экзамен', classWorkHours: 72, soloWorkHours: 72, totalHours: 144, href: 'demo:umk:tp-3' },
          { id: 'tp-4', subject: 'Теория вероятностей и матстатистика', reporting: 'Экзамен', classWorkHours: 54, soloWorkHours: 54, totalHours: 108, href: 'demo:umk:tp-4' },
        ],
      },
      {
        id: 'demo-tp-sec-2',
        sectionTitle: 'ПРОИЗВОДСТВЕННЫЕ ПРАКТИКИ',
        rows: [
          { id: 'tp-5', subject: 'Научно-исследовательская работа', reporting: 'Зачет', classWorkHours: 0, soloWorkHours: 108, totalHours: 108, href: 'demo:umk:tp-5' },
        ],
      },
    ],
  },
];

export const DEMO_ABSENCES: IAbsenceItem[] = [
  { id: 'demo-abs-1', date: '18.11.2026', subject: 'Математический анализ', pairNumber: 2, type: 'Лекция', reason: 'Не указана' },
  { id: 'demo-abs-2', date: '25.11.2026', subject: 'Иностранный язык', pairNumber: 4, type: 'Практика', reason: 'Уважительная' },
];

export const DEMO_PERSONAL_RECORDS: IPersonalRecord[] = [
  {
    id: 'demo-pr-1',
    index: 0,
    year: '2024',
    speciality: '01.03.02 Прикладная математика и информатика',
    faculty: 'Механико-математический факультет',
    educationForm: 'очная',
    status: 'Обучается',
    isCurrent: true,
  },
];
