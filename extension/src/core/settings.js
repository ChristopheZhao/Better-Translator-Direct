export const SETTINGS_STORAGE_KEY = "betterTranslatorDirect.settings";

export const PROVIDER_ORDER = ["deepseek", "qwen35", "qwenMt", "doubaoMini", "hunyuanTranslation", "custom"];

export const DEFAULT_SETTINGS = {
  version: 1,
  activeProviderId: "deepseek",
  sourceLang: "auto",
  targetLang: "zh-CN",
  preserveFormatting: true,
  chunkSize: 1500,
  concurrency: 2,
  timeoutMs: 60000,
  cache: {
    enabled: true,
    maxEntries: 500
  },
  providers: {
    zhipu: {
      id: "zhipu",
      label: "智谱 GLM-4.7-Flash",
      adapter: "openai-compatible",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      model: "glm-4.7-flash",
      apiKey: ""
    },
    qwenMt: {
      id: "qwenMt",
      label: "阿里 Qwen-MT-Flash",
      adapter: "qwen-mt",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      model: "qwen-mt-flash",
      apiKey: ""
    },
    qwen35: {
      id: "qwen35",
      label: "阿里 Qwen3.5-Flash",
      adapter: "openai-compatible",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      model: "qwen3.5-flash",
      apiKey: "",
      extraBody: {
        enable_thinking: false
      }
    },
    deepseek: {
      id: "deepseek",
      label: "DeepSeek V4 Flash",
      adapter: "openai-compatible",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      apiKey: ""
    },
    doubaoMini: {
      id: "doubaoMini",
      label: "豆包 Seed 2.0 Mini",
      adapter: "openai-compatible",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seed-2-0-mini-260215",
      apiKey: ""
    },
    hunyuanTranslation: {
      id: "hunyuanTranslation",
      label: "腾讯混元翻译",
      adapter: "hunyuan-translation",
      baseUrl: "https://hunyuan.tencentcloudapi.com",
      model: "hunyuan-translation",
      apiKey: "",
      apiKeyLabel: "SecretId",
      secretKey: "",
      secretKeyLabel: "SecretKey",
      requiresSecretKey: true
    },
    ernie: {
      id: "ernie",
      label: "百度 ERNIE-Speed-128K",
      adapter: "ernie",
      baseUrl: "https://aip.baidubce.com/rpc/2.0/ai_custom/v1/wenxinworkshop",
      tokenUrl: "https://aip.baidubce.com/oauth/2.0/token",
      model: "ernie-speed-128k",
      apiKey: "",
      apiKeyLabel: "API Key",
      secretKey: "",
      secretKeyLabel: "Secret Key",
      requiresSecretKey: true
    },
    custom: {
      id: "custom",
      label: "Custom OpenAI-compatible",
      adapter: "openai-compatible",
      baseUrl: "",
      model: "",
      apiKey: ""
    }
  }
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function deepMerge(base, override) {
  const result = clone(base);

  if (!isPlainObject(override)) {
    return result;
  }

  for (const [key, value] of Object.entries(override)) {
    if (isPlainObject(value) && isPlainObject(result[key])) {
      result[key] = deepMerge(result[key], value);
    } else {
      result[key] = value;
    }
  }

  return result;
}

function clampNumber(value, min, max, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, numeric));
}

export function normalizeSettings(rawSettings = {}) {
  const settings = deepMerge(DEFAULT_SETTINGS, rawSettings);

  if (!PROVIDER_ORDER.includes(settings.activeProviderId)) {
    settings.activeProviderId = DEFAULT_SETTINGS.activeProviderId;
  }

  settings.chunkSize = clampNumber(settings.chunkSize, 300, 8000, DEFAULT_SETTINGS.chunkSize);
  settings.concurrency = clampNumber(settings.concurrency, 1, 5, DEFAULT_SETTINGS.concurrency);
  settings.timeoutMs = clampNumber(settings.timeoutMs, 10000, 180000, DEFAULT_SETTINGS.timeoutMs);
  settings.cache.maxEntries = clampNumber(settings.cache.maxEntries, 50, 5000, DEFAULT_SETTINGS.cache.maxEntries);
  settings.cache.enabled = Boolean(settings.cache.enabled);
  settings.preserveFormatting = Boolean(settings.preserveFormatting);

  return settings;
}

export async function loadSettings() {
  const stored = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  return normalizeSettings(stored[SETTINGS_STORAGE_KEY]);
}

export async function saveSettings(nextSettings) {
  const settings = normalizeSettings(nextSettings);
  await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings });
  return settings;
}

export async function resetSettings() {
  const settings = normalizeSettings();
  await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings });
  return settings;
}

export function getActiveProvider(settings) {
  const normalized = normalizeSettings(settings);
  return normalized.providers[normalized.activeProviderId];
}

export function getProviderConfigurationIssue(provider) {
  if (!provider) {
    return "翻译服务不存在。";
  }

  const hasApiKey = Boolean(provider.apiKey && provider.apiKey.trim());
  const hasModel = Boolean(provider.model && provider.model.trim());
  const hasBaseUrl = Boolean(provider.baseUrl && provider.baseUrl.trim());
  const hasSecretKey = Boolean(provider.secretKey && provider.secretKey.trim());
  const apiKeyLabel = provider.apiKeyLabel || "API Key";
  const secretKeyLabel = provider.secretKeyLabel || "Secret Key";

  if (provider.requiresSecretKey) {
    const missing = [];
    if (!hasApiKey) missing.push(apiKeyLabel);
    if (!hasSecretKey) missing.push(secretKeyLabel);
    if (!hasModel) missing.push("模型");
    return missing.length ? `请先在设置中配置 ${provider.label} 的 ${missing.join("、")}。` : "";
  }

  if (provider.id === "custom") {
    const missing = [];
    if (!hasBaseUrl) missing.push("API 地址");
    if (!hasApiKey) missing.push("API Key");
    if (!hasModel) missing.push("模型");
    return missing.length ? `请先在设置中配置 ${provider.label} 的 ${missing.join("、")}。` : "";
  }

  const missing = [];
  if (!hasApiKey) missing.push("API Key");
  if (!hasModel) missing.push("模型");
  return missing.length ? `请先在设置中配置 ${provider.label} 的 ${missing.join("、")}。` : "";
}

export function isProviderConfigured(provider) {
  return !getProviderConfigurationIssue(provider);
}

export function getProviderOriginPattern(provider) {
  if (!provider || !provider.baseUrl) {
    return "";
  }

  try {
    const url = new URL(provider.baseUrl);
    return `${url.protocol}//${url.host}/*`;
  } catch {
    return "";
  }
}

export function redactProvider(provider) {
  if (!provider) {
    return null;
  }

  return {
    id: provider.id,
    label: provider.label,
    adapter: provider.adapter,
    baseUrl: provider.baseUrl,
    model: provider.model,
    origin: getProviderOriginPattern(provider),
    hasApiKey: Boolean(provider.apiKey && provider.apiKey.trim()),
    hasSecretKey: Boolean(provider.secretKey && provider.secretKey.trim()),
    configured: isProviderConfigured(provider)
  };
}

export function getSettingsSummary(settings) {
  const normalized = normalizeSettings(settings);
  const provider = getActiveProvider(normalized);

  return {
    activeProviderId: normalized.activeProviderId,
    activeProvider: redactProvider(provider),
    sourceLang: normalized.sourceLang,
    targetLang: normalized.targetLang,
    preserveFormatting: normalized.preserveFormatting,
    chunkSize: normalized.chunkSize,
    concurrency: normalized.concurrency,
    timeoutMs: normalized.timeoutMs,
    cacheEnabled: normalized.cache.enabled
  };
}
