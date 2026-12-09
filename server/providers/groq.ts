/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 */

import { GROQ_API_KEY, GROQ_MODEL, GROQ_TIMEOUT_MS } from '../config.ts';
import { createOpenAiCompatibleProvider } from './openaiCompatible.ts';

export const GROQ = 'groq';

export const groqProvider = createOpenAiCompatibleProvider({
  id: GROQ,
  baseUrl: 'https://api.groq.com/openai/v1',
  apiKey: GROQ_API_KEY,
  model: GROQ_MODEL,
  timeoutMs: GROQ_TIMEOUT_MS,
  // Preserve Groq's free-tier input/output limits and truncation notice.
  maxOutputTokens: 1_024,
  maxPromptChars: 6_000,
  jsonMode: true,
});

export function requestGroq(promptText: string): Promise<string> {
  return groqProvider.request(GROQ, promptText, undefined);
}
