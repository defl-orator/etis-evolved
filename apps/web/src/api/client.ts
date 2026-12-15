import type {
  GenericEtisPage,
  IAboutPage,
  IAbsencesPage,
  IAdviceItem,
  IBlankFormsPage,
  ICertificatesPage,
  IContractDetailPage,
  IContractsPage,
  IEduStandardPage,
  IElectronicResourcesPage,
  IFeedbackPage,
  IGuestAudience,
  IGuestFaculty,
  IGuestGroup,
  IGuestTeacher,
  ILibraryPage,
  IMarksDiplomaPage,
  IMarksRatingPage,
  IMessage,
  IMessagesPage,
  IOrderItem,
  IPeSlotsPage,
  IPersonalRecord,
  IPointUpdate,
  IPortfolioPage,
  IQuestionnaireForm,
  IQuestionnaireLink,
  ISemesterHistory,
  ISessionMarks,
  ISpecialSurveysPage,
  ISubjectDetailPage,
  ITeachPlanExtraData,
  ITeachPlanSemester,
  ITeachersPage,
  ITeacherStatsPage,
  ITimeTable,
  IVisitsJournalPage,
  IVisitsPairPage,
  StudentInfo,
} from '@etis-pwa/core';

const API_BASE = import.meta.env.VITE_API_URL ?? '';

export class UnauthorizedError extends Error {
  constructor(message = 'Сессия ЕТИС истекла') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

type UnauthorizedListener = (reason: string) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();
let lastApiActivityAt = Date.now();

export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export function triggerReauthPrompt(reason = 'Сессия ЕТИС истекла'): void {
  for (const listener of unauthorizedListeners) {
    listener(reason);
  }
}

export function getLastApiActivityAt(): number {
  return lastApiActivityAt;
}

export function getEtisFileUrl(rawUrl: string): string {
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    if (!rawUrl.includes('student.psu.ru')) return rawUrl;
  }
  return `${API_BASE}/api/file?url=${encodeURIComponent(rawUrl)}`;
}

async function parseJsonSafe<T>(res: Response): Promise<{ ok: boolean; data?: T; error?: string }> {
  const text = await res.text();
  if (!text.trim()) {
    throw new Error('Сервер API не отвечает (проверьте запуск бэкенда на порту 8787)');
  }
  try {
    return JSON.parse(text) as { ok: boolean; data?: T; error?: string };
  } catch {
    throw new Error('Некорректный ответ от сервера API');
  }
}

async function apiFetch<T>(
  path: string,
  init?: RequestInit,
  options?: { notifyOnUnauthorized?: boolean },
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const json = await parseJsonSafe<T>(res);
  if (res.status === 401) {
    const msg = json.error ?? 'Сессия ЕТИС истекла';
    if (options?.notifyOnUnauthorized !== false) {
      triggerReauthPrompt(msg);
    }
    throw new UnauthorizedError(msg);
  }
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? `HTTP ${res.status}`);
  }
  lastApiActivityAt = Date.now();
  return json.data as T;
}

export async function checkAuth(): Promise<{ student: StudentInfo } | null> {
  try {
    return await apiFetch<{ student: StudentInfo }>(
      '/api/auth/me',
      undefined,
      { notifyOnUnauthorized: false },
    );
  } catch (err) {
    if (err instanceof UnauthorizedError) return null;
    throw err;
  }
}

export async function keepAliveSession(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/auth/keepalive`, {
      method: 'POST',
      credentials: 'include',
    });
    if (res.status === 401) {
      return false;
    }
    if (res.ok) {
      lastApiActivityAt = Date.now();
      return true;
    }
    return true;
  } catch {
    return true;
  }
}

export async function login(
  username: string,
  password: string,
  stayLoggedIn = true,
): Promise<{ student: StudentInfo | null; stayLoggedIn?: boolean }> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, stayLoggedIn }),
  });
  const json = await parseJsonSafe<{ student: StudentInfo | null; stayLoggedIn?: boolean }>(res);
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? 'Неверный логин или пароль');
  }
  lastApiActivityAt = Date.now();
  return json.data ?? { student: null };
}

export async function fetchAutoReloginStatus(): Promise<{ enabled: boolean; supported: boolean }> {
  try {
    return await apiFetch<{ enabled: boolean; supported: boolean }>(
      '/api/auth/relogin',
      undefined,
      { notifyOnUnauthorized: false },
    );
  } catch {
    return { enabled: false, supported: false };
  }
}

export async function enableAutoRelogin(
  username: string,
  password: string,
): Promise<{ enabled: boolean }> {
  return apiFetch<{ enabled: boolean }>(
    '/api/auth/relogin',
    {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    },
    { notifyOnUnauthorized: false },
  );
}

export async function disableAutoRelogin(): Promise<{ enabled: boolean }> {
  return apiFetch<{ enabled: boolean }>(
    '/api/auth/relogin',
    { method: 'DELETE' },
    { notifyOnUnauthorized: false },
  );
}

export async function recoverPassword(email: string): Promise<{ message: string }> {
  return apiFetch<{ message: string }>(
    '/api/auth/recover',
    {
      method: 'POST',
      body: JSON.stringify({ email }),
    },
    { notifyOnUnauthorized: false },
  );
}

export async function logout(): Promise<void> {
  await fetch(`${API_BASE}/api/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  }).catch(() => {});
}

export function fetchLiveTimeTable(
  week?: number,
): Promise<{ timetable: ITimeTable; student: StudentInfo }> {
  const qs = week ? `?week=${week}` : '';
  return apiFetch<{ timetable: ITimeTable; student: StudentInfo }>(`/api/timetable${qs}`);
}

export function fetchLiveMarks(term?: number): Promise<ISessionMarks> {
  const qs = term ? `?term=${term}` : '';
  return apiFetch<ISessionMarks>(`/api/marks${qs}`);
}

export function fetchLiveMarksHistory(): Promise<ISemesterHistory[]> {
  return apiFetch<ISemesterHistory[]>('/api/marks/history');
}

export function fetchLivePointUpdates(url: string): Promise<IPointUpdate[]> {
  return apiFetch<IPointUpdate[]>(`/api/marks/updates?url=${encodeURIComponent(url)}`);
}

export function fetchLiveMarksRating(term?: number): Promise<IMarksRatingPage> {
  const qs = term ? `?term=${term}` : '';
  return apiFetch<IMarksRatingPage>(`/api/marks/rating${qs}`);
}

export function fetchLiveMarksDiploma(): Promise<IMarksDiplomaPage> {
  return apiFetch<IMarksDiplomaPage>('/api/marks/diploma');
}

export function fetchLiveTeachPlan(
  mode = 'short',
): Promise<{
  mode: string;
  semesters: ITeachPlanSemester[];
  extra?: ITeachPlanExtraData;
  generic: GenericEtisPage;
}> {
  return apiFetch(`/api/teach-plan?mode=${encodeURIComponent(mode)}`);
}

export function submitTeachPlanChoice(
  action: string,
  fields: Record<string, string>,
): Promise<{ saved: boolean }> {
  return apiFetch<{ saved: boolean }>('/api/teach-plan/submit', {
    method: 'POST',
    body: JSON.stringify({ action, fields }),
  });
}

export function fetchLiveMessagesPage(page?: number): Promise<IMessagesPage> {
  const qs = page ? `?page=${page}` : '';
  return apiFetch<IMessagesPage>(`/api/messages${qs}`);
}

export async function fetchLiveMessages(page?: number): Promise<IMessage[]> {
  const res = await fetchLiveMessagesPage(page);
  return res.items;
}

export function replyToTeacherMessage(
  answerID: string,
  content: string,
): Promise<{ sent: boolean }> {
  return apiFetch<{ sent: boolean }>('/api/messages/reply', {
    method: 'POST',
    body: JSON.stringify({ answerID, content }),
  });
}

export function fetchLiveAnnounces(): Promise<IMessage[]> {
  return apiFetch<IMessage[]>('/api/announces');
}

export function fetchLiveAbsences(term?: string): Promise<IAbsencesPage> {
  const qs = term ? `?term=${encodeURIComponent(term)}` : '';
  return apiFetch<IAbsencesPage>(`/api/absences${qs}`);
}

export function fetchPersonalRecords(): Promise<IPersonalRecord[]> {
  return apiFetch<IPersonalRecord[]>('/api/personal-records');
}

export function switchPersonalRecord(
  id: string,
): Promise<{ switched: boolean; student: StudentInfo | null }> {
  return apiFetch<{ switched: boolean; student: StudentInfo | null }>(
    '/api/personal-records/switch',
    {
      method: 'POST',
      body: JSON.stringify({ id }),
    },
  );
}

export function changeAccountPassword(
  oldPassword: string,
  newPassword: string,
): Promise<{ message: string }> {
  return apiFetch<{ message: string }>('/api/account/password', {
    method: 'POST',
    body: JSON.stringify({ oldPassword, newPassword }),
  });
}

export function changeAccountEmail(email: string): Promise<{ message: string }> {
  return apiFetch<{ message: string }>('/api/account/email', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function fetchGenericEtisPage(pageId: string, href?: string): Promise<GenericEtisPage> {
  const qs = href ? `?href=${encodeURIComponent(href)}` : '';
  return apiFetch<GenericEtisPage>(`/api/page/${encodeURIComponent(pageId)}${qs}`);
}

export function fetchSubjectDetails(href: string): Promise<ISubjectDetailPage> {
  return apiFetch<ISubjectDetailPage>(`/api/subject?href=${encodeURIComponent(href)}`);
}

export function fetchTeachers(): Promise<ITeachersPage> {
  return apiFetch<ITeachersPage>('/api/teachers');
}

export function fetchLibrary(
  mode: 'recommend' | 'catalog' | 'history' = 'recommend',
  q?: string,
): Promise<ILibraryPage> {
  const params = new URLSearchParams({ mode });
  if (q && q.trim()) params.set('q', q.trim());
  return apiFetch<ILibraryPage>(`/api/library?${params.toString()}`);
}

export function fetchElectronicResources(): Promise<IElectronicResourcesPage> {
  return apiFetch<IElectronicResourcesPage>('/api/electronic-resources');
}

export function fetchOrders(): Promise<IOrderItem[]> {
  return apiFetch<IOrderItem[]>('/api/orders');
}

export function fetchContracts(): Promise<IContractsPage> {
  return apiFetch<IContractsPage>('/api/contracts');
}

export function fetchContractDetail(href: string): Promise<IContractDetailPage> {
  return apiFetch<IContractDetailPage>(`/api/contracts?href=${encodeURIComponent(href)}`);
}

export function fetchVisitsJournal(): Promise<IVisitsJournalPage> {
  return apiFetch<IVisitsJournalPage>('/api/visits-journal');
}

export function fetchVisitsPair(href: string): Promise<IVisitsPairPage> {
  return apiFetch<IVisitsPairPage>(`/api/visits-journal?href=${encodeURIComponent(href)}`);
}

export function fetchAdvice(): Promise<IAdviceItem[]> {
  return apiFetch<IAdviceItem[]>('/api/advice');
}

export function fetchAbout(): Promise<IAboutPage> {
  return apiFetch<IAboutPage>('/api/about');
}

export function fetchFeedback(href?: string): Promise<IFeedbackPage> {
  const qs = href ? `?href=${encodeURIComponent(href)}` : '';
  return apiFetch<IFeedbackPage>(`/api/feedback${qs}`);
}

export function fetchBlankForms(): Promise<IBlankFormsPage> {
  return apiFetch<IBlankFormsPage>('/api/blank-forms');
}

export function fetchEduStandard(): Promise<IEduStandardPage> {
  return apiFetch<IEduStandardPage>('/api/edu-standard');
}

export function fetchPortfolio(): Promise<IPortfolioPage> {
  return apiFetch<IPortfolioPage>('/api/portfolio');
}

export function fetchSpecialSurveys(): Promise<ISpecialSurveysPage> {
  return apiFetch<ISpecialSurveysPage>('/api/special-surveys');
}

export function submitSpecialSurvey(
  fields: Record<string, string>,
  action?: string,
): Promise<ISpecialSurveysPage> {
  return apiFetch<ISpecialSurveysPage>('/api/special-surveys/submit', {
    method: 'POST',
    body: JSON.stringify({ fields, action }),
  });
}

export function fetchTeacherStats(href: string): Promise<ITeacherStatsPage> {
  return apiFetch<ITeacherStatsPage>(`/api/teacher-stats?href=${encodeURIComponent(href)}`);
}

/* ==================== СПРАВКИ, ФИЗКУЛЬТУРА, АНКЕТИРОВАНИЕ ==================== */
export function fetchCertificates(): Promise<ICertificatesPage> {
  return apiFetch<ICertificatesPage>('/api/certificates');
}

export function orderCertificate(payload: {
  certificateId: string;
  quantity: string;
  delivery?: string;
  place?: string;
  note?: string;
}): Promise<ICertificatesPage> {
  return apiFetch<ICertificatesPage>('/api/certificates/order', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getCertificateViewUrl(id: string): string {
  return `${API_BASE}/api/certificates/view?id=${encodeURIComponent(id)}`;
}

export function fetchPeSlots(): Promise<IPeSlotsPage> {
  return apiFetch<IPeSlotsPage>('/api/pe-slots');
}

export function savePeSlots(
  action: string | undefined,
  fields: Record<string, string>,
): Promise<IPeSlotsPage> {
  return apiFetch<IPeSlotsPage>('/api/pe-slots/save', {
    method: 'POST',
    body: JSON.stringify({ action, fields }),
  });
}

export function fetchQuestionnaires(): Promise<IQuestionnaireLink[]> {
  return apiFetch<IQuestionnaireLink[]>('/api/questionnaires');
}

export function fetchQuestionnaireForm(url: string): Promise<IQuestionnaireForm> {
  return apiFetch<IQuestionnaireForm>(`/api/questionnaires/form?url=${encodeURIComponent(url)}`);
}

export function submitQuestionnaire(
  fields: Record<string, string>,
  action?: string,
): Promise<{ submitted: boolean }> {
  return apiFetch<{ submitted: boolean }>('/api/questionnaires/submit', {
    method: 'POST',
    body: JSON.stringify({ fields, action }),
  });
}

/* ==================== ГОСТЕВОЙ ПОИСК РАСПИСАНИЯ (БЕЗ АВТОРИЗАЦИИ) ==================== */
export function fetchGuestFaculties(): Promise<IGuestFaculty[]> {
  return apiFetch<IGuestFaculty[]>('/api/guest/faculties', undefined, { notifyOnUnauthorized: false });
}

export function searchGuestGroups(query: string, facultyId?: string): Promise<IGuestGroup[]> {
  const qs = new URLSearchParams();
  if (query) qs.set('query', query);
  if (facultyId) qs.set('facultyId', facultyId);
  return apiFetch<IGuestGroup[]>(`/api/guest/groups?${qs.toString()}`, undefined, {
    notifyOnUnauthorized: false,
  });
}

export function searchGuestTeachers(query: string): Promise<IGuestTeacher[]> {
  return apiFetch<IGuestTeacher[]>(
    `/api/guest/teachers?query=${encodeURIComponent(query)}`,
    undefined,
    { notifyOnUnauthorized: false },
  );
}

export function searchGuestAudiences(query: string, building?: string): Promise<IGuestAudience[]> {
  const qs = new URLSearchParams();
  if (query) qs.set('query', query);
  if (building) qs.set('building', building);
  return apiFetch<IGuestAudience[]>(`/api/guest/audiences?${qs.toString()}`, undefined, {
    notifyOnUnauthorized: false,
  });
}

export function fetchGuestGroupTimetable(params: {
  groupId: string;
  facultyId?: string;
  course?: number;
  period?: number;
  year?: number;
  week?: number;
}): Promise<ITimeTable> {
  const qs = new URLSearchParams();
  qs.set('groupId', params.groupId);
  if (params.facultyId) qs.set('facultyId', params.facultyId);
  if (params.course) qs.set('course', String(params.course));
  if (params.period) qs.set('period', String(params.period));
  if (params.year) qs.set('year', String(params.year));
  if (params.week) qs.set('week', String(params.week));
  return apiFetch<ITimeTable>(`/api/guest/timetable/group?${qs.toString()}`, undefined, {
    notifyOnUnauthorized: false,
  });
}

export function fetchGuestTeacherTimetable(params: {
  teacherId: string;
  cathedraId?: string;
  week?: number;
}): Promise<ITimeTable> {
  const qs = new URLSearchParams();
  qs.set('teacherId', params.teacherId);
  if (params.cathedraId) qs.set('cathedraId', params.cathedraId);
  if (params.week) qs.set('week', String(params.week));
  return apiFetch<ITimeTable>(`/api/guest/timetable/teacher?${qs.toString()}`, undefined, {
    notifyOnUnauthorized: false,
  });
}

export function fetchGuestAudienceTimetable(audienceId: number, week = 1): Promise<ITimeTable> {
  return apiFetch<ITimeTable>(
    `/api/guest/timetable/audience?audienceId=${encodeURIComponent(String(audienceId))}&week=${week}`,
    undefined,
    { notifyOnUnauthorized: false },
  );
}

export async function fetchExternalIcs(url: string): Promise<string> {
  const res = await apiFetch<{ text: string }>(
    `/api/ics/fetch?url=${encodeURIComponent(url)}`,
    undefined,
    { notifyOnUnauthorized: false },
  );
  return res.text;
}

/* ==================== ПУБЛИЧНЫЙ КОНФИГ ВЕРСИЙ И ГЛОБАЛЬНЫХ УВЕДОМЛЕНИЙ (АДМИН-ПАНЕЛЬ) ==================== */
export interface AppVersionEntry {
  id: string;
  version: string;
  date: string;
  title?: string;
  notes: string;
}

export interface GlobalBroadcastNotification {
  id: string;
  title: string;
  subject?: string;
  body: string;
  type: 'info' | 'success' | 'warning' | 'error';
  icon?: string;
  targetUrl?: string;
  createdAt: number;
  active: boolean;
}

export interface AppPublicConfig {
  currentVersion: string;
  updatedAt: number;
  versions: AppVersionEntry[];
  notifications: GlobalBroadcastNotification[];
}

export function fetchPublicAppConfig(): Promise<AppPublicConfig> {
  return apiFetch<AppPublicConfig>('/api/public/app-config', undefined, {
    notifyOnUnauthorized: false,
  });
}

export async function verifyAdminAccess(adminKey: string): Promise<boolean> {
  try {
    const res = await apiFetch<{ isAdmin: boolean }>(
      '/api/admin/verify',
      {
        method: 'GET',
        headers: {
          'X-Admin-Key': adminKey,
        },
      },
      { notifyOnUnauthorized: false },
    );
    return Boolean(res?.isAdmin);
  } catch {
    return false;
  }
}

export function saveAdminAppConfig(
  adminKey: string,
  config: AppPublicConfig,
): Promise<AppPublicConfig> {
  return apiFetch<AppPublicConfig>(
    '/api/admin/app-config',
    {
      method: 'PUT',
      headers: {
        'X-Admin-Key': adminKey,
      },
      body: JSON.stringify(config),
    },
    { notifyOnUnauthorized: false },
  );
}

/* ==================== УДАЛЁННЫЙ MCP-СЕРВЕР ДЛЯ ИИ-АГЕНТОВ ==================== */
export interface McpTokenStatus {
  exists: boolean;
  maskedToken?: string;
  studentName?: string;
  createdAt?: number;
  lastUsedAt?: number | null;
  autoRelogin?: boolean;
}

export interface McpTokenCreated {
  token: string;
  maskedToken: string;
  studentName: string;
  createdAt: number;
  autoRelogin?: boolean;
}

export function fetchMcpTokenStatus(): Promise<McpTokenStatus> {
  return apiFetch<McpTokenStatus>('/api/mcp/token', undefined, {
    notifyOnUnauthorized: false,
  });
}

export function createMcpToken(opts?: {
  autoRelogin?: boolean;
  login?: string;
  password?: string;
}): Promise<McpTokenCreated> {
  return apiFetch<McpTokenCreated>('/api/mcp/token', {
    method: 'POST',
    ...(opts ? { body: JSON.stringify(opts) } : {}),
  });
}

export function syncMcpToken(): Promise<{ synced: boolean; updatedAt: number }> {
  return apiFetch<{ synced: boolean; updatedAt: number }>('/api/mcp/token/sync', {
    method: 'POST',
  });
}

export function revokeMcpToken(): Promise<{ revoked: boolean }> {
  return apiFetch<{ revoked: boolean }>(
    '/api/mcp/token',
    { method: 'DELETE' },
    { notifyOnUnauthorized: false },
  );
}

export interface CrashReportEntry {
  id: string;
  kind: 'react' | 'runtime' | 'promise' | 'nav';
  message: string;
  stack?: string;
  componentStack?: string;
  buildTime?: string;
  count: number;
  firstSeen: number;
  lastSeen: number;
  routes: string[];
  platforms: string[];
}

export function fetchAdminCrashes(adminKey: string): Promise<CrashReportEntry[]> {
  return apiFetch<CrashReportEntry[]>(
    '/api/admin/crashes',
    { headers: { 'X-Admin-Key': adminKey } },
    { notifyOnUnauthorized: false },
  );
}

export function deleteAdminCrash(adminKey: string, id?: string): Promise<CrashReportEntry[]> {
  const path = id ? `/api/admin/crashes/${encodeURIComponent(id)}` : '/api/admin/crashes';
  return apiFetch<CrashReportEntry[]>(
    path,
    { method: 'DELETE', headers: { 'X-Admin-Key': adminKey } },
    { notifyOnUnauthorized: false },
  );
}

export interface UnknownTabSubTab {
  title: string;
  href: string;
}

export interface UnknownTabEntry {
  id: string;
  href: string;
  title: string;
  sampleRawHrefs: string[];
  count: number;
  firstSeen: number;
  lastSeen: number;
  platforms: string[];
  buildTime?: string;
  hasHtml: boolean;
  htmlSize?: number;
  truncated?: boolean;
  pageTitle?: string;
  headings?: string[];
  subTabs?: UnknownTabSubTab[];
  tablesCount?: number;
  formsCount?: number;
  capturedAt?: number;
  captureError?: string;
}

export interface UnknownTabHtmlResponse {
  id: string;
  href: string;
  title: string;
  html: string;
  htmlSize: number;
  truncated: boolean;
  capturedAt: number | null;
}

export function fetchAdminUnknownTabs(adminKey: string): Promise<UnknownTabEntry[]> {
  return apiFetch<UnknownTabEntry[]>(
    '/api/admin/unknown-tabs',
    { headers: { 'X-Admin-Key': adminKey } },
    { notifyOnUnauthorized: false },
  );
}

export function fetchAdminUnknownTabHtml(
  adminKey: string,
  id: string,
): Promise<UnknownTabHtmlResponse> {
  return apiFetch<UnknownTabHtmlResponse>(
    `/api/admin/unknown-tabs/${encodeURIComponent(id)}/html`,
    { headers: { 'X-Admin-Key': adminKey } },
    { notifyOnUnauthorized: false },
  );
}

export function deleteAdminUnknownTab(adminKey: string, id?: string): Promise<UnknownTabEntry[]> {
  const path = id ? `/api/admin/unknown-tabs/${encodeURIComponent(id)}` : '/api/admin/unknown-tabs';
  return apiFetch<UnknownTabEntry[]>(
    path,
    { method: 'DELETE', headers: { 'X-Admin-Key': adminKey } },
    { notifyOnUnauthorized: false },
  );
}

export interface AdminUsageStats {
  onlineNow: number;
  landingOpensTotal: number;
  landingOpensUnique: number;
  pwaInstalls: number;
  uniqueUsers: number;
  updatedAt: number;
}

export function fetchAdminStats(adminKey: string): Promise<AdminUsageStats> {
  return apiFetch<AdminUsageStats>(
    '/api/admin/stats',
    { headers: { 'X-Admin-Key': adminKey } },
    { notifyOnUnauthorized: false },
  );
}

export interface AdminCloudflareLimits {
  configured: boolean;
  fetchedAt: number;
  resetAtUtc: string;
  periodDateUtc: string;
  error?: string;
  workers: {
    requests: number;
    requestsLimit: number;
    errors: number;
    subrequests: number;
    cpuP50Ms: number | null;
    cpuP99Ms: number | null;
    cpuLimitMs: number;
  };
  kv: {
    reads: number;
    readsLimit: number;
    writes: number;
    writesLimit: number;
    deletes: number;
    deletesLimit: number;
    lists: number;
    listsLimit: number;
    storageBytes: number;
    storageLimitBytes: number;
    keyCount: number;
  };
}

export function fetchAdminCloudflareLimits(
  adminKey: string,
  forceRefresh = false,
): Promise<AdminCloudflareLimits> {
  return apiFetch<AdminCloudflareLimits>(
    `/api/admin/cf-limits${forceRefresh ? '?refresh=1' : ''}`,
    { headers: { 'X-Admin-Key': adminKey } },
    { notifyOnUnauthorized: false },
  );
}

export async function translateTextsBatch(
  targetLang: 'en' | 'es' | 'zh' | 'ar',
  texts: string[],
): Promise<Record<string, string>> {
  if (texts.length === 0) return {};
  const CHUNK_SIZE = 15;
  const merged: Record<string, string> = {};
  for (let i = 0; i < texts.length; i += CHUNK_SIZE) {
    const chunk = texts.slice(i, i + CHUNK_SIZE);
    const data = await apiFetch<{ translations: Record<string, string> }>(
      '/api/translate',
      {
        method: 'POST',
        body: JSON.stringify({ targetLang, texts: chunk }),
      },
      { notifyOnUnauthorized: false },
    );
    if (data.translations) {
      Object.assign(merged, data.translations);
    }
  }
  return merged;
}

export interface TelegramBotStatus {
  connected: boolean;
  botUsername: string;
  remindersCount: number;
}

export interface TelegramReminderPayload {
  id: string;
  fireAt: number;
  dueLabel: string;
  subject: string;
  text: string;
  isPairReminder?: boolean;
}

export async function fetchTelegramBotStatus(): Promise<TelegramBotStatus> {
  try {
    return await apiFetch<TelegramBotStatus>('/api/tg/status', undefined, {
      notifyOnUnauthorized: false,
    });
  } catch {
    return { connected: false, botUsername: 'etisevolved_app', remindersCount: 0 };
  }
}

export async function syncTelegramReminders(
  reminders: TelegramReminderPayload[],
): Promise<{ connected: boolean; synced: number }> {
  try {
    return await apiFetch<{ connected: boolean; synced: number }>(
      '/api/tg/reminders',
      {
        method: 'PUT',
        body: JSON.stringify({ reminders }),
      },
      { notifyOnUnauthorized: false },
    );
  } catch {
    return { connected: false, synced: 0 };
  }
}

export interface TelegramConsultationPayload {
  teacher: string;
  department: string;
  schedule: string;
  room: string;
  tabName?: string;
  note?: string;
}

export async function syncTelegramConsultations(
  consultations: TelegramConsultationPayload[],
): Promise<{ connected: boolean; synced: number }> {
  try {
    return await apiFetch<{ connected: boolean; synced: number }>(
      '/api/tg/consultations',
      {
        method: 'PUT',
        body: JSON.stringify({ consultations }),
      },
      { notifyOnUnauthorized: false },
    );
  } catch {
    return { connected: false, synced: 0 };
  }
}
