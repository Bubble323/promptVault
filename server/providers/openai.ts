import { OPENAI_API_KEY, OPENAI_BASE_URL, OPENAI_MODEL, OPENAI_TIMEOUT_MS, MAX_OUTPUT_TOKENS } from '../config.ts';
import { createOpenAiCompatibleProvider } from './openaiCompatible.ts';

export const openaiProvider = createOpenAiCompatibleProvider({
  id: 'openai',
  baseUrl: OPENAI_BASE_URL,
  apiKey: OPENAI_API_KEY,
  model: OPENAI_MODEL,
  timeoutMs: OPENAI_TIMEOUT_MS,
  maxOutputTokens: MAX_OUTPUT_TOKENS,
  jsonMode: true,
  maxCompletionTokensFallback: true,
});
