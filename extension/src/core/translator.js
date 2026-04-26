import {
  getActiveProvider,
  getProviderConfigurationIssue,
  isProviderConfigured,
  normalizeSettings,
  redactProvider
} from "./settings.js";
import {
  buildTextChunks,
  joinTranslatedChunks,
  normalizeLineEndings,
  replaceParagraphBreaks,
  restoreParagraphBreaks
} from "./text.js";
import { getCachedTranslation, saveCachedTranslation } from "./cache.js";
import { isRetryableProviderError, normalizeProviderErrorMessage } from "./errors.js";
import { translateWithProvider } from "../providers/index.js";

export const PROMPT_VERSION = "provider-switching-v6-literal-format-adapters";
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 500;

function normalizeErrorMessage(error) {
  return normalizeProviderErrorMessage(error);
}

function createChunkErrorText(chunk, errorMessage) {
  return [`[翻译失败：${errorMessage}]`, chunk].join("\n");
}

function shouldProtectFormattingTokens(provider) {
  return !["qwen-mt", "hunyuan-translation"].includes(provider.adapter);
}

async function runWithTimeout(fn, timeoutMs, parentSignal) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  function abortFromParent() {
    controller.abort();
  }

  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener("abort", abortFromParent, { once: true });
    }
  }

  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timeoutId);
    parentSignal?.removeEventListener("abort", abortFromParent);
  }
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runNext() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, runNext));
  return results;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function runProviderWithRetry(input, provider, settings, options = {}) {
  const maxAttempts = options.maxAttempts || DEFAULT_MAX_ATTEMPTS;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await runWithTimeout(
        (signal) => translateWithProvider(input, provider, { signal }),
        settings.timeoutMs,
        options.signal
      );

      return {
        ...result,
        attempts: attempt
      };
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isRetryableProviderError(error)) {
        throw error;
      }

      await sleep(retryDelayMs * (2 ** (attempt - 1)));
    }
  }

  throw lastError;
}

async function translateChunk(chunk, index, settings, provider, options = {}) {
  const cacheParams = {
    providerId: provider.id,
    model: provider.model,
    sourceLang: settings.sourceLang,
    targetLang: settings.targetLang,
    promptVersion: PROMPT_VERSION,
    text: chunk
  };

  const cached = await getCachedTranslation(cacheParams, settings);
  if (cached) {
    return {
      ok: true,
      index,
      cached: true,
      text: cached.translatedText,
      usage: cached.usage || null
    };
  }

  try {
    const protectFormattingTokens = shouldProtectFormattingTokens(provider);
    const input = {
      text: protectFormattingTokens ? replaceParagraphBreaks(chunk) : chunk,
      sourceLang: settings.sourceLang,
      targetLang: settings.targetLang,
      preserveFormatting: settings.preserveFormatting
    };

    const result = await runProviderWithRetry(input, provider, settings, options);
    const translatedText = (
      protectFormattingTokens ? restoreParagraphBreaks(result.text) : normalizeLineEndings(result.text)
    ).trim();

    await saveCachedTranslation(cacheParams, settings, translatedText, result.usage);

    return {
      ok: true,
      index,
      cached: false,
      text: translatedText,
      usage: result.usage || null,
      attempts: result.attempts || 1
    };
  } catch (error) {
    const errorMessage = normalizeErrorMessage(error);
    return {
      ok: false,
      index,
      cached: false,
      error: errorMessage,
      text: createChunkErrorText(chunk, errorMessage)
    };
  }
}

export async function translateText({ text, settings, signal, maxAttempts, retryDelayMs }) {
  const normalizedSettings = normalizeSettings(settings);
  const provider = getActiveProvider(normalizedSettings);
  const sourceText = normalizeLineEndings(text).trim();

  if (!sourceText) {
    throw new Error("没有可翻译的文本。");
  }

  if (!isProviderConfigured(provider)) {
    throw new Error(getProviderConfigurationIssue(provider));
  }

  const chunks = buildTextChunks(sourceText, normalizedSettings.chunkSize);
  const results = await mapWithConcurrency(
    chunks,
    normalizedSettings.concurrency,
    (chunk, index) => translateChunk(chunk, index, normalizedSettings, provider, {
      signal,
      maxAttempts,
      retryDelayMs
    })
  );

  const failedChunks = results.filter((result) => !result.ok);
  const successfulChunks = results.filter((result) => result.ok);

  if (failedChunks.length === results.length) {
    throw new Error(`翻译失败：${failedChunks[0]?.error || "全部 chunk 均失败"}`);
  }

  return {
    text: joinTranslatedChunks(results.map((result) => result.text)),
    chunks: results,
    chunkCount: results.length,
    partialFailureCount: failedChunks.length,
    cacheHits: successfulChunks.filter((result) => result.cached).length,
    provider: redactProvider(provider),
    model: provider.model,
    sourceLang: normalizedSettings.sourceLang,
    targetLang: normalizedSettings.targetLang
  };
}
