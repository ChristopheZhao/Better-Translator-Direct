import { normalizeLineEndings } from "./text.js";

export const TRANSLATION_CACHE_STORAGE_KEY = "betterTranslatorDirect.translationCache.v1";

const textEncoder = new TextEncoder();

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(text));
  return toHex(digest);
}

export async function createTranslationCacheKey({
  providerId,
  model,
  sourceLang,
  targetLang,
  promptVersion,
  text
}) {
  const normalizedText = normalizeLineEndings(text).trim();
  const payload = JSON.stringify([
    providerId,
    model,
    sourceLang,
    targetLang,
    promptVersion,
    normalizedText
  ]);

  return `bt:v1:${await sha256(payload)}`;
}

async function loadCacheStore() {
  const stored = await chrome.storage.local.get(TRANSLATION_CACHE_STORAGE_KEY);
  const store = stored[TRANSLATION_CACHE_STORAGE_KEY];
  return store && typeof store === "object" && !Array.isArray(store) ? store : {};
}

async function saveCacheStore(store) {
  await chrome.storage.local.set({ [TRANSLATION_CACHE_STORAGE_KEY]: store });
}

export async function getCachedTranslation(cacheParams, settings) {
  if (!settings.cache.enabled) {
    return null;
  }

  const key = await createTranslationCacheKey(cacheParams);
  const store = await loadCacheStore();
  const entry = store[key];

  if (!entry) {
    return null;
  }

  return {
    key,
    ...entry
  };
}

export async function saveCachedTranslation(cacheParams, settings, translatedText, usage) {
  if (!settings.cache.enabled) {
    return null;
  }

  const key = await createTranslationCacheKey(cacheParams);
  const store = await loadCacheStore();
  store[key] = {
    translatedText,
    usage: usage || null,
    providerId: cacheParams.providerId,
    model: cacheParams.model,
    sourceLang: cacheParams.sourceLang,
    targetLang: cacheParams.targetLang,
    promptVersion: cacheParams.promptVersion,
    createdAt: Date.now()
  };

  const maxEntries = settings.cache.maxEntries;
  const entries = Object.entries(store);
  if (entries.length > maxEntries) {
    entries
      .sort(([, a], [, b]) => (a.createdAt || 0) - (b.createdAt || 0))
      .slice(0, entries.length - maxEntries)
      .forEach(([oldKey]) => {
        delete store[oldKey];
      });
  }

  await saveCacheStore(store);
  return key;
}

export async function getTranslationCacheStats() {
  const store = await loadCacheStore();
  const entries = Object.values(store);
  const createdTimes = entries
    .map((entry) => Number(entry?.createdAt))
    .filter((createdAt) => Number.isFinite(createdAt));

  return {
    entryCount: entries.length,
    approximateBytes: JSON.stringify(store).length,
    oldestCreatedAt: createdTimes.length ? Math.min(...createdTimes) : null,
    newestCreatedAt: createdTimes.length ? Math.max(...createdTimes) : null
  };
}

export async function clearTranslationCache() {
  await saveCacheStore({});
  return getTranslationCacheStats();
}
