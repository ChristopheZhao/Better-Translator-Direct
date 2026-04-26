import {
  DEFAULT_SETTINGS,
  PROVIDER_ORDER,
  getActiveProvider,
  getProviderConfigurationIssue,
  getProviderOriginPattern,
  isProviderConfigured,
  loadSettings,
  normalizeSettings,
  resetSettings,
  saveSettings
} from "../core/settings.js";
import { clearTranslationCache, getTranslationCacheStats } from "../core/cache.js";
import { hasProviderPermission, requestProviderPermission } from "../core/permissions.js";

const form = document.querySelector("#settingsForm");
const saveState = document.querySelector("#saveState");
const providerSelect = document.querySelector("#activeProviderId");
const modelInput = document.querySelector("#model");
const baseUrlInput = document.querySelector("#baseUrl");
const baseUrlRow = document.querySelector("#baseUrlRow");
const apiKeyLabel = document.querySelector("#apiKeyLabel");
const apiKeyInput = document.querySelector("#apiKey");
const secretKeyLabel = document.querySelector("#secretKeyLabel");
const secretKeyInput = document.querySelector("#secretKey");
const secretKeyRow = document.querySelector("#secretKeyRow");
const showSecretsInput = document.querySelector("#showSecrets");
const sourceLangSelect = document.querySelector("#sourceLang");
const targetLangSelect = document.querySelector("#targetLang");
const chunkSizeInput = document.querySelector("#chunkSize");
const concurrencyInput = document.querySelector("#concurrency");
const timeoutMsInput = document.querySelector("#timeoutMs");
const cacheMaxEntriesInput = document.querySelector("#cacheMaxEntries");
const preserveFormattingInput = document.querySelector("#preserveFormatting");
const cacheEnabledInput = document.querySelector("#cacheEnabled");
const reloadButton = document.querySelector("#reloadSettings");
const resetButton = document.querySelector("#resetSettings");
const providerHelp = document.querySelector("#providerHelp");
const testProviderButton = document.querySelector("#testProvider");
const providerTestState = document.querySelector("#providerTestState");
const clearCacheButton = document.querySelector("#clearCache");
const cacheState = document.querySelector("#cacheState");

const PROVIDER_HELP = {
  deepseek: "当前默认 · 低成本通用翻译 · 单 API Key",
  qwen35: "综合性价比候选 · OpenAI-compatible · 单 API Key",
  qwenMt: "专用翻译模型 · 低延迟 · 单 API Key",
  doubaoMini: "豆包轻量模型 · OpenAI-compatible · 单 API Key",
  hunyuanTranslation: "腾讯云翻译接口 · 需要 SecretId + SecretKey",
  zhipu: "历史备选 · 当前可能遇到服务繁忙",
  ernie: "兼容当前后端路线 · API Key + Secret Key",
  custom: "高级自定义 · 兼容 OpenAI Chat Completions"
};

function providerRequiresSecretKey(provider) {
  return Boolean(provider?.requiresSecretKey);
}

let settings = normalizeSettings();
let renderedProviderId = settings.activeProviderId;
let hasUnsavedChanges = false;

function setStatus(text, variant = "") {
  saveState.textContent = text;
  saveState.className = `status-chip ${variant}`.trim();
}

function setInlineState(element, text, variant = "") {
  element.textContent = text;
  element.className = `inline-state ${variant}`.trim();
}

function markUnsaved() {
  if (hasUnsavedChanges) {
    return;
  }

  hasUnsavedChanges = true;
  setStatus("有未保存更改，保存后翻译服务才会切换。");
  setInlineState(providerTestState, "");
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getProviderTestSummary(result) {
  const translatedText = String(result?.translatedText || "").replace(/\s+/g, " ").trim();
  const sample = translatedText ? ` · ${translatedText.slice(0, 40)}` : "";
  return `测试通过 · ${result?.elapsedMs ?? 0}ms${sample}`;
}

function populateProviderSelect() {
  providerSelect.textContent = "";

  for (const providerId of PROVIDER_ORDER) {
    const provider = DEFAULT_SETTINGS.providers[providerId];
    const option = document.createElement("option");
    option.value = providerId;
    option.textContent = provider.label;
    providerSelect.append(option);
  }
}

function persistDisplayedProvider() {
  const provider = settings.providers[renderedProviderId];
  if (!provider) {
    return;
  }

  provider.model = modelInput.value.trim();
  provider.apiKey = apiKeyInput.value.trim();
  provider.baseUrl = baseUrlInput.value.trim();

  if (providerRequiresSecretKey(provider)) {
    provider.secretKey = secretKeyInput.value.trim();
  }
}

function readGlobalFields() {
  settings.sourceLang = sourceLangSelect.value;
  settings.targetLang = targetLangSelect.value;
  settings.chunkSize = Number(chunkSizeInput.value);
  settings.concurrency = Number(concurrencyInput.value);
  settings.timeoutMs = Number(timeoutMsInput.value);
  settings.preserveFormatting = preserveFormattingInput.checked;
  settings.cache.enabled = cacheEnabledInput.checked;
  settings.cache.maxEntries = Number(cacheMaxEntriesInput.value);
}

function renderProviderFields(provider) {
  modelInput.value = provider.model || "";
  baseUrlInput.value = provider.baseUrl || "";
  apiKeyInput.value = provider.apiKey || "";
  secretKeyInput.value = provider.secretKey || "";
  apiKeyLabel.textContent = provider.apiKeyLabel || "API Key";
  secretKeyLabel.textContent = provider.secretKeyLabel || "Secret Key";
  providerHelp.textContent = PROVIDER_HELP[provider.id] || "";

  const isCustom = provider.id === "custom";
  const hasSecretKey = providerRequiresSecretKey(provider);

  baseUrlRow.classList.toggle("hidden", !isCustom);
  baseUrlInput.disabled = !isCustom;
  secretKeyRow.classList.toggle("hidden", !hasSecretKey);

  const inputType = showSecretsInput.checked ? "text" : "password";
  apiKeyInput.type = inputType;
  secretKeyInput.type = inputType;
}

function render() {
  settings = normalizeSettings(settings);
  renderedProviderId = settings.activeProviderId;

  const provider = getActiveProvider(settings);

  providerSelect.value = settings.activeProviderId;
  sourceLangSelect.value = settings.sourceLang;
  targetLangSelect.value = settings.targetLang;
  chunkSizeInput.value = String(settings.chunkSize);
  concurrencyInput.value = String(settings.concurrency);
  timeoutMsInput.value = String(settings.timeoutMs);
  preserveFormattingInput.checked = settings.preserveFormatting;
  cacheEnabledInput.checked = settings.cache.enabled;
  cacheMaxEntriesInput.value = String(settings.cache.maxEntries);

  renderProviderFields(provider);

  const providerIssue = getProviderConfigurationIssue(provider);
  const providerStatus = isProviderConfigured(provider) ? "已配置" : providerIssue.replace(/^请先在设置中配置\s*/, "缺少 ");
  const origin = getProviderOriginPattern(provider);
  setStatus(origin ? `${providerStatus}：${provider.label}` : providerStatus, providerStatus === "已配置" ? "ok" : "");
}

async function loadAndRender() {
  settings = await loadSettings();
  hasUnsavedChanges = false;
  render();
  await refreshCacheStats();
}

async function saveCurrentSettings() {
  persistDisplayedProvider();
  readGlobalFields();
  settings = await saveSettings(settings);
  hasUnsavedChanges = false;
  render();
  setStatus("已保存", "ok");
  await refreshCacheStats();
  return settings;
}

async function ensureCustomProviderPermission(provider) {
  if (provider.id !== "custom") {
    return true;
  }

  const hasPermission = await hasProviderPermission(provider);
  if (hasPermission) {
    return true;
  }

  const granted = await requestProviderPermission(provider);
  if (!granted) {
    throw new Error("未授予自定义服务的域名访问权限。");
  }

  return true;
}

async function refreshCacheStats() {
  const stats = await getTranslationCacheStats();
  setInlineState(cacheState, `缓存 ${stats.entryCount} 条 · ${formatBytes(stats.approximateBytes)}`, stats.entryCount ? "" : "muted");
}

providerSelect.addEventListener("change", () => {
  persistDisplayedProvider();
  readGlobalFields();
  settings.activeProviderId = providerSelect.value;
  render();
  markUnsaved();
});

showSecretsInput.addEventListener("change", () => {
  const type = showSecretsInput.checked ? "text" : "password";
  apiKeyInput.type = type;
  secretKeyInput.type = type;
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  try {
    await saveCurrentSettings();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  }
});

form.addEventListener("input", (event) => {
  if (event.target === showSecretsInput) {
    return;
  }

  markUnsaved();
});

reloadButton.addEventListener("click", async () => {
  await loadAndRender();
  setStatus("已重新加载", "ok");
  setInlineState(providerTestState, "");
});

resetButton.addEventListener("click", async () => {
  const confirmed = window.confirm("恢复默认设置会清空已保存的密钥。");
  if (!confirmed) {
    return;
  }

  settings = await resetSettings();
  hasUnsavedChanges = false;
  showSecretsInput.checked = false;
  render();
  await refreshCacheStats();
  setStatus("已恢复默认", "ok");
});

testProviderButton.addEventListener("click", async () => {
  testProviderButton.disabled = true;
  setInlineState(providerTestState, "正在测试...");

  try {
    await saveCurrentSettings();
    await ensureCustomProviderPermission(getActiveProvider(settings));
    const response = await chrome.runtime.sendMessage({ type: "BT_TEST_ACTIVE_PROVIDER" });
    if (!response?.ok) {
      throw new Error(response?.error || "服务测试失败");
    }

    setInlineState(providerTestState, getProviderTestSummary(response.result), "ok");
  } catch (error) {
    setInlineState(providerTestState, error instanceof Error ? error.message : String(error), "error");
  } finally {
    testProviderButton.disabled = false;
  }
});

clearCacheButton.addEventListener("click", async () => {
  const confirmed = window.confirm("清空本地翻译缓存不会删除服务密钥，但已缓存的译文会被移除。");
  if (!confirmed) {
    return;
  }

  await clearTranslationCache();
  await refreshCacheStats();
  setStatus("缓存已清空", "ok");
});

populateProviderSelect();
loadAndRender().catch((error) => {
  setStatus(error instanceof Error ? error.message : String(error), "error");
});
