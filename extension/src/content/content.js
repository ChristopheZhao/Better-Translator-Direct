(function bootstrapBetterTranslatorDirect() {
  if (typeof window.__betterTranslatorDirectCleanup === "function") {
    try {
      window.__betterTranslatorDirectCleanup();
    } catch {
      // A previous content-script context can be invalid after extension reload.
    }
  }

  window.__betterTranslatorDirectLoaded = true;

  const OVERLAY_ID = "better-translator-direct-overlay";
  const LANGUAGE_LABELS = {
    auto: "自动检测",
    "zh-CN": "简体中文",
    en: "英语",
    ja: "日语",
    ko: "韩语"
  };

  let lastSelectedText = "";
  let currentOverlaySourceText = "";

  function normalizeSelectedText(text) {
    const normalized = String(text || "")
      .replace(/\r\n?/g, "\n")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    return mergeStandaloneListMarkers(normalized);
  }

  function isStandaloneListMarker(text) {
    return /^((?:[-*+•])|(?:\d+|[A-Za-z])[.)、]|[（(]?\d+[）)])$/.test(String(text || "").trim());
  }

  function mergeStandaloneListMarkers(text) {
    const lines = String(text || "").split("\n");
    const merged = [];

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].trim();

      if (isStandaloneListMarker(line)) {
        let nextIndex = index + 1;
        while (nextIndex < lines.length && !lines[nextIndex].trim()) {
          nextIndex += 1;
        }

        if (nextIndex < lines.length && !hasLeadingListMarker(lines[nextIndex])) {
          merged.push(`${line} ${lines[nextIndex].trim()}`);
          index = nextIndex;
          continue;
        }
      }

      merged.push(lines[index]);
    }

    return merged.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function hasLeadingListMarker(text) {
    return /^((?:[-*+•])|(?:\d+|[A-Za-z])[.)、]|[（(]?\d+[）)])\s+/.test(String(text || "").trim());
  }

  function toAlphaListMarker(value, uppercase) {
    let number = Math.max(1, value);
    let marker = "";

    while (number > 0) {
      number -= 1;
      marker = String.fromCharCode(97 + (number % 26)) + marker;
      number = Math.floor(number / 26);
    }

    return uppercase ? marker.toUpperCase() : marker;
  }

  function toRomanListMarker(value, uppercase) {
    const numerals = [
      [1000, "m"],
      [900, "cm"],
      [500, "d"],
      [400, "cd"],
      [100, "c"],
      [90, "xc"],
      [50, "l"],
      [40, "xl"],
      [10, "x"],
      [9, "ix"],
      [5, "v"],
      [4, "iv"],
      [1, "i"]
    ];
    let number = Math.max(1, Math.min(3999, value));
    let marker = "";

    for (const [amount, numeral] of numerals) {
      while (number >= amount) {
        marker += numeral;
        number -= amount;
      }
    }

    return uppercase ? marker.toUpperCase() : marker;
  }

  function getOrderedMarkerValue(list, item, index, itemCount) {
    const itemValue = Number.parseInt(item.getAttribute("value") || "", 10);
    if (Number.isFinite(itemValue)) {
      return itemValue;
    }

    if (list.hasAttribute("reversed")) {
      const start = Number.parseInt(list.getAttribute("start") || "", 10);
      return (Number.isFinite(start) ? start : itemCount) - index;
    }

    const start = Number.parseInt(list.getAttribute("start") || "", 10);
    return (Number.isFinite(start) ? start : 1) + index;
  }

  function getListMarker(list, item, index, itemCount) {
    if (list.tagName === "UL") {
      return "•";
    }

    const value = getOrderedMarkerValue(list, item, index, itemCount);
    const type = list.getAttribute("type") || "1";

    if (type === "a" || type === "A") {
      return `${toAlphaListMarker(value, type === "A")}.`;
    }

    if (type === "i" || type === "I") {
      return `${toRomanListMarker(value, type === "I")}.`;
    }

    return `${value}.`;
  }

  function addListMarkers(container) {
    for (const list of container.querySelectorAll("ol, ul")) {
      const items = Array.from(list.children).filter((child) => child.tagName === "LI");

      items.forEach((item, index) => {
        if (hasLeadingListMarker(item.innerText || item.textContent || "")) {
          return;
        }

        const markerTarget = findFirstTextContainer(item);
        markerTarget.insertBefore(document.createTextNode(`${getListMarker(list, item, index, items.length)} `), markerTarget.firstChild);
      });
    }
  }

  function findFirstTextContainer(element) {
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE && child.textContent.trim()) {
        return element;
      }

      if (child.nodeType === Node.ELEMENT_NODE && !["OL", "UL"].includes(child.tagName)) {
        const target = findFirstTextContainer(child);
        if (target) {
          return target;
        }
      }
    }

    return element;
  }

  function extractListMarkersFromNativeText(text) {
    const normalized = normalizeSelectedText(text);
    const markers = [];
    const markerPattern = /(?:^|[^\p{L}\p{N}])((?:\d+|[A-Za-z])[.)、]|[（(]?\d+[）)]|[-*+•])\s+/gu;
    let match;

    while ((match = markerPattern.exec(normalized)) !== null) {
      markers.push(match[1]);
    }

    return markers;
  }

  function restoreNativeListMarkers(structuredText, nativeText) {
    const lines = normalizeSelectedText(structuredText)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const markers = extractListMarkersFromNativeText(nativeText);

    if (!markers.length || lines.some(hasLeadingListMarker)) {
      return structuredText;
    }

    const firstListLineIndex = lines.length - markers.length;
    if (firstListLineIndex < 0 || firstListLineIndex > 1) {
      return structuredText;
    }

    return lines
      .map((line, index) => {
        const marker = markers[index - firstListLineIndex];
        return marker ? `${marker} ${line}` : line;
      })
      .join("\n");
  }

  function getStructuredSelectionText(selection) {
    const pieces = [];

    for (let index = 0; index < selection.rangeCount; index += 1) {
      const range = selection.getRangeAt(index);
      const container = document.createElement("div");
      container.style.position = "fixed";
      container.style.left = "-100000px";
      container.style.top = "0";
      container.style.width = "720px";
      container.style.pointerEvents = "none";
      container.style.whiteSpace = "pre-wrap";
      container.append(range.cloneContents());
      addListMarkers(container);
      document.documentElement.append(container);

      try {
        pieces.push(container.innerText || container.textContent || "");
      } finally {
        container.remove();
      }
    }

    return normalizeSelectedText(pieces.join("\n\n"));
  }

  function getSelectedText() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      return "";
    }

    const nativeText = selection.toString();
    const structuredText = getStructuredSelectionText(selection);
    return restoreNativeListMarkers(structuredText, nativeText) || normalizeSelectedText(nativeText);
  }

  function rememberSelectedText() {
    const selectedText = getSelectedText();
    if (selectedText) {
      lastSelectedText = selectedText;
    }
  }

  function getSelectionTextForRequest() {
    return getSelectedText() || lastSelectedText;
  }

  function createButton(label, className) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    return button;
  }

  function createIconButton(label, text, className) {
    const button = createButton(text, className);
    button.setAttribute("aria-label", label);
    button.title = label;
    return button;
  }

  function formatTargetLanguage(language) {
    return LANGUAGE_LABELS[language] || language || "";
  }

  function buildResultMeta(result) {
    const meta = [];
    const providerLabel = result.provider?.label || "";
    const targetLanguage = formatTargetLanguage(result.targetLang);

    if (providerLabel) {
      meta.push(`服务：${providerLabel}`);
    }

    if (targetLanguage) {
      meta.push(`目标：${targetLanguage}`);
    }

    if (result.chunkCount > 1) {
      meta.push(`已翻译 ${result.chunkCount} 段`);
    }

    if (result.cacheHits) {
      meta.push(`本地缓存命中 ${result.cacheHits} 段`);
    }

    if (result.partialFailureCount) {
      meta.push(`${result.partialFailureCount} 段需要重试`);
    }

    return meta;
  }

  function ensureOverlay() {
    let host = document.querySelector(`#${OVERLAY_ID}`);
    if (host?.shadowRoot) {
      return host.shadowRoot;
    }

    host = document.createElement("div");
    host.id = OVERLAY_ID;
    host.style.position = "fixed";
    host.style.zIndex = "2147483647";
    host.style.inset = "auto 20px 20px auto";
    document.documentElement.append(host);

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
        color-scheme: light;
        font-family: Inter, "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      }

      .panel {
        width: min(520px, calc(100vw - 32px));
        max-height: min(680px, calc(100vh - 32px));
        display: grid;
        grid-template-rows: auto minmax(0, 1fr) auto;
        overflow: hidden;
        border: 1px solid #d9dfeb;
        border-radius: 8px;
        background: #fff;
        box-shadow: 0 18px 52px rgba(23, 32, 51, 0.22);
        color: #172033;
      }

      .panel.expanded {
        width: min(780px, calc(100vw - 32px));
        max-height: min(820px, calc(100vh - 32px));
      }

      .panel.minimized {
        width: min(320px, calc(100vw - 32px));
        grid-template-rows: auto;
      }

      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 14px 10px;
        border-bottom: 1px solid #d9dfeb;
      }

      .title-wrap {
        min-width: 0;
      }

      .brand {
        margin: 0 0 2px;
        color: #0f766e;
        font-size: 11px;
        font-weight: 800;
        line-height: 1.2;
      }

      h2 {
        margin: 0;
        font-size: 16px;
        line-height: 1.3;
        letter-spacing: 0;
        overflow-wrap: anywhere;
      }

      .header-actions {
        display: flex;
        flex: none;
        gap: 6px;
      }

      .body {
        display: grid;
        gap: 12px;
        overflow: auto;
        padding: 14px 16px;
      }

      .section {
        min-width: 0;
      }

      .label {
        margin: 0 0 6px;
        color: #657086;
        font-size: 12px;
        font-weight: 700;
      }

      .meta-list {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .meta-list li {
        min-height: 24px;
        display: inline-flex;
        align-items: center;
        border: 1px solid #d9dfeb;
        border-radius: 999px;
        background: #f7f9fc;
        color: #4b5567;
        font-size: 12px;
        font-weight: 700;
        line-height: 1.2;
        padding: 3px 8px;
      }

      .text {
        overflow: auto;
        margin: 0;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: 13px;
        line-height: 1.58;
      }

      .source {
        max-height: 130px;
        color: #657086;
      }

      .translated {
        max-height: min(44vh, 420px);
        color: #172033;
        font-size: 14px;
        line-height: 1.68;
      }

      .panel.expanded .translated {
        max-height: min(64vh, 640px);
        font-size: 15px;
        line-height: 1.72;
      }

      .status {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        margin: 0;
        color: #0f766e;
        font-size: 13px;
        line-height: 1.45;
      }

      .error {
        color: #b42318;
      }

      .warning {
        color: #b45309;
      }

      .spinner {
        width: 14px;
        height: 14px;
        flex: none;
        margin-top: 2px;
        border: 2px solid #b7e3de;
        border-top-color: #0f766e;
        border-radius: 999px;
        animation: bt-spin 0.8s linear infinite;
      }

      @keyframes bt-spin {
        to {
          transform: rotate(360deg);
        }
      }

      footer {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        padding: 12px 14px;
        border-top: 1px solid #d9dfeb;
      }

      footer[hidden] {
        display: none;
      }

      .minimized-bar {
        display: none;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
      }

      .minimized-title {
        margin: 0;
        min-width: 0;
        overflow: hidden;
        color: #172033;
        font-size: 13px;
        font-weight: 800;
        line-height: 1.35;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .panel.minimized header,
      .panel.minimized .body,
      .panel.minimized footer {
        display: none;
      }

      .panel.minimized .minimized-bar {
        display: flex;
      }

      button {
        min-height: 34px;
        border: 1px solid #d9dfeb;
        border-radius: 6px;
        background: #fff;
        color: #172033;
        font: inherit;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0;
        padding: 6px 10px;
        cursor: pointer;
      }

      button.primary {
        border-color: #0f766e;
        background: #0f766e;
        color: #fff;
      }

      button.icon {
        width: 34px;
        padding: 0;
        font-size: 16px;
        line-height: 1;
      }

      button:focus {
        outline: 2px solid #2563eb;
        outline-offset: 2px;
      }

      @media (max-width: 560px) {
        .panel,
        .panel.expanded {
          width: calc(100vw - 24px);
          max-height: calc(100vh - 24px);
        }

        .translated,
        .panel.expanded .translated {
          max-height: min(58vh, 520px);
          font-size: 14px;
        }
      }
    `;

    const panel = document.createElement("section");
    panel.className = "panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-live", "polite");

    const header = document.createElement("header");
    const titleWrap = document.createElement("div");
    titleWrap.className = "title-wrap";
    const brand = document.createElement("p");
    brand.className = "brand";
    brand.textContent = "Better Translator";
    const title = document.createElement("h2");
    title.className = "title";
    titleWrap.append(brand, title);

    const headerActions = document.createElement("div");
    headerActions.className = "header-actions";
    const expandButton = createIconButton("切换阅读模式", "⤢", "icon expand");
    const minimizeButton = createIconButton("收起", "−", "icon minimize");
    const closeButton = createIconButton("关闭", "×", "icon close");
    headerActions.append(expandButton, minimizeButton, closeButton);
    header.append(titleWrap, headerActions);

    const body = document.createElement("div");
    body.className = "body";

    const footer = document.createElement("footer");
    const copyButton = createButton("复制译文", "copy primary");
    footer.append(copyButton);

    const minimizedBar = document.createElement("div");
    minimizedBar.className = "minimized-bar";
    const minimizedTitle = document.createElement("p");
    minimizedTitle.className = "minimized-title";
    const restoreButton = createButton("展开", "restore primary");
    minimizedBar.append(minimizedTitle, restoreButton);

    closeButton.addEventListener("click", () => {
      host.remove();
    });

    minimizeButton.addEventListener("click", () => {
      panel.classList.add("minimized");
      panel.dataset.userMinimized = "true";
    });

    restoreButton.addEventListener("click", () => {
      panel.classList.remove("minimized");
      delete panel.dataset.userMinimized;
    });

    expandButton.addEventListener("click", () => {
      const expanded = panel.classList.toggle("expanded");
      expandButton.title = expanded ? "退出阅读模式" : "切换阅读模式";
      expandButton.setAttribute("aria-label", expandButton.title);
    });

    copyButton.addEventListener("click", async () => {
      const translatedText = shadow.querySelector(".translated")?.textContent || "";
      try {
        await navigator.clipboard.writeText(translatedText);
        copyButton.textContent = "已复制";
      } catch {
        copyButton.textContent = "复制失败";
      }
    });

    panel.append(header, body, footer, minimizedBar);
    shadow.append(style, panel);
    return shadow;
  }

  function appendStatus(body, status, variant) {
    if (!status) {
      return;
    }

    const statusElement = document.createElement("p");
    statusElement.className = `status ${variant || ""}`.trim();
    if (variant === "loading") {
      const spinner = document.createElement("span");
      spinner.className = "spinner";
      statusElement.append(spinner);
    }
    const statusText = document.createElement("span");
    statusText.textContent = status;
    statusElement.append(statusText);
    body.append(statusElement);
  }

  function appendMetaList(body, metaItems) {
    if (!metaItems?.length) {
      return;
    }

    const list = document.createElement("ul");
    list.className = "meta-list";
    for (const item of metaItems) {
      const listItem = document.createElement("li");
      listItem.textContent = item;
      list.append(listItem);
    }
    body.append(list);
  }

  function appendTextSection(body, label, text, className) {
    if (!text) {
      return;
    }

    const section = document.createElement("section");
    section.className = "section";
    const sectionLabel = document.createElement("p");
    sectionLabel.className = "label";
    sectionLabel.textContent = label;
    const pre = document.createElement("pre");
    pre.className = `text ${className}`.trim();
    pre.textContent = text;
    section.append(sectionLabel, pre);
    body.append(section);
  }

  function renderOverlay({ title, sourceText, translatedText, error, status, metaItems, variant, forceOpen }) {
    const shadow = ensureOverlay();
    const panel = shadow.querySelector(".panel");
    const titleElement = shadow.querySelector(".title");
    const minimizedTitle = shadow.querySelector(".minimized-title");
    const body = shadow.querySelector(".body");
    const footer = shadow.querySelector("footer");
    const copyButton = shadow.querySelector(".copy");

    if (forceOpen) {
      panel.classList.remove("minimized");
      delete panel.dataset.userMinimized;
    }

    titleElement.textContent = title;
    minimizedTitle.textContent = title;
    if (panel.dataset.userMinimized !== "true") {
      panel.classList.remove("minimized");
    }
    body.textContent = "";
    body.scrollTop = 0;

    appendStatus(body, status, variant);
    appendMetaList(body, metaItems);

    if (error) {
      appendStatus(body, error, "error");
    }

    if (sourceText !== undefined) {
      currentOverlaySourceText = sourceText || currentOverlaySourceText;
    }

    appendTextSection(body, "原文", sourceText || (!translatedText ? currentOverlaySourceText : ""), "source");
    appendTextSection(body, "译文", translatedText, "translated");
    for (const textBlock of body.querySelectorAll(".text")) {
      textBlock.scrollTop = 0;
    }

    copyButton.hidden = !translatedText;
    footer.hidden = !translatedText;
    copyButton.textContent = "复制译文";
  }

  function handleRuntimeMessage(message, _sender, sendResponse) {
    if (message?.type === "BT_CONTENT_READY") {
      sendResponse({ ok: true });
      return;
    }

    if (message?.type === "BT_GET_SELECTION_TEXT") {
      sendResponse({
        ok: true,
        text: getSelectionTextForRequest()
      });
      return;
    }

    if (message?.type === "BT_CONTEXT_SELECTION_READY") {
      renderOverlay({
        title: "Better Translator",
        sourceText: message.selectionText || getSelectionTextForRequest(),
        status: "已捕捉选中文本，准备开始翻译。",
        variant: "loading",
        forceOpen: true
      });
      sendResponse({
        ok: true,
        text: message.selectionText || getSelectionTextForRequest()
      });
      return;
    }

    if (message?.type === "BT_TRANSLATION_STARTED") {
      renderOverlay({
        title: "正在翻译",
        sourceText: message.sourceText || "",
        status: "正在调用当前翻译服务，请稍候。",
        variant: "loading",
        forceOpen: true
      });
      sendResponse({ ok: true });
      return;
    }

    if (message?.type === "BT_TRANSLATION_RESULT") {
      const result = message.result || {};
      const hasPartialFailure = Boolean(result.partialFailureCount);

      renderOverlay({
        title: hasPartialFailure ? "部分翻译完成" : "翻译完成",
        sourceText: "",
        translatedText: result.text || "",
        status: hasPartialFailure ? "部分段落暂未翻译，原文已保留在对应位置。" : "",
        variant: hasPartialFailure ? "warning" : "",
        metaItems: buildResultMeta(result)
      });
      sendResponse({ ok: true });
      return;
    }

    if (message?.type === "BT_TRANSLATION_ERROR") {
      renderOverlay({
        title: "翻译未完成",
        sourceText: "",
        error: message.error || "未知错误"
      });
      sendResponse({ ok: true });
    }
  }

  chrome.runtime.onMessage.addListener(handleRuntimeMessage);

  chrome.runtime.sendMessage({ type: "BT_CONTENT_READY" }).catch(() => {
    // The background worker can be unavailable during extension reload.
  });

  document.addEventListener("selectionchange", rememberSelectedText);
  document.addEventListener("mouseup", rememberSelectedText);
  document.addEventListener("keyup", rememberSelectedText);

  window.__betterTranslatorDirectCleanup = () => {
    try {
      chrome.runtime.onMessage.removeListener(handleRuntimeMessage);
    } catch {
      // The runtime can be invalidated while Chrome is reloading the extension.
    }
    document.removeEventListener("selectionchange", rememberSelectedText);
    document.removeEventListener("mouseup", rememberSelectedText);
    document.removeEventListener("keyup", rememberSelectedText);
  };
})();
