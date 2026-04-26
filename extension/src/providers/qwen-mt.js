const QWEN_LANGUAGE_LABELS = {
  auto: "auto",
  "zh-CN": "Chinese",
  en: "English",
  ja: "Japanese",
  ko: "Korean"
};

export function resolveQwenMtUrl(baseUrl) {
  const trimmed = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("Provider Base URL is required.");
  }

  if (trimmed.endsWith("/chat/completions")) {
    return trimmed;
  }

  return `${trimmed}/chat/completions`;
}

export function buildQwenMtRequest(input, provider) {
  const sourceLang = QWEN_LANGUAGE_LABELS[input.sourceLang] || input.sourceLang || "auto";
  const targetLang = QWEN_LANGUAGE_LABELS[input.targetLang] || input.targetLang;

  return {
    model: provider.model,
    messages: [
      {
        role: "user",
        content: input.text
      }
    ],
    translation_options: {
      source_lang: sourceLang,
      target_lang: targetLang
    },
    stream: false
  };
}

async function readErrorBody(response) {
  try {
    const body = await response.json();
    return body?.error?.message || body?.message || body?.error_msg || JSON.stringify(body);
  } catch {
    try {
      return await response.text();
    } catch {
      return response.statusText;
    }
  }
}

export async function translateQwenMt(input, provider, options = {}) {
  const url = resolveQwenMtUrl(provider.baseUrl);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${provider.apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(buildQwenMtRequest(input, provider)),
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
