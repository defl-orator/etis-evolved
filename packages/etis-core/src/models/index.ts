export interface IPair {
  id: string;
  position: number;
  timeStart: string;
  timeEnd: string;
  subject: string;
  type: 'lecture' | 'practice' | 'lab' | 'consultation' | 'custom' | 'external' | 'other';
  typeLabel: string;
  shortType: string;
  teacher: string;
  audience: string;
  building: string;
  isDistance?: boolean;
  isPast?: boolean;
  isCustom?: boolean;
  source?: 'etis' | 'custom' | 'ics' | 'docx';
}

export interface ITimeTableDay {
  dateLabel: string;
  weekday: string;
  isoDate?: string;
  isToday?: boolean;
  pairs: IPair[];
}

export interface ITimeTable {
  week: number;
  dateRange: string;
  weekInfo: {
    first: number;
    last: number;
    selected: number;
    sessionWeeks?: number[];
  };
  days: ITimeTableDay[];
}

export interface ICheckpoint {
  theme: string;
  type: string;
  points: number;
  passScore: number;
  maxScore: number;
  isPassed: boolean;
  isUnknown?: boolean;
}

export interface ISubjectMarks {
  id: string;
  name: string;
  totalPoints: number;
  maxPoints: number;
  currentGrade: string;
  isCredit: boolean;
  checkpoints: ICheckpoint[];
}

export interface ISessionMarks {
  sessionName: string;
  currentSession: number;
  latestSession: number;
  subjects: ISubjectMarks[];
}

export interface IHistoryGrade {
  id: string;
  subject: string;
  grade: string;
  numericValue?: number;
  date?: string;
  teacher?: string;
  hours?: number;
}

export interface ISemesterHistory {
  id: string;
  title: string;
  semester: number;
  course: number;
  gpa: number;
  grades: IHistoryGrade[];
}

export interface IAttachment {
  name: string;
  url: string;
}

export interface IMessage {
  id: string;
  author: string;
  role: string;
  date: string;
  subject: string;
  paragraphs: string[];
  text: string;
  attachments?: IAttachment[];
  unread?: boolean;
}

export interface ITeachPlanRow {
  id: string;
  subject: string;
  reporting: string;
  classWorkHours: number;
  soloWorkHours: number;
  totalHours: number;
  href?: string;
}

export interface ITeachPlanSection {
  id: string;
  sectionTitle: string; // e.g. 'ПРОГРАММЫ ДИСЦИПЛИН', 'ПРОИЗВОДСТВЕННЫЕ ПРАКТИКИ'
  rows: ITeachPlanRow[];
}

export interface ITeachPlanSemester {
  id: string;
  title: string; // e.g. '1 семестр'
  sections: ITeachPlanSection[];
}

export interface IAbsenceItem {
  id: string;
  date: string;
  subject: string;
  pairNumber: number;
  type: string;
  reason?: string;
}

export interface GenericPageLink {
  text: string;
  href: string;
  isDownload?: boolean;
}

export interface GenericTableCell {
  text: string;
  href?: string;
  isDownload?: boolean;
}

export type GenericPageBlock =
  | { type: 'heading'; text: string }
  | { type: 'table'; headers: string[]; rows: GenericTableCell[][] }
  | { type: 'card'; title?: string; paragraphs: string[]; links: GenericPageLink[] }
  | { type: 'notice'; text: string };

export interface GenericEtisPage {
  title: string;
  submenu: { label: string; href: string; active: boolean }[];
  blocks: GenericPageBlock[];
}

export interface StudentInfo {
  name: string;
  group: string;
  faculty: string;
  educationForm?: string;
  year?: string;
  course: number;
  recordBook: string;
  email: string;
  announceCount?: number;
  messageCount?: number;
}

export interface DiaryNote {
  id: string;
  subject: string;
  pairId?: string;
  text: string;
  details?: string;
  carryOver?: boolean;
  dueDate: string;
  done: boolean;
  createdAt: string;
}
