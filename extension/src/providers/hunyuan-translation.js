const HUNYUAN_ACTION = "ChatTranslations";
const HUNYUAN_SERVICE = "hunyuan";
const HUNYUAN_VERSION = "2023-09-01";

const LANGUAGE_CODES = {
  auto: "",
  en: "en",
  "zh-CN": "zh",
  ja: "ja",
  ko: "ko"
};

function resolveHunyuanUrl(provider) {
  const trimmed = String(provider.baseUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("Tencent Hunyuan Base URL is required.");
  }
  return trimmed;
}

function getHunyuanHost(provider) {
  return new URL(resolveHunyuanUrl(provider)).host;
}

function toUtf8(value) {
  return new TextEncoder().encode(String(value));
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(value) {
  return toHex(await crypto.subtle.digest("SHA-256", toUtf8(value)));
}

async function hmacSha256(key, value) {
  const rawKey = typeof key === "string" ? toUtf8(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    rawKey,
    {
      name: "HMAC",
      hash: "SHA-256"
    },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", cryptoKey, toUtf8(value));
}

export function buildHunyuanTranslationRequest(input, provider) {
  const body = {
    Model: provider.model,
    Stream: false,
    Text: input.text,
    Target: LANGUAGE_CODES[input.targetLang] || input.targetLang || "zh"
  };
  const source = input.sourceLang === "auto" ? "" : LANGUAGE_CODES[input.sourceLang] || input.sourceLang;
  if (source) {
    body.Source = source;
  }
  return body;
}

export async function buildHunyuanHeaders({ body, provider, now = () => Date.now() }) {
  const host = getHunyuanHost(provider);
  const timestamp = Math.floor(now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const payload = JSON.stringify(body);
  const hashedPayload = await sha256Hex(payload);
  const canonicalHeaders = [
    "content-type:application/json\n",
    `host:${host}\n`,
    `x-tc-action:${HUNYUAN_ACTION.toLowerCase()}\n`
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
  const credentialScope = `${date}/${HUNYUAN_SERVICE}/tc3_request`;
  const hashedCanonicalRequest = await sha256Hex(canonicalRequest);
  const stringToSign = [
    "TC3-HMAC-SHA256",
    timestamp,
    credentialScope,
    hashedCanonicalRequest
  ].join("\n");
  const secretDate = await hmacSha256(`TC3${provider.secretKey}`, date);
  const secretService = await hmacSha256(secretDate, HUNYUAN_SERVICE);
  const secretSigning = await hmacSha256(secretService, "tc3_request");
  const signature = toHex(await hmacSha256(secretSigning, stringToSign));
  const authorization = [
    "TC3-HMAC-SHA256",
    `Credential=${provider.apiKey}/${credentialScope},`,
    `SignedHeaders=${signedHeaders},`,
    `Signature=${signature}`
  ].join(" ");

  return {
    Authorization: authorization,
    "Content-Type": "application/json",
    "X-TC-Action": HUNYUAN_ACTION,
    "X-TC-Timestamp": String(timestamp),
    "X-TC-Version": HUNYUAN_VERSION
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

async function readHunyuanBody(response) {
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

function stringifyHunyuanError(data, fallback) {
  if (!data) {
    return fallback;
  }
  if (typeof data === "string") {
    return data;
  }
  const error = data?.Response?.Error || data?.Error;
  if (error?.Message) {
    return `${error.Code || "TencentCloudError"}: ${error.Message}`;
  }
  return data?.message || JSON.stringify(data);
}

export async function translateHunyuanTranslation(input, provider, options = {}) {
  const url = resolveHunyuanUrl(provider);
  const body = buildHunyuanTranslationRequest(input, provider);
  const response = await fetch(url, {
    method: "POST",
    headers: await buildHunyuanHeaders({ body, provider }),
    body: JSON.stringify(body),
    signal: options.signal
  });
  const data = await readHunyuanBody(response);

  if (!response.ok || data?.Response?.Error || data?.Error) {
    throw new Error(`Provider request failed (${response.status}): ${stringifyHunyuanError(data, response.statusText)}`);
  }

  const providerResponse = data?.Response || data;
  const text = providerResponse?.Choices?.[0]?.Message?.Content || providerResponse?.choices?.[0]?.message?.content;
  if (!text || typeof text !== "string") {
    throw new Error("Provider response did not include translated text.");
  }

  return {
    text,
    usage: normalizeHunyuanUsage(providerResponse?.Usage || data?.usage),
    raw: data
  };
}
