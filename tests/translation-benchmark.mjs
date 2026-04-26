import { createHash, createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";

const DEFAULT_DATASET_PATH = new URL("./translation-benchmark-dataset.json", import.meta.url);
const CACHE_DIR = new URL("./.benchmark-cache/", import.meta.url);
const RESULTS_DIR = new URL("./benchmark-results/", import.meta.url);

const GEMINI_REFERENCE_MODEL = "gemini-3-flash-preview";
const GEMINI_API_ROOT = "https://generativelanguage.googleapis.com/v1beta";
const DASHSCOPE_CHAT_COMPLETIONS_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
const DEEPSEEK_CHAT_COMPLETIONS_URL = "https://api.deepseek.com/chat/completions";
const DOUBAO_CHAT_COMPLETIONS_URL = "https://ark.cn-beijing.volces.com/api/v3/chat/completions";
const HUNYUAN_TENCENT_CLOUD_API_URL = "https://hunyuan.tencentcloudapi.com";
const HUNYUAN_TENCENT_CLOUD_HOST = "hunyuan.tencentcloudapi.com";
const HUNYUAN_TENCENT_CLOUD_SERVICE = "hunyuan";
const HUNYUAN_TENCENT_CLOUD_VERSION = "2023-09-01";
const LINE_BREAK_TOKEN = "<<LINE_BREAK>>";
const PARAGRAPH_BREAK_TOKEN = "<<PARAGRAPH_BREAK>>";
const TOKENS_PER_MILLION = 1_000_000;

const METRIC_WEIGHTS = {
  chrf: 0.5,
  formatScore: 0.25,
  preservationScore: 0.2,
  lengthScore: 0.05
};

const SOURCE_LANGUAGE_LABELS = {
  auto: "auto-detected language",
  en: "English",
  "zh-CN": "Simplified Chinese",
  ja: "Japanese",
  ko: "Korean"
};

const QWEN_MT_LANGUAGE_LABELS = {
  auto: "auto",
  en: "English",
  "zh-CN": "Chinese",
  ja: "Japanese",
  ko: "Korean"
};

const HUNYUAN_TRANSLATION_LANGUAGE_CODES = {
  auto: "",
  en: "en",
  "zh-CN": "zh",
  ja: "ja",
  ko: "ko"
};

const PROVIDERS = {
  "qwen-mt": {
    id: "qwen-mt",
    label: "Qwen-MT-Flash",
    model: "qwen-mt-flash",
    adapter: "qwen-mt",
    apiKeyEnv: "DASHSCOPE_API_KEY",
    pricing: {
      currency: "USD",
      inputPer1M: 0.101,
      outputPer1M: 0.28,
      source: "Alibaba Cloud Model Studio qwen-mt-flash Chinese Mainland/Global pricing",
      sourceUrl: "https://www.alibabacloud.com/help/en/model-studio/model-pricing",
      note: "US/International deployment is higher; adjust this config if benchmarking another deployment."
    }
  },
  qwen35: {
    id: "qwen35",
    label: "Qwen3.5-Flash",
    model: "qwen3.5-flash",
    adapter: "openai-compatible",
    apiKeyEnv: "DASHSCOPE_API_KEY",
    chatCompletionsUrl: DASHSCOPE_CHAT_COMPLETIONS_URL,
    extraBody: {
      enable_thinking: false
    },
    pricing: {
      currency: "USD",
      inputPer1M: 0.029,
      outputPer1M: 0.287,
      source: "Alibaba Cloud Model Studio qwen3.5-flash <=128K Chinese Mainland/Global pricing",
      sourceUrl: "https://www.alibabacloud.com/help/en/model-studio/model-pricing"
    }
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek V4 Flash",
    model: "deepseek-v4-flash",
    adapter: "openai-compatible",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    chatCompletionsUrl: DEEPSEEK_CHAT_COMPLETIONS_URL,
    pricing: {
      currency: "USD",
      inputPer1M: 0.14,
      cachedInputPer1M: 0.028,
      outputPer1M: 0.28,
      source: "DeepSeek API deepseek-v4-flash pricing",
      sourceUrl: "https://api-docs.deepseek.com/quick_start/pricing"
    }
  },
  doubaoMini: {
    id: "doubaoMini",
    label: "Doubao Seed 2.0 Mini",
    model: "doubao-seed-2-0-mini-260215",
    adapter: "openai-compatible",
    apiKeyEnv: "DOUBAO_API_KEY",
    chatCompletionsUrl: DOUBAO_CHAT_COMPLETIONS_URL,
    pricing: {
      currency: "CNY",
      inputPer1M: 0.2,
      cachedInputPer1M: 0,
      outputPer1M: 2,
      source: "Volcano Engine doubao-seed-2.0-mini <=32K cash pricing",
      sourceUrl: "https://www.volcengine.com/docs/84458/1585097"
    }
  },
  hunyuanTranslation: {
    id: "hunyuanTranslation",
    label: "Hunyuan Translation",
    model: "hunyuan-translation",
    adapter: "hunyuan-translation",
    secretIdEnv: "HUNYUAN_SECRET_ID",
    secretKeyEnv: "HUNYUAN_SECRET_KEY",
    legacySecretKeyEnv: "HUNYUAN_API_KEY",
    pricing: {
      currency: "CNY",
      inputPer1M: 1.2,
      outputPer1M: 3.6,
      source: "Tencent Cloud Hunyuan Text Generation pricing",
      sourceUrl: "https://cloud.tencent.com/document/product/1729/97731"
    }
  }
};

function parseArgs(argv) {
  const args = {
    dryRun: false,
    referenceOnly: false,
    refreshReference: false,
    datasetPath: DEFAULT_DATASET_PATH.pathname,
    providers: Object.keys(PROVIDERS),
    transport: "fetch",
    proxy: "",
    limit: 0,
    timeoutMs: 120000,
    delayMs: 250
  };

  for (const arg of argv) {
    if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--reference-only") {
      args.referenceOnly = true;
    } else if (arg === "--refresh-reference") {
      args.refreshReference = true;
    } else if (arg.startsWith("--dataset=")) {
      args.datasetPath = path.resolve(arg.slice("--dataset=".length));
    } else if (arg.startsWith("--providers=")) {
      const rawProviders = arg.slice("--providers=".length).trim();
      args.providers = rawProviders === "all"
        ? Object.keys(PROVIDERS)
        : rawProviders.split(",").map((item) => item.trim()).filter(Boolean);
    } else if (arg.startsWith("--transport=")) {
      args.transport = arg.slice("--transport=".length).trim();
      if (!["fetch", "curl"].includes(args.transport)) {
        throw new Error("--transport must be either fetch or curl.");
      }
    } else if (arg.startsWith("--proxy=")) {
      args.proxy = arg.slice("--proxy=".length).trim();
    } else if (arg.startsWith("--limit=")) {
      args.limit = Number.parseInt(arg.slice("--limit=".length), 10) || 0;
    } else if (arg.startsWith("--timeout-ms=")) {
      args.timeoutMs = Number.parseInt(arg.slice("--timeout-ms=".length), 10) || args.timeoutMs;
    } else if (arg.startsWith("--delay-ms=")) {
      args.delayMs = Number.parseInt(arg.slice("--delay-ms=".length), 10) || args.delayMs;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  for (const providerId of args.providers) {
    if (!PROVIDERS[providerId]) {
      throw new Error(`Unknown provider "${providerId}". Use one of: ${Object.keys(PROVIDERS).join(", ")}`);
    }
  }

  return args;
}

async function loadEnvFile(filePath = ".env") {
  let contents = "";
  try {
    contents = await readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return;
    }
    throw error;
  }

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const equalsIndex = line.indexOf("=");
    if (equalsIndex === -1) {
      continue;
    }

    const key = line.slice(0, equalsIndex).trim();
    let value = line.slice(equalsIndex + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function requireEnv(name, message) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is missing. ${message}`);
  }
  return value;
}

function hasEnv(name) {
  return Boolean(process.env[name]?.trim());
}

function providerEnvStatus(provider) {
  if (provider.adapter === "hunyuan-translation") {
    const secretIdReady = hasEnv(provider.secretIdEnv);
    const secretKey = process.env[provider.secretKeyEnv]?.trim();
    const legacySecretKey = process.env[provider.legacySecretKeyEnv]?.trim();
    const legacySecretKeyIsOpenAIKey = looksLikeOpenAICompatibleKey(legacySecretKey);
    const secretKeyReady = Boolean(secretKey || (legacySecretKey && !looksLikeOpenAICompatibleKey(legacySecretKey)));
    return {
      required: [provider.secretIdEnv, `${provider.secretKeyEnv} or ${provider.legacySecretKeyEnv}`],
      ready: secretIdReady && secretKeyReady,
      issue: legacySecretKeyIsOpenAIKey && !secretKey
        ? `${provider.legacySecretKeyEnv} is a sk- OpenAI-compatible key, not a Tencent Cloud SecretKey`
        : ""
    };
  }

  const required = [provider.apiKeyEnv, provider.secretKeyEnv].filter(Boolean);
  return {
    required,
    ready: required.every(hasEnv)
  };
}

async function readJson(fileUrl) {
  return JSON.parse(await readFile(fileUrl, "utf8"));
}

function validateSamples(samples) {
  if (!Array.isArray(samples) || !samples.length) {
    throw new Error("Benchmark dataset must be a non-empty JSON array.");
  }

  const ids = new Set();
  for (const [index, sample] of samples.entries()) {
    const prefix = `Sample ${index + 1}`;
    if (!sample?.id || typeof sample.id !== "string") {
      throw new Error(`${prefix} is missing a string id.`);
    }
    if (ids.has(sample.id)) {
      throw new Error(`${prefix} has duplicate id "${sample.id}".`);
    }
    ids.add(sample.id);
    if (!sample.text || typeof sample.text !== "string") {
      throw new Error(`${prefix} (${sample.id}) is missing text.`);
    }
    if (!sample.targetLang || typeof sample.targetLang !== "string") {
      throw new Error(`${prefix} (${sample.id}) is missing targetLang.`);
    }
  }
}

async function writeJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function normalizeLineEndings(text) {
  return String(text || "").replace(/\r\n?/g, "\n");
}

function protectBreaks(text) {
  return normalizeLineEndings(text)
    .replace(/\n{2,}/g, PARAGRAPH_BREAK_TOKEN)
    .replace(/\n/g, LINE_BREAK_TOKEN);
}

function restoreBreaks(text) {
  return normalizeLineEndings(text)
    .replaceAll(PARAGRAPH_BREAK_TOKEN, "\n\n")
    .replaceAll(LINE_BREAK_TOKEN, "\n");
}

function sha256(text) {
  return createHash("sha256").update(String(text)).digest("hex");
}

function hmacSha256(key, text, encoding) {
  return createHmac("sha256", key).update(text).digest(encoding);
}

async function requestJson(url, { method = "GET", body, headers = {}, timeoutMs, transport = "fetch", proxy = "" }) {
  if (transport === "curl") {
    return requestJsonWithCurl(url, { method, body, headers, timeoutMs, proxy });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const requestHeaders = { ...headers };
  const init = {
    method,
    headers: requestHeaders,
    signal: controller.signal
  };

  if (body !== undefined) {
    requestHeaders["Content-Type"] ||= "application/json";
    init.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, init);

    const data = await readResponseBody(response);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${stringifyErrorBody(data, response.statusText)}`);
    }
    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

function requestJsonWithCurl(url, { method, body, headers, timeoutMs, proxy }) {
  return new Promise((resolve, reject) => {
    const args = [
      "-sS",
      "--http1.1",
      "-X",
      method,
      "-w",
      "\n__HTTP_STATUS__:%{http_code}",
      "--max-time",
      String(Math.ceil(timeoutMs / 1000))
    ];

    if (proxy) {
      args.push("-x", proxy);
    }

    for (const [key, value] of Object.entries(headers || {})) {
      args.push("-H", `${key}: ${value}`);
    }

    let payload = "";
    if (body !== undefined) {
      payload = JSON.stringify(body);
      if (!Object.keys(headers || {}).some((key) => key.toLowerCase() === "content-type")) {
        args.push("-H", "Content-Type: application/json");
      }
      args.push("--data-binary", "@-");
    }

    args.push(url);

    const child = spawn("curl", args, {
      stdio: ["pipe", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `curl exited with code ${code}`));
        return;
      }

      const marker = "\n__HTTP_STATUS__:";
      const markerIndex = stdout.lastIndexOf(marker);
      if (markerIndex === -1) {
        reject(new Error("curl response did not include HTTP status."));
        return;
      }

      const rawBody = stdout.slice(0, markerIndex);
      const status = Number.parseInt(stdout.slice(markerIndex + marker.length).trim(), 10);
      let data = null;
      try {
        data = rawBody ? JSON.parse(rawBody) : null;
      } catch {
        data = rawBody;
      }

      if (status < 200 || status >= 300) {
        reject(new Error(`HTTP ${status}: ${stringifyErrorBody(data, rawBody || stderr.trim())}`));
        return;
      }

      resolve(data);
    });

    if (payload) {
      child.stdin.end(payload);
    } else {
      child.stdin.end();
    }
  });
}

async function postJson(url, body, headers, options) {
  return requestJson(url, {
    method: "POST",
    body,
    headers,
    timeoutMs: options.timeoutMs,
    transport: options.transport,
    proxy: options.proxy
  });
}

async function readResponseBody(response) {
  try {
    return await response.json();
  } catch {
    try {
      return await response.text();
    } catch {
      return null;
    }
  }
}

function sanitizeErrorMessage(message) {
  return String(message || "")
    .replace(/\bsk-[^\s,;)"']+/g, "sk-REDACTED")
    .replace(/\bAKID[^\s,;)"']+/g, "AKID-REDACTED");
}

function looksLikeOpenAICompatibleKey(value) {
  return String(value || "").startsWith("sk-");
}

function stringifyErrorBody(body, fallback) {
  if (!body) {
    return sanitizeErrorMessage(fallback);
  }
  if (typeof body === "string") {
    return sanitizeErrorMessage(body);
  }
  return sanitizeErrorMessage(body?.error?.message || body?.message || body?.error_msg || JSON.stringify(body));
}

function buildGeminiPrompt(sample) {
  const sourceLang = SOURCE_LANGUAGE_LABELS[sample.sourceLang] || sample.sourceLang;
  const targetLang = SOURCE_LANGUAGE_LABELS[sample.targetLang] || sample.targetLang;

  return [
    "You are creating a high-quality reference translation for an automated benchmark.",
    `Translate the following text from ${sourceLang} to ${targetLang}.`,
    "Return only the translated text.",
    "Preserve the original paragraph structure, line breaks, numbered lists, bullet lists, Markdown tables, code fences, URLs, product names, variables, and numbers.",
    "",
    sample.text
  ].join("\n");
}

async function translateWithGemini(sample, options) {
  const apiKey = requireEnv("GEMINI_API_KEY", "Add it to .env before generating reference translations.");
  const url = `${GEMINI_API_ROOT}/models/${GEMINI_REFERENCE_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    contents: [
      {
        role: "user",
        parts: [
          {
            text: buildGeminiPrompt(sample)
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0,
      topP: 1
    }
  };

  const startedAt = performance.now();
  const data = await postJson(url, body, {}, options);
  const latencyMs = performance.now() - startedAt;
  const text = data?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("").trim();
  if (!text) {
    throw new Error("Gemini response did not include text.");
  }

  return {
    text,
    latencyMs,
    usage: data.usageMetadata || null
  };
}

function buildQwenMtPayload(sample, provider = PROVIDERS["qwen-mt"]) {
  return {
    model: provider.model,
    messages: [
      {
        role: "user",
        content: sample.text
      }
    ],
    translation_options: {
      source_lang: QWEN_MT_LANGUAGE_LABELS[sample.sourceLang] || sample.sourceLang || "auto",
      target_lang: QWEN_MT_LANGUAGE_LABELS[sample.targetLang] || sample.targetLang || "Chinese"
    },
    stream: false
  };
}

function buildOpenAICompatiblePayload(sample, provider) {
  const sourceLang = SOURCE_LANGUAGE_LABELS[sample.sourceLang] || sample.sourceLang;
  const targetLang = SOURCE_LANGUAGE_LABELS[sample.targetLang] || sample.targetLang;
  const text = protectBreaks(sample.text);

  return {
    model: provider.model,
    messages: [
      {
        role: "system",
        content: [
          "You are a precise translation engine.",
          "Return only the translated text.",
          "Keep Markdown, code blocks, URLs, product names, variables, and numbers unchanged.",
          `Keep the exact tokens ${LINE_BREAK_TOKEN} and ${PARAGRAPH_BREAK_TOKEN} unchanged, in the same order.`,
          "These tokens represent original line and paragraph breaks."
        ].join(" ")
      },
      {
        role: "user",
        content: [
          `Translate the following text from ${sourceLang} to ${targetLang}.`,
          "",
          text
        ].join("\n")
      }
    ],
    temperature: 0.2,
    stream: false,
    ...(provider.extraBody || {})
  };
}

function buildHunyuanTranslationPayload(sample, provider) {
  const body = {
    Model: provider.model,
    Stream: false,
    Text: sample.text,
    Target: HUNYUAN_TRANSLATION_LANGUAGE_CODES[sample.targetLang] || sample.targetLang || "zh"
  };
  const source = HUNYUAN_TRANSLATION_LANGUAGE_CODES[sample.sourceLang] || sample.sourceLang;
  if (source) {
    body.Source = source;
  }
  return body;
}

function resolveHunyuanSecretId(provider) {
  const secretId = process.env[provider.secretIdEnv]?.trim();
  if (!secretId) {
    throw new Error(`${provider.secretIdEnv} is missing. Add a Tencent Cloud SecretId to .env before benchmarking ${provider.label}.`);
  }
  if (secretId.startsWith("sk-")) {
    throw new Error(`${provider.secretIdEnv} looks like a Hunyuan OpenAI-compatible API key. ${provider.label} uses Tencent Cloud API 3.0 signing, so .env needs ${provider.secretIdEnv}=AKID... and ${provider.secretKeyEnv}=... instead.`);
  }
  return secretId;
}

function resolveHunyuanSecretKey(provider) {
  const secretKey = process.env[provider.secretKeyEnv]?.trim() || process.env[provider.legacySecretKeyEnv]?.trim();
  if (!secretKey) {
    throw new Error(`${provider.secretKeyEnv} is missing. Add a Tencent Cloud SecretKey to .env before benchmarking ${provider.label}.`);
  }
  if (looksLikeOpenAICompatibleKey(secretKey)) {
    throw new Error(`${provider.legacySecretKeyEnv} looks like a Hunyuan OpenAI-compatible API key. ${provider.label} uses Tencent Cloud API 3.0 signing, so .env needs ${provider.secretKeyEnv}=<Tencent Cloud SecretKey>.`);
  }
  return secretKey;
}

function buildTencentCloudHeaders({ action, body, provider }) {
  const secretId = resolveHunyuanSecretId(provider);
  const secretKey = resolveHunyuanSecretKey(provider);
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const payload = JSON.stringify(body);
  const hashedPayload = sha256(payload);
  const canonicalHeaders = [
    "content-type:application/json\n",
    `host:${HUNYUAN_TENCENT_CLOUD_HOST}\n`,
    `x-tc-action:${action.toLowerCase()}\n`
  ].join("");
  const signedHeaders = "content-type;host;x-tc-action";
  const canonicalRequest = [
    "POST",
    "/",
    "",
    canonicalHeaders,
    signedHeaders,
    hashedPayload
  ].join("\n");
  const credentialScope = `${date}/${HUNYUAN_TENCENT_CLOUD_SERVICE}/tc3_request`;
  const hashedCanonicalRequest = sha256(canonicalRequest);
  const stringToSign = [
    "TC3-HMAC-SHA256",
    timestamp,
    credentialScope,
    hashedCanonicalRequest
  ].join("\n");
  const secretDate = hmacSha256(`TC3${secretKey}`, date);
  const secretService = hmacSha256(secretDate, HUNYUAN_TENCENT_CLOUD_SERVICE);
  const secretSigning = hmacSha256(secretService, "tc3_request");
  const signature = hmacSha256(secretSigning, stringToSign, "hex");
  const authorization = [
    "TC3-HMAC-SHA256",
    `Credential=${secretId}/${credentialScope},`,
    `SignedHeaders=${signedHeaders},`,
    `Signature=${signature}`
  ].join(" ");

  return {
    Authorization: authorization,
    "Content-Type": "application/json",
    Host: HUNYUAN_TENCENT_CLOUD_HOST,
    "X-TC-Action": action,
    "X-TC-Timestamp": String(timestamp),
    "X-TC-Version": HUNYUAN_TENCENT_CLOUD_VERSION
  };
}

function normalizeHunyuanUsage(usage) {
  if (!usage) {
    return null;
  }
  return {
    prompt_tokens: usage.PromptTokens || usage.InputTokens || 0,
    completion_tokens: usage.CompletionTokens || usage.OutputTokens || 0,
    total_tokens: usage.TotalTokens || 0,
    raw: usage
  };
}

async function translateWithHunyuanTranslation(sample, provider, options) {
  const body = buildHunyuanTranslationPayload(sample, provider);
  const startedAt = performance.now();
  const data = await postJson(
    HUNYUAN_TENCENT_CLOUD_API_URL,
    body,
    buildTencentCloudHeaders({
      action: "ChatTranslations",
      body,
      provider
    }),
    options
  );
  const latencyMs = performance.now() - startedAt;
  const response = data?.Response || data;
  if (response?.Error) {
    throw new Error(`Tencent Hunyuan request failed: ${response.Error.Code}: ${response.Error.Message}`);
  }

  const rawText = response?.Choices?.[0]?.Message?.Content || response?.choices?.[0]?.message?.content;
  if (!rawText || typeof rawText !== "string") {
    throw new Error(`${provider.id} response did not include translated text.`);
  }

  return {
    text: normalizeLineEndings(rawText).trim(),
    latencyMs,
    usage: normalizeHunyuanUsage(response?.Usage || data?.usage)
  };
}

async function translateWithProvider(sample, providerId, options) {
  const provider = PROVIDERS[providerId];
  if (!provider) {
    throw new Error(`Unknown provider "${providerId}".`);
  }

  if (provider.adapter === "hunyuan-translation") {
    return translateWithHunyuanTranslation(sample, provider, options);
  }

  const apiKey = requireEnv(provider.apiKeyEnv, `Add ${provider.apiKeyEnv} to .env before benchmarking ${provider.label}.`);
  const body = provider.adapter === "qwen-mt"
    ? buildQwenMtPayload(sample, provider)
    : buildOpenAICompatiblePayload(sample, provider);
  const startedAt = performance.now();
  const data = await postJson(
    provider.chatCompletionsUrl || DASHSCOPE_CHAT_COMPLETIONS_URL,
    body,
    {
      Authorization: `Bearer ${apiKey}`
    },
    options
  );
  const latencyMs = performance.now() - startedAt;
  const rawText = data?.choices?.[0]?.message?.content;
  if (!rawText || typeof rawText !== "string") {
    throw new Error(`${providerId} response did not include translated text.`);
  }

  return {
    text: provider.adapter === "qwen-mt" ? normalizeLineEndings(rawText).trim() : restoreBreaks(rawText).trim(),
    latencyMs,
    usage: data.usage || null
  };
}

function safeFilename(value) {
  return String(value).replace(/[^A-Za-z0-9._-]/g, "_");
}

function referenceCachePath(options) {
  const datasetName = safeFilename(path.basename(options.datasetPath || DEFAULT_DATASET_PATH.pathname, ".json"));
  return path.join(CACHE_DIR.pathname, `${GEMINI_REFERENCE_MODEL}-${datasetName}.json`);
}

async function loadReferenceCache(options) {
  try {
    return await readJson(referenceCachePath(options));
  } catch (error) {
    if (error.code === "ENOENT") {
      return {
        model: GEMINI_REFERENCE_MODEL,
        references: {}
      };
    }
    throw error;
  }
}

async function saveReferenceCache(cache, options) {
  cache.model = GEMINI_REFERENCE_MODEL;
  cache.datasetPath = options.datasetPath;
  cache.updatedAt = new Date().toISOString();
  await writeJson(referenceCachePath(options), cache);
}

async function ensureReferences(samples, options) {
  const cache = await loadReferenceCache(options);
  cache.references ||= {};

  for (const sample of samples) {
    const sourceHash = sha256(sample.text);
    const cached = cache.references[sample.id];
    if (!options.refreshReference && cached?.sourceHash === sourceHash && cached?.text) {
      continue;
    }

    console.log(`Generating Gemini reference: ${sample.id}`);
    const result = await translateWithGemini(sample, options);
    cache.references[sample.id] = {
      sourceHash,
      text: result.text,
      latencyMs: Math.round(result.latencyMs),
      usage: result.usage,
      generatedAt: new Date().toISOString()
    };
    await saveReferenceCache(cache, options);
    await sleep(options.delayMs);
  }

  return cache;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function extractUrls(text) {
  return normalizeLineEndings(text).match(/https?:\/\/[^\s)\]]+/g) || [];
}

function extractInlineCode(text) {
  return normalizeLineEndings(text).match(/`[^`\n]+`/g) || [];
}

function extractNumbers(text) {
  return normalizeLineEndings(text).match(/\b\d+(?:[.,:]\d+)*(?:%|K|M|B|ms|s|mAh|bps)?\b/g) || [];
}

function detectFormatFeatures(text) {
  const normalized = normalizeLineEndings(text);
  const lines = normalized.split("\n");

  return {
    lineBreaks: Math.max(0, lines.length - 1),
    nonEmptyLines: lines.filter((line) => line.trim()).length,
    numberedMarkers: (normalized.match(/^\s*(?:\d+|[A-Za-z])[.)、]\s+/gm) || []).length,
    bulletMarkers: (normalized.match(/^\s*[-*+•]\s+/gm) || []).length,
    codeFences: (normalized.match(/```/g) || []).length,
    urls: extractUrls(normalized).length,
    inlineCode: extractInlineCode(normalized).length,
    tableRows: lines.filter((line) => /\|.*\|/.test(line)).length,
    markdownHeadings: (normalized.match(/^#{1,6}\s+/gm) || []).length
  };
}

function closenessScore(expected, actual) {
  if (expected === 0) {
    return actual === 0 ? 1 : 0.85;
  }
  return Math.max(0, 1 - Math.abs(actual - expected) / Math.max(expected, actual, 1));
}

function formatScore(source, candidate) {
  const expected = detectFormatFeatures(source);
  const actual = detectFormatFeatures(candidate);
  const weights = {
    lineBreaks: 2,
    nonEmptyLines: 1,
    numberedMarkers: 2,
    bulletMarkers: 2,
    codeFences: 2,
    urls: 2,
    inlineCode: 1,
    tableRows: 2,
    markdownHeadings: 1
  };

  let totalWeight = 0;
  let weightedScore = 0;
  for (const [key, weight] of Object.entries(weights)) {
    totalWeight += weight;
    weightedScore += closenessScore(expected[key], actual[key]) * weight;
  }

  return totalWeight ? weightedScore / totalWeight : 1;
}

function preservationScore(sample, candidate) {
  const normalizedCandidate = normalizeLineEndings(candidate).toLowerCase();
  const items = new Set([
    ...(sample.mustPreserve || []),
    ...extractUrls(sample.text),
    ...extractInlineCode(sample.text),
    ...extractNumbers(sample.text)
  ]);
  const checks = Array.from(items).filter(Boolean);

  if (!checks.length) {
    return 1;
  }

  const hits = checks.filter((item) => normalizedCandidate.includes(String(item).toLowerCase())).length;
  return hits / checks.length;
}

function normalizeForSimilarity(text) {
  return Array.from(normalizeLineEndings(text).replace(/\s+/g, ""));
}

function ngramCounts(chars, n) {
  const counts = new Map();
  if (chars.length < n) {
    return counts;
  }

  for (let index = 0; index <= chars.length - n; index += 1) {
    const gram = chars.slice(index, index + n).join("");
    counts.set(gram, (counts.get(gram) || 0) + 1);
  }
  return counts;
}

function overlapCount(left, right) {
  let overlap = 0;
  for (const [gram, count] of left.entries()) {
    overlap += Math.min(count, right.get(gram) || 0);
  }
  return overlap;
}

function chrf(reference, candidate) {
  const referenceChars = normalizeForSimilarity(reference);
  const candidateChars = normalizeForSimilarity(candidate);
  if (!referenceChars.length && !candidateChars.length) {
    return 1;
  }
  if (!referenceChars.length || !candidateChars.length) {
    return 0;
  }

  let precisionSum = 0;
  let recallSum = 0;
  let orders = 0;

  for (let n = 1; n <= 6; n += 1) {
    const referenceCounts = ngramCounts(referenceChars, n);
    const candidateCounts = ngramCounts(candidateChars, n);
    const referenceTotal = Array.from(referenceCounts.values()).reduce((sum, count) => sum + count, 0);
    const candidateTotal = Array.from(candidateCounts.values()).reduce((sum, count) => sum + count, 0);
    if (!referenceTotal || !candidateTotal) {
      continue;
    }

    const overlap = overlapCount(referenceCounts, candidateCounts);
    precisionSum += overlap / candidateTotal;
    recallSum += overlap / referenceTotal;
    orders += 1;
  }

  if (!orders) {
    return 0;
  }

  const precision = precisionSum / orders;
  const recall = recallSum / orders;
  const betaSquared = 4;
  if (!precision && !recall) {
    return 0;
  }

  return ((1 + betaSquared) * precision * recall) / (betaSquared * precision + recall);
}

function lengthScore(reference, candidate) {
  const referenceLength = normalizeForSimilarity(reference).length;
  const candidateLength = normalizeForSimilarity(candidate).length;
  if (!referenceLength && !candidateLength) {
    return 1;
  }
  if (!referenceLength || !candidateLength) {
    return 0;
  }
  return Math.min(referenceLength, candidateLength) / Math.max(referenceLength, candidateLength);
}

function round(value, digits = 3) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function scoreCandidate(sample, reference, candidate) {
  const semantic = chrf(reference, candidate);
  const formatting = formatScore(sample.text, candidate);
  const preservation = preservationScore(sample, candidate);
  const length = lengthScore(reference, candidate);
  const quality =
    METRIC_WEIGHTS.chrf * semantic +
    METRIC_WEIGHTS.formatScore * formatting +
    METRIC_WEIGHTS.preservationScore * preservation +
    METRIC_WEIGHTS.lengthScore * length;

  return {
    qualityScore: round(quality * 100, 1),
    chrf: round(semantic, 4),
    formatScore: round(formatting, 4),
    preservationScore: round(preservation, 4),
    lengthScore: round(length, 4)
  };
}

function usageField(usage, fields) {
  for (const field of fields) {
    const value = usage?.[field];
    if (Number.isFinite(value)) {
      return value;
    }
  }
  return 0;
}

function cachedInputTokenCount(usage) {
  return (
    usageField(usage, ["prompt_cache_hit_tokens", "input_cache_hit_tokens"]) ||
    usageField(usage?.prompt_tokens_details, ["cached_tokens"]) ||
    usageField(usage?.input_tokens_details, ["cached_tokens"])
  );
}

function cacheMissInputTokenCount(usage) {
  return (
    usageField(usage, ["prompt_cache_miss_tokens", "input_cache_miss_tokens"]) ||
    usageField(usage?.prompt_tokens_details, ["cache_miss_tokens", "uncached_tokens"]) ||
    usageField(usage?.input_tokens_details, ["cache_miss_tokens", "uncached_tokens"])
  );
}

function estimateCost(provider, successes, promptTokens, completionTokens) {
  const pricing = provider.pricing;
  if (!pricing) {
    return {
      pricing: null,
      standardInputTokens: promptTokens,
      cachedInputTokens: 0,
      estimatedInputCost: 0,
      estimatedOutputCost: 0,
      estimatedCost: 0,
      estimatedCostPer1000Samples: 0
    };
  }

  const hasCachedInputPrice = Number.isFinite(pricing.cachedInputPer1M);
  const reportedCachedInputTokens = hasCachedInputPrice
    ? sum(successes.map((row) => cachedInputTokenCount(row.usage)))
    : 0;
  const cachedInputTokens = Math.min(reportedCachedInputTokens, promptTokens);
  const reportedCacheMissInputTokens = hasCachedInputPrice
    ? sum(successes.map((row) => cacheMissInputTokenCount(row.usage)))
    : 0;
  const fallbackStandardInputTokens = Math.max(0, promptTokens - cachedInputTokens);
  const standardInputTokens = hasCachedInputPrice && reportedCacheMissInputTokens > 0
    ? Math.min(reportedCacheMissInputTokens, fallbackStandardInputTokens)
    : fallbackStandardInputTokens;
  const inputCost =
    (standardInputTokens * pricing.inputPer1M) / TOKENS_PER_MILLION +
    (cachedInputTokens * (hasCachedInputPrice ? pricing.cachedInputPer1M : pricing.inputPer1M)) / TOKENS_PER_MILLION;
  const outputCost = (completionTokens * pricing.outputPer1M) / TOKENS_PER_MILLION;
  const totalCost = inputCost + outputCost;

  return {
    pricing: {
      currency: pricing.currency,
      inputPer1M: pricing.inputPer1M,
      cachedInputPer1M: hasCachedInputPrice ? pricing.cachedInputPer1M : null,
      outputPer1M: pricing.outputPer1M,
      source: pricing.source,
      sourceUrl: pricing.sourceUrl,
      note: pricing.note || ""
    },
    standardInputTokens,
    cachedInputTokens,
    estimatedInputCost: round(totalCost ? inputCost : 0, 8),
    estimatedOutputCost: round(totalCost ? outputCost : 0, 8),
    estimatedCost: round(totalCost, 8),
    estimatedCostPer1000Samples: successes.length ? round((totalCost * 1000) / successes.length, 6) : 0
  };
}

function summarizeProvider(providerId, perSample) {
  const provider = PROVIDERS[providerId];
  const rows = perSample
    .map((sample) => sample.providers[providerId])
    .filter(Boolean);
  const successes = rows.filter((row) => row.ok);
  const latencies = successes.map((row) => row.latencyMs).sort((a, b) => a - b);
  const metrics = successes.map((row) => row.metrics);
  const totalPromptTokens = sum(successes.map((row) => usageField(row.usage, ["prompt_tokens", "input_tokens"])));
  const totalCompletionTokens = sum(successes.map((row) => usageField(row.usage, ["completion_tokens", "output_tokens"])));
  const cost = estimateCost(provider, successes, totalPromptTokens, totalCompletionTokens);

  return {
    providerId,
    label: provider.label,
    model: provider.model,
    sampleCount: rows.length,
    successCount: successes.length,
    failureCount: rows.length - successes.length,
    avgLatencyMs: round(avg(latencies), 1),
    p50LatencyMs: round(percentile(latencies, 0.5), 1),
    p95LatencyMs: round(percentile(latencies, 0.95), 1),
    avgQualityScore: round(avg(metrics.map((item) => item.qualityScore)), 1),
    avgChrf: round(avg(metrics.map((item) => item.chrf)), 4),
    avgFormatScore: round(avg(metrics.map((item) => item.formatScore)), 4),
    avgPreservationScore: round(avg(metrics.map((item) => item.preservationScore)), 4),
    totalPromptTokens,
    totalCompletionTokens,
    totalTokens: sum(successes.map((row) => usageField(row.usage, ["total_tokens"]))),
    ...cost
  };
}

function avg(values) {
  const filtered = values.filter((value) => Number.isFinite(value));
  return filtered.length ? sum(filtered) / filtered.length : 0;
}

function sum(values) {
  return values.reduce((total, value) => total + (Number.isFinite(value) ? value : 0), 0);
}

function percentile(values, p) {
  if (!values.length) {
    return 0;
  }
  const index = Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * p) - 1));
  return values[index];
}

function domainSummary(samples) {
  const counts = new Map();
  for (const sample of samples) {
    counts.set(sample.domain, (counts.get(sample.domain) || 0) + 1);
  }
  return Object.fromEntries(Array.from(counts.entries()).sort(([left], [right]) => left.localeCompare(right)));
}

async function runBenchmark(samples, referenceCache, options) {
  const perSample = samples.map((sample) => ({
    id: sample.id,
    domain: sample.domain,
    sourceLang: sample.sourceLang,
    targetLang: sample.targetLang,
    reference: referenceCache.references[sample.id]?.text || "",
    providers: {}
  }));

  for (const providerId of options.providers) {
    console.log(`Benchmarking provider: ${PROVIDERS[providerId].label}`);

    for (let index = 0; index < samples.length; index += 1) {
      const sample = samples[index];
      const row = perSample[index];
      process.stdout.write(`  ${index + 1}/${samples.length} ${sample.id} ... `);

      try {
        const result = await translateWithProvider(sample, providerId, options);
        row.providers[providerId] = {
          ok: true,
          text: result.text,
          latencyMs: Math.round(result.latencyMs),
          usage: result.usage,
          metrics: scoreCandidate(sample, row.reference, result.text)
        };
        console.log(`${row.providers[providerId].metrics.qualityScore} (${row.providers[providerId].latencyMs} ms)`);
      } catch (error) {
        const message = sanitizeErrorMessage(error.message);
        row.providers[providerId] = {
          ok: false,
          error: message
        };
        console.log(`failed: ${message}`);
      }

      await sleep(options.delayMs);
    }
  }

  return perSample;
}

function formatMoney(value, currency, minDigits = 3, maxDigits = 6) {
  if (!Number.isFinite(value)) {
    return "";
  }

  const symbol = currency === "USD" ? "$" : currency === "CNY" ? "¥" : `${currency} `;
  const fixed = value.toLocaleString("en-US", {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits
  });
  return `${symbol}${fixed}`;
}

function formatMarkdownTableCell(value) {
  return String(value ?? "").replace(/\n/g, " ").replace(/\|/g, "\\|");
}

function pricingSourceCell(pricing) {
  if (!pricing?.source) {
    return "";
  }
  return pricing.sourceUrl ? `[${formatMarkdownTableCell(pricing.source)}](${pricing.sourceUrl})` : pricing.source;
}

function costDisplay(summary) {
  if (!summary.pricing) {
    return "";
  }
  return formatMoney(summary.estimatedCost, summary.pricing.currency, 6, 8);
}

function costPer1000Display(summary) {
  if (!summary.pricing) {
    return "";
  }
  return formatMoney(summary.estimatedCostPer1000Samples, summary.pricing.currency, 4, 6);
}

function buildMarkdownReport(result) {
  const rankedSummaries = [...result.summaries].sort((left, right) => {
    if (right.avgQualityScore !== left.avgQualityScore) {
      return right.avgQualityScore - left.avgQualityScore;
    }
    return left.avgLatencyMs - right.avgLatencyMs;
  });
  const lines = [
    `# Translation Benchmark ${result.generatedAt}`,
    "",
    `Dataset path: \`${result.datasetPath}\``,
    `Dataset: ${result.sampleCount} samples`,
    `Reference model: ${result.referenceModel}`,
    `Metric weights: chrF ${result.metricWeights.chrf}, format ${result.metricWeights.formatScore}, preservation ${result.metricWeights.preservationScore}, length ${result.metricWeights.lengthScore}`,
    "",
    "## Summary",
    "",
    "| Rank | Provider | Model | Success | Avg quality | Avg latency | P95 latency | chrF | Format | Preserve | Tokens |",
    "| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"
  ];

  for (const [index, summary] of rankedSummaries.entries()) {
    lines.push(
      [
        index + 1,
        summary.label,
        summary.model,
        `${summary.successCount}/${summary.sampleCount}`,
        summary.avgQualityScore,
        `${summary.avgLatencyMs} ms`,
        `${summary.p95LatencyMs} ms`,
        summary.avgChrf,
        summary.avgFormatScore,
        summary.avgPreservationScore,
        summary.totalTokens || `${summary.totalPromptTokens}+${summary.totalCompletionTokens}`
      ].join(" | ").replace(/^/, "| ").replace(/$/, " |")
    );
  }

  lines.push("", "## Cost", "");
  lines.push("| Provider | Currency | Input / 1M | Cached input / 1M | Output / 1M | Prompt tokens | Cached prompt | Completion tokens | Est. cost | Est. / 1000 successes | Source |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |");

  for (const summary of rankedSummaries) {
    const pricing = summary.pricing;
    lines.push(
      [
        summary.label,
        pricing?.currency || "",
        pricing ? formatMoney(pricing.inputPer1M, pricing.currency, 3, 6) : "",
        pricing && pricing.cachedInputPer1M !== null ? formatMoney(pricing.cachedInputPer1M, pricing.currency, 3, 6) : "",
        pricing ? formatMoney(pricing.outputPer1M, pricing.currency, 3, 6) : "",
        summary.standardInputTokens ?? summary.totalPromptTokens,
        summary.cachedInputTokens || 0,
        summary.totalCompletionTokens,
        costDisplay(summary),
        costPer1000Display(summary),
        pricingSourceCell(pricing)
      ].map(formatMarkdownTableCell).join(" | ").replace(/^/, "| ").replace(/$/, " |")
    );
  }

  lines.push("", "## Per Sample", "");
  lines.push("| Sample | Domain | Provider | Quality | Latency | chrF | Format | Preserve |");
  lines.push("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |");

  for (const sample of result.samples) {
    for (const providerId of result.providerIds) {
      const row = sample.providers[providerId];
      if (!row?.ok) {
        lines.push(`| ${sample.id} | ${sample.domain} | ${providerId} | failed |  |  |  |  |`);
        continue;
      }

      lines.push(
        [
          sample.id,
          sample.domain,
          providerId,
          row.metrics.qualityScore,
          `${row.latencyMs} ms`,
          row.metrics.chrf,
          row.metrics.formatScore,
          row.metrics.preservationScore
        ].join(" | ").replace(/^/, "| ").replace(/$/, " |")
      );
    }
  }

  lines.push("");
  return `${lines.join("\n")}\n`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  await loadEnvFile();

  const allSamples = await readJson(options.datasetPath);
  validateSamples(allSamples);
  const samples = options.limit > 0 ? allSamples.slice(0, options.limit) : allSamples;

  if (options.dryRun) {
    console.log(`Loaded ${samples.length} benchmark samples.`);
    console.log(`Dataset: ${options.datasetPath}`);
    console.log(JSON.stringify(domainSummary(samples), null, 2));
    console.log("Providers:");
    for (const providerId of options.providers) {
      const provider = PROVIDERS[providerId];
      const envStatus = providerEnvStatus(provider);
      const envIssue = envStatus.issue ? ` issue=${envStatus.issue}` : "";
      console.log(`- ${providerId}: ${provider.label} (${provider.model}) env=${envStatus.ready ? "ready" : "missing"} ${envStatus.required.join(",")}${envIssue}`);
    }
    console.log("Dry run only; no provider calls were made.");
    return;
  }

  const referenceCache = await ensureReferences(samples, options);
  if (options.referenceOnly) {
    console.log(`Reference cache updated: ${referenceCachePath(options)}`);
    return;
  }

  const perSample = await runBenchmark(samples, referenceCache, options);
  const result = {
    generatedAt: new Date().toISOString(),
    datasetPath: options.datasetPath,
    sampleCount: samples.length,
    referenceModel: GEMINI_REFERENCE_MODEL,
    metricWeights: METRIC_WEIGHTS,
    providerIds: options.providers,
    summaries: options.providers.map((providerId) => summarizeProvider(providerId, perSample)),
    samples: perSample
  };

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jsonPath = path.join(RESULTS_DIR.pathname, `translation-benchmark-${timestamp}.json`);
  const mdPath = path.join(RESULTS_DIR.pathname, `translation-benchmark-${timestamp}.md`);
  await writeJson(jsonPath, result);
  await mkdir(path.dirname(mdPath), { recursive: true });
  await writeFile(mdPath, buildMarkdownReport(result));

  console.log("");
  console.log("Summary:");
  console.table(result.summaries);
  console.log(`JSON result: ${jsonPath}`);
  console.log(`Markdown report: ${mdPath}`);
}

main().catch((error) => {
  console.error(sanitizeErrorMessage(error.message));
  process.exitCode = 1;
});
