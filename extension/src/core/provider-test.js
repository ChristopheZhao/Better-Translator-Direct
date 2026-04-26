import { normalizeSettings } from "./settings.js";
import { translateText } from "./translator.js";

export const DEFAULT_PROVIDER_TEST_TEXT = "Hello";

export async function testActiveProviderConnection({
  settings,
  sampleText = DEFAULT_PROVIDER_TEST_TEXT,
  now = () => Date.now()
}) {
  const normalizedSettings = normalizeSettings(settings);
  const testSettings = {
    ...normalizedSettings,
    concurrency: 1,
    cache: {
      ...normalizedSettings.cache,
      enabled: false
    }
  };

  const startedAt = now();
  const result = await translateText({
    text: sampleText,
    settings: testSettings
  });

  return {
    provider: result.provider,
    model: result.model,
    sourceLang: result.sourceLang,
    targetLang: result.targetLang,
    translatedText: result.text,
    elapsedMs: Math.max(0, now() - startedAt),
    chunkCount: result.chunkCount,
    partialFailureCount: result.partialFailureCount
  };
}
