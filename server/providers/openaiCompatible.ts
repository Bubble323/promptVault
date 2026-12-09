import { TEMPERATURE } from '../config.ts';
import { ProviderError } from '../errors.ts';
import { redactSecrets, registerSecrets } from '../secrets.ts';
import { fetchWithDeadline, readErrorBody, readJsonBody, readRetryAfterMs } from './http.ts';
import type { AiProvider } from './types.ts';

export interface OpenAiCompatibleOptions {
  id: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  maxPromptChars?: number;
  jsonMode: boolean;
  maxCompletionTokensFallback?: boolean;
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: { content?: unknown };
    finish_reason?: string;
  }>;
}

const SYSTEM_PROMPT =
  'You are the PromptVault AI Librarian - a world-class prompt engineer and quality analyst. ' +
  'Return strict JSON only.';

export function createOpenAiCompatibleProvider(options: OpenAiCompatibleOptions): AiProvider {
  const { id, apiKey, model, timeoutMs, maxOutputTokens, maxPromptChars, jsonMode } = options;
  registerSecrets([apiKey]);
  const url = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  let useCompletionTokens = false;

  async function call(promptText: string): Promise<string> {
    const text = maxPromptChars !== undefined && promptText.length > maxPromptChars
      ? promptText.slice(0, maxPromptChars) +
        '\n\n[NOTE: Input was truncated to fit the fallback provider token limit. Evaluate what is present.]'
      : promptText;
    const response = await fetchWithDeadline(id, url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: TEMPERATURE,
        top_p: 0.95,
        [useCompletionTokens ? 'max_completion_tokens' : 'max_tokens']: maxOutputTokens,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: text },
        ],
      }),
    }, timeoutMs);

    if (!response.ok) {
      throw new ProviderError(id, `HTTP ${response.status}: ${await readErrorBody(response)}`, response.status, {
        retryAfterMs: readRetryAfterMs(response),
      });
    }

    const data = await readJsonBody(id, response, timeoutMs) as ChatCompletionResponse | null;
    const choice = data?.choices?.[0];
    if (choice?.finish_reason === 'length') {
      throw new ProviderError(id, `response truncated at ${useCompletionTokens ? 'max_completion_tokens' : 'max_tokens'} (${maxOutputTokens})`);
    }
    // Read only content. DeepSeek reasoning_content never forms part of the answer.
    const content = choice?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new ProviderError(id, `empty response (finish_reason: ${choice?.finish_reason ?? 'none'})`);
    }
    return redactSecrets(content.trim());
  }

  return {
    id,
    model,
    slots: Object.freeze([id]),
    isConfigured: () => Boolean(apiKey),
    async request(slot, promptText, _schema) {
      if (slot !== id || !apiKey) throw new ProviderError(id, 'provider slot is not configured');
      try {
        return await call(promptText);
      } catch (error) {
        if (
          !options.maxCompletionTokensFallback || useCompletionTokens ||
          !(error instanceof ProviderError) || (error.status !== 400 && error.status !== 422) ||
          !/\bmax_tokens\b/i.test(error.message) ||
          !/unsupported|not supported|not allowed|unknown|unrecognized|max_completion_tokens/i.test(error.message)
        ) throw error;
        // Persist this capability downgrade, and retry once outside the catch.
        useCompletionTokens = true;
        console.warn(`[ai-proxy] ${id} rejected max_tokens; using max_completion_tokens.`);
      }
      return call(promptText);
    },
  };
}
