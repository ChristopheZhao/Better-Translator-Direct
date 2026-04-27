# Better Translator Direct

Better Translator Direct 是一个 Chrome MV3 扩展，用用户自己的模型服务密钥直接翻译网页选中文本。扩展不需要本地 FastAPI 后端，也不内置统一云端代理；用户在选项页自行配置 provider key。

当前状态：DeepSeek 默认 provider、Provider 切换、选中文本翻译、服务测试按钮、可靠性加固、前端 polish、扩展图标和独立模型测评工具均已完成。扩展可在选项页切换 provider，并由用户自己的密钥完成服务测试和实际翻译。

## 功能范围

- MV3 扩展：background、popup、options、content script。
- 选中文本翻译：右键菜单和 popup 入口。
- 页面 overlay：展示翻译结果、任务状态、provider、目标语言，支持长文本滚动、收起/恢复和阅读模式。
- 翻译核心：分段、并发、超时、重试、本地缓存、格式保留、错误归一化。
- Provider 配置：DeepSeek、Qwen3.5、Qwen-MT、Doubao、Hunyuan Translation、Custom OpenAI-compatible。
- 兼容保留：GLM/ERNIE adapter 仍在源码中，但因访问和额度限制，不再作为当前前端默认候选。
- 独立测评：`tests/translation-benchmark.mjs` 支持 30 条默认样本、自定义样本、延迟/质量/token/成本统计。

## 在 Chrome 中加载和使用

本地开发和手动验收时，直接加载专用扩展根目录：

1. 打开 `chrome://extensions/`。
2. 打开右上角“开发者模式”。
3. 点击“加载已解压的扩展程序”，选择项目根目录下的 `extension/` 目录，不是项目根目录本身。例如 `/path/to/better-translator-direct/extension`。
4. 从扩展卡片的“详情”页进入“扩展程序选项”，或右键工具栏里的扩展图标选择“选项”；popup 里的“设置”按钮也会打开同一个选项页。
5. 在设置页选择 provider，填写对应密钥和模型信息，然后点击“保存”。
6. 点击“测试服务”，确认当前 provider 能返回测试译文。
7. 打开或刷新要翻译的网页，选中文本，右键点击 `Better Translator: 翻译选中文本`；也可以点击扩展 popup 中的“翻译选中”。

“仓库根目录”指最外层的 `better-translator-direct` 文件夹，也就是直接包含 `extension/`、`README.md`、`docs/`、`scripts/`、`tests/` 的源码工作区。“扩展根目录”是 `extension/`，它的第一层直接包含 `manifest.json`、`icons/` 和 `src/`。扩展图标放在 `extension/icons/`，由 `extension/manifest.json` 的 `icons` 和 `action.default_icon` 引用。Chrome 加载已解压扩展时请选择 `extension/`，不要选择仓库根目录、`extension/src/`、`extension/src/popup/` 或其它子目录。

如果用 `file:///.../tests/popup-review.html` 这类本地 review 页面测试，需要在 `chrome://extensions/` 打开 Better Translator Direct 的“详情”，开启“允许访问文件网址”。普通 `http://` 和 `https://` 网页不需要开启这个开关。Chrome 内部页面如 `chrome://...` 不能被普通扩展注入，翻译测试请使用普通网页或已授权的本地文件页面。

开发或更新源码后，需要回到 `chrome://extensions/`，在 Better Translator Direct 卡片上点击“重新加载”，否则 background service worker 可能仍在运行旧代码。Chrome 会复用上次加载时选择的 `extension/` 路径，不需要重新选择文件夹；只有项目目录被移动、扩展被移除重装、或之前选错目录时才需要重新选择。如果 overlay 没出现或右键菜单触发后没有结果，先刷新当前被翻译网页再试一次。

上传 Chrome Web Store 或其它分发渠道前，再生成干净插件包：

```bash
node scripts/package-extension.mjs
```

如果本机没有全局 `node`，可以使用 Codex bundled Node：

```bash
/Users/simon/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/package-extension.mjs
```

脚本会生成：

- `dist/chrome-extension/`
- `dist/better-translator-direct-<version>.zip`

`dist/` 是可随时重建的本地生成产物，已被 `.gitignore` 排除；上传完成后可以删除，之后需要分发时再重新运行打包脚本。

## Provider 配置

在扩展选项页选择 provider 后填写对应密钥：

| Provider | 模型 | 密钥字段 |
| --- | --- | --- |
| DeepSeek | `deepseek-v4-flash` | API Key |
| Qwen3.5 | `qwen3.5-flash` | API Key |
| Qwen-MT | `qwen-mt-flash` | API Key |
| Doubao | `doubao-seed-2-0-mini-260215` | API Key |
| Hunyuan Translation | `hunyuan-translation` | SecretId + SecretKey |
| Custom | 自定义 | API 地址 + API Key + 模型 |

混元比较特殊：`hunyuan-translation` 走腾讯云 API 3.0 `ChatTranslations`，不是普通 OpenAI-compatible `sk-...` Bearer Key。配置扩展时，选项页会把第一个密钥字段显示为 `SecretId`，第二个密钥字段显示为 `SecretKey`，需要分别填写腾讯云访问密钥中的 SecretId 和 SecretKey。

本地 benchmark 的 `.env` 同样使用：

```bash
HUNYUAN_SECRET_ID=AKID...
HUNYUAN_SECRET_KEY=...
```

`HUNYUAN_API_KEY=sk-...` 这类混元 OpenAI-compatible key 不适用于 `ChatTranslations`。

## 文档

- 隐私政策：[PRIVACY.md](PRIVACY.md)
- 翻译模型测评说明：[docs/translation-benchmark.md](docs/translation-benchmark.md)
- 测评脚本：[tests/translation-benchmark.mjs](tests/translation-benchmark.mjs)
- 默认测评数据集：[tests/translation-benchmark-dataset.json](tests/translation-benchmark-dataset.json)

完整测评报告生成在 `tests/benchmark-results/`，该目录已被 `.gitignore` 排除。

## 仓库和 Chrome 插件包的区别

仓库里可以保留测评脚本、默认数据集、测试文件和文档，因为这些内容用于开发、复现和解释模型选型。Chrome 本地开发实际加载时选择 `extension/`，上传或分发时使用打包脚本生成的 zip，不要直接从仓库根目录压缩生成插件包。

`scripts/package-extension.mjs` 会从 `extension/` 生成专用插件包。生成后的 `dist/chrome-extension/` 只包含扩展运行需要的 `manifest.json`、`icons/` 和 `src/`，不会包含 `.env`、测评数据、文档或本地结果。

## 默认评测结果

已在 2026-04-26 使用默认 30 条样本完成一轮定量评测，参考译文由 Gemini `gemini-3-flash-preview` 生成。`Avg quality` 是脚本的加权质量分，`Avg latency` 是本轮观测到的平均 provider 请求耗时，成本为基于 token 用量和内置价格假设估算的每 1000 条样本成本。

| Provider | Avg quality | Avg latency | Est. cost / 1000 samples |
| --- | ---: | ---: | ---: |
| DeepSeek V4 Flash | 81.6 | 6329.3 ms | $0.137217 |
| Qwen3.5-Flash | 79.7 | 1818.3 ms | $0.020624 |
| Doubao Seed 2.0 Mini | 76.6 | 7397.6 ms | ¥1.397093 |
| Qwen-MT-Flash | 74.4 | 1406.6 ms | $0.022950 |
| Hunyuan Translation | 65.5 | 1178.7 ms | ¥0.283240 |

完整 JSON/Markdown 结果保留在本地 `tests/benchmark-results/`，该目录已被 `.gitignore` 排除。美元和人民币成本不做自动汇率换算，具体账单以各 provider 控制台为准。

## 本地验证

```sh
python3 -m json.tool extension/manifest.json
node tests/sprint2-smoke.mjs
node tests/sprint4-failure-smoke.mjs
/Users/simon/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node tests/translation-benchmark.mjs --dry-run
```

如果本机没有全局 `node`，可以使用上面的 Codex bundled Node 路径。
