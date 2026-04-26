import { getActiveProvider, getSettingsSummary, loadSettings, redactProvider } from "../core/settings.js";
import { translateText } from "../core/translator.js";
import { testActiveProviderConnection } from "../core/provider-test.js";
import { createTranslationTask, getRecentTranslationTasks, updateTranslationTask } from "../core/tasks.js";

const MENU_TRANSLATE_SELECTION = "better-translator-direct.translate-selection";
const CONTENT_SCRIPT_FILE = "src/content/content.js";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_TRANSLATE_SELECTION,
      title: "Better Translator: 翻译选中文本",
      contexts: ["selection"]
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_TRANSLATE_SELECTION || !tab?.id) {
    return;
  }

  translateSelectionForTab(tab.id, info.selectionText || "").catch(async (error) => {
    await setActionError(tab.id, getErrorMessage(error));
    sendTabMessage(tab.id, {
      type: "BT_TRANSLATION_ERROR",
      error: getErrorMessage(error)
    });
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then((response) => sendResponse(response))
    .catch((error) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      });
    });

  return true;
});

async function handleMessage(message) {
  switch (message?.type) {
    case "BT_GET_SETTINGS_SUMMARY": {
      const settings = await loadSettings();
      return {
        ok: true,
        summary: getSettingsSummary(settings)
      };
    }

    case "BT_OPEN_OPTIONS": {
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    }

    case "BT_TRANSLATE_ACTIVE_SELECTION": {
      return translateActiveSelection();
    }

    case "BT_TRANSLATE_TEXT": {
      const settings = await loadSettings();
      const result = await translateText({
        text: message.text || "",
        settings
      });
      return {
        ok: true,
        result
      };
    }

    case "BT_TEST_ACTIVE_PROVIDER": {
      const settings = await loadSettings();
      const result = await testActiveProviderConnection({ settings });
      return {
        ok: true,
        result
      };
    }

    case "BT_GET_RECENT_TASKS": {
      const tasks = await getRecentTranslationTasks();
      return {
        ok: true,
        tasks
      };
    }

    case "BT_CONTENT_READY": {
      return { ok: true };
    }

    default:
      return {
        ok: false,
        error: "Unsupported message type"
      };
  }
}

function getErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

async function sendTabMessage(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    return null;
  }
}

async function injectContentScript(tabId) {
  if (!chrome.scripting?.executeScript) {
    return false;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [CONTENT_SCRIPT_FILE]
    });
    return true;
  } catch {
    return false;
  }
}

async function ensureContentScript(tabId) {
  const existing = await sendTabMessage(tabId, { type: "BT_CONTENT_READY" });
  if (existing?.ok) {
    return true;
  }

  const injected = await injectContentScript(tabId);
  if (!injected) {
    return false;
  }

  const ready = await sendTabMessage(tabId, { type: "BT_CONTENT_READY" });
  return Boolean(ready?.ok);
}

async function setActionError(tabId, message) {
  try {
    await chrome.action.setBadgeText({ tabId, text: "!" });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#b42318" });
    await chrome.action.setTitle({
      tabId,
      title: `Better Translator - ${message}`
    });
  } catch {
    // Badge feedback is best-effort; restricted pages can still reject it.
  }
}

async function clearActionFeedback(tabId) {
  try {
    await chrome.action.setBadgeText({ tabId, text: "" });
    await chrome.action.setTitle({ tabId, title: "Better Translator" });
  } catch {
    // Best-effort cleanup only.
  }
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });
  return tabs[0] || null;
}

async function translateActiveSelection() {
  const tab = await getActiveTab();
  if (!tab?.id) {
    throw new Error("没有可用的当前标签页。");
  }

  await ensureContentScript(tab.id);
  const response = await sendTabMessage(tab.id, { type: "BT_GET_SELECTION_TEXT" });
  const selectedText = response?.text || "";
  return translateSelectionForTab(tab.id, selectedText);
}

async function translateSelectionForTab(tabId, selectionText) {
  const contentReady = await ensureContentScript(tabId);
  let text = String(selectionText || "").trim();
  if (!text && contentReady) {
    const response = await sendTabMessage(tabId, { type: "BT_GET_SELECTION_TEXT" });
    text = String(response?.text || "").trim();
  }

  if (!contentReady) {
    throw new Error("当前页面暂时无法显示翻译结果，请刷新页面后重试，或确认该页面允许扩展访问。");
  }

  if (!text) {
    await sendTabMessage(tabId, {
      type: "BT_TRANSLATION_ERROR",
      error: "请先在页面中选中要翻译的文本。"
    });
    throw new Error("请先在页面中选中要翻译的文本。");
  }

  await clearActionFeedback(tabId);
  await sendTabMessage(tabId, {
    type: "BT_CONTEXT_SELECTION_READY",
    selectionText: text
  });

  const settings = await loadSettings();
  const provider = getActiveProvider(settings);
  const task = await createTranslationTask({
    tabId,
    sourceText: text,
    provider: redactProvider(provider)
  });

  await sendTabMessage(tabId, {
    type: "BT_TRANSLATION_STARTED",
    sourceText: text,
    taskId: task.id
  });

  let result;
  try {
    result = await translateText({
      text,
      settings
    });
  } catch (error) {
    await updateTranslationTask(task.id, {
      status: "failed",
      error: getErrorMessage(error)
    });
    await sendTabMessage(tabId, {
      type: "BT_TRANSLATION_ERROR",
      error: getErrorMessage(error),
      taskId: task.id
    });
    throw error;
  }

  await updateTranslationTask(task.id, {
    status: "completed",
    chunkCount: result.chunkCount,
    partialFailureCount: result.partialFailureCount,
    cacheHits: result.cacheHits
  });

  await sendTabMessage(tabId, {
    type: "BT_TRANSLATION_RESULT",
    taskId: task.id,
    result
  });

  return {
    ok: true,
    result: {
      chunkCount: result.chunkCount,
      partialFailureCount: result.partialFailureCount,
      cacheHits: result.cacheHits,
      provider: result.provider,
      taskId: task.id
    }
  };
}
