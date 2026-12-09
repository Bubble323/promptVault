/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 *
 * Cache -> ordered provider slots -> JSON extraction (one repair) -> normalize.
 */

import { CACHE_TTL_MS, MAX_CACHE_ENTRIES } from './config.ts';
import { createResponseCache, hashKey } from './cache.ts';
import { HttpError, ProviderError, UpstreamError } from './errors.ts';
import { extractJson } from './json.ts';
import { normalizeAnalyzeResponse, normalizeImproveResponse } from './normalize.ts';
import { buildAnalyzePrompt } from './prompts/analyze.ts';
import { buildImprovePrompt } from './prompts/improve.ts';
import { ANALYZE_SCHEMA, IMPROVE_SCHEMA, REPAIR_NOTICE } from './prompts/shared.ts';
import { getOrderedProviders, providerRegistry } from './providers/registry.ts';
import type { AiProvider } from './providers/types.ts';
import { redactSecrets } from './secrets.ts';
import type { Mode, SuggestionResult } from './types.ts';

const cache = createResponseCache<SuggestionResult>({
  ttlMs: CACHE_TTL_MS,
  maxEntries: MAX_CACHE_ENTRIES,
});

export interface ProviderStatus {
  configured: boolean;
  lastFailure: { at: string; kind: FailureKind; status: number | null } | null;
}

type FailureKind =
  | 'timeout' | 'network' | 'auth' | 'rate_limited' | 'bad_request'
  | 'upstream_error' | 'truncated' | 'empty_response' | 'blocked' | 'unknown';

/** Public health uses a closed vocabulary, never upstream messages. */
function classify(error: unknown): { kind: FailureKind; status: number | null } {
  if (!(error instanceof ProviderError)) return { kind: 'unknown', status: null };
  const status = error.status ?? null;
  const message = error.message;

  // HTTP status wins over incidental words in an upstream error body.
  if (status === 401 || status === 403) return { kind: 'auth', status };
  if (status === 429 || status === 402) return { kind: 'rate_limited', status };
  if (status !== null && status >= 500) return { kind: 'upstream_error', status };
  if (/API_KEY_INVALID|API key not valid|invalid_api_key|Incorrect API key|authentication_error/i.test(message)) {
    return { kind: 'auth', status };
  }
  if (/insufficient_quota|insufficient[_ ]balance/i.test(message)) {
    return { kind: 'rate_limited', status };
  }
  if (message.includes('timed out')) return { kind: 'timeout', status };
  if (message.startsWith('network error')) return { kind: 'network', status };
  if (message.includes('truncated')) return { kind: 'truncated', status };
  if (message.includes('blocked')) return { kind: 'blocked', status };
  if (message.includes('empty response')) return { kind: 'empty_response', status };
  if (status !== null && status >= 400) return { kind: 'bad_request', status };
  return { kind: 'unknown', status };
}

const lastFailures = new Map<string, NonNullable<ProviderStatus['lastFailure']>>();
const cooldownUntil = new Map<string, number>();
const inFlight = new Map<string, number>();

function isCoolingDown(slot: string): boolean {
  const until = cooldownUntil.get(slot);
  if (until === undefined) return false;
  if (Date.now() < until) return true;
  cooldownUntil.delete(slot);
  return false;
}

function recordFailure(slot: string, error: unknown): string {
  const { kind, status } = classify(error);
  lastFailures.set(slot, { at: new Date().toISOString(), kind, status });

  let cooldownMs: number | undefined;
  if (kind === 'rate_limited') {
    const hint = error instanceof ProviderError
      ? error.message.match(/retry (?:in|after) ([\d.]+)\s*s/i)?.[1] : undefined;
    cooldownMs = error instanceof ProviderError && error.retryAfterMs !== undefined
      ? error.retryAfterMs : hint === undefined ? 60_000 : Number(hint) * 1_000;
  } else if (kind === 'auth') {
    cooldownMs = 3_600_000;
  } else if (kind === 'timeout' || kind === 'upstream_error' || kind === 'network') {
    cooldownMs = 60_000;
  }
  if (cooldownMs !== undefined) {
    const duration = Number.isFinite(cooldownMs) ? Math.max(0, Math.min(cooldownMs, 2_147_483_647)) : 60_000;
    cooldownUntil.set(slot, Date.now() + duration);
  }

  // Keep redacted diagnostics in logs; health and cause summaries stay closed.
  const detail = `${slot}: ${kind}${status === null ? '' : ` (HTTP ${status})`}`;
  const message = error instanceof Error ? redactSecrets(error.message).slice(0, 500) : 'unknown error';
  console.warn(`[ai-proxy] ${detail}${cooldownMs === undefined ? '' : '; cooldown active'}: ${message}`);
  return detail;
}

/** Keys and raw upstream bodies are deliberately absent from health output. */
export function getProviderStatus(): Record<string, ProviderStatus> {
  const result: Record<string, ProviderStatus> = {};
  for (const provider of providerRegistry) {
    if (!provider.isConfigured()) {
      result[provider.id] = { configured: false, lastFailure: null };
      continue;
    }
    for (const slot of provider.slots) {
      result[slot] = { configured: true, lastFailure: lastFailures.get(slot) ?? null };
    }
  }
  return result;
}

export function getCacheStats(): { entries: number; pending: number } {
  return { entries: cache.size, pending: cache.pending };
}

interface ProviderOutcome {
  /** Provider ID only; slot labels never cross the suggest response boundary. */
  provider: string;
  rawText: string;
}

async function callProviders(promptText: string, schema: unknown): Promise<ProviderOutcome> {
  const failures: string[] = [];
  const busy: Array<[AiProvider, string]> = [];

  async function attempt(provider: AiProvider, slot: string): Promise<ProviderOutcome | undefined> {
    inFlight.set(slot, (inFlight.get(slot) ?? 0) + 1);
    try {
      return { provider: provider.id, rawText: await provider.request(slot, promptText, schema) };
    } catch (error) {
      failures.push(recordFailure(slot, error));
      return undefined;
    } finally {
      const remaining = inFlight.get(slot)! - 1;
      if (remaining === 0) inFlight.delete(slot);
      else inFlight.set(slot, remaining);
    }
  }

  // Prefer idle slots across the chain to avoid piling onto a busy key.
  for (const provider of getOrderedProviders()) {
    if (!provider.isConfigured()) continue;
    for (const slot of provider.slots) {
      if (isCoolingDown(slot)) {
        failures.push(`${slot}: cooldown active`);
        continue;
      }
      if (inFlight.has(slot)) {
        busy.push([provider, slot]);
        continue;
      }
      const outcome = await attempt(provider, slot);
      if (outcome) return outcome;
    }
  }

  // A busy slot remains eligible. Re-check cooldown after other calls have run:
  // its concurrent request may have reported a rate limit or auth failure.
  for (const [provider, slot] of busy) {
    if (isCoolingDown(slot)) {
      failures.push(`${slot}: cooldown active`);
      continue;
    }
    const outcome = await attempt(provider, slot);
    if (outcome) return outcome;
  }
  if (failures.length === 0) {
    throw new HttpError(503, 'The AI service is not configured on this server.');
  }
  throw new UpstreamError(
    'Every AI provider failed. Check API keys, quota, and network connectivity.',
    { cause: new Error(failures.join(' | ')) }
  );
}

export async function generateSuggestion(input: {
  prompt: string;
  categories: string[];
  mode: Mode;
}): Promise<SuggestionResult> {
  const { prompt, mode } = input;
  const categories = input.categories.map((category) => category.trim()).filter(Boolean);
  const cacheKey = hashKey(mode, prompt, categories.join('|').toLowerCase());
  return cache.resolve(cacheKey, () => produce(prompt, categories, mode));
}

async function produce(prompt: string, categories: string[], mode: Mode): Promise<SuggestionResult> {
  const promptText =
    mode === 'improve' ? buildImprovePrompt(prompt, categories) : buildAnalyzePrompt(prompt, categories);
  const schema = mode === 'improve' ? IMPROVE_SCHEMA : ANALYZE_SCHEMA;
  const first = await callProviders(promptText, schema);
  let outcome = first;
  let parsed: unknown;
  try {
    parsed = extractJson(first.rawText);
  } catch {
    console.warn(`[ai-proxy] ${first.provider} returned unparsable JSON; retrying once.`);
    const retry = await callProviders(`${promptText}\n\n${REPAIR_NOTICE}`, schema);
    try {
      parsed = extractJson(retry.rawText);
      outcome = retry;
    } catch {
      // Parser exceptions can contain excerpts of the model's output.
      throw new UpstreamError('The AI provider did not return valid JSON.');
    }
  }
  if (mode === 'improve') {
    const improved = normalizeImproveResponse(parsed);
    if (!improved.improvedPrompt) {
      throw new UpstreamError('The AI provider returned an empty improved prompt.');
    }
    return { ...improved, provider: outcome.provider };
  }
  return { ...normalizeAnalyzeResponse(parsed, categories), provider: outcome.provider };
}
