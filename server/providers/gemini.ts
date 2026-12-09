/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 */

import {
  GEMINI_API_KEYS,
  GEMINI_MODEL,
  GEMINI_TIMEOUT_MS,
  MAX_OUTPUT_TOKENS,
  TEMPERATURE,
} from '../config.ts';
import { ProviderError } from '../errors.ts';
import { redactSecrets, registerSecrets } from '../secrets.ts';
import { fetchWithDeadline, readErrorBody, readJsonBody, readRetryAfterMs } from './http.ts';
import type { AiProvider } from './types.ts';

export const GEMINI = 'gemini';

const slots = Object.freeze(GEMINI_API_KEYS.map((_key, index) => `${GEMINI}[${index}]`));
export const geminiProvider: AiProvider = {
  id: GEMINI,
  slots,
  model: GEMINI_MODEL,
  isConfigured: () => GEMINI_API_KEYS.length > 0,
  request(slot, promptText, schema) {
    const apiKey = GEMINI_API_KEYS[slots.indexOf(slot)];
    if (!apiKey) return Promise.reject(new ProviderError(GEMINI, 'provider slot is not configured'));
    return requestGemini(promptText, schema, apiKey);
  },
};

/** Only the fields we actually read from a `generateContent` response. */
interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
}

/**
 * Whether the configured model accepts the structured-output fields.
 *
 * Google's `generateContent` surface is in flux - the Interactions API is now the
 * recommended one, and `responseSchema` support varies by model. Rather than
 * assume every value someone might put in `GEMINI_MODEL` accepts these fields,
 * a 400 that names them flips this off and the call is retried plainly. Without
 * that, one unsupported field would 400 *every* Gemini request and silently
 * demote the whole app to Groq-only - a fallback that looks healthy while the
 * primary provider is dead.
 */
let structuredOutputSupported = true;

/** Error text that indicates the structured-output fields were the problem. */
const SCHEMA_REJECTION_PATTERN =
  /response_?schema|response_?mime_?type|responseJsonSchema|generation_?config|json.?mode/i;

export function isStructuredOutputEnabled(): boolean {
  return structuredOutputSupported;
}

export async function requestGemini(promptText: string, responseSchema: unknown, apiKey: string): Promise<string> {
  registerSecrets([apiKey]);
  if (structuredOutputSupported) {
    try {
      return await callGemini(promptText, responseSchema, apiKey);
    } catch (error) {
      if (!isSchemaRejection(error)) throw error;
      structuredOutputSupported = false;
      console.warn(
        `[ai-proxy] gemini rejected structured-output config; ` +
          'falling back to plain generation for the rest of this process.'
      );
    }
  }

  return callGemini(promptText, undefined, apiKey);
}

function isSchemaRejection(error: unknown): boolean {
  return (
    error instanceof ProviderError &&
    error.status === 400 &&
    SCHEMA_REJECTION_PATTERN.test(error.message)
  );
}

async function callGemini(promptText: string, responseSchema: unknown, apiKey: string): Promise<string> {
  const response = await fetchWithDeadline(
    GEMINI,
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Was `?key=…` in the query string, which leaks the key into proxy and
        // CDN access logs, browser history on any accidental GET, and upstream
        // error traces. The header form is the documented one.
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        generationConfig: {
          temperature: TEMPERATURE,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          ...(responseSchema === undefined
            ? {}
            : { responseMimeType: 'application/json', responseSchema }),
        },
      }),
    },
    GEMINI_TIMEOUT_MS
  );

  if (!response.ok) {
    throw new ProviderError(GEMINI, `HTTP ${response.status}: ${await readErrorBody(response)}`, response.status, {
      retryAfterMs: readRetryAfterMs(response),
    });
  }

  const data = await readJsonBody(GEMINI, response, GEMINI_TIMEOUT_MS) as GeminiGenerateContentResponse | null;

  const blockReason = data?.promptFeedback?.blockReason;
  if (blockReason) {
    throw new ProviderError(GEMINI, `prompt blocked upstream (${blockReason})`);
  }

  const candidate = data?.candidates?.[0];

  // A response truncated at the token budget yields half a JSON object. Treating
  // that as a provider failure lets the fallback answer, instead of handing
  // unparsable text to the JSON extractor and reporting a parse error.
  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw new ProviderError(GEMINI, `response truncated at maxOutputTokens (${MAX_OUTPUT_TOKENS})`);
  }

  const parts = candidate?.content?.parts;
  const text = (Array.isArray(parts) ? parts : [])
    .map((part) => typeof part?.text === 'string' ? part.text : '')
    .join('')
    .trim();

  if (!text) {
    const reason = candidate?.finishReason ?? 'no candidates';
    throw new ProviderError(GEMINI, `empty response (finishReason: ${reason})`);
  }

  return redactSecrets(text);
}
