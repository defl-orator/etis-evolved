export interface PushToast {
  id: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  icon?: string;
}

type PushListener = (toast: PushToast) => void;
const listeners = new Set<PushListener>();

export function subscribePush(listener: PushListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSystemNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestSystemNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function sendSystemNotification(
  title: string,
  body?: string,
  tag?: string,
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const opts: NotificationOptions = {
    body: body || undefined,
    icon: '/pwa-icon-192.png',
    badge: '/pwa-icon-192.png',
    tag: tag || undefined,
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, opts);
        return true;
      }
    }
  } catch {
    // fallback к прямому Notification API
  }

  try {
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

export function emitPush(
  title: string,
  subtitle?: string,
  kind: PushToast['kind'] = 'info',
  extra?: { eyebrow?: string; icon?: PushToast['icon']; system?: boolean; tag?: string },
): void {
  const toast: PushToast = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    eyebrow: extra?.eyebrow,
    title,
    subtitle,
    kind,
    icon: extra?.icon,
  };
  for (const fn of listeners) fn(toast);

  if (extra?.system) {
    void sendSystemNotification(title, subtitle, extra.tag);
  }
}
