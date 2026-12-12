const STORAGE_KEY = 'etis_evolved_local_v1';
const API_BASE = import.meta.env.VITE_API_URL ?? '';

const sentFingerprints = new Set<string>();
let windowTimestamps: number[] = [];

export function isCrashReportsEnabled(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as { settings?: { crashReportsEnabled?: boolean } };
    return parsed.settings?.crashReportsEnabled !== false;
  } catch {
    return true;
  }
}

function sanitizeText(input: string, maxLen: number): string {
  return input
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/([?&](?:token|key|pass|password|session|cookie)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/https?:\/\/[^/\s]+/gi, '')
    .trim()
    .slice(0, maxLen);
}

function detectPlatformSummary(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = navigator.userAgent || '';
  const os = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Mac/i.test(navigator.platform || ua)
        ? 'macOS'
        : /Win/i.test(navigator.platform || ua)
          ? 'Windows'
          : 'Linux';
  const browser = /Firefox/i.test(ua)
    ? 'Firefox'
    : /Edg/i.test(ua)
      ? 'Edge'
      : /YaBrowser/i.test(ua)
        ? 'Yandex'
        : /Chrome|CriOS/i.test(ua)
          ? 'Chrome'
          : 'Safari';
  const w = typeof window !== 'undefined' ? window.innerWidth : 0;
  const h = typeof window !== 'undefined' ? window.innerHeight : 0;
  return `${os} · ${browser}${w && h ? ` · ${w}×${h}` : ''}`;
}

const CHUNK_RELOAD_KEY = 'etis_chunk_reload_at_v1';

export function isChunkLoadError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message ?? '')
          : '';
  const m = msg.toLowerCase();
  return (
    m.includes('importing a module script failed') ||
    m.includes('failed to fetch dynamically imported module') ||
    m.includes('error loading dynamically imported module') ||
    m.includes('loading chunk') ||
    m.includes('chunkloaderror')
  );
}

/**
 * Автоматически перезагружает вкладку один раз (не чаще раза в 15 сек),
 * если после нового деплоя браузер попытался загрузить удалённый старый JS-чанк.
 */
export function tryRecoverFromChunkError(): boolean {
  if (typeof window === 'undefined' || !navigator.onLine) return false;
  try {
    const prev = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0') || 0;
    const now = Date.now();
    if (now - prev < 15_000) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

function isBenignNoise(message: string, stack?: string): boolean {
  const m = message.toLowerCase();
  const s = (stack ?? '').toLowerCase();
  return (
    !m ||
    m.includes('resizeobserver loop') ||
    m.includes('script error.') ||
    m.includes('aborterror') ||
    m.includes('loading chunk') ||
    m.includes('importing a module script failed') ||
    m.includes('failed to fetch dynamically imported module') ||
    m.includes('error loading dynamically imported module') ||
    m.includes('chunkloaderror') ||
    m.includes('non-error promise rejection captured') ||
    m.includes('chrome-extension://') ||
    m.includes('moz-extension://') ||
    s.includes('wrsparams') ||
    s.includes('registersw.js') ||
    s.includes('serviceworker.register')
  );
}

export function reportCrash(payload: {
  kind: 'react' | 'runtime' | 'promise' | 'nav';
  message: string;
  stack?: string;
  componentStack?: string;
}): void {
  if (typeof window === 'undefined') return;
  if (!isCrashReportsEnabled()) return;

  const cleanMessage = sanitizeText(payload.message || 'Unknown error', 400);
  const cleanStack = payload.stack ? sanitizeText(payload.stack, 2400) : undefined;
  if (isBenignNoise(cleanMessage, cleanStack)) return;
  const cleanCompStack = payload.componentStack
    ? sanitizeText(payload.componentStack, 1200)
    : undefined;

  const topFrame = (cleanStack ?? '').split('\n')[0] ?? '';
  const fp = `${payload.kind}|${cleanMessage.slice(0, 120)}|${topFrame.slice(0, 80)}`;
  if (sentFingerprints.has(fp)) return;

  const now = Date.now();
  windowTimestamps = windowTimestamps.filter((ts) => now - ts < 60_000);
  if (windowTimestamps.length >= 6) return;

  sentFingerprints.add(fp);
  windowTimestamps.push(now);

  const body = JSON.stringify({
    kind: payload.kind,
    message: cleanMessage,
    stack: cleanStack,
    componentStack: cleanCompStack,
    route: window.location.pathname || '/app',
    platform: detectPlatformSummary(),
    buildTime: typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : undefined,
  });

  try {
    void fetch(`${API_BASE}/api/telemetry/crash`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // never throw from telemetry
  }
}

let listenersInstalled = false;

export function initGlobalCrashListeners(): void {
  if (typeof window === 'undefined' || listenersInstalled) return;
  listenersInstalled = true;

  window.addEventListener('error', (event) => {
    const err = event.error as Error | undefined;
    const msg = err?.message || event.message || '';
    if (!msg) return;
    reportCrash({
      kind: 'runtime',
      message: msg,
      stack: err?.stack || (event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined),
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    if (reason && typeof reason === 'object' && 'name' in reason && (reason as { name?: string }).name === 'AbortError') {
      return;
    }
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    const stack = reason instanceof Error ? reason.stack : undefined;
    reportCrash({
      kind: 'promise',
      message: msg,
      stack,
    });
  });
}

let presenceInstalled = false;

function sendTelemetryEvent(body: {
  type: 'heartbeat' | 'pwa_install' | 'app_visit';
  sid?: string;
}): void {
  try {
    void fetch(`${API_BASE}/api/telemetry/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export function initPresenceAndStats(): void {
  if (typeof window === 'undefined' || presenceInstalled) return;
  presenceInstalled = true;

  let sid = '';
  try {
    sid = sessionStorage.getItem('etis_evolved_sid') ?? '';
    if (!sid) {
      sid = Math.random().toString(36).slice(2, 12);
      sessionStorage.setItem('etis_evolved_sid', sid);
    }
  } catch {
    sid = Math.random().toString(36).slice(2, 12);
  }

  // Первый визит в /app/
  try {
    if (!localStorage.getItem('etis_evolved_app_visited_v1')) {
      localStorage.setItem('etis_evolved_app_visited_v1', '1');
      sendTelemetryEvent({ type: 'app_visit' });
    }
  } catch {
    // ignore
  }

  // Реальная установка PWA (standalone-режим или событие appinstalled)
  const recordPwaInstall = () => {
    try {
      if (localStorage.getItem('etis_evolved_pwa_installed_v1')) return;
      localStorage.setItem('etis_evolved_pwa_installed_v1', '1');
      sendTelemetryEvent({ type: 'pwa_install' });
    } catch {
      // ignore
    }
  };
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean((navigator as { standalone?: boolean }).standalone);
  if (isStandalone) {
    recordPwaInstall();
  }
  window.addEventListener('appinstalled', recordPwaInstall);

  // Heartbeat онлайна каждые 2.5 минуты, пока вкладка активна
  let lastBeat = 0;
  const beat = () => {
    if (document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastBeat < 90_000) return;
    lastBeat = now;
    sendTelemetryEvent({ type: 'heartbeat', sid });
  };

  beat();
  window.setInterval(beat, 150_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') beat();
  });
}

const REPORTED_NAV_KEY = 'etis_reported_nav_links_v2';

export function reportUnknownNavLinks(
  links: Array<{ title: string; href: string; rawHref?: string }>,
): void {
  if (typeof window === 'undefined' || !links.length) return;
  if (!isCrashReportsEnabled()) return;

  let reported: string[] = [];
  try {
    const raw = localStorage.getItem(REPORTED_NAV_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) reported = parsed.map(String);
    }
  } catch {
    reported = [];
  }
  const reportedSet = new Set(reported);
  let changed = false;
  const platform = detectPlatformSummary();
  const buildTime = typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : undefined;

  for (const link of links) {
    const cleanHref = link.href.split('?')[0].split('#')[0].trim();
    const cleanRawHref = (link.rawHref || link.href).trim();
    const cleanTitle = link.title.trim();
    if (!cleanHref || !cleanTitle) continue;
    const key = cleanHref.toLowerCase();
    if (reportedSet.has(key)) continue;

    reportedSet.add(key);
    changed = true;

    try {
      void fetch(`${API_BASE}/api/telemetry/unknown-tab`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: cleanTitle,
          href: cleanHref,
          rawHref: cleanRawHref,
          platform,
          buildTime,
        }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // never throw from telemetry
    }
  }

  if (changed) {
    try {
      localStorage.setItem(REPORTED_NAV_KEY, JSON.stringify(Array.from(reportedSet).slice(-100)));
    } catch {
      // ignore
    }
  }
}
