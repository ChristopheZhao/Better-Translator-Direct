function getRawErrorMessage(error) {
  if (error?.name === "AbortError") {
    return "请求超时或已取消";
  }

  if (error instanceof Error) {
    return error.message;
  }

  return String(error || "未知错误");
}

export function normalizeProviderErrorMessage(error) {
  const rawMessage = getRawErrorMessage(error);
  const normalized = rawMessage.toLowerCase();

  if (error?.name === "AbortError") {
    return "请求超时或已取消，请稍后重试或调大超时时间。";
  }

  if (
    /\b(401|403)\b/.test(normalized) ||
    normalized.includes("unauthorized") ||
    normalized.includes("forbidden") ||
    normalized.includes("invalid api key") ||
    normalized.includes("invalid_api_key") ||
    normalized.includes("access token")
  ) {
    return `翻译服务鉴权失败，请检查 API Key/Secret Key 是否正确。原始错误：${rawMessage}`;
  }

  if (
    /\b429\b/.test(normalized) ||
    normalized.includes("rate limit") ||
    normalized.includes("limit reached") ||
    normalized.includes("too many requests") ||
    normalized.includes("overload") ||
    normalized.includes("quota")
  ) {
    return `翻译服务当前限流或繁忙，请稍后重试，或降低并发数。原始错误：${rawMessage}`;
  }

  if (
    /\b(500|502|503|504)\b/.test(normalized) ||
    normalized.includes("temporarily") ||
    normalized.includes("service unavailable") ||
    normalized.includes("bad gateway") ||
    normalized.includes("gateway timeout")
  ) {
    return `翻译服务暂时不可用，请稍后重试。原始错误：${rawMessage}`;
  }

  if (
    normalized.includes("failed to fetch") ||
    normalized.includes("networkerror") ||
    normalized.includes("network error") ||
    normalized.includes("load failed")
  ) {
    return `网络请求失败，请检查网络连接或翻译服务域名权限。原始错误：${rawMessage}`;
  }

  if (normalized.includes("model") && (normalized.includes("not found") || normalized.includes("invalid"))) {
    return `模型配置可能不正确，请检查模型名称。原始错误：${rawMessage}`;
  }

  return rawMessage;
}

export function isRetryableProviderError(error) {
  if (error?.name === "AbortError") {
    return false;
  }

  const normalized = getRawErrorMessage(error).toLowerCase();

  return (
    /\b(429|500|502|503|504)\b/.test(normalized) ||
    normalized.includes("rate limit") ||
    normalized.includes("limit reached") ||
    normalized.includes("too many requests") ||
    normalized.includes("overload") ||
    normalized.includes("temporarily") ||
    normalized.includes("service unavailable") ||
    normalized.includes("bad gateway") ||
    normalized.includes("gateway timeout") ||
    normalized.includes("failed to fetch") ||
    normalized.includes("networkerror") ||
    normalized.includes("network error") ||
    normalized.includes("load failed")
  );
}
