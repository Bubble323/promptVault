import { DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, DEEPSEEK_MODEL, DEEPSEEK_TIMEOUT_MS, MAX_OUTPUT_TOKENS } from '../config.ts';
import { createOpenAiCompatibleProvider } from './openaiCompatible.ts';

export const deepseekProvider = createOpenAiCompatibleProvider({
  id: 'deepseek',
  baseUrl: DEEPSEEK_BASE_URL,
  apiKey: DEEPSEEK_API_KEY,
  model: DEEPSEEK_MODEL,
  timeoutMs: DEEPSEEK_TIMEOUT_MS,
  maxOutputTokens: MAX_OUTPUT_TOKENS,
  jsonMode: true,
});
