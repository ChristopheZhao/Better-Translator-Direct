import { LINE_BREAK_TOKEN, PARAGRAPH_BREAK_TOKEN } from "../core/text.js";

const LANGUAGE_LABELS = {
  auto: "auto-detected language",
  "zh-CN": "Simplified Chinese",
  en: "English",
  ja: "Japanese",
  ko: "Korean"
};

export function resolveChatCompletionsUrl(baseUrl) {
  const trimmed = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("Provider Base URL is required.");
  }

  if (trimmed.endsWith("/chat/completions")) {
    return trimmed;
  }

  return `${trimmed}/chat/completions`;
}

export function buildOpenAICompatibleRequest(input, provider) {
  const sourceLang = LANGUAGE_LABELS[input.sourceLang] || input.sourceLang;
  const targetLang = LANGUAGE_LABELS[input.targetLang] || input.targetLang;
  const formattingInstruction = input.preserveFormatting
    ? [
        "Keep Markdown, code blocks, URLs, and numbers unchanged.",
        `Keep the exact tokens ${LINE_BREAK_TOKEN} and ${PARAGRAPH_BREAK_TOKEN} unchanged, in the same order.`,
        "These tokens represent original line and paragraph breaks."
      ].join(" ")
    : `Keep the meaning faithful and do not add commentary.`;

  return {
    model: provider.model,
    messages: [
      {
        role: "system",
        content: [
          "You are a precise translation engine.",
          "Return only the translated text.",
          formattingInstruction
        ].join(" ")
      },
      {
        role: "user",
        content: [
          `Translate the following text from ${sourceLang} to ${targetLang}.`,
          "",
          input.text
        ].join("\n")
      }
    ],
    temperature: 0.2,
    stream: false,
    ...(provider.extraBody || {})
  };
}

async function readErrorBody(response) {
  try {
    const body = await response.json();
    return body?.error?.message || body?.message || JSON.stringify(body);
  } catch {
    try {
      return await response.text();
    } catch {
      return response.statusText;
    }
  }
}

export async function translateOpenAICompatible(input, provider, options = {}) {
  const url = resolveChatCompletionsUrl(provider.baseUrl);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${provider.apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(buildOpenAICompatibleRequest(input, provider)),
    signal: options.signal
  });

  if (!response.ok) {
    const message = await readErrorBody(response);
    throw new Error(`Provider request failed (${response.status}): ${message}`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text || typeof text !== "string") {
    throw new Error("Provider response did not include translated text.");
  }

  return {
    text,
    usage: data.usage || null,
    raw: data
  };
}
