export interface PushToast {
  id: string;
  title: string;
  subtitle?: string;
  kind: 'info' | 'success' | 'warning' | 'error';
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
): void {
  const toast: PushToast = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    subtitle,
    kind,
  };
  for (const fn of listeners) fn(toast);
}
