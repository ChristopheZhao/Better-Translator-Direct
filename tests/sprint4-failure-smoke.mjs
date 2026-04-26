import assert from "node:assert/strict";

const storageData = new Map();

globalThis.chrome = {
  permissions: {
    async contains({ origins }) {
      return origins?.[0] === "https://already-granted.example/*";
    },
    async request({ origins }) {
      globalThis.__requestedOrigins = origins;
      return true;
    }
  },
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

const { getActiveProvider, normalizeSettings } = await import("../extension/src/core/settings.js");
const {
  getProviderPermissionOrigin,
  hasProviderPermission,
  requestProviderPermission
} = await import("../extension/src/core/permissions.js");
const { translateText } = await import("../extension/src/core/translator.js");

function makeSettings(overrides = {}) {
  return normalizeSettings({
    cache: {
      enabled: false
    },
    providers: {
      deepseek: {
        apiKey: "test-api-key"
      }
    },
    ...overrides
  });
}

async function assertRejectsWithMessage(fn, expectedMessagePart) {
  await assert.rejects(
    fn,
    (error) => {
      assert.equal(error instanceof Error, true);
      assert.equal(error.message.includes(expectedMessagePart), true, error.message);
      return true;
    }
  );
}

const missingKeySettings = makeSettings({
  providers: {
    deepseek: {
      apiKey: ""
    }
  }
});
await assertRejectsWithMessage(
  () => translateText({ text: "Hello", settings: missingKeySettings }),
  "请先在设置中配置 DeepSeek V4 Flash 的 API Key"
);

let authAttempts = 0;
globalThis.fetch = async () => {
  authAttempts += 1;
  return {
    ok: false,
    status: 401,
    async json() {
      return {
        error: {
          message: "invalid api key"
        }
      };
    }
  };
};

await assertRejectsWithMessage(
  () => translateText({ text: "Hello", settings: makeSettings(), retryDelayMs: 0 }),
  "翻译服务鉴权失败"
);
assert.equal(authAttempts, 1);

let limitAttempts = 0;
globalThis.fetch = async () => {
  limitAttempts += 1;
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
};

await assertRejectsWithMessage(
  () => translateText({ text: "Hello", settings: makeSettings(), retryDelayMs: 0 }),
  "翻译服务当前限流或繁忙"
);
assert.equal(limitAttempts, 3);

let networkAttempts = 0;
globalThis.fetch = async () => {
  networkAttempts += 1;
  throw new TypeError("Failed to fetch");
};

await assertRejectsWithMessage(
  () => translateText({ text: "Hello", settings: makeSettings(), retryDelayMs: 0 }),
  "网络请求失败"
);
assert.equal(networkAttempts, 3);

let abortAttempts = 0;
const controller = new AbortController();
controller.abort();
globalThis.fetch = async (_url, init) => {
  abortAttempts += 1;
  if (init?.signal?.aborted) {
    const error = new Error("The operation was aborted.");
    error.name = "AbortError";
    throw error;
  }

  throw new Error("Expected aborted signal");
};

await assertRejectsWithMessage(
  () => translateText({ text: "Hello", settings: makeSettings(), signal: controller.signal, retryDelayMs: 0 }),
  "请求超时或已取消"
);
assert.equal(abortAttempts, 1);

const customSettings = makeSettings({
  activeProviderId: "custom",
  providers: {
    deepseek: {
      apiKey: "test-api-key"
    },
    custom: {
      baseUrl: "https://api.example.com/v1",
      model: "custom-model",
      apiKey: "test-custom-key"
    }
  }
});
const customProvider = getActiveProvider(customSettings);
assert.equal(getProviderPermissionOrigin(customProvider), "https://api.example.com/*");
assert.equal(await hasProviderPermission(customProvider), false);
assert.equal(await requestProviderPermission(customProvider), true);
assert.deepEqual(globalThis.__requestedOrigins, ["https://api.example.com/*"]);

const grantedProvider = {
  ...customProvider,
  baseUrl: "https://already-granted.example/v1"
};
assert.equal(await hasProviderPermission(grantedProvider), true);

console.log("Sprint 4 failure smoke checks passed.");
