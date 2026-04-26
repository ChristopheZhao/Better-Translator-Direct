import assert from "node:assert/strict";

const storageData = new Map();

globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        if (typeof key === "string") {
          return { [key]: storageData.get(key) };
        }

        if (Array.isArray(key)) {
          return Object.fromEntries(key.map((item) => [item, storageData.get(item)]));
        }

        if (key && typeof key === "object") {
          return Object.fromEntries(
            Object.entries(key).map(([item, fallback]) => [item, storageData.get(item) ?? fallback])
          );
        }

        return Object.fromEntries(storageData.entries());
      },
      async set(values) {
        for (const [key, value] of Object.entries(values)) {
          storageData.set(key, value);
        }
      }
    }
  }
};

const {
  DEFAULT_SETTINGS,
  getProviderConfigurationIssue,
  getActiveProvider,
  normalizeSettings
} = await import("../extension/src/core/settings.js");
const {
  buildTextChunks,
  replaceParagraphBreaks,
  restoreParagraphBreaks
} = await import("../extension/src/core/text.js");
const { createTranslationCacheKey } = await import("../extension/src/core/cache.js");
const { clearTranslationCache, getTranslationCacheStats } = await import("../extension/src/core/cache.js");
const { normalizeProviderErrorMessage, isRetryableProviderError } = await import("../extension/src/core/errors.js");
const { testActiveProviderConnection } = await import("../extension/src/core/provider-test.js");
const { createTranslationTask, getRecentTranslationTasks, updateTranslationTask } = await import("../extension/src/core/tasks.js");
const { translateText } = await import("../extension/src/core/translator.js");
const { buildQwenMtRequest, resolveQwenMtUrl } = await import("../extension/src/providers/qwen-mt.js");
const { buildErnieRequest, resolveErnieChatUrl, translateErnie } = await import("../extension/src/providers/ernie.js");
const { buildHunyuanTranslationRequest } = await import("../extension/src/providers/hunyuan-translation.js");

assert.deepEqual(buildTextChunks("one\n\ntwo\n\nthree", 7), ["one", "two", "three"]);
assert.equal(restoreParagraphBreaks(replaceParagraphBreaks("one\n\ntwo")), "one\n\ntwo");
assert.equal(restoreParagraphBreaks(replaceParagraphBreaks("one\ntwo\n\nthree")), "one\ntwo\n\nthree");
assert.equal(DEFAULT_SETTINGS.activeProviderId, "deepseek");
assert.equal(getActiveProvider(normalizeSettings()).id, "deepseek");
assert.deepEqual(
  Object.keys(DEFAULT_SETTINGS.providers).filter((providerId) => ["qwen35", "doubaoMini", "hunyuanTranslation"].includes(providerId)),
  ["qwen35", "doubaoMini", "hunyuanTranslation"]
);
assert.equal(
  getProviderConfigurationIssue(normalizeSettings({ activeProviderId: "ernie" }).providers.ernie),
  "请先在设置中配置 百度 ERNIE-Speed-128K 的 API Key、Secret Key。"
);
assert.equal(
  getProviderConfigurationIssue(normalizeSettings({ activeProviderId: "hunyuanTranslation" }).providers.hunyuanTranslation),
  "请先在设置中配置 腾讯混元翻译 的 SecretId、SecretKey。"
);
assert.equal(
  getProviderConfigurationIssue(normalizeSettings({ activeProviderId: "custom" }).providers.custom),
  "请先在设置中配置 Custom OpenAI-compatible 的 API 地址、API Key、模型。"
);
assert.equal(isRetryableProviderError(new Error("Provider request failed (429): temporary overload")), true);
assert.equal(isRetryableProviderError(new Error("Provider request failed (401): invalid api key")), false);
assert.equal(
  normalizeProviderErrorMessage(new Error("Provider request failed (429): temporary overload")).includes("限流或繁忙"),
  true
);

const cacheKeyA = await createTranslationCacheKey({
  providerId: "zhipu",
  model: "glm-4.7-flash",
  sourceLang: "auto",
  targetLang: "zh-CN",
  promptVersion: "test",
  text: "hello"
});
const cacheKeyB = await createTranslationCacheKey({
  providerId: "zhipu",
  model: "glm-4.7-flash",
  sourceLang: "auto",
  targetLang: "en",
  promptVersion: "test",
  text: "hello"
});
assert.notEqual(cacheKeyA, cacheKeyB);

const fetchCalls = [];
const providerFetchMock = async (url, init) => {
  const urlText = String(url);
  const body = init?.body ? JSON.parse(init.body) : null;
  fetchCalls.push({ url: urlText, init, body });

  if (urlText.includes("oauth/2.0/token")) {
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          access_token: "mock-ernie-token",
          expires_in: 3600
        };
      }
    };
  }

  if (urlText.includes("wenxinworkshop/chat/ernie-speed-128k")) {
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          result: "谢谢",
          usage: {
            total_tokens: 7
          }
        };
      }
    };
  }

  if (urlText.includes("dashscope.aliyuncs.com")) {
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          choices: [
            {
              message: {
                content: "早上好"
              }
            }
          ],
          usage: {
            total_tokens: 5
          }
        };
      }
    };
  }

  if (urlText.includes("hunyuan.tencentcloudapi.com")) {
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          Response: {
            Choices: [
              {
                Message: {
                  Content: "你好"
                }
              }
            ],
            Usage: {
              PromptTokens: 2,
              CompletionTokens: 2,
              TotalTokens: 4
            }
          }
        };
      }
    };
  }

  return {
    ok: true,
    status: 200,
    async json() {
      return {
        choices: [
          {
            message: {
                content: "你好<<LINE_BREAK>>行<<PARAGRAPH_BREAK>>世界"
            }
          }
        ],
        usage: {
          total_tokens: 12
        }
      };
    }
  };
};
globalThis.fetch = providerFetchMock;

const settings = normalizeSettings({
  chunkSize: 2000,
  concurrency: 2,
  providers: {
    deepseek: {
      apiKey: "test-api-key"
    }
  }
});

const first = await translateText({
  text: "Hello\nLine\n\nWorld",
  settings
});

assert.equal(first.text, "你好\n行\n\n世界");
assert.equal(first.chunkCount, 1);
assert.equal(fetchCalls.length, 1);
assert.equal(fetchCalls[0].url, "https://api.deepseek.com/chat/completions");
assert.equal(fetchCalls[0].init.headers.Authorization, "Bearer test-api-key");
assert.equal(fetchCalls[0].body.model, "deepseek-v4-flash");
assert.equal(fetchCalls[0].body.messages[1].content.includes("<<PARAGRAPH_BREAK>>"), true);
assert.equal(fetchCalls[0].body.messages[1].content.includes("<<LINE_BREAK>>"), true);
assert.equal(fetchCalls[0].body.messages[0].content.includes("<<LINE_BREAK>>"), true);

const second = await translateText({
  text: "Hello\nLine\n\nWorld",
  settings
});

assert.equal(second.cacheHits, 1);
assert.equal(fetchCalls.length, 1);

const statsBeforeProviderTest = await getTranslationCacheStats();
assert.equal(statsBeforeProviderTest.entryCount, 1);

fetchCalls.length = 0;
const providerTest = await testActiveProviderConnection({
  settings,
  sampleText: "Hello",
  now: (() => {
    let value = 100;
    return () => {
      value += 25;
      return value;
    };
  })()
});
assert.equal(providerTest.provider.id, "deepseek");
assert.equal(providerTest.elapsedMs, 25);
assert.equal(fetchCalls.length, 1);

const statsAfterProviderTest = await getTranslationCacheStats();
assert.equal(statsAfterProviderTest.entryCount, 1);

const task = await createTranslationTask({
  tabId: 7,
  sourceText: "Hello",
  provider: {
    id: "deepseek",
    label: "DeepSeek V4 Flash"
  }
});
await updateTranslationTask(task.id, {
  status: "completed",
  chunkCount: 1
});
const recentTasks = await getRecentTranslationTasks();
assert.equal(recentTasks[0].id, task.id);
assert.equal(recentTasks[0].status, "completed");

let retryAttempts = 0;
globalThis.fetch = async () => {
  retryAttempts += 1;
  if (retryAttempts < 3) {
    return {
      ok: false,
      status: 429,
      async json() {
        return {
          error: {
            message: "temporary overload"
          }
        };
      }
    };
  }

  return {
    ok: true,
    status: 200,
    async json() {
      return {
        choices: [
          {
            message: {
              content: "你好"
            }
          }
        ]
      };
    }
  };
};

const retryResult = await translateText({
  text: "Hello",
  settings: normalizeSettings({
    cache: {
      enabled: false
    },
    providers: {
      deepseek: {
        apiKey: "test-api-key"
      }
    }
  }),
  retryDelayMs: 0
});
assert.equal(retryResult.text, "你好");
assert.equal(retryAttempts, 3);
globalThis.fetch = providerFetchMock;

assert.equal(resolveQwenMtUrl("https://dashscope.aliyuncs.com/compatible-mode/v1"), "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions");
assert.deepEqual(
  buildQwenMtRequest(
    {
      text: "Good morning",
      sourceLang: "auto",
      targetLang: "zh-CN"
    },
    DEFAULT_SETTINGS.providers.qwenMt
  ).translation_options,
  {
    source_lang: "auto",
    target_lang: "Chinese"
  }
);

fetchCalls.length = 0;
const qwenSettings = normalizeSettings({
  activeProviderId: "qwenMt",
  cache: {
    enabled: false
  },
  providers: {
    qwenMt: {
      apiKey: "test-qwen-key"
    }
  }
});
const qwenResult = await translateText({
  text: "1. Good morning\n2. Good night",
  settings: qwenSettings
});

assert.equal(qwenResult.text, "早上好");
assert.equal(fetchCalls.length, 1);
assert.equal(fetchCalls[0].url, "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions");
assert.equal(fetchCalls[0].init.headers.Authorization, "Bearer test-qwen-key");
assert.equal(fetchCalls[0].body.model, "qwen-mt-flash");
assert.equal(fetchCalls[0].body.messages.length, 1);
assert.equal(fetchCalls[0].body.messages[0].content, "1. Good morning\n2. Good night");
assert.equal(fetchCalls[0].body.messages[0].content.includes("<<LINE_BREAK>>"), false);
assert.equal(fetchCalls[0].body.translation_options.target_lang, "Chinese");

const erniePrompt = buildErnieRequest({
  text: "Thank you",
  sourceLang: "en",
  targetLang: "zh-CN",
  preserveFormatting: true
});
assert.equal(erniePrompt.messages[0].role, "user");
assert.equal(erniePrompt.messages[0].content.includes("Simplified Chinese"), true);
assert.equal(erniePrompt.messages[0].content.includes("<<LINE_BREAK>>"), true);
assert.equal(
  resolveErnieChatUrl(
    {
      ...DEFAULT_SETTINGS.providers.ernie,
      baseUrl: "https://aip.baidubce.com/rpc/2.0/ai_custom/v1/wenxinworkshop/chat/completions"
    },
    "mock-token"
  ),
  "https://aip.baidubce.com/rpc/2.0/ai_custom/v1/wenxinworkshop/chat/ernie-speed-128k?access_token=mock-token"
);

fetchCalls.length = 0;
const ernieSettings = normalizeSettings({
  cache: {
    enabled: false
  },
  providers: {
    ernie: {
      apiKey: "test-ernie-api-key",
      secretKey: "test-ernie-secret-key"
    }
  }
});
const ernieResult = await translateErnie({
  text: "Thank you",
  sourceLang: "en",
  targetLang: "zh-CN",
  preserveFormatting: true
}, ernieSettings.providers.ernie);

assert.equal(ernieResult.text, "谢谢");
assert.equal(fetchCalls.length, 2);
assert.equal(fetchCalls[0].url.includes("oauth/2.0/token"), true);
assert.equal(fetchCalls[1].url.includes("/chat/ernie-speed-128k?access_token=mock-ernie-token"), true);
assert.equal(fetchCalls[1].body.messages[0].content.includes("Thank you"), true);

assert.deepEqual(
  buildHunyuanTranslationRequest(
    {
      text: "Hello",
      sourceLang: "en",
      targetLang: "zh-CN"
    },
    DEFAULT_SETTINGS.providers.hunyuanTranslation
  ),
  {
    Model: "hunyuan-translation",
    Stream: false,
    Text: "Hello",
    Target: "zh",
    Source: "en"
  }
);
assert.equal(
  Object.hasOwn(
    buildHunyuanTranslationRequest(
      {
        text: "Hello",
        sourceLang: "auto",
        targetLang: "zh-CN"
      },
      DEFAULT_SETTINGS.providers.hunyuanTranslation
    ),
    "Source"
  ),
  false
);

fetchCalls.length = 0;
const hunyuanSettings = normalizeSettings({
  activeProviderId: "hunyuanTranslation",
  cache: {
    enabled: false
  },
  providers: {
    hunyuanTranslation: {
      apiKey: "AKID-test-secret-id",
      secretKey: "test-secret-key"
    }
  }
});
const hunyuanResult = await translateText({
  text: "Hello",
  settings: hunyuanSettings
});

assert.equal(hunyuanResult.text, "你好");
assert.equal(fetchCalls.length, 1);
assert.equal(fetchCalls[0].url, "https://hunyuan.tencentcloudapi.com");
assert.equal(fetchCalls[0].init.headers["X-TC-Action"], "ChatTranslations");
assert.equal(fetchCalls[0].init.headers.Authorization.includes("Credential=AKID-test-secret-id/"), true);
assert.equal(fetchCalls[0].body.Model, "hunyuan-translation");
assert.equal(fetchCalls[0].body.Text, "Hello");
assert.equal(fetchCalls[0].body.Target, "zh");

const clearedStats = await clearTranslationCache();
assert.equal(clearedStats.entryCount, 0);

console.log("Sprint 2 smoke checks passed.");
