/**
 * Полноценный оффлайн-кэш разделов ЕТИС в localStorage (по архитектуре ETIS-mobile smartCache).
 * Кэширует недели расписания, оценки, историю сессий, учебный план, объявления, сообщения и пропуски.
 */

const CACHE_PREFIX = 'etis_evolved_cache_v1:';

interface CacheEnvelope<T> {
  updatedAt: number;
  data: T;
}

export function readOfflineCache<T>(key: string): { data: T; updatedAt: number } | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (parsed && typeof parsed.updatedAt === 'number' && parsed.data !== undefined) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeOfflineCache<T>(key: string, data: T): void {
  try {
    const envelope: CacheEnvelope<T> = {
      updatedAt: Date.now(),
      data,
    };
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(envelope));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Выполняет сетевой запрос с автоматической записью в оффлайн-кэш
 * и прозрачным откатом на кэшированные данные при отсутствии сети.
 */
export async function fetchWithOfflineCache<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  try {
    const data = await fetcher();
    writeOfflineCache(cacheKey, data);
    return data;
  } catch (err) {
    const cached = readOfflineCache<T>(cacheKey);
    if (cached) return cached.data;
    throw err;
  }
}

export function clearWeekOfflineCache(): void {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`${CACHE_PREFIX}week:`)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch {
    // ignore
  }
}

export function clearAllOfflineCache(): void {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(CACHE_PREFIX) || k === 'etis_evolved_week_cache_v1')) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch {
    // ignore
  }
}

export function getOfflineCacheStats(): { entries: number; sizeKb: number; lastUpdatedAt: number | null } {
  let entries = 0;
  let bytes = 0;
  let lastUpdatedAt: number | null = null;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || (!k.startsWith(CACHE_PREFIX) && k !== 'etis_evolved_week_cache_v1')) continue;
      const val = localStorage.getItem(k);
      if (!val) continue;
      entries += 1;
      bytes += val.length * 2;
      if (k.startsWith(CACHE_PREFIX)) {
        try {
          const parsed = JSON.parse(val) as { updatedAt?: number };
          if (parsed.updatedAt && (!lastUpdatedAt || parsed.updatedAt > lastUpdatedAt)) {
            lastUpdatedAt = parsed.updatedAt;
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
  return { entries, sizeKb: Math.round((bytes / 1024) * 10) / 10, lastUpdatedAt };
}
