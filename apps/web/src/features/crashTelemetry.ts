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

function isBenignNoise(message: string): boolean {
  const m = message.toLowerCase();
  return (
    !m ||
    m.includes('resizeobserver loop') ||
    m.includes('script error.') ||
    m.includes('aborterror') ||
    m.includes('loading chunk') ||
    m.includes('non-error promise rejection captured') ||
    m.includes('chrome-extension://') ||
    m.includes('moz-extension://')
  );
}

export function reportCrash(payload: {
  kind: 'react' | 'runtime' | 'promise';
  message: string;
  stack?: string;
  componentStack?: string;
}): void {
  if (typeof window === 'undefined') return;
  if (!isCrashReportsEnabled()) return;

  const cleanMessage = sanitizeText(payload.message || 'Unknown error', 400);
  if (isBenignNoise(cleanMessage)) return;

  const cleanStack = payload.stack ? sanitizeText(payload.stack, 2400) : undefined;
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
