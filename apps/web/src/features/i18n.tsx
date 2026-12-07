import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { translateTextsBatch } from '../api/client';
import type { AppLanguage } from './store';

export type { AppLanguage };

export interface LanguageOption {
  code: AppLanguage;
  label: string;
  nativeLabel: string;
  flag: string;
  dir: 'ltr' | 'rtl';
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'ru', label: 'Русский', nativeLabel: 'Русский', flag: '🇷🇺', dir: 'ltr' },
  { code: 'en', label: 'Английский', nativeLabel: 'English', flag: '🇬🇧', dir: 'ltr' },
  { code: 'es', label: 'Испанский', nativeLabel: 'Español', flag: '🇪🇸', dir: 'ltr' },
  { code: 'zh', label: 'Китайский', nativeLabel: '中文', flag: '🇨🇳', dir: 'ltr' },
  { code: 'ar', label: 'Арабский', nativeLabel: 'العربية', flag: '🇸🇦', dir: 'rtl' },
];

type DictKey =
  // Навигация и сайдбар
  | 'nav.timetable'
  | 'nav.marks'
  | 'nav.teachPlan'
  | 'nav.announces'
  | 'nav.messages'
  | 'nav.teachers'
  | 'nav.feedback'
  | 'nav.attendance'
  | 'nav.visitsJournal'
  | 'nav.peSlots'
  | 'nav.library'
  | 'nav.resources'
  | 'nav.advice'
  | 'nav.eduStandard'
  | 'nav.about'
  | 'nav.orders'
  | 'nav.certificates'
  | 'nav.contracts'
  | 'nav.blankForms'
  | 'nav.portfolio'
  | 'nav.termTest'
  | 'nav.surveys'
  | 'nav.personalRecords'
  | 'nav.group.main'
  | 'nav.group.study'
  | 'nav.group.documents'
  | 'nav.group.other'
  | 'nav.folder.attendance'
  | 'nav.folder.resources'
  | 'nav.folder.account'
  | 'nav.profile'
  | 'nav.diary'
  | 'nav.settings'
  | 'nav.search'
  | 'nav.notifications'
  | 'nav.logout'
  | 'nav.course'
  // Вход
  | 'login.subtitle'
  | 'login.emailPlaceholder'
  | 'login.passwordPlaceholder'
  | 'login.submit'
  | 'login.submitting'
  | 'login.demo'
  | 'login.guest'
  | 'login.forgot'
  | 'login.quickLoginHint'
  // Расписание
  | 'tt.week'
  | 'tt.weekShort'
  | 'tt.today'
  | 'tt.dayOff'
  | 'tt.holidays'
  | 'tt.noPairs'
  | 'tt.window'
  | 'tt.break'
  | 'tt.lunchBreak'
  | 'tt.distance'
  | 'tt.building'
  | 'tt.room'
  | 'tt.addPair'
  | 'tt.consultations'
  | 'tt.bellSchedule'
  | 'tt.share'
  | 'tt.syncCalendar'
  | 'tt.weekSummary'
  | 'tt.detailedSchedule'
  | 'tt.type.lecture'
  | 'tt.type.practice'
  | 'tt.type.lab'
  | 'tt.type.consultation'
  | 'tt.type.exam'
  | 'tt.type.credit'
  | 'tt.type.custom'
  | 'tt.type.other'
  | 'tt.short.lecture'
  | 'tt.short.practice'
  | 'tt.short.lab'
  | 'tt.short.consultation'
  | 'tt.short.exam'
  | 'tt.short.credit'
  | 'tt.short.custom'
  | 'tt.short.other'
  // Оценки
  | 'marks.current'
  | 'marks.history'
  | 'marks.rating'
  | 'marks.diploma'
  | 'marks.gpa'
  | 'marks.semester'
  | 'marks.points'
  | 'marks.max'
  | 'marks.pass'
  | 'marks.checkpoint'
  | 'marks.theme'
  | 'marks.workType'
  | 'marks.controlType'
  | 'marks.date'
  | 'marks.teacher'
  | 'marks.notGraded'
  | 'marks.absent'
  | 'marks.credit'
  | 'marks.noMarks'
  // Настройки и язык
  | 'settings.title'
  | 'settings.tab.appearance'
  | 'settings.tab.general'
  | 'settings.tab.timetable'
  | 'settings.tab.marks'
  | 'settings.tab.sync'
  | 'settings.language.title'
  | 'settings.language.desc'
  | 'settings.language.showOriginal'
  | 'settings.language.showOriginalDesc'
  | 'settings.language.clearCache'
  | 'settings.language.cacheCleared'
  // Разделы и общие
  | 'common.showOriginal'
  | 'common.showTranslation'
  | 'common.translating'
  | 'common.save'
  | 'common.cancel'
  | 'common.close'
  | 'common.back'
  | 'common.refresh'
  | 'common.loading'
  | 'common.empty'
  | 'common.demoBanner'
  | 'common.demoLoginBtn';

const UI_DICT: Record<AppLanguage, Record<DictKey, string>> = {
  ru: {
    'nav.timetable': 'Расписание',
    'nav.marks': 'Оценки',
    'nav.teachPlan': 'Учебный план',
    'nav.announces': 'Объявления',
    'nav.messages': 'Сообщения',
    'nav.teachers': 'Преподаватели',
    'nav.feedback': 'Обратная связь',
    'nav.attendance': 'Пропуски',
    'nav.visitsJournal': 'Журнал посещений',
    'nav.peSlots': 'Физкультура',
    'nav.library': 'Библиотека',
    'nav.resources': 'Электронные ресурсы',
    'nav.advice': 'Рекомендации',
    'nav.eduStandard': 'Образ. стандарт',
    'nav.about': 'О ресурсе',
    'nav.orders': 'Приказы',
    'nav.certificates': 'Справки',
    'nav.contracts': 'Договоры',
    'nav.blankForms': 'Бланки форм',
    'nav.portfolio': 'Портфолио',
    'nav.termTest': 'Анкетирование',
    'nav.surveys': 'Опросы',
    'nav.personalRecords': 'Личные записи',
    'nav.group.main': 'Основное',
    'nav.group.study': 'Учёба',
    'nav.group.documents': 'Документы',
    'nav.group.other': 'Дополнительно',
    'nav.folder.attendance': 'Посещаемость',
    'nav.folder.resources': 'Ресурсы',
    'nav.folder.account': 'Аккаунт',
    'nav.profile': 'Профиль',
    'nav.diary': 'Дневник',
    'nav.settings': 'Настройки',
    'nav.search': 'Поиск',
    'nav.notifications': 'Уведомления',
    'nav.logout': 'Выйти',
    'nav.course': 'курс',
    'login.subtitle': 'Войдите через учётную запись ЕТИС ПГНИУ',
    'login.emailPlaceholder': 'Email',
    'login.passwordPlaceholder': 'Пароль',
    'login.submit': 'Войти в ЕТИС',
    'login.submitting': 'Вход...',
    'login.demo': 'Демо-режим',
    'login.guest': 'Поиск расписания без входа',
    'login.forgot': 'Забыли пароль?',
    'login.quickLoginHint': 'Данные передаются напрямую на student.psu.ru',
    'tt.week': 'неделя',
    'tt.weekShort': 'нед.',
    'tt.today': 'Сегодня',
    'tt.dayOff': 'Выходной',
    'tt.holidays': 'Каникулы',
    'tt.noPairs': 'Пар нет',
    'tt.window': 'Окно',
    'tt.break': 'Перемена',
    'tt.lunchBreak': 'Большой перерыв',
    'tt.distance': 'Дистант',
    'tt.building': 'корп.',
    'tt.room': 'ауд.',
    'tt.addPair': 'Добавить пару',
    'tt.consultations': 'Консультации',
    'tt.bellSchedule': 'Звонки',
    'tt.share': 'Поделиться',
    'tt.syncCalendar': 'Календари (.ics)',
    'tt.weekSummary': 'Сводка недели',
    'tt.detailedSchedule': 'Подробно',
    'tt.type.lecture': 'Лекция',
    'tt.type.practice': 'Практика',
    'tt.type.lab': 'Лабораторная',
    'tt.type.consultation': 'Консультация',
    'tt.type.exam': 'Экзамен',
    'tt.type.credit': 'Зачёт',
    'tt.type.custom': 'Личное',
    'tt.type.other': 'Занятие',
    'tt.short.lecture': 'ЛЕК',
    'tt.short.practice': 'ПРАКТ',
    'tt.short.lab': 'ЛАБ',
    'tt.short.consultation': 'КОНС',
    'tt.short.exam': 'ЭКЗ',
    'tt.short.credit': 'ЗАЧ',
    'tt.short.custom': 'ЛИЧ',
    'tt.short.other': 'ПАРА',
    'marks.current': 'Текущие',
    'marks.history': 'За сессии',
    'marks.rating': 'Рейтинг',
    'marks.diploma': 'Диплом',
    'marks.gpa': 'Средний балл',
    'marks.semester': 'Семестр',
    'marks.points': 'Баллы',
    'marks.max': 'Макс.',
    'marks.pass': 'Проходной',
    'marks.checkpoint': 'КТ',
    'marks.theme': 'Тема',
    'marks.workType': 'Вид работы',
    'marks.controlType': 'Контроль',
    'marks.date': 'Дата',
    'marks.teacher': 'Преподаватель',
    'marks.notGraded': 'Не выставлено',
    'marks.absent': 'Неявка',
    'marks.credit': 'Зачёт',
    'marks.noMarks': 'Оценок пока нет',
    'settings.title': 'Настройки',
    'settings.tab.appearance': 'Внешний вид',
    'settings.tab.general': 'Общие',
    'settings.tab.timetable': 'Расписание',
    'settings.tab.marks': 'Оценки',
    'settings.tab.sync': 'Синхронизация',
    'settings.language.title': 'Язык и перевод',
    'settings.language.desc': 'Перевод интерфейса, названий пар, тем КТ, объявлений и сообщений',
    'settings.language.showOriginal': 'Показывать оригинал в скобках',
    'settings.language.showOriginalDesc': 'Для названий пар и тем КТ: например, Mathematical Analysis (Математический анализ)',
    'settings.language.clearCache': 'Очистить кэш переводов',
    'settings.language.cacheCleared': 'Кэш переводов очищен',
    'common.showOriginal': 'Оригинал',
    'common.showTranslation': 'Перевод',
    'common.translating': 'Перевод...',
    'common.save': 'Сохранить',
    'common.cancel': 'Отмена',
    'common.close': 'Закрыть',
    'common.back': 'Назад',
    'common.refresh': 'Обновить',
    'common.loading': 'Загрузка...',
    'common.empty': 'Нет данных',
    'common.demoBanner': 'Демо-режим (пример данных)',
    'common.demoLoginBtn': 'Войти в свой ЕТИС',
  },
  en: {
    'nav.timetable': 'Schedule',
    'nav.marks': 'Grades',
    'nav.teachPlan': 'Curriculum',
    'nav.announces': 'Announcements',
    'nav.messages': 'Messages',
    'nav.teachers': 'Teachers',
    'nav.feedback': 'Feedback',
    'nav.attendance': 'Absences',
    'nav.visitsJournal': 'Attendance Log',
    'nav.peSlots': 'PE Sign-up',
    'nav.library': 'Library',
    'nav.resources': 'E-Resources',
    'nav.advice': 'Tips & Guides',
    'nav.eduStandard': 'Edu Standard',
    'nav.about': 'About',
    'nav.orders': 'Orders',
    'nav.certificates': 'Certificates',
    'nav.contracts': 'Contracts',
    'nav.blankForms': 'Forms & Blanks',
    'nav.portfolio': 'Portfolio',
    'nav.termTest': 'Course Surveys',
    'nav.surveys': 'Polls',
    'nav.personalRecords': 'Personal Records',
    'nav.group.main': 'Main',
    'nav.group.study': 'Studies',
    'nav.group.documents': 'Documents',
    'nav.group.other': 'More',
    'nav.folder.attendance': 'Attendance',
    'nav.folder.resources': 'Resources',
    'nav.folder.account': 'Account',
    'nav.profile': 'Profile',
    'nav.diary': 'Diary',
    'nav.settings': 'Settings',
    'nav.search': 'Search',
    'nav.notifications': 'Notifications',
    'nav.logout': 'Sign out',
    'nav.course': 'year',
    'login.subtitle': 'Sign in with your PSU ETIS account',
    'login.emailPlaceholder': 'Email',
    'login.passwordPlaceholder': 'Password',
    'login.submit': 'Sign in to ETIS',
    'login.submitting': 'Signing in...',
    'login.demo': 'Demo mode',
    'login.guest': 'Guest schedule search',
    'login.forgot': 'Forgot password?',
    'login.quickLoginHint': 'Credentials are sent directly to student.psu.ru',
    'tt.week': 'week',
    'tt.weekShort': 'wk',
    'tt.today': 'Today',
    'tt.dayOff': 'Day off',
    'tt.holidays': 'Holidays',
    'tt.noPairs': 'No classes',
    'tt.window': 'Gap',
    'tt.break': 'Break',
    'tt.lunchBreak': 'Lunch break',
    'tt.distance': 'Online',
    'tt.building': 'bldg.',
    'tt.room': 'rm.',
    'tt.addPair': 'Add class',
    'tt.consultations': 'Office hours',
    'tt.bellSchedule': 'Bell schedule',
    'tt.share': 'Share',
    'tt.syncCalendar': 'Calendars (.ics)',
    'tt.weekSummary': 'Week summary',
    'tt.detailedSchedule': 'Detailed',
    'tt.type.lecture': 'Lecture',
    'tt.type.practice': 'Practice',
    'tt.type.lab': 'Lab',
    'tt.type.consultation': 'Consultation',
    'tt.type.exam': 'Exam',
    'tt.type.credit': 'Credit',
    'tt.type.custom': 'Personal',
    'tt.type.other': 'Class',
    'tt.short.lecture': 'LEC',
    'tt.short.practice': 'PRAC',
    'tt.short.lab': 'LAB',
    'tt.short.consultation': 'CONS',
    'tt.short.exam': 'EXAM',
    'tt.short.credit': 'CRED',
    'tt.short.custom': 'OWN',
    'tt.short.other': 'CLASS',
    'marks.current': 'Current',
    'marks.history': 'Sessions',
    'marks.rating': 'Ranking',
    'marks.diploma': 'Diploma',
    'marks.gpa': 'GPA',
    'marks.semester': 'Term',
    'marks.points': 'Points',
    'marks.max': 'Max',
    'marks.pass': 'Pass',
    'marks.checkpoint': 'CP',
    'marks.theme': 'Topic',
    'marks.workType': 'Work type',
    'marks.controlType': 'Control',
    'marks.date': 'Date',
    'marks.teacher': 'Teacher',
    'marks.notGraded': 'Not graded',
    'marks.absent': 'Absent',
    'marks.credit': 'Pass/Fail',
    'marks.noMarks': 'No grades yet',
    'settings.title': 'Settings',
    'settings.tab.appearance': 'Appearance',
    'settings.tab.general': 'General',
    'settings.tab.timetable': 'Schedule',
    'settings.tab.marks': 'Grades',
    'settings.tab.sync': 'Sync',
    'settings.language.title': 'Language & Translation',
    'settings.language.desc': 'Translates UI, class names, checkpoint topics, announcements & messages',
    'settings.language.showOriginal': 'Show original Russian in parentheses',
    'settings.language.showOriginalDesc': 'For class names & topics: e.g. Mathematical Analysis (Математический анализ)',
    'settings.language.clearCache': 'Clear translation cache',
    'settings.language.cacheCleared': 'Translation cache cleared',
    'common.showOriginal': 'Original',
    'common.showTranslation': 'Translated',
    'common.translating': 'Translating...',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.close': 'Close',
    'common.back': 'Back',
    'common.refresh': 'Refresh',
    'common.loading': 'Loading...',
    'common.empty': 'No data',
    'common.demoBanner': 'Demo mode (sample data)',
    'common.demoLoginBtn': 'Sign in to my ETIS',
  },
  es: {
    'nav.timetable': 'Horario',
    'nav.marks': 'Notas',
    'nav.teachPlan': 'Plan de estudios',
    'nav.announces': 'Anuncios',
    'nav.messages': 'Mensajes',
    'nav.teachers': 'Profesores',
    'nav.feedback': 'Comentarios',
    'nav.attendance': 'Ausencias',
    'nav.visitsJournal': 'Asistencia',
    'nav.peSlots': 'Educación física',
    'nav.library': 'Biblioteca',
    'nav.resources': 'Recursos web',
    'nav.advice': 'Consejos',
    'nav.eduStandard': 'Estándar edu.',
    'nav.about': 'Acerca de',
    'nav.orders': 'Órdenes',
    'nav.certificates': 'Certificados',
    'nav.contracts': 'Contratos',
    'nav.blankForms': 'Formularios',
    'nav.portfolio': 'Portafolio',
    'nav.termTest': 'Encuestas',
    'nav.surveys': 'Sondeos',
    'nav.personalRecords': 'Expedientes',
    'nav.group.main': 'Principal',
    'nav.group.study': 'Estudios',
    'nav.group.documents': 'Documentos',
    'nav.group.other': 'Más',
    'nav.folder.attendance': 'Asistencia',
    'nav.folder.resources': 'Recursos',
    'nav.folder.account': 'Cuenta',
    'nav.profile': 'Perfil',
    'nav.diary': 'Diario',
    'nav.settings': 'Ajustes',
    'nav.search': 'Buscar',
    'nav.notifications': 'Notificaciones',
    'nav.logout': 'Salir',
    'nav.course': 'año',
    'login.subtitle': 'Inicia sesión con tu cuenta ETIS PSU',
    'login.emailPlaceholder': 'Email',
    'login.passwordPlaceholder': 'Contraseña',
    'login.submit': 'Entrar a ETIS',
    'login.submitting': 'Entrando...',
    'login.demo': 'Modo demo',
    'login.guest': 'Buscar horario sin cuenta',
    'login.forgot': '¿Olvidaste tu contraseña?',
    'login.quickLoginHint': 'Tus datos se envían directamente a student.psu.ru',
    'tt.week': 'semana',
    'tt.weekShort': 'sem.',
    'tt.today': 'Hoy',
    'tt.dayOff': 'Día libre',
    'tt.holidays': 'Vacaciones',
    'tt.noPairs': 'Sin clases',
    'tt.window': 'Hueco',
    'tt.break': 'Descanso',
    'tt.lunchBreak': 'Almuerzo',
    'tt.distance': 'En línea',
    'tt.building': 'edif.',
    'tt.room': 'aula',
    'tt.addPair': 'Añadir clase',
    'tt.consultations': 'Tutorías',
    'tt.bellSchedule': 'Timbres',
    'tt.share': 'Compartir',
    'tt.syncCalendar': 'Calendarios (.ics)',
    'tt.weekSummary': 'Resumen semanal',
    'tt.detailedSchedule': 'Detallado',
    'tt.type.lecture': 'Clase magistral',
    'tt.type.practice': 'Práctica',
    'tt.type.lab': 'Laboratorio',
    'tt.type.consultation': 'Tutoría',
    'tt.type.exam': 'Examen',
    'tt.type.credit': 'Aprobado',
    'tt.type.custom': 'Personal',
    'tt.type.other': 'Clase',
    'tt.short.lecture': 'MAG',
    'tt.short.practice': 'PRAC',
    'tt.short.lab': 'LAB',
    'tt.short.consultation': 'TUT',
    'tt.short.exam': 'EXAM',
    'tt.short.credit': 'CRED',
    'tt.short.custom': 'PERS',
    'tt.short.other': 'CLASE',
    'marks.current': 'Actuales',
    'marks.history': 'Sesiones',
    'marks.rating': 'Ranking',
    'marks.diploma': 'Diploma',
    'marks.gpa': 'Promedio',
    'marks.semester': 'Semestre',
    'marks.points': 'Puntos',
    'marks.max': 'Máx.',
    'marks.pass': 'Mín.',
    'marks.checkpoint': 'Control',
    'marks.theme': 'Tema',
    'marks.workType': 'Tipo',
    'marks.controlType': 'Control',
    'marks.date': 'Fecha',
    'marks.teacher': 'Profesor',
    'marks.notGraded': 'Sin calificar',
    'marks.absent': 'Ausente',
    'marks.credit': 'Apto',
    'marks.noMarks': 'Aún no hay notas',
    'settings.title': 'Ajustes',
    'settings.tab.appearance': 'Apariencia',
    'settings.tab.general': 'General',
    'settings.tab.timetable': 'Horario',
    'settings.tab.marks': 'Notas',
    'settings.tab.sync': 'Sincronización',
    'settings.language.title': 'Idioma y traducción',
    'settings.language.desc': 'Traduce la interfaz, asignaturas, temas, anuncios y mensajes',
    'settings.language.showOriginal': 'Mostrar original en ruso entre paréntesis',
    'settings.language.showOriginalDesc': 'Para asignaturas y temas: ej. Análisis Matemático (Математический анализ)',
    'settings.language.clearCache': 'Limpiar caché de traducción',
    'settings.language.cacheCleared': 'Caché de traducción limpiada',
    'common.showOriginal': 'Original',
    'common.showTranslation': 'Traducción',
    'common.translating': 'Traduciendo...',
    'common.save': 'Guardar',
    'common.cancel': 'Cancelar',
    'common.close': 'Cerrar',
    'common.back': 'Atrás',
    'common.refresh': 'Actualizar',
    'common.loading': 'Cargando...',
    'common.empty': 'Sin datos',
    'common.demoBanner': 'Modo demo (datos de ejemplo)',
    'common.demoLoginBtn': 'Entrar a mi ETIS',
  },
  zh: {
    'nav.timetable': '课程表',
    'nav.marks': '成绩',
    'nav.teachPlan': '教学计划',
    'nav.announces': '公告',
    'nav.messages': '消息',
    'nav.teachers': '教师',
    'nav.feedback': '反馈',
    'nav.attendance': '缺勤记录',
    'nav.visitsJournal': '考勤日志',
    'nav.peSlots': '体育选课',
    'nav.library': '图书馆',
    'nav.resources': '电子资源',
    'nav.advice': '学习建议',
    'nav.eduStandard': '教学标准',
    'nav.about': '关于',
    'nav.orders': '校方命令',
    'nav.certificates': '证明申请',
    'nav.contracts': '合同',
    'nav.blankForms': '表格模板',
    'nav.portfolio': '个人档案',
    'nav.termTest': '学期问卷',
    'nav.surveys': '调查',
    'nav.personalRecords': '学籍记录',
    'nav.group.main': '主要',
    'nav.group.study': '学习',
    'nav.group.documents': '文件',
    'nav.group.other': '更多',
    'nav.folder.attendance': '出勤',
    'nav.folder.resources': '资源',
    'nav.folder.account': '账户',
    'nav.profile': '个人资料',
    'nav.diary': '作业本',
    'nav.settings': '设置',
    'nav.search': '搜索',
    'nav.notifications': '通知',
    'nav.logout': '退出登录',
    'nav.course': '年级',
    'login.subtitle': '使用彼尔姆国立大学 ETIS 账号登录',
    'login.emailPlaceholder': '邮箱',
    'login.passwordPlaceholder': '密码',
    'login.submit': '登录 ETIS',
    'login.submitting': '登录中...',
    'login.demo': '演示模式',
    'login.guest': '免登录查课表',
    'login.forgot': '忘记密码？',
    'login.quickLoginHint': '账号信息直接发送至 student.psu.ru',
    'tt.week': '周',
    'tt.weekShort': '周',
    'tt.today': '今天',
    'tt.dayOff': '休息日',
    'tt.holidays': '假期',
    'tt.noPairs': '无课程',
    'tt.window': '空课',
    'tt.break': '课间',
    'tt.lunchBreak': '午休',
    'tt.distance': '网课',
    'tt.building': '号楼',
    'tt.room': '教室',
    'tt.addPair': '添加课程',
    'tt.consultations': '答疑时间',
    'tt.bellSchedule': '作息时间',
    'tt.share': '分享',
    'tt.syncCalendar': '日历 (.ics)',
    'tt.weekSummary': '本周汇总',
    'tt.detailedSchedule': '详细课表',
    'tt.type.lecture': '大课/讲座',
    'tt.type.practice': '习题课',
    'tt.type.lab': '实验课',
    'tt.type.consultation': '答疑',
    'tt.type.exam': '考试',
    'tt.type.credit': '考查',
    'tt.type.custom': '个人',
    'tt.type.other': '课程',
    'tt.short.lecture': '讲',
    'tt.short.practice': '习',
    'tt.short.lab': '实',
    'tt.short.consultation': '答',
    'tt.short.exam': '考',
    'tt.short.credit': '查',
    'tt.short.custom': '自',
    'tt.short.other': '课',
    'marks.current': '当前学期',
    'marks.history': '历史成绩',
    'marks.rating': '排名',
    'marks.diploma': '毕业成绩单',
    'marks.gpa': '平均绩点',
    'marks.semester': '学期',
    'marks.points': '分数',
    'marks.max': '满分',
    'marks.pass': '及格',
    'marks.checkpoint': '考核点',
    'marks.theme': '主题',
    'marks.workType': '类型',
    'marks.controlType': '考核方式',
    'marks.date': '日期',
    'marks.teacher': '教师',
    'marks.notGraded': '未评分',
    'marks.absent': '缺席',
    'marks.credit': '考查',
    'marks.noMarks': '暂无成绩',
    'settings.title': '设置',
    'settings.tab.appearance': '外观',
    'settings.tab.general': '通用',
    'settings.tab.timetable': '课程表',
    'settings.tab.marks': '成绩',
    'settings.tab.sync': '云同步',
    'settings.language.title': '语言与翻译',
    'settings.language.desc': '翻译界面、课程名称、考核主题、公告和教师消息',
    'settings.language.showOriginal': '在括号中显示俄语原文',
    'settings.language.showOriginalDesc': '用于课程和主题：例如 数学分析 (Математический анализ)',
    'settings.language.clearCache': '清除翻译缓存',
    'settings.language.cacheCleared': '翻译缓存已清除',
    'common.showOriginal': '原文',
    'common.showTranslation': '译文',
    'common.translating': '翻译中...',
    'common.save': '保存',
    'common.cancel': '取消',
    'common.close': '关闭',
    'common.back': '返回',
    'common.refresh': '刷新',
    'common.loading': '加载中...',
    'common.empty': '暂无数据',
    'common.demoBanner': '演示模式（示例数据）',
    'common.demoLoginBtn': '登录我的 ETIS',
  },
  ar: {
    'nav.timetable': 'الجدول الدراسي',
    'nav.marks': 'الدرجات',
    'nav.teachPlan': 'الخطة الدراسية',
    'nav.announces': 'الإعلانات',
    'nav.messages': 'الرسائل',
    'nav.teachers': 'الأساتذة',
    'nav.feedback': 'التقييم',
    'nav.attendance': 'الغيابات',
    'nav.visitsJournal': 'سجل الحضور',
    'nav.peSlots': 'التربية البدنية',
    'nav.library': 'المكتبة',
    'nav.resources': 'الموارد الإلكترونية',
    'nav.advice': 'إرشادات',
    'nav.eduStandard': 'المعيار التعليمي',
    'nav.about': 'حول النظام',
    'nav.orders': 'القرارات',
    'nav.certificates': 'الشهادات',
    'nav.contracts': 'العقود',
    'nav.blankForms': 'النماذج',
    'nav.portfolio': 'ملف الإنجاز',
    'nav.termTest': 'استبيانات الفصل',
    'nav.surveys': 'الاستطلاعات',
    'nav.personalRecords': 'السجلات الشخصية',
    'nav.group.main': 'الرئيسية',
    'nav.group.study': 'الدراسة',
    'nav.group.documents': 'المستندات',
    'nav.group.other': 'المزيد',
    'nav.folder.attendance': 'الحضور',
    'nav.folder.resources': 'الموارد',
    'nav.folder.account': 'الحساب',
    'nav.profile': 'الملف الشخصي',
    'nav.diary': 'المفكرة',
    'nav.settings': 'الإعدادات',
    'nav.search': 'بحث',
    'nav.notifications': 'الإشعارات',
    'nav.logout': 'تسجيل الخروج',
    'nav.course': 'السنة',
    'login.subtitle': 'سجّل الدخول بحساب ETIS PSU الخاص بك',
    'login.emailPlaceholder': 'البريد الإلكتروني',
    'login.passwordPlaceholder': 'كلمة المرور',
    'login.submit': 'تسجيل الدخول',
    'login.submitting': 'جارٍ الدخول...',
    'login.demo': 'الوضع التجريبي',
    'login.guest': 'البحث عن الجدول بدون تسجيل',
    'login.forgot': 'نسيت كلمة المرور؟',
    'login.quickLoginHint': 'تُرسل البيانات مباشرة إلى student.psu.ru',
    'tt.week': 'أسبوع',
    'tt.weekShort': 'أس.',
    'tt.today': 'اليوم',
    'tt.dayOff': 'يوم عطلة',
    'tt.holidays': 'إجازة',
    'tt.noPairs': 'لا توجد محاضرات',
    'tt.window': 'فراغ',
    'tt.break': 'استراحة',
    'tt.lunchBreak': 'استراحة الغداء',
    'tt.distance': 'عن بُعد',
    'tt.building': 'مبنى',
    'tt.room': 'قاعة',
    'tt.addPair': 'إضافة حصة',
    'tt.consultations': 'الساعات المكتبية',
    'tt.bellSchedule': 'أوقات الجرس',
    'tt.share': 'مشاركة',
    'tt.syncCalendar': 'التقويم (.ics)',
    'tt.weekSummary': 'ملخص الأسبوع',
    'tt.detailedSchedule': 'تفصيلي',
    'tt.type.lecture': 'محاضرة',
    'tt.type.practice': 'تطبيق عملي',
    'tt.type.lab': 'مختبر',
    'tt.type.consultation': 'استشارة',
    'tt.type.exam': 'امتحان',
    'tt.type.credit': 'اختبار',
    'tt.type.custom': 'شخصي',
    'tt.type.other': 'حصة',
    'tt.short.lecture': 'محاض',
    'tt.short.practice': 'تطب',
    'tt.short.lab': 'مخت',
    'tt.short.consultation': 'استش',
    'tt.short.exam': 'امتح',
    'tt.short.credit': 'اختب',
    'tt.short.custom': 'شخص',
    'tt.short.other': 'حصة',
    'marks.current': 'الحالية',
    'marks.history': 'الفصول السابقة',
    'marks.rating': 'التصنيف',
    'marks.diploma': 'الشهادة',
    'marks.gpa': 'المعدل',
    'marks.semester': 'الفصل',
    'marks.points': 'النقاط',
    'marks.max': 'الأقصى',
    'marks.pass': 'النجاح',
    'marks.checkpoint': 'تقييم',
    'marks.theme': 'الموضوع',
    'marks.workType': 'نوع العمل',
    'marks.controlType': 'التقييم',
    'marks.date': 'التاريخ',
    'marks.teacher': 'الأستاذ',
    'marks.notGraded': 'غير مُقيّم',
    'marks.absent': 'غائب',
    'marks.credit': 'ناجح',
    'marks.noMarks': 'لا توجد درجات بعد',
    'settings.title': 'الإعدادات',
    'settings.tab.appearance': 'المظهر',
    'settings.tab.general': 'عام',
    'settings.tab.timetable': 'الجدول',
    'settings.tab.marks': 'الدرجات',
    'settings.tab.sync': 'المزامنة',
    'settings.language.title': 'اللغة والترجمة',
    'settings.language.desc': 'ترجمة الواجهة وأسماء المواد والمواضيع والإعلانات والرسائل',
    'settings.language.showOriginal': 'إظهار الأصل بالروسية بين قوسين',
    'settings.language.showOriginalDesc': 'لأسماء المواد والمواضيع: مثل التحليل الرياضي (Математический анализ)',
    'settings.language.clearCache': 'مسح ذاكرة الترجمة',
    'settings.language.cacheCleared': 'تم مسح ذاكرة الترجمة',
    'common.showOriginal': 'الأصل',
    'common.showTranslation': 'الترجمة',
    'common.translating': 'جارٍ الترجمة...',
    'common.save': 'حفظ',
    'common.cancel': 'إلغاء',
    'common.close': 'إغلاق',
    'common.back': 'رجوع',
    'common.refresh': 'تحديث',
    'common.loading': 'جارٍ التحميل...',
    'common.empty': 'لا توجد بيانات',
    'common.demoBanner': 'الوضع التجريبي (بيانات افتراضية)',
    'common.demoLoginBtn': 'الدخول إلى حسابي',
  },
};

const WEEKDAYS_MAP: Record<string, Record<AppLanguage, string>> = {
  понедельник: { ru: 'Понедельник', en: 'Monday', es: 'Lunes', zh: '星期一', ar: 'الإثنين' },
  вторник: { ru: 'Вторник', en: 'Tuesday', es: 'Martes', zh: '星期二', ar: 'الثلاثاء' },
  среда: { ru: 'Среда', en: 'Wednesday', es: 'Miércoles', zh: '星期三', ar: 'الأربعاء' },
  четверг: { ru: 'Четверг', en: 'Thursday', es: 'Jueves', zh: '星期四', ar: 'الخميس' },
  пятница: { ru: 'Пятница', en: 'Friday', es: 'Viernes', zh: '星期五', ar: 'الجمعة' },
  суббота: { ru: 'Суббота', en: 'Saturday', es: 'Sábado', zh: '星期六', ar: 'السبت' },
  воскресенье: { ru: 'Воскресенье', en: 'Sunday', es: 'Domingo', zh: '星期日', ar: 'الأحد' },
};

const MONTHS_GEN_MAP: Record<string, Record<AppLanguage, string>> = {
  января: { ru: 'января', en: 'Jan', es: 'ene', zh: '1月', ar: 'يناير' },
  февраля: { ru: 'февраля', en: 'Feb', es: 'feb', zh: '2月', ar: 'فبراير' },
  марта: { ru: 'марта', en: 'Mar', es: 'mar', zh: '3月', ar: 'مارس' },
  апреля: { ru: 'апреля', en: 'Apr', es: 'abr', zh: '4月', ar: 'أبريل' },
  мая: { ru: 'мая', en: 'May', es: 'may', zh: '5月', ar: 'مايو' },
  июня: { ru: 'июня', en: 'Jun', es: 'jun', zh: '6月', ar: 'يونيو' },
  июля: { ru: 'июля', en: 'Jul', es: 'jul', zh: '7月', ar: 'يوليو' },
  августа: { ru: 'августа', en: 'Aug', es: 'ago', zh: '8月', ar: 'أغسطس' },
  сентября: { ru: 'сентября', en: 'Sep', es: 'sep', zh: '9月', ar: 'سبتمبر' },
  октября: { ru: 'октября', en: 'Oct', es: 'oct', zh: '10月', ar: 'أكتوبر' },
  ноября: { ru: 'ноября', en: 'Nov', es: 'nov', zh: '11月', ar: 'نوفمبر' },
  декабря: { ru: 'декабря', en: 'Dec', es: 'dic', zh: '12月', ar: 'ديسمبر' },
};

const GRADE_MAP: Record<string, Record<AppLanguage, string>> = {
  отлично: { ru: 'Отлично', en: 'Excellent (5)', es: 'Sobresaliente (5)', zh: '优秀 (5)', ar: 'ممتاز (5)' },
  хорошо: { ru: 'Хорошо', en: 'Good (4)', es: 'Notable (4)', zh: '良好 (4)', ar: 'جيد جداً (4)' },
  удовлетворительно: { ru: 'Удовлетворительно', en: 'Satisfactory (3)', es: 'Aprobado (3)', zh: '及格 (3)', ar: 'مقبول (3)' },
  удовл: { ru: 'Удовл.', en: 'Satisfactory (3)', es: 'Aprobado (3)', zh: '及格 (3)', ar: 'مقبول (3)' },
  неудовлетворительно: { ru: 'Неудовлетворительно', en: 'Fail (2)', es: 'Suspenso (2)', zh: '不及格 (2)', ar: 'راسب (2)' },
  неуд: { ru: 'Неуд', en: 'Fail (2)', es: 'Suspenso (2)', zh: '不及格 (2)', ar: 'راسب (2)' },
  зачтено: { ru: 'Зачтено', en: 'Passed', es: 'Apto', zh: '通过', ar: 'ناجح' },
  зачет: { ru: 'Зачёт', en: 'Pass/Fail', es: 'Apto', zh: '考查', ar: 'اختبار' },
  зачёт: { ru: 'Зачёт', en: 'Pass/Fail', es: 'Apto', zh: '考查', ar: 'اختبار' },
  незачет: { ru: 'Незачёт', en: 'Not passed', es: 'No apto', zh: '未通过', ar: 'غير ناجح' },
  незачёт: { ru: 'Незачёт', en: 'Not passed', es: 'No apto', zh: '未通过', ar: 'غير ناجح' },
  неявка: { ru: 'Неявка', en: 'Absent', es: 'Ausente', zh: '缺席', ar: 'غائب' },
};

/* ==================== ТРАНСЛИТЕРАЦИЯ ФИО (ICAO / ГОСТ) ==================== */
const CYR_TO_LAT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Е: 'E', Ё: 'E', Ж: 'Zh', З: 'Z',
  И: 'I', Й: 'Y', К: 'K', Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P', Р: 'R',
  С: 'S', Т: 'T', У: 'U', Ф: 'F', Х: 'Kh', Ц: 'Ts', Ч: 'Ch', Ш: 'Sh',
  Щ: 'Shch', Ъ: '', Ы: 'Y', Ь: '', Э: 'E', Ю: 'Yu', Я: 'Ya',
};

export function transliterateCyrillic(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    out += CYR_TO_LAT[ch] ?? ch;
  }
  return out;
}

const ACADEMIC_TITLES: Array<[RegExp, Record<AppLanguage, string>]> = [
  [/\bст\.\s*преподаватель\b/gi, { ru: 'ст. преподаватель', en: 'Senior Lecturer', es: 'Prof. titular', zh: '高级讲师', ar: 'محاضر أول' }],
  [/\bдоцент\b/gi, { ru: 'доцент', en: 'Assoc. Prof.', es: 'Prof. asociado', zh: '副教授', ar: 'أستاذ مشارك' }],
  [/\bпрофессор\b/gi, { ru: 'профессор', en: 'Prof.', es: 'Prof.', zh: '教授', ar: 'أستاذ' }],
  [/\bассистент\b/gi, { ru: 'ассистент', en: 'Assistant', es: 'Asistente', zh: '助教', ar: 'معيد' }],
  [/\bпреподаватель\b/gi, { ru: 'преподаватель', en: 'Lecturer', es: 'Profesor', zh: '讲师', ar: 'محاضر' }],
  [/\bзав\.\s*кафедрой\b/gi, { ru: 'зав. кафедрой', en: 'Head of Dept.', es: 'Jefe de depto.', zh: '系主任', ar: 'رئيس القسم' }],
];

const ORG_KEYWORDS_RE =
  /деканат|отдел|управлен|центр|администрац|библиотек|профком|университет|факультет|институт|кафедр|служба|поддержк|ректорат|совет|комитет|приемн|приёмн|етис|пгниу|бухгалтер|стипенд|общежит|спорт|музей|пресс|учебн|научн/i;

/**
 * Определяет, является ли строка ФИО человека (например «Грабевник М. В.», «Иванов И.И.», «Петров Иван Сергеевич»),
 * чтобы транслитерировать её вместо машинного перевода.
 */
export function isLikelyPersonName(raw: string): boolean {
  const s = raw.trim();
  if (!s || s.length > 72 || ORG_KEYWORDS_RE.test(s)) return false;
  if (/[0-9!?:/()[\]{}"«»]/.test(s)) return false;

  // 1. «Фамилия И. О.» или «Фамилия И.О.» или «И. О. Фамилия»
  if (/^[А-ЯЁ][а-яё-]+(?:\s+[А-ЯЁ]\.\s*[А-ЯЁ]?\.?)$/.test(s)) return true;
  if (/^[А-ЯЁ]\.\s*[А-ЯЁ]\.\s+[А-ЯЁ][а-яё-]+$/.test(s)) return true;

  // 2. Полное ФИО: 2 или 3 слова с заглавной кириллической буквы (например «Иванов Иван Иванович»)
  const words = s.split(/\s+/);
  if (words.length === 3 && words.every((w) => /^[А-ЯЁ][а-яё-]+$/.test(w))) {
    // Отчество обычно оканчивается на -ич / -на
    if (/(?:вич|ьич|вна|чна|шна)$/i.test(words[2])) return true;
  }
  return false;
}

export function formatPersonNameForLang(name: string, lang: AppLanguage): string {
  if (!name || lang === 'ru') return name;
  let result = name;
  for (const [re, map] of ACADEMIC_TITLES) {
    result = result.replace(re, map[lang]);
  }
  return transliterateCyrillic(result);
}

/* ==================== МГНОВЕННЫЙ СЛОВАРЬ UI-ФРАЗ ДЛЯ DOM-ПЕРЕВОДЧИКА ==================== */
const PHRASE_DICT: Record<string, Record<Exclude<AppLanguage, 'ru'>, string>> = {
  'етис': { en: 'ETIS', es: 'ETIS', zh: 'ETIS', ar: 'ETIS' },
  'етис evolved': { en: 'ETIS EVOLVED', es: 'ETIS EVOLVED', zh: 'ETIS EVOLVED', ar: 'ETIS EVOLVED' },
  'вых': { en: 'OFF', es: 'LIBRE', zh: '休', ar: 'عطلة' },
  'выходной': { en: 'Day off', es: 'Día libre', zh: '休息日', ar: 'يوم عطلة' },
  'выходные': { en: 'Days off', es: 'Días libres', zh: '休息日', ar: 'أيام عطلة' },
  'загрузка...': { en: 'Loading...', es: 'Cargando...', zh: '加载中...', ar: 'جارٍ التحميل...' },
  'проверка данных...': { en: 'Checking data...', es: 'Verificando datos...', zh: '正在检查数据...', ar: 'جارٍ التحقق من البيانات...' },
  'подготовка расписания...': { en: 'Preparing schedule...', es: 'Preparando horario...', zh: '正在准备课表...', ar: 'جارٍ تحضير الجدول...' },
  'загружаем кабинет...': { en: 'Loading portal...', es: 'Cargando portal...', zh: '正在加载系统...', ar: 'جارٍ تحميل البوابة...' },
  'обновление данных...': { en: 'Updating data...', es: 'Actualizando datos...', zh: '正在更新数据...', ar: 'جارٍ تحديث البيانات...' },
  'почти готово...': { en: 'Almost ready...', es: 'Casi listo...', zh: '即将完成...', ar: 'على وشك الانتهاء...' },
  'выход': { en: 'Sign out', es: 'Salir', zh: '退出', ar: 'خروج' },
  'выйти': { en: 'Sign out', es: 'Salir', zh: '退出登录', ar: 'تسجيل الخروج' },
  'войти': { en: 'Sign in', es: 'Entrar', zh: '登录', ar: 'دخول' },
  'войти в етис': { en: 'Sign in to ETIS', es: 'Entrar a ETIS', zh: '登录 ETIS', ar: 'تسجيل الدخول إلى ETIS' },
  'поиск': { en: 'Search', es: 'Buscar', zh: '搜索', ar: 'بحث' },
  'глобальный поиск': { en: 'Global search', es: 'Búsqueda global', zh: '全局搜索', ar: 'البحث الشامل' },
  'экзамен': { en: 'Exam', es: 'Examen', zh: '考试', ar: 'امتحان' },
  'зачёт': { en: 'Pass/Fail', es: 'Aprobado', zh: '考查', ar: 'اختبار' },
  'зачет': { en: 'Pass/Fail', es: 'Aprobado', zh: '考查', ar: 'اختبار' },
  'диф. зачёт': { en: 'Graded credit', es: 'Crédito calificado', zh: '分级考查', ar: 'اختبار بدرجة' },
  'диф. зачет': { en: 'Graded credit', es: 'Crédito calificado', zh: '分级考查', ar: 'اختبار بدرجة' },
  'курсовая работа': { en: 'Term paper', es: 'Trabajo de curso', zh: '学年论文', ar: 'بحث فصلي' },
  'настройки': { en: 'Settings', es: 'Ajustes', zh: '设置', ar: 'الإعدادات' },
  'профиль': { en: 'Profile', es: 'Perfil', zh: '个人资料', ar: 'الملف الشخصي' },
  'дневник': { en: 'Diary', es: 'Diario', zh: '作业本', ar: 'المفكرة' },
  'уведомления': { en: 'Notifications', es: 'Notificaciones', zh: '通知', ar: 'الإشعارات' },
  'меню': { en: 'Menu', es: 'Menú', zh: '菜单', ar: 'القائمة' },
  'расписание': { en: 'Schedule', es: 'Horario', zh: '课程表', ar: 'الجدول' },
  'оценки': { en: 'Grades', es: 'Notas', zh: '成绩', ar: 'الدرجات' },
  'текущие': { en: 'Current', es: 'Actuales', zh: '当前', ar: 'الحالية' },
  'за сессии': { en: 'Sessions', es: 'Sesiones', zh: '历史', ar: 'الفصول' },
  'рейтинг': { en: 'Ranking', es: 'Ranking', zh: '排名', ar: 'التصنيف' },
  'диплом': { en: 'Diploma', es: 'Diploma', zh: '毕业成绩', ar: 'الشهادة' },
  'аналитика': { en: 'Analytics', es: 'Analítica', zh: '统计分析', ar: 'التحليلات' },
  'топ предметов': { en: 'Top subjects', es: 'Mejores asignaturas', zh: '高分课程', ar: 'أعلى المواد' },
  'нет оценок': { en: 'No grades', es: 'Sin notas', zh: '无成绩', ar: 'لا توجد درجات' },
  'неизвестно': { en: 'Pending', es: 'Pendiente', zh: '待评分', ar: 'غير مُقيّم' },
  'не выставлено': { en: 'Not graded', es: 'Sin calificar', zh: '未评分', ar: 'غير مُقيّم' },
  'сегодня': { en: 'Today', es: 'Hoy', zh: '今天', ar: 'اليوم' },
  'сейчас': { en: 'Now', es: 'Ahora', zh: '正在上课', ar: 'الآن' },
  'каникулы': { en: 'Holidays', es: 'Vacaciones', zh: '假期', ar: 'إجازة' },
  'пар нет': { en: 'No classes', es: 'Sin clases', zh: '无课程', ar: 'لا توجد محاضرات' },
  'окно': { en: 'Gap', es: 'Hueco', zh: '空课', ar: 'فراغ' },
  'большой перерыв': { en: 'Lunch break', es: 'Almuerzo', zh: '午休', ar: 'استراحة الغداء' },
  'добавить пару': { en: 'Add class', es: 'Añadir clase', zh: '添加课程', ar: 'إضافة حصة' },
  'своя пара': { en: 'Custom class', es: 'Clase propia', zh: '自定义课程', ar: 'حصة مخصصة' },
  'консультации': { en: 'Consultations', es: 'Tutorías', zh: '答疑时间', ar: 'الاستشارات' },
  'расписание звонков': { en: 'Bell schedule', es: 'Horario de timbres', zh: '作息时间表', ar: 'جدول الجرس' },
  'звонки': { en: 'Bells', es: 'Timbres', zh: '作息时间', ar: 'الجرس' },
  'сводка недели': { en: 'Week summary', es: 'Resumen semanal', zh: '本周汇总', ar: 'ملخص الأسبوع' },
  'поделиться': { en: 'Share', es: 'Compartir', zh: '分享', ar: 'مشاركة' },
  'поделиться расписанием': { en: 'Share schedule', es: 'Compartir horario', zh: '分享课表', ar: 'مشاركة الجدول' },
  'синхронизация календаря': { en: 'Calendar sync', es: 'Sincronizar calendario', zh: '日历同步', ar: 'مزامنة التقويم' },
  'календари (.ics)': { en: 'Calendars (.ics)', es: 'Calendarios (.ics)', zh: '日历 (.ics)', ar: 'التقويم (.ics)' },
  'подробное расписание': { en: 'Detailed schedule', es: 'Horario detallado', zh: '详细课表', ar: 'الجدول التفصيلي' },
  'подробно': { en: 'Detailed', es: 'Detallado', zh: '详细', ar: 'تفصيلي' },
  'краткий': { en: 'Short', es: 'Resumen', zh: '简略', ar: 'مختصر' },
  'подробный': { en: 'Detailed', es: 'Detallado', zh: '详细', ar: 'تفصيلي' },
  'факультативы': { en: 'Electives', es: 'Optativas', zh: '选修课', ar: 'اختيارية' },
  'выбор дисциплин': { en: 'Course selection', es: 'Selección de cursos', zh: '选课', ar: 'اختيار المواد' },
  'обратная связь': { en: 'Feedback', es: 'Comentarios', zh: '反馈', ar: 'التقييم' },
  'предпросмотр': { en: 'Preview', es: 'Vista previa', zh: '预览', ar: 'معاينة' },
  'скачать': { en: 'Download', es: 'Descargar', zh: '下载', ar: 'تنزيل' },
  'открыть': { en: 'Open', es: 'Abrir', zh: '打开', ar: 'فتح' },
  'закрыть': { en: 'Close', es: 'Cerrar', zh: '关闭', ar: 'إغلاق' },
  'сохранить': { en: 'Save', es: 'Guardar', zh: '保存', ar: 'حفظ' },
  'отмена': { en: 'Cancel', es: 'Cancelar', zh: '取消', ar: 'إلغاء' },
  'удалить': { en: 'Delete', es: 'Eliminar', zh: '删除', ar: 'حذف' },
  'ответить': { en: 'Reply', es: 'Responder', zh: '回复', ar: 'رد' },
  'назад': { en: 'Back', es: 'Atrás', zh: '返回', ar: 'رجوع' },
  'обновить': { en: 'Refresh', es: 'Actualizar', zh: '刷新', ar: 'تحديث' },
  'данных пока нет': { en: 'No data yet', es: 'Aún no hay datos', zh: '暂无数据', ar: 'لا توجد بيانات بعد' },
  'ничего не найдено': { en: 'Nothing found', es: 'No se encontró nada', zh: '未找到结果', ar: 'لم يتم العثور على شيء' },
  'оценок пока нет': { en: 'No grades yet', es: 'Aún no hay notas', zh: '暂无成绩', ar: 'لا توجد درجات بعد' },
  'объявлений нет': { en: 'No announcements', es: 'Sin anuncios', zh: '暂无公告', ar: 'لا توجد إعلانات' },
  'сообщений нет': { en: 'No messages', es: 'Sin mensajes', zh: '暂无消息', ar: 'لا توجد رسائل' },
  'уведомлений пока нет': { en: 'No notifications yet', es: 'Aún no hay notificaciones', zh: '暂无通知', ar: 'لا توجد إشعارات بعد' },
  'отчетность': { en: 'ASSESSMENT', es: 'EVALUACIÓN', zh: '考核', ar: 'التقييم' },
  'аудиторная работа, ч': { en: 'CLASS HOURS', es: 'HORAS CLASE', zh: '课堂学时', ar: 'ساعات الحضور' },
  'самостоятельная работа, ч': { en: 'SELF-STUDY, H', es: 'ESTUDIO, H', zh: '自学学时', ar: 'الدراسة الذاتية' },
  'всего, ч': { en: 'TOTAL, H', es: 'TOTAL, H', zh: '总学时', ar: 'الإجمالي' },
  'дисциплина': { en: 'SUBJECT', es: 'ASIGNATURA', zh: '课程', ar: 'المادة' },
};

/* ==================== КЛИЕНТСКИЙ БАТЧ-КЭШ ПЕРЕВОДОВ ==================== */
const TR_CACHE_PREFIX = 'etis_evolved_tr_v2_';
const MAX_LOCAL_ENTRIES = 2500;

type TargetLang = 'en' | 'es' | 'zh' | 'ar';
const memoryCaches: Record<TargetLang, Map<string, string>> = {
  en: new Map(),
  es: new Map(),
  zh: new Map(),
  ar: new Map(),
};
const hydratedLangs = new Set<TargetLang>();
const inflightKeys = new Set<string>();
const pendingQueues: Record<TargetLang, Set<string>> = {
  en: new Set(),
  es: new Set(),
  zh: new Set(),
  ar: new Set(),
};
const flushTimers: Partial<Record<TargetLang, number>> = {};
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) fn();
}

function hydrateCache(lang: TargetLang): Map<string, string> {
  if (hydratedLangs.has(lang)) return memoryCaches[lang];
  hydratedLangs.add(lang);
  try {
    const raw = localStorage.getItem(TR_CACHE_PREFIX + lang);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (parsed && typeof parsed === 'object') {
        const map = memoryCaches[lang];
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string') map.set(k, v);
        }
      }
    }
  } catch {
    // ignore corrupted cache
  }
  return memoryCaches[lang];
}

function persistCache(lang: TargetLang): void {
  try {
    const map = memoryCaches[lang];
    while (map.size > MAX_LOCAL_ENTRIES) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    localStorage.setItem(TR_CACHE_PREFIX + lang, JSON.stringify(Object.fromEntries(map)));
  } catch {
    // ignore quota error
  }
}

export function clearTranslationCache(): void {
  (['en', 'es', 'zh', 'ar'] as TargetLang[]).forEach((l) => {
    memoryCaches[l].clear();
    hydratedLangs.add(l);
    try {
      localStorage.removeItem(TR_CACHE_PREFIX + l);
    } catch {
      // ignore
    }
  });
  notifyListeners();
}

function hasCyrillic(text: string): boolean {
  return /[а-яёА-ЯЁ]/.test(text);
}

function scheduleFlush(lang: TargetLang): void {
  if (flushTimers[lang] !== undefined) return;
  flushTimers[lang] = window.setTimeout(() => {
    flushTimers[lang] = undefined;
    const queue = pendingQueues[lang];
    if (queue.size === 0) return;

    const batch = Array.from(queue).slice(0, 55);
    for (const item of batch) {
      queue.delete(item);
      inflightKeys.add(`${lang}|${item}`);
    }
    if (queue.size > 0) {
      scheduleFlush(lang);
    }

    void translateTextsBatch(lang, batch)
      .then((translations) => {
        const map = hydrateCache(lang);
        let changed = false;
        for (const [src, dst] of Object.entries(translations)) {
          if (dst && dst.trim()) {
            map.set(src, dst.trim());
            changed = true;
          }
        }
        if (changed) {
          persistCache(lang);
          notifyListeners();
        }
      })
      .catch(() => {
        // silent fallback to original
      })
      .finally(() => {
        for (const item of batch) {
          inflightKeys.delete(`${lang}|${item}`);
        }
      });
  }, 60);
}

function queueForTranslation(lang: AppLanguage, texts: Array<string | undefined | null>): void {
  if (lang === 'ru') return;
  const map = hydrateCache(lang);
  let queuedAny = false;
  for (const raw of texts) {
    if (!raw) continue;
    const clean = raw.trim();
    if (!clean || clean.length > 2000 || !hasCyrillic(clean)) continue;
    if (map.has(clean)) continue;
    if (inflightKeys.has(`${lang}|${clean}`)) continue;
    pendingQueues[lang].add(clean);
    queuedAny = true;
  }
  if (queuedAny) {
    scheduleFlush(lang);
  }
}

/* ==================== REACT CONTEXT & HOOKS ==================== */
interface I18nContextValue {
  lang: AppLanguage;
  showOriginalInParens: boolean;
  setLang: (lang: AppLanguage) => void;
  setShowOriginalInParens: (show: boolean) => void;
  t: (key: DictKey) => string;
  translateWeekday: (weekdayRu: string) => string;
  translateDateLabel: (dateLabelRu: string) => string;
  translatePairType: (type: string, fallback?: string) => string;
  translatePairShortType: (type: string, fallback?: string) => string;
  translateGrade: (gradeRu: string) => string;
  formatPersonName: (name: string) => string;
  formatAuthorName: (author: string) => string;
  getTranslated: (text: string | undefined | null, options?: { withOriginal?: boolean }) => string;
  version: number;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'ru',
  showOriginalInParens: true,
  setLang: () => {},
  setShowOriginalInParens: () => {},
  t: (key) => UI_DICT.ru[key],
  translateWeekday: (w) => w,
  translateDateLabel: (d) => d,
  translatePairType: (_t, f) => f ?? '',
  translatePairShortType: (_t, f) => f ?? '',
  translateGrade: (g) => g,
  formatPersonName: (n) => n,
  formatAuthorName: (a) => a,
  getTranslated: (text) => text ?? '',
  version: 0,
});

function translateDateStringForLang(dateStr: string, lang: AppLanguage): string {
  if (lang === 'ru' || !dateStr) return dateStr;
  const trimmed = dateStr.trim();

  // Диапазон внутри одного месяца: «12–13 декабря» или «12 - 14 мая»
  const sameMonth = trimmed.match(/^(\d{1,2})\s*[–—-]\s*(\d{1,2})\s+([а-яё]+)$/i);
  if (sameMonth) {
    const m = MONTHS_GEN_MAP[sameMonth[3].toLowerCase()];
    if (m) {
      if (lang === 'zh') return `${m.zh}${sameMonth[1]}–${sameMonth[2]}日`;
      return `${sameMonth[1]}–${sameMonth[2]} ${m[lang]}`;
    }
  }

  // Диапазон через два месяца: «28 ноября – 1 декабря»
  const crossMonth = trimmed.match(
    /^(\d{1,2})\s+([а-яё]+)\s*[–—-]\s*(\d{1,2})\s+([а-яё]+)$/i,
  );
  if (crossMonth) {
    const m1 = MONTHS_GEN_MAP[crossMonth[2].toLowerCase()];
    const m2 = MONTHS_GEN_MAP[crossMonth[4].toLowerCase()];
    if (m1 && m2) {
      if (lang === 'zh') return `${m1.zh}${crossMonth[1]}日 – ${m2.zh}${crossMonth[3]}日`;
      return `${crossMonth[1]} ${m1[lang]} – ${crossMonth[3]} ${m2[lang]}`;
    }
  }

  // Одна дата: «12 декабря»
  const single = trimmed.match(/^(\d{1,2})\s+([а-яё]+)$/i);
  if (single) {
    const m = MONTHS_GEN_MAP[single[2].toLowerCase()];
    if (m) {
      if (lang === 'zh') return `${m.zh}${single[1]}日`;
      return `${single[1]} ${m[lang]}`;
    }
  }

  return dateStr;
}

function translateQuickLocal(raw: string, lang: TargetLang): string | null {
  const trimmed = raw.trim();
  if (!trimmed || !hasCyrillic(trimmed)) return null;

  const lower = trimmed.toLowerCase();
  if (PHRASE_DICT[lower]) return PHRASE_DICT[lower][lang];

  // День недели или диапазон дней («Суббота–Воскресенье»)
  if (/^[а-яё]+(?:\s*[–—-]\s*[а-яё]+)?$/i.test(trimmed)) {
    const parts = trimmed.split(/\s*[–—-]\s*/);
    if (parts.every((p) => WEEKDAYS_MAP[p.toLowerCase()])) {
      return parts.map((p) => WEEKDAYS_MAP[p.toLowerCase()][lang]).join('–');
    }
  }

  // Дата или диапазон дат («12–13 декабря», «28 ноября – 1 декабря»)
  const dateTranslated = translateDateStringForLang(trimmed, lang);
  if (dateTranslated !== trimmed) return dateTranslated;

  // Оценка («Отлично», «Зачтено», ...)
  const normGrade = lower.replace(/\.$/, '');
  if (GRADE_MAP[normGrade]) return GRADE_MAP[normGrade][lang];

  // «N неделя» / «Неделя N»
  const wkMatch = trimmed.match(/^(\d+)\s+недел[яиь]$/i);
  if (wkMatch) {
    return lang === 'zh' ? `第${wkMatch[1]}周` : `${wkMatch[1]} ${UI_DICT[lang]['tt.week']}`;
  }
  const wkPrefixMatch = trimmed.match(/^неделя\s+(\d+)$/i);
  if (wkPrefixMatch) {
    return lang === 'zh' ? `第${wkPrefixMatch[1]}周` : `${UI_DICT[lang]['tt.week']} ${wkPrefixMatch[1]}`;
  }

  // «0 пар», «1 пара», «2 пары», «5 пар»
  const pairsCountMatch = trimmed.match(/^(\d+)\s+пар[аы]?$/i);
  if (pairsCountMatch) {
    const n = Number(pairsCountMatch[1]);
    if (lang === 'en') return n === 1 ? '1 class' : `${n} classes`;
    if (lang === 'es') return n === 1 ? '1 clase' : `${n} clases`;
    if (lang === 'zh') return `${n} 节课`;
    if (lang === 'ar') return n === 1 ? 'حصة واحدة' : `${n} حصص`;
  }

  // «N семестр» / «Семестр N»
  const semMatch = trimmed.match(/^(\d+)\s+семестр$/i) ?? trimmed.match(/^семестр\s+(\d+)$/i);
  if (semMatch) {
    return lang === 'zh' ? `第${semMatch[1]}学期` : `${UI_DICT[lang]['marks.semester']} ${semMatch[1]}`;
  }

  // ФИО человека («Грабевник М. В.», «Иванов И.И.») -> транслитерация, НЕ нейросеть
  if (isLikelyPersonName(trimmed)) {
    return formatPersonNameForLang(trimmed, lang);
  }

  return null;
}

const origTextNodes = new WeakMap<Text, string>();
const lastAppliedText = new WeakMap<Text, string>();
const trackedTextNodes = new Set<Text>();
const origAttrMap = new WeakMap<Element, Record<string, string>>();
const lastAppliedAttrMap = new WeakMap<Element, Record<string, string>>();
const trackedAttrElements = new Set<Element>();

function isInsideManagedOrIgnored(node: Node | null): boolean {
  let el: Element | null = node instanceof Element ? node : node?.parentElement ?? null;
  while (el) {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'CODE' || tag === 'PRE' || tag === 'TEXTAREA') {
      return true;
    }
    if (el.getAttribute('data-i18n-managed') === '1') {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function resolveAutoTranslation(original: string, lang: TargetLang): string | null {
  const lead = original.match(/^\s*/)?.[0] ?? '';
  const trail = original.match(/\s*$/)?.[0] ?? '';
  const trimmed = original.trim();
  if (!trimmed || !hasCyrillic(trimmed)) return null;

  const quick = translateQuickLocal(trimmed, lang);
  if (quick) return `${lead}${quick}${trail}`;

  const map = hydrateCache(lang);
  const cached = map.get(trimmed);
  if (cached) return `${lead}${cached.replace(/\bЕТИС\b/gi, 'ETIS')}${trail}`;

  queueForTranslation(lang, [trimmed]);
  return null;
}

export function I18nProvider({
  lang,
  showOriginalInParens,
  onChangeLang,
  onChangeShowOriginal,
  children,
}: {
  lang: AppLanguage;
  showOriginalInParens: boolean;
  onChangeLang: (lang: AppLanguage) => void;
  onChangeShowOriginal: (show: boolean) => void;
  children: ReactNode;
}) {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const onUpdate = () => setVersion((v) => v + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  // Автоматический перевод всех остальных UI-элементов, модалок, заглушек и динамических страниц
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.getElementById('root');
    if (!root) return;

    if (lang === 'ru') {
      // Восстанавливаем оригинальные русские тексты при возврате на RU
      for (const node of Array.from(trackedTextNodes)) {
        if (!node.isConnected) {
          trackedTextNodes.delete(node);
          continue;
        }
        const orig = origTextNodes.get(node);
        if (orig !== undefined && node.nodeValue !== orig) {
          node.nodeValue = orig;
        }
      }
      for (const el of Array.from(trackedAttrElements)) {
        if (!el.isConnected) {
          trackedAttrElements.delete(el);
          continue;
        }
        const saved = origAttrMap.get(el);
        if (saved) {
          for (const [attr, val] of Object.entries(saved)) {
            if (el.getAttribute(attr) !== val) el.setAttribute(attr, val);
          }
        }
      }
      return;
    }

    const targetLang = lang as TargetLang;
    let applying = false;

    const processTextNode = (node: Text) => {
      if (isInsideManagedOrIgnored(node)) return;
      const current = node.nodeValue ?? '';
      if (!current.trim()) {
        origTextNodes.delete(node);
        lastAppliedText.delete(node);
        return;
      }

      const prevApplied = lastAppliedText.get(node);
      if (current !== prevApplied) {
        // React обновил текстовый узел сам
        if (hasCyrillic(current)) {
          origTextNodes.set(node, current);
          trackedTextNodes.add(node);
        } else {
          // Новый текст без кириллицы (например, «12 Неделя» → «12»): сбрасываем старый кэш узла!
          origTextNodes.delete(node);
          lastAppliedText.delete(node);
          return;
        }
      }

      const orig = origTextNodes.get(node);
      if (!orig) return;

      const translated = resolveAutoTranslation(orig, targetLang);
      if (translated && node.nodeValue !== translated) {
        applying = true;
        node.nodeValue = translated;
        lastAppliedText.set(node, translated);
        applying = false;
      }
    };

    const processElementAttrs = (el: Element) => {
      if (isInsideManagedOrIgnored(el)) return;
      for (const attr of ['placeholder', 'title'] as const) {
        const current = el.getAttribute(attr);
        if (!current) continue;
        let saved = origAttrMap.get(el);
        let applied = lastAppliedAttrMap.get(el);
        if (current !== applied?.[attr]) {
          if (hasCyrillic(current)) {
            if (!saved) {
              saved = {};
              origAttrMap.set(el, saved);
              trackedAttrElements.add(el);
            }
            saved[attr] = current;
          } else {
            if (saved) delete saved[attr];
            if (applied) delete applied[attr];
            continue;
          }
        }
        const orig = saved?.[attr];
        if (!orig) continue;
        const translated = resolveAutoTranslation(orig, targetLang);
        if (translated && current !== translated) {
          applying = true;
          el.setAttribute(attr, translated);
          if (!applied) {
            applied = {};
            lastAppliedAttrMap.set(el, applied);
          }
          applied[attr] = translated;
          applying = false;
        }
      }
    };

    const scanSubtree = (container: Node) => {
      if (container instanceof Text) {
        processTextNode(container);
        return;
      }
      if (container instanceof Element) {
        processElementAttrs(container);
      }
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let cur = walker.nextNode();
      while (cur) {
        if (cur instanceof Text) {
          processTextNode(cur);
        } else if (cur instanceof Element) {
          processElementAttrs(cur);
        }
        cur = walker.nextNode();
      }
    };

    scanSubtree(root);

    let rafId: number | null = null;
    const pendingRoots = new Set<Node>();

    const observer = new MutationObserver((mutations) => {
      if (applying) return;
      for (const m of mutations) {
        if (m.type === 'characterData' && m.target instanceof Text) {
          pendingRoots.add(m.target);
        } else if (m.type === 'childList') {
          m.addedNodes.forEach((n) => pendingRoots.add(n));
        }
      }
      if (pendingRoots.size > 0 && rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          const nodes = Array.from(pendingRoots);
          pendingRoots.clear();
          for (const n of nodes) {
            if (n.isConnected) scanSubtree(n);
          }
        });
      }
    });

    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [lang, version]);

  const t = useCallback(
    (key: DictKey): string => UI_DICT[lang]?.[key] ?? UI_DICT.ru[key],
    [lang],
  );

  const translateWeekday = useCallback(
    (weekdayRu: string): string => {
      if (lang === 'ru') return weekdayRu;
      const entry = WEEKDAYS_MAP[weekdayRu.trim().toLowerCase()];
      return entry ? entry[lang] : weekdayRu;
    },
    [lang],
  );

  const translateDateLabel = useCallback(
    (dateLabelRu: string): string => translateDateStringForLang(dateLabelRu, lang),
    [lang],
  );

  const translatePairType = useCallback(
    (type: string, fallback?: string): string => {
      const key = `tt.type.${type}` as DictKey;
      if (key in UI_DICT[lang]) return UI_DICT[lang][key];
      return fallback ?? UI_DICT[lang]['tt.type.other'];
    },
    [lang],
  );

  const translatePairShortType = useCallback(
    (type: string, fallback?: string): string => {
      const key = `tt.short.${type}` as DictKey;
      if (key in UI_DICT[lang]) return UI_DICT[lang][key];
      return fallback ?? UI_DICT[lang]['tt.short.other'];
    },
    [lang],
  );

  const translateGrade = useCallback(
    (gradeRu: string): string => {
      if (lang === 'ru' || !gradeRu) return gradeRu;
      const norm = gradeRu.trim().toLowerCase().replace(/\.$/, '');
      const entry = GRADE_MAP[norm];
      return entry ? entry[lang] : gradeRu;
    },
    [lang],
  );

  const formatPersonName = useCallback(
    (name: string): string => formatPersonNameForLang(name, lang),
    [lang],
  );

  const getTranslated = useCallback(
    (text: string | undefined | null, options?: { withOriginal?: boolean }): string => {
      if (!text) return '';
      const clean = text.trim();
      if (!clean || lang === 'ru' || !hasCyrillic(clean)) return text;

      const quick = translateQuickLocal(clean, lang);
      if (quick) {
        if (
          options?.withOriginal &&
          showOriginalInParens &&
          quick.toLowerCase() !== clean.toLowerCase()
        ) {
          return `${quick} (${clean})`;
        }
        return quick;
      }

      const map = hydrateCache(lang);
      const translated = map.get(clean);
      if (!translated) return text;

      const normalized = translated.replace(/\bЕТИС\b/gi, 'ETIS');
      if (
        options?.withOriginal &&
        showOriginalInParens &&
        normalized.toLowerCase() !== clean.toLowerCase()
      ) {
        return `${normalized} (${clean})`;
      }
      return normalized;
    },
    // version в зависимостях гарантирует перерисовку после прихода батча
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang, showOriginalInParens, version],
  );

  const formatAuthorName = useCallback(
    (author: string): string => {
      if (!author || lang === 'ru') return author;
      if (isLikelyPersonName(author)) return formatPersonNameForLang(author, lang);
      return getTranslated(author);
    },
    [lang, getTranslated],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      showOriginalInParens,
      setLang: onChangeLang,
      setShowOriginalInParens: onChangeShowOriginal,
      t,
      translateWeekday,
      translateDateLabel,
      translatePairType,
      translatePairShortType,
      translateGrade,
      formatPersonName,
      formatAuthorName,
      getTranslated,
      version,
    }),
    [
      lang,
      showOriginalInParens,
      onChangeLang,
      onChangeShowOriginal,
      t,
      translateWeekday,
      translateDateLabel,
      translatePairType,
      translatePairShortType,
      translateGrade,
      formatPersonName,
      formatAuthorName,
      getTranslated,
      version,
    ],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

/**
 * Ставит список динамических строк из ЕТИС в батч-очередь перевода при смене языка/данных.
 */
export function useTranslateBatch(texts: Array<string | undefined | null>): void {
  const { lang } = useI18n();
  const signature = useMemo(
    () => (lang === 'ru' ? '' : texts.filter(Boolean).slice(0, 120).join('\u0001')),
    [lang, texts],
  );

  useEffect(() => {
    if (lang === 'ru' || !signature) return;
    queueForTranslation(lang, texts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, signature]);
}
