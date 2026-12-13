import type { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { sha256Hex, type WorkerBindings } from './kv.ts';

const SESSION_COOKIE = 'etis_session';
const TRANSLATE_MODEL = '@cf/meta/m2m100-1.2b';
const EDGE_CACHE_TTL_SEC = 60 * 60 * 24 * 180; // 180 дней

const SUPPORTED_LANGS: Record<string, string> = {
  en: 'english',
  es: 'spanish',
  zh: 'chinese',
  ar: 'arabic',
};

// Быстрый in-memory кэш внутри изолята Worker + Cloudflare Edge Cache API (0 записей в KV!)
const memTranslationCache = new Map<string, string>();
const MAX_MEM_CACHE = 4000;

function getEdgeCache(): Cache | null {
  try {
    const c = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
    return c ?? null;
  } catch {
    return null;
  }
}

function setMemCache(key: string, val: string): void {
  if (memTranslationCache.size >= MAX_MEM_CACHE) {
    const firstKey = memTranslationCache.keys().next().value;
    if (firstKey) memTranslationCache.delete(firstKey);
  }
  memTranslationCache.set(key, val);
}

function hasCyrillic(text: string): boolean {
  return /[а-яёА-ЯЁ]/.test(text);
}

function normalizeForTranslation(text: string): string {
  return text
    .replace(/\bЕТИС\b/gi, 'ETIS')
    .replace(/\bПГНИУ\b/gi, 'PSU');
}

async function translateSingleText(
  text: string,
  targetLang: string,
  m2mLang: string,
  env: WorkerBindings | undefined,
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return text;
  const prepped = normalizeForTranslation(trimmed);
  if (!hasCyrillic(prepped)) return prepped;

  const hash = (await sha256Hex(`${targetLang}|${prepped}`)).slice(0, 32);
  const cacheKey = `tr:v2:${targetLang}:${hash}`;

  const fromMem = memTranslationCache.get(cacheKey);
  if (fromMem) return fromMem;

  const edgeCache = getEdgeCache();
  const edgeReq = edgeCache
    ? new Request(`https://tr-cache.etisevolved.internal/${encodeURIComponent(cacheKey)}`)
    : null;

  if (edgeCache && edgeReq) {
    try {
      const cachedRes = await edgeCache.match(edgeReq);
      if (cachedRes) {
        const cachedText = (await cachedRes.text()).trim();
        if (cachedText) {
          setMemCache(cacheKey, cachedText);
          return cachedText;
        }
      }
    } catch {
      // ignore Edge Cache read failure
    }
  }

  if (!env?.AI) {
    return prepped;
  }

  try {
    const raw = (await env.AI.run(TRANSLATE_MODEL, {
      text: prepped,
      source_lang: 'russian',
      target_lang: m2mLang,
    })) as { translated_text?: string } | null;

    const translated = raw?.translated_text?.trim();
    if (translated) {
      const cleaned = translated.replace(/\bЕТИС\b/gi, 'ETIS');
      setMemCache(cacheKey, cleaned);
      if (edgeCache && edgeReq) {
        await edgeCache
          .put(
            edgeReq,
            new Response(cleaned, {
              headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'Cache-Control': `public, max-age=${EDGE_CACHE_TTL_SEC}`,
              },
            }),
          )
          .catch(() => {});
      }
      return cleaned;
    }
  } catch {
    // fallback to original text on transient AI error
  }

  return prepped;
}

export function registerTranslateRoutes(app: Hono<{ Bindings: WorkerBindings }>) {
  app.post('/api/translate', async (c) => {
    const session = getCookie(c, SESSION_COOKIE);
    if (!session) {
      return c.json({ ok: false, error: 'Необходима авторизация' }, 401);
    }

    const body = await c.req
      .json<{ targetLang?: string; texts?: unknown }>()
      .catch(() => ({} as { targetLang?: string; texts?: unknown }));

    const targetLang = typeof body.targetLang === 'string' ? body.targetLang.trim().toLowerCase() : '';
    const m2mLang = SUPPORTED_LANGS[targetLang];
    if (!m2mLang) {
      return c.json({ ok: false, error: 'Неподдерживаемый язык перевода' }, 400);
    }

    if (!Array.isArray(body.texts) || body.texts.length === 0) {
      return c.json({ ok: true, data: { translations: {} } });
    }

    const uniqueTexts: string[] = [];
    const seen = new Set<string>();
    let totalChars = 0;

    for (const item of body.texts) {
      if (typeof item !== 'string') continue;
      const clean = item.trim().slice(0, 2000);
      if (!clean || seen.has(clean)) continue;
      // Максимум 15 строк за запрос, чтобы укладываться в лимит 50 subrequests (Edge Cache match + AI.run + put)
      if (uniqueTexts.length >= 15 || totalChars + clean.length > 15_000) break;
      seen.add(clean);
      uniqueTexts.push(clean);
      totalChars += clean.length;
    }

    const translations: Record<string, string> = {};
    // Не более 4 параллельных вызовов (лимит Cloudflare Workers — 6 одновременных соединений)
    const CONCURRENCY = 4;
    for (let i = 0; i < uniqueTexts.length; i += CONCURRENCY) {
      const slice = uniqueTexts.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        slice.map(async (txt) => [txt, await translateSingleText(txt, targetLang, m2mLang, c.env)] as const),
      );
      for (const [src, dst] of results) {
        translations[src] = dst;
      }
    }

    return c.json({
      ok: true,
      data: {
        targetLang,
        aiAvailable: Boolean(c.env?.AI),
        translations,
      },
    });
  });
}
