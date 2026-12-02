import type {
  GenericEtisPage,
  GenericPageBlock,
  IAbsenceItem,
  IMessage,
  ISemesterHistory,
  ISessionMarks,
  ITeachPlanSemester,
  ITimeTable,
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
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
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
): Promise<{ student: StudentInfo | null }> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const json = await parseJsonSafe<{ student: StudentInfo | null }>(res);
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? 'Неверный логин или пароль');
  }
  lastApiActivityAt = Date.now();
  return json.data ?? { student: null };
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

export function fetchLiveMarksRating(
  term?: number,
): Promise<{ blocks: GenericPageBlock[]; semestersCount: number; currentSession: number }> {
  const qs = term ? `?term=${term}` : '';
  return apiFetch(`/api/marks/rating${qs}`);
}

export function fetchLiveMarksDiploma(): Promise<{
  blocks: GenericPageBlock[];
  semestersCount: number;
  currentSession: number;
}> {
  return apiFetch('/api/marks/diploma');
}

export function fetchLiveTeachPlan(
  mode = 'short',
): Promise<{ mode: string; semesters: ITeachPlanSemester[]; generic: GenericEtisPage }> {
  return apiFetch(`/api/teach-plan?mode=${encodeURIComponent(mode)}`);
}

export function fetchLiveMessages(): Promise<IMessage[]> {
  return apiFetch<IMessage[]>('/api/messages');
}

export function fetchLiveAnnounces(): Promise<IMessage[]> {
  return apiFetch<IMessage[]>('/api/announces');
}

export function fetchLiveAbsences(): Promise<IAbsenceItem[]> {
  return apiFetch<IAbsenceItem[]>('/api/absences');
}

export function fetchGenericEtisPage(pageId: string, href?: string): Promise<GenericEtisPage> {
  const qs = href ? `?href=${encodeURIComponent(href)}` : '';
  return apiFetch<GenericEtisPage>(`/api/page/${encodeURIComponent(pageId)}${qs}`);
}
