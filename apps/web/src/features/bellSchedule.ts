/**
 * Расписание звонков ПГНИУ (Университет, Лицей ПГНИУ, Лыжная база) — портировано из Damego/ETIS-mobile.
 */
export interface BellSlot {
  number: number;
  start: string;
  end: string;
  breakAfter?: string;
}

export interface BellScheduleGroup {
  id: 'university' | 'lyceum' | 'skibase';
  title: string;
  subtitle: string;
  slots: BellSlot[];
}

export const BELL_SCHEDULES: BellScheduleGroup[] = [
  {
    id: 'university',
    title: 'Университет (ПГНИУ)',
    subtitle: 'Основные учебные корпуса',
    slots: [
      { number: 1, start: '08:00', end: '09:35', breakAfter: '10 мин' },
      { number: 2, start: '09:45', end: '11:20', breakAfter: '10 мин' },
      { number: 3, start: '11:30', end: '13:05', breakAfter: '25 мин (обед)' },
      { number: 4, start: '13:30', end: '15:05', breakAfter: '10 мин' },
      { number: 5, start: '15:15', end: '16:50', breakAfter: '10 мин' },
      { number: 6, start: '17:00', end: '18:35', breakAfter: '10 мин' },
      { number: 7, start: '18:45', end: '20:15', breakAfter: '10 мин' },
      { number: 8, start: '20:25', end: '21:55' },
    ],
  },
  {
    id: 'lyceum',
    title: 'Лицей ПГНИУ',
    subtitle: 'Урочное расписание',
    slots: [
      { number: 1, start: '08:30', end: '10:05', breakAfter: '15 мин' },
      { number: 2, start: '10:20', end: '11:55', breakAfter: '20 мин' },
      { number: 3, start: '12:15', end: '13:50', breakAfter: '15 мин' },
      { number: 4, start: '14:05', end: '15:40', breakAfter: '10 мин' },
      { number: 5, start: '15:50', end: '17:25' },
    ],
  },
  {
    id: 'skibase',
    title: 'Лыжная база',
    subtitle: 'Занятия по физической культуре',
    slots: [
      { number: 1, start: '08:15', end: '09:45', breakAfter: '15 мин' },
      { number: 2, start: '10:00', end: '11:30', breakAfter: '15 мин' },
      { number: 3, start: '11:45', end: '13:15', breakAfter: '30 мин' },
      { number: 4, start: '13:45', end: '15:15', breakAfter: '15 мин' },
      { number: 5, start: '15:30', end: '17:00' },
    ],
  },
];
