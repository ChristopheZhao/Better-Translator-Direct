import { translateOpenAICompatible } from "./openai-compatible.js";
import { translateQwenMt } from "./qwen-mt.js";
import { translateErnie } from "./ernie.js";
import { translateHunyuanTranslation } from "./hunyuan-translation.js";

export async function translateWithProvider(input, provider, options) {
  if (provider.adapter === "openai-compatible") {
    return translateOpenAICompatible(input, provider, options);
  }

  if (provider.adapter === "qwen-mt") {
    return translateQwenMt(input, provider, options);
  }

  if (provider.adapter === "ernie") {
    return translateErnie(input, provider, options);
  }

  if (provider.adapter === "hunyuan-translation") {
    return translateHunyuanTranslation(input, provider, options);
  }

  throw new Error(`Provider adapter "${provider.adapter}" is not supported.`);
}
