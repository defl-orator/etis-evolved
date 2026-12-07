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
  subjectLink?: string;
  onlineLink?: string;
  evalLink?: string;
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
  feedbackUrl?: string;
  icalUrl?: string;
  weekInfo: {
    first: number;
    last: number;
    selected: number;
    sessionWeeks?: number[];
    holidayWeeks?: number[];
  };
  days: ITimeTableDay[];
}

export interface ICheckpoint {
  theme: string;
  themeLink?: string;
  type: string;
  controlType?: string;
  points: number;
  passScore: number;
  currentScore?: number;
  maxScore: number;
  date?: string;
  teacher?: string;
  updatesUrl?: string;
  isPassed: boolean;
  isUnknown?: boolean;
  isAbsent?: boolean;
  isFailed?: boolean;
}

export interface IPointUpdate {
  date: string;
  points: string;
  teacher?: string;
  comment?: string;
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

export interface IMessageReply {
  id: string;
  sender: 'teacher' | 'student';
  author: string;
  date: string;
  text: string;
  attachments?: IAttachment[];
}

export interface IMessage {
  id: string;
  author: string;
  role: string;
  date: string;
  subject: string;
  theme?: string;
  paragraphs: string[];
  text: string;
  attachments?: IAttachment[];
  unread?: boolean;
  answerID?: string;
  messageID?: string;
  replies?: IMessageReply[];
}

export interface IMessagesPage {
  items: IMessage[];
  page: number;
  lastPage: number;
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
  sectionTitle: string;
  rows: ITeachPlanRow[];
}

export interface ITeachPlanSemester {
  id: string;
  title: string;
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

export interface IPersonalRecord {
  id?: string;
  index: number;
  year: string;
  speciality: string;
  faculty: string;
  educationForm: string;
  status: string;
  isCurrent: boolean;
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

export interface ExtraNavLink {
  title: string;
  href: string;
  rawHref: string;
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
  availablePages?: string[];
  extraNavLinks?: ExtraNavLink[];
}

export interface DiaryNote {
  id: string;
  subject: string;
  pairId?: string;
  text: string;
  details?: string;
  carryOver?: boolean;
  dueDate: string;
  reminder?: string;
  week?: number;
  dayIdx?: number; // 0 = Пн ... 6 = Вс
  isoDate?: string;
  done: boolean;
  createdAt: string;
}

/* ==================== СПРАВКИ, ФИЗКУЛЬТУРА, АНКЕТИРОВАНИЕ ==================== */
export interface ICertificateItem {
  id: string;
  date: string;
  name: string;
  status: string;
}

export interface IAvailableCertificate {
  id: string;
  name: string;
  requiresPlace?: boolean;
  maxQuantity?: number;
}

export interface ICertificatesPage {
  certificates: ICertificateItem[];
  available: IAvailableCertificate[];
  headerNotice?: string;
  footerNotice?: string;
}

export interface IPeSlotOption {
  value: string;
  label: string;
  selected?: boolean;
}

export interface IPeSlotField {
  name: string;
  label: string;
  kind: 'select' | 'checkbox' | 'radio' | 'text' | 'hidden';
  value: string;
  checked?: boolean;
  options?: IPeSlotOption[];
}

export interface IPeSlotsPage {
  title: string;
  tableHeaders: string[];
  tableRows: string[][];
  rules: string[];
  formAction?: string;
  formFields: IPeSlotField[];
  submitLabel?: string;
  notice?: string;
}

export interface IQuestionnaireLink {
  id: string;
  name: string;
  subject?: string;
  teacher?: string;
  types?: string[];
  url?: string;
  completed?: boolean;
}

export interface IQuestionnaireAnswerOption {
  name: string;
  value: string;
  label?: string;
}

export interface IQuestionnaireQuestion {
  text: string;
  options: IQuestionnaireAnswerOption[];
}

export interface IQuestionnaireTheme {
  title: string;
  answerTitles: string[];
  questions: IQuestionnaireQuestion[];
}

export interface IQuestionnaireForm {
  meta: Record<string, string>;
  formAction?: string;
  usesQueStr?: boolean;
  introTitle?: string;
  introParagraphs?: string[];
  teacherName?: string;
  teacherId?: string;
  themes: IQuestionnaireTheme[];
  commentFieldName?: string;
}

/* ==================== ПРЕПОДАВАТЕЛИ (stu.teachers) ==================== */
export interface ITeacherItem {
  id: string;
  name: string;
  department: string;
  photoUrl?: string;
  subjects: string[];
  types: string[];
  scheduleHref?: string;
  deptScheduleHref?: string;
}

export interface ITeachersPage {
  teachers: ITeacherItem[];
  statsHref?: string;
}

/* ==================== БИБЛИОТЕКА (stu.library) ==================== */
export interface ILibraryCopyRow {
  available: string;
  location: string;
}

export interface ILibraryBookItem {
  text: string;
  pagesNote?: string;
  href?: string;
  copies: ILibraryCopyRow[];
}

export interface ILibraryCategoryTable {
  categoryTitle: string;
  books: ILibraryBookItem[];
}

export interface ILibrarySubjectBlock {
  subject: string;
  categories: ILibraryCategoryTable[];
}

export interface ILibraryPage {
  mode: 'recommend' | 'catalog' | 'history';
  subjects: ILibrarySubjectBlock[];
  tableHeaders: string[];
  tableRows: { text: string; href?: string }[][];
  introText?: string;
  introLinks: { text: string; href: string }[];
}

/* ==================== ГОСТЕВОЙ ПОИСК РАСПИСАНИЯ ==================== */
export interface IGuestFaculty {
  id: string;
  name: string;
}

export interface IGuestGroup {
  id: string;
  name: string;
  facultyId?: string;
  facultyName?: string;
  course?: number;
  period?: number;
  year?: number;
}

export interface IGuestTeacher {
  id: string;
  name: string;
  cathedraId?: string;
  cathedraName?: string;
}

export interface IGuestAudience {
  id: number;
  name: string;
  building?: string;
}


/* ==================== УМК И ТЕМА ДИСЦИПЛИНЫ (stu.tpr / stu.theme — Reborn 1-в-1) ==================== */
export interface ISubjectThemeItem {
  title: string;
  href?: string;
  hours?: string;
  controlBadge?: string;
  isModuleHeader?: boolean;
}

export interface ISubjectIndicatorItem {
  score: string;
  tone: 'red' | 'orange' | 'blue' | 'green' | 'gold' | 'neutral';
  desc: string;
}

export interface ISubjectWorkloadItem {
  type: string;
  hours: string;
  kind: 'lecture' | 'practice' | 'lab' | 'self' | 'control' | 'other';
}

export interface ISubjectControlBlock {
  workType?: string;
  eventTitle?: string;
  hours?: string;
  maxScore?: string;
  ratingScore?: string;
  passScore?: string;
  controlledElements: string[];
  criteria: ISubjectIndicatorItem[];
  files: { name: string; href: string }[];
  paragraphs: string[];
}

export interface ISubjectSection {
  title: string;
  icon:
    | 'workload'
    | 'annotation'
    | 'control'
    | 'questions'
    | 'indicators'
    | 'outcome'
    | 'literature'
    | 'other';
  workload?: ISubjectWorkloadItem[];
  control?: ISubjectControlBlock;
  indicators?: ISubjectIndicatorItem[];
  metaLines?: { label: string; value: string }[];
  paragraphs: string[];
  links: { text: string; href: string; isDownload?: boolean }[];
  tables?: { headers: string[]; rows: { text: string; href?: string; isDownload?: boolean }[][] }[];
}

export interface ISubjectDetailPage {
  kind: 'umk' | 'theme';
  eyebrow: string;
  title: string;
  estimateHref?: string;
  themesTitle?: string;
  themes: ISubjectThemeItem[];
  sections: ISubjectSection[];
}

/* ==================== СПЕЦИАЛИЗИРОВАННЫЕ РАЗДЕЛЫ REBORN ==================== */
export interface IAbsenceTermTab {
  label: string;
  term?: string;
  active: boolean;
}

export interface IAbsenceDatePill {
  date: string;
  valid: boolean;
  title?: string;
}

export interface IAbsenceRow {
  id: string;
  index: string;
  dates: IAbsenceDatePill[];
  subject: string;
  workType: string;
  teacher: string;
}

export interface IAbsencesPage {
  terms: IAbsenceTermTab[];
  rows: IAbsenceRow[];
  total: number;
  valid: number;
  invalid: number;
}

export interface IVisitsJournalItem {
  id: string;
  title: string;
  type: 'lek' | 'pract' | 'lab' | 'other';
  badge: string;
  href: string;
}

export interface IVisitsJournalPage {
  groupTitle: string;
  items: IVisitsJournalItem[];
}

export interface IVisitsPairPage {
  group: string;
  subject: string;
  teacher?: string;
  department?: string;
  headers: string[];
  rows: string[][];
}

export interface IElectronicResourceRow {
  id: string;
  name: string;
  href?: string;
  login?: string;
  password?: string;
  mergedNote?: string;
  copyableLogin?: boolean;
  copyablePassword?: boolean;
}

export interface IElectronicResourceGroup {
  id: string;
  title: string;
  items: IElectronicResourceRow[];
}

export interface IElectronicResourcesPage {
  groups: IElectronicResourceGroup[];
  libraryInfo?: {
    text: string;
    linkText?: string;
    linkHref?: string;
  };
}

export interface IOrderItem {
  id: string;
  meta: string;
  title: string;
  href: string;
  kind:
    | 'gratitude'
    | 'enroll'
    | 'transfer'
    | 'academic_leave'
    | 'return'
    | 'trip'
    | 'advisor'
    | 'duplicate'
    | 'default';
}

export interface IContractItem {
  id: string;
  title: string;
  meta: string;
  status?: string;
  statusKind: 'active' | 'terminated' | 'completed' | 'other';
  href: string;
}

export interface IContractsPage {
  items: IContractItem[];
  instruction?: {
    title: string;
    href: string;
  };
}

export interface IContractDetailTable {
  title?: string;
  headers: string[];
  rows: { text: string; href?: string; isReceipt?: boolean }[][];
}

export interface IContractDetailPage {
  title: string;
  balance?: string;
  notice?: string;
  tables: IContractDetailTable[];
  pdfInstruction?: { title: string; href: string };
  etisHref: string;
}

export interface IAdviceItem {
  id: string;
  title: string;
  href: string;
  fileKind: 'pdf' | 'video' | 'article';
}

export interface IAboutBlock {
  type: 'heading' | 'paragraph';
  text: string;
}

export interface IAboutPage {
  blocks: IAboutBlock[];
}

/* ==================== ОСТАВШИЕСЯ РАЗДЕЛЫ REBORN ==================== */
export interface IFeedbackTab {
  label: string;
  href: string;
  active: boolean;
}

export interface IFeedbackComment {
  id: string;
  date: string;
  subject: string;
  body: string;
  tableHeaders?: string[];
  tableRows?: string[][];
}

export interface IFeedbackRatingCell {
  text: string;
  isLow: boolean;
  tooltip?: string;
}

export interface IFeedbackRatingDepartment {
  name: string;
  cells: IFeedbackRatingCell[];
}

export interface IFeedbackRatingGroup {
  facultyName: string;
  columns: string[];
  overallCells: IFeedbackRatingCell[];
  departments: IFeedbackRatingDepartment[];
}

export interface IFeedbackPage {
  activeTab: 'comments' | 'rating' | 'other';
  tabs: IFeedbackTab[];
  comments: IFeedbackComment[];
  ratingTitle?: string;
  ratingGroups: IFeedbackRatingGroup[];
  notice?: string;
}

export interface IBlankFormItem {
  id: string;
  title: string;
  href: string;
  fileType: 'word' | 'excel' | 'pdf';
  extensions: { label: string; href: string }[];
}

export interface IBlankFormSection {
  id: string;
  title: string;
  items: IBlankFormItem[];
}

export interface IBlankFormsPage {
  sections: IBlankFormSection[];
}

export interface IEduCompetencyGroup {
  id: string;
  title: string;
  items: string[];
  paragraphs: string[];
}

export interface IEduStandardPage {
  majorName: string;
  pdfLabel?: string;
  pdfHref?: string;
  groups: IEduCompetencyGroup[];
}

export interface IPortfolioSection {
  id: string;
  key: string;
  title: string;
  count: number;
  headers: string[];
  rows: { text: string; href?: string; isDownload?: boolean }[][];
  emptyText?: string;
}

export interface IPortfolioPage {
  heading: string;
  sections: IPortfolioSection[];
}

export interface ISpecialSurveyItem {
  id: string;
  title: string;
  status: 'active_radio' | 'active_text' | 'completed';
  completedDate?: string;
  results?: { question: string; answer: string }[];
  formAction?: string;
  meta?: Record<string, string>;
  usesQueStr?: boolean;
  canReject?: boolean;
  questions?: IQuestionnaireQuestion[];
  textareaName?: string;
  textareaLabel?: string;
  commentFieldName?: string;
  submitLabel?: string;
}

export interface ISpecialSurveysPage {
  warnings: string[];
  introTitle?: string;
  introBody?: string;
  surveys: ISpecialSurveyItem[];
}

export interface ITeacherStatsPage {
  title: string;
  headers: string[];
  rows: string[][];
  footnotes: string[];
}

export interface ITeachPlanCalendarEvent {
  dateRange?: string;
  desc: string;
}

export interface ITeachPlanCalendarTerm {
  title: string;
  events: ITeachPlanCalendarEvent[];
}

export interface ITeachPlanFormField {
  name: string;
  type: 'checkbox' | 'radio' | 'select' | 'hidden' | 'text';
  value: string;
  checked?: boolean;
  label?: string;
  options?: { value: string; label: string; selected?: boolean }[];
}

export interface ITeachPlanExtraData {
  mode: string;
  evalPlanHref?: string;
  planNumber?: string;
  calendarTerms?: ITeachPlanCalendarTerm[];
  fclTitle?: string;
  fclPdfHref?: string;
  fclRules?: string[];
  fclVotingStatus?: string;
  fclVotingClosed?: boolean;
  eblNotice?: string;
  tables?: { title?: string; headers: string[]; rows: GenericTableCell[][] }[];
  formAction?: string;
  formFields?: ITeachPlanFormField[];
  submitLabel?: string;
}

export interface IMarksRatingRow {
  group: string;
  valueText: string;
  currentRank?: number;
  totalCount?: number;
  percentile?: number;
}

export interface IMarksRatingPage {
  terms: { label: string; term?: string; active: boolean }[];
  rows: IMarksRatingRow[];
  noticeLines: string[];
  blocks: GenericPageBlock[];
}

export interface IMarksDiplomaRow {
  subject: string;
  grade: string;
  hours?: string;
  tone: 'g5' | 'g4' | 'g3' | 'g2' | 'pass' | 'unknown';
}

export interface IMarksDiplomaPage {
  rows: IMarksDiplomaRow[];
  gpa: number;
  hasDebts: boolean;
  gradedCount: number;
  fiveCount: number;
  fourCount: number;
  threeCount: number;
  passCount: number;
  fivePercent: number;
  redDiplomaEligible: boolean;
  noticeLines: string[];
  blocks: GenericPageBlock[];
}
