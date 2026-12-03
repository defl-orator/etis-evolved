export interface PushToast {
  id: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  icon?: 'calendar';
}

type PushListener = (toast: PushToast) => void;
const listeners = new Set<PushListener>();

export function subscribePush(listener: PushListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitPush(
  title: string,
  subtitle?: string,
  kind: PushToast['kind'] = 'info',
  extra?: { eyebrow?: string; icon?: PushToast['icon'] },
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
}
