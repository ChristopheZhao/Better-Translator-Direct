# Privacy Policy

Last updated: 2026-04-27

Better Translator Direct is a browser extension for translating text selected by the user on webpages. It is a bring-your-own-key extension: users choose a translation provider and enter their own provider credentials.

## Data Processed by the Extension

The extension may process the following data only as needed for its translation features:

- Selected webpage text: text the user selects and explicitly asks the extension to translate.
- Translation output: translated text returned by the selected provider.
- Provider settings: selected provider, model name, API endpoint, source and target language, timeout, concurrency, formatting, and cache preferences.
- Provider credentials: API keys, SecretId, SecretKey, or equivalent credentials entered by the user.
- Local translation cache: cached translated text and provider/model metadata when local caching is enabled.
- Recent task metadata: recent translation task status, source text length, provider metadata, timestamps, chunk counts, cache hits, and error messages.

## How Data Is Used

The extension uses selected text and settings to perform translation. When the user triggers a translation, the selected text is sent directly from the browser extension to the translation provider configured by the user, such as DeepSeek, Alibaba Cloud DashScope/Qwen, Volcano Ark/Doubao, Tencent Cloud Hunyuan, or a custom OpenAI-compatible endpoint.

Better Translator Direct does not operate its own translation proxy or backend service. The project maintainer does not receive, collect, sell, or use selected text, translation output, credentials, or local cache data.

## Local Storage

The extension stores settings, credentials, recent task metadata, and optional translation cache entries in Chrome extension local storage on the user's device. Provider credentials are stored only so the extension can call the provider selected by the user.

Users can clear the local translation cache from the extension options page. Users can remove all extension-local data by removing the extension from Chrome or clearing extension storage through Chrome developer tools.

## Third-Party Providers

Translations are performed by the provider selected and configured by the user. Those providers receive the selected text submitted for translation and may process it under their own terms and privacy policies. Users should review the privacy and data-retention terms of the provider they choose.

## Permissions

The extension requests the following Chrome permissions:

- `activeTab`: access the current tab only when the user invokes translation.
- `contextMenus`: add the right-click translation menu for selected text.
- `scripting`: inject or wake the content script that reads the user's current selection and displays the translation overlay.
- `storage`: save provider settings, credentials, local cache entries, and recent task metadata.
- Provider host permissions: send translation requests to the provider APIs configured by the extension or by the user.

## Data Sharing and Sale

Better Translator Direct does not sell user data. It does not share user data with advertisers or analytics providers. Data is transmitted only to the translation provider selected by the user when the user requests a translation.

## Contact

For privacy questions, open an issue in the project repository:

https://github.com/ChristopheZhao/Better-Translator-Direct
