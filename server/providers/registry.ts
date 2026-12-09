import { AI_PROVIDER_ORDER } from '../config.ts';
import { redactSecrets } from '../secrets.ts';
import { deepseekProvider } from './deepseek.ts';
import { geminiProvider } from './gemini.ts';
import { groqProvider } from './groq.ts';
import { openaiProvider } from './openai.ts';
import type { AiProvider } from './types.ts';

export const providerRegistry: readonly AiProvider[] = Object.freeze([
  geminiProvider, groqProvider, openaiProvider, deepseekProvider,
]);
const byId = new Map(providerRegistry.map((provider) => [provider.id, provider]));

export function getOrderedProviders(): readonly AiProvider[] {
  return AI_PROVIDER_ORDER.flatMap((id) => {
    const provider = byId.get(id);
    return provider ? [provider] : [];
  });
}

export function getProviderModels(): Record<string, string> {
  return Object.fromEntries(providerRegistry.map((provider) => [provider.id, redactSecrets(provider.model)]));
}
