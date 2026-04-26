const providerName = document.querySelector("#providerName");
const modelName = document.querySelector("#modelName");
const configuredState = document.querySelector("#configuredState");
const targetLang = document.querySelector("#targetLang");
const message = document.querySelector("#message");
const translateSelectionButton = document.querySelector("#translateSelection");
const refreshButton = document.querySelector("#refreshStatus");
const openOptionsButton = document.querySelector("#openOptions");

const LANGUAGE_LABELS = {
  auto: "自动检测",
  "zh-CN": "简体中文",
  en: "英语",
  ja: "日语",
  ko: "韩语"
};

function formatLanguage(language) {
  return LANGUAGE_LABELS[language] || language || "未配置";
}

function setMessage(text, variant = "") {
  message.textContent = text;
  message.className = `message ${variant}`.trim();
}

function setBusy(isBusy) {
  translateSelectionButton.disabled = isBusy;
  refreshButton.disabled = isBusy;
}

function renderSummary(summary) {
  const provider = summary.activeProvider;

  providerName.textContent = provider?.label || "未配置";
  modelName.textContent = provider?.model || "未配置";
  targetLang.textContent = formatLanguage(summary.targetLang);

  configuredState.textContent = provider?.configured ? "可以使用" : "需要设置";
  configuredState.className = provider?.configured ? "ok" : "error";
}

async function refreshStatus() {
  setMessage("");

  try {
    const response = await chrome.runtime.sendMessage({ type: "BT_GET_SETTINGS_SUMMARY" });
    if (!response?.ok) {
      throw new Error(response?.error || "读取配置失败");
    }

    renderSummary(response.summary);
  } catch (error) {
    setMessage(error instanceof Error ? error.message : String(error), "error");
  }
}

refreshButton.addEventListener("click", refreshStatus);

translateSelectionButton.addEventListener("click", async () => {
  setBusy(true);
  setMessage("正在翻译当前选区...");

  try {
    const response = await chrome.runtime.sendMessage({ type: "BT_TRANSLATE_ACTIVE_SELECTION" });
    if (!response?.ok) {
      throw new Error(response?.error || "翻译失败");
    }

    const failed = response.result?.partialFailureCount || 0;
    setMessage(failed ? `译文已显示，${failed} 段需要重试。` : "译文已显示在页面上。", failed ? "" : "ok");
  } catch (error) {
    setMessage(error instanceof Error ? error.message : String(error), "error");
  } finally {
    setBusy(false);
  }
});

openOptionsButton.addEventListener("click", async () => {
  try {
    await chrome.runtime.sendMessage({ type: "BT_OPEN_OPTIONS" });
    window.close();
  } catch (error) {
    setMessage(error instanceof Error ? error.message : String(error), "error");
  }
});

refreshStatus();
