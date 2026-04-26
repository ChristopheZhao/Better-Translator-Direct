import { LINE_BREAK_TOKEN, PARAGRAPH_BREAK_TOKEN } from "../core/text.js";

const ERNIE_LANGUAGE_LABELS = {
  auto: "auto-detected language",
  "zh-CN": "Simplified Chinese",
  en: "English",
  ja: "Japanese",
  ko: "Korean"
};

const tokenCache = new Map();

function resolveErnieChatEndpoint(provider) {
  const model = String(provider.model || "").trim();
  const trimmed = String(provider.baseUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("Provider Base URL is required.");
  }

  if (trimmed.endsWith("/chat/completions")) {
    return `${trimmed.slice(0, -"/chat/completions".length)}/chat/${model}`;
  }

  if (trimmed.endsWith("/chat")) {
    return `${trimmed}/${model}`;
  }

  if (trimmed.includes("/chat/")) {
    return trimmed;
  }

  return `${trimmed}/chat/${model}`;
}

export function resolveErnieChatUrl(provider, accessToken) {
  const url = new URL(resolveErnieChatEndpoint(provider));
  url.searchParams.set("access_token", accessToken);
  return url.toString();
}

export function buildErnieRequest(input) {
  const sourceLang = ERNIE_LANGUAGE_LABELS[input.sourceLang] || input.sourceLang;
  const targetLang = ERNIE_LANGUAGE_LABELS[input.targetLang] || input.targetLang;
  const formattingInstruction = input.preserveFormatting
    ? [
        "Preserve Markdown, URLs, and numbers.",
        `Keep the exact tokens ${LINE_BREAK_TOKEN} and ${PARAGRAPH_BREAK_TOKEN} unchanged, in the same order.`,
        "These tokens represent original line and paragraph breaks."
      ].join(" ")
    : "Do not add commentary.";

  return {
    messages: [
      {
        role: "user",
        content: [
          "You are a precise translation engine.",
          "Return only the translated text.",
          formattingInstruction,
          `Translate the following text from ${sourceLang} to ${targetLang}.`,
          "",
          input.text
        ].join("\n")
      }
    ],
    temperature: 0.1,
    stream: false
  };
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

function stringifyErrorBody(body, fallback) {
  if (!body) {
    return fallback;
  }

  if (typeof body === "string") {
    return body;
  }

  return body?.error_msg || body?.error_description || body?.error?.message || body?.message || JSON.stringify(body);
}

async function getAccessToken(provider, options = {}) {
  const cacheKey = [provider.tokenUrl, provider.apiKey, provider.secretKey].join("\n");
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.token;
  }

  const url = new URL(provider.tokenUrl);
  url.searchParams.set("grant_type", "client_credentials");
  url.searchParams.set("client_id", provider.apiKey);
  url.searchParams.set("client_secret", provider.secretKey);

  const response = await fetch(url.toString(), {
    method: "POST",
    signal: options.signal
  });

  const body = await readResponseBody(response);
  if (!response.ok) {
    throw new Error(`Provider token request failed (${response.status}): ${stringifyErrorBody(body, response.statusText)}`);
  }

  if (body?.error || body?.error_code) {
    throw new Error(`Provider token request failed: ${stringifyErrorBody(body, "unknown token error")}`);
  }

  if (!body?.access_token || typeof body.access_token !== "string") {
    throw new Error("Provider token response did not include access_token.");
  }

  const expiresInSeconds = Number(body.expires_in) || 0;
  tokenCache.set(cacheKey, {
    token: body.access_token,
    expiresAt: Date.now() + Math.max(60, expiresInSeconds - 60) * 1000
  });

  return body.access_token;
}

export async function translateErnie(input, provider, options = {}) {
  const accessToken = await getAccessToken(provider, options);
  const response = await fetch(resolveErnieChatUrl(provider, accessToken), {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(buildErnieRequest(input)),
    signal: options.signal
  });

  const data = await readResponseBody(response);
  if (!response.ok) {
    throw new Error(`Provider request failed (${response.status}): ${stringifyErrorBody(data, response.statusText)}`);
  }

  if (data?.error_code || data?.error) {
    throw new Error(`Provider request failed: ${stringifyErrorBody(data, "unknown provider error")}`);
  }

  const text = data?.result || data?.choices?.[0]?.message?.content;
  if (!text || typeof text !== "string") {
    throw new Error("Provider response did not include translated text.");
  }

  return {
    text,
    usage: data.usage || null,
    raw: data
  };
}
