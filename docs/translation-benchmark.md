# Translation Benchmark

This benchmark is an objective model-evaluation tool for the extension's multi-provider translation workflow. It does not choose a default provider for users and does not embed evaluation keys into the extension. Users can add their own test samples, run the same quantitative metrics across providers, and choose the model that best fits their own quality, speed, stability, and cost preferences.

The default comparison covers:

- `qwen-mt-flash`: Qwen's dedicated translation model.
- `qwen3.5-flash`: lightweight general LLM through the OpenAI-compatible API.
- `deepseek-v4-flash`: current DeepSeek candidate.
- `doubao-seed-2-0-mini-260215`: Doubao lightweight LLM through Volcano Ark's OpenAI-compatible API.
- `hunyuan-translation`: Tencent Hunyuan dedicated translation model through Tencent Cloud API 3.0 `ChatTranslations`.

## Secrets

The script reads credentials from `.env`:

```bash
GEMINI_API_KEY=...
DASHSCOPE_API_KEY=...
DEEPSEEK_API_KEY=...
DOUBAO_API_KEY=...
HUNYUAN_SECRET_ID=...
HUNYUAN_SECRET_KEY=...
# HUNYUAN_API_KEY=... is accepted only if it contains a Tencent Cloud SecretKey, not a sk- OpenAI-compatible key.
```

The repository `.gitignore` excludes `.env`, benchmark caches, and benchmark result files.

These keys are only for local benchmark runs. The Chrome extension remains BYOK: users still enter their own provider keys in the options page, and extension runtime code does not read this `.env` file.

## Dataset

- Path: `tests/translation-benchmark-dataset.json`
- Size: 30 samples
- Target language: Simplified Chinese
- Reference model: `gemini-3-flash-preview`

Custom datasets are supported with `--dataset=/path/to/file.json`. A dataset is a JSON array of samples:

```json
[
  {
    "id": "my_sample_001",
    "domain": "paper",
    "sourceLang": "en",
    "targetLang": "zh-CN",
    "mustPreserve": ["RAG", "95% CI", "https://example.com"],
    "text": "Text to translate..."
  }
]
```

`mustPreserve` is optional but useful for measuring exact preservation of terminology, numbers, URLs, model names, variables, and product names.

## Metrics

- `latencyMs`: end-to-end provider request time per sample.
- token usage: provider-reported prompt/completion/total tokens when available.
- `chrF`: character n-gram similarity against the Gemini reference.
- `formatScore`: preservation of line breaks, list markers, code fences, URLs, tables, and Markdown structure.
- `preservationScore`: exact preservation of sample-specific terms, URLs, code spans, and numbers.
- `qualityScore`: weighted score, `50% chrF + 25% format + 20% preservation + 5% length`.

These metrics are a repeatable proxy for translation quality, not a perfect human judgment. Use low-scoring samples for manual review before changing defaults.

The report ranks providers by average `qualityScore`, using lower average latency as the tie-breaker.

## Default 30-Sample Snapshot

The default benchmark set was run on 2026-04-26 with 30 samples and Gemini `gemini-3-flash-preview` references. The table below summarizes the completed local runs. Full JSON and Markdown outputs are kept in `tests/benchmark-results/`, which is intentionally ignored by git.

| Provider | Avg quality | Avg latency | Est. cost / 1000 samples |
| --- | ---: | ---: | ---: |
| DeepSeek V4 Flash | 81.6 | 6329.3 ms | $0.137217 |
| Qwen3.5-Flash | 79.7 | 1818.3 ms | $0.020624 |
| Doubao Seed 2.0 Mini | 76.6 | 7397.6 ms | ¥1.397093 |
| Qwen-MT-Flash | 74.4 | 1406.6 ms | $0.022950 |
| Hunyuan Translation | 65.5 | 1178.7 ms | ¥0.283240 |

This snapshot is a reproducible baseline, not a universal ranking. `Avg quality` is the script's weighted score, average latency is the provider request time observed during the run, and estimated cost uses provider-reported token usage plus the built-in pricing assumptions below. USD and CNY values are not converted.

## Pricing

Provider pricing is stored in `tests/translation-benchmark.mjs` and is used only to estimate benchmark cost from provider-reported token usage. It does not affect extension runtime behavior, and it does not put benchmark API keys into the extension.

Current built-in pricing assumptions:

| Provider | Currency | Input / 1M tokens | Cached input / 1M tokens | Output / 1M tokens | Source |
| --- | --- | ---: | ---: | ---: | --- |
| Qwen-MT-Flash | USD | $0.101 |  | $0.280 | [Alibaba Cloud Model Studio model pricing](https://www.alibabacloud.com/help/en/model-studio/model-pricing) |
| Qwen3.5-Flash | USD | $0.029 |  | $0.287 | [Alibaba Cloud Model Studio model pricing](https://www.alibabacloud.com/help/en/model-studio/model-pricing) |
| DeepSeek V4 Flash | USD | $0.140 | $0.028 | $0.280 | [DeepSeek API pricing](https://api-docs.deepseek.com/quick_start/pricing) |
| Doubao Seed 2.0 Mini | CNY | ¥0.200 | ¥0.000 | ¥2.000 | [Volcano Engine model pricing](https://www.volcengine.com/docs/84458/1585097) |
| Hunyuan Translation | CNY | ¥1.200 |  | ¥3.600 | [Tencent Cloud Hunyuan pricing](https://cloud.tencent.com/document/product/1729/97731) |

Costs in reports are estimates: `input tokens * input price + cached input tokens * cached price + output tokens * output price`. The script does not convert currencies. If a provider account uses a different deployment region, billing tier, cache policy, or promotional discount, edit the provider's `pricing` block before comparing cost.

## Result Artifacts

Benchmark reports are generated under `tests/benchmark-results/` as JSON and Markdown. That directory is listed in `.gitignore`, so full run outputs remain local evaluation artifacts.

Benchmark files are repository artifacts, not extension runtime files. The Chrome package is generated by `scripts/package-extension.mjs` and contains only `manifest.json`, `icons/`, and `src/`; it does not include this benchmark guide, datasets, caches, `.env`, or generated result files. The generated `dist/` directory is ignored by git and can be deleted after uploading because it is recreated from `extension/`.

If a specific run needs to be shared, prefer summarizing the key rows in a PR description or release note instead of copying the full result files into the extension package. GLM and ERNIE are intentionally excluded from the active comparison because provider-side access and quota failures prevented stable 30-sample runs.

## Commands

Validate the dataset and script without network calls:

```bash
node tests/translation-benchmark.mjs --dry-run
```

If your shell does not have a global `node`, use the bundled Codex runtime:

```bash
/Users/simon/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node tests/translation-benchmark.mjs --dry-run
```

For the other commands below, replace `node` with the same bundled Node path if your shell reports `command not found: node`.

If terminal traffic needs the local Clash proxy, use curl transport:

```bash
/Users/simon/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node tests/translation-benchmark.mjs --providers=all --transport=curl --proxy=http://127.0.0.1:7897
```

Generate or refresh Gemini reference translations:

```bash
node tests/translation-benchmark.mjs --reference-only
```

Run the full default provider comparison:

```bash
node tests/translation-benchmark.mjs --providers=all
```

Run only the Qwen dedicated-translation vs lightweight-LLM comparison:

```bash
node tests/translation-benchmark.mjs --limit=3 --providers=qwen-mt,qwen35
```

Run a custom dataset:

```bash
node tests/translation-benchmark.mjs --dataset=tests/my-benchmark-set.json --providers=qwen-mt,qwen35,hunyuanTranslation
```

Results are written to `tests/benchmark-results/` as JSON and Markdown. Gemini references are cached in `tests/.benchmark-cache/` so repeated provider comparisons do not regenerate the reference set.

## Provider Notes

- `qwen-mt-flash` is tested through the dedicated translation API shape with `translation_options` and literal source formatting.
- `qwen3.5-flash` is tested through the OpenAI-compatible chat API with `enable_thinking: false`, plus prompt instructions and protected line-break tokens to match the extension formatting strategy.
- `deepseek-v4-flash` is tested through the same formatting-preservation prompt strategy.
- `doubao-seed-2-0-mini-260215` is tested through Volcano Ark's OpenAI-compatible chat completions endpoint with the same formatting-preservation prompt strategy.
- `hunyuan-translation` is tested through Tencent Cloud API 3.0 `ChatTranslations`, using `hunyuan.tencentcloudapi.com`, `Action=ChatTranslations`, and `Model=hunyuan-translation`. This path requires `HUNYUAN_SECRET_ID` and `HUNYUAN_SECRET_KEY`. For local benchmark compatibility, `HUNYUAN_API_KEY` is accepted as an alias only when it contains a Tencent Cloud SecretKey; a `sk-...` Hunyuan OpenAI-compatible key is not valid for this API.
- GLM and ERNIE were removed from the active benchmark candidate set after repeated provider-side access and quota-limit failures distorted the comparison.

## Interpretation

Treat the quantitative report as a comparison table, not a final product decision. A provider can score lower overall but still be the right choice for a user's language pair, domain vocabulary, cost target, or latency tolerance. The benchmark exists so users can repeat the measurement with their own samples.
