import { getProviderOriginPattern } from "./settings.js";

export function getProviderPermissionOrigin(provider) {
  return getProviderOriginPattern(provider);
}

export async function hasProviderPermission(provider) {
  const origin = getProviderPermissionOrigin(provider);
  if (!origin || !chrome.permissions) {
    return true;
  }

  return chrome.permissions.contains({ origins: [origin] });
}

export async function requestProviderPermission(provider) {
  const origin = getProviderPermissionOrigin(provider);
  if (!origin || !chrome.permissions) {
    return true;
  }

  return chrome.permissions.request({ origins: [origin] });
}
