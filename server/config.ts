/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 *
 * Every tunable in one place, resolved once at import time.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { PROVIDER_IDS, type ProviderId } from './providers/types.ts';
import { redactSecrets, registerSecrets } from './secrets.ts';

/**
 * Deliberately NOT `{ override: true }`.
 *
 * With `override`, a stray or stale `.env` left in the deploy image beats the
 * real platform environment variables - exactly backwards for production, where
 * the host is the source of truth. Precedence is now:
 *
 *   process environment  >  .env file  >  the defaults in this module
 *
 * `quiet` suppresses dotenv's promotional startup banner, which otherwise
 * prefixes every boot - including every CI run - with tips.
 */
dotenv.config({ quiet: true });

const serverDir = path.dirname(fileURLToPath(import.meta.url));

/** Repository root - the parent of `server/`. */
export const ROOT_DIR = path.resolve(serverDir, '..');
/** Where `vite build` puts the client bundle. */
export const DIST_DIR = path.join(ROOT_DIR, 'dist');

export const IS_PRODUCTION = process.env.NODE_ENV === 'production';

/**
 * Parse a numeric env var, falling back when it is absent, blank, or not a
 * finite non-negative number. `Number('')` is `0`, so the blank check matters.
 */
function num(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/** AbortSignal.timeout requires a positive integer within the timer range. */
function timeout(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 2_147_483_647 ? parsed : fallback;
}

/** Read the real version from package.json instead of hardcoding one that drifts. */
function readPackageVersion(): string {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    if (typeof parsed === 'object' && parsed !== null) {
      const { version } = parsed as { version?: unknown };
      if (typeof version === 'string' && version) return version;
    }
  } catch {
    // An unreadable package.json must never stop the server from booting.
  }
  return '0.0.0';
}

export const VERSION = readPackageVersion();

// --- Providers -------------------------------------------------------------

/**
 * Gemini API key pool.
 *
 * Accepts either:
 *   GEMINI_API_KEYS="key1,key2,key3"  ← preferred (multiple keys, higher quota)
 *   GEMINI_API_KEY="key1"             ← legacy single-key form (still supported)
 *
 * Keys are deduplicated and blanks are removed. The order in the env var is
 * the order they will be tried - put your most-quota-rich key first.
 */
function parseGeminiKeys(): string[] {
  const multi = (process.env.GEMINI_API_KEYS ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  if (multi.length > 0) return [...new Set(multi)];
  // Fallback: treat the legacy single-key var as a one-element pool.
  const single = (process.env.GEMINI_API_KEY ?? '').trim();
  return single ? [single] : [];
}

export const GEMINI_API_KEYS: readonly string[] = parseGeminiKeys();
/** Convenience: true when at least one Gemini key is configured. */
export const HAS_GEMINI = GEMINI_API_KEYS.length > 0;
export const GROQ_API_KEY = (process.env.GROQ_API_KEY ?? '').trim();
export const OPENAI_API_KEY = (process.env.OPENAI_API_KEY ?? '').trim();
export const DEEPSEEK_API_KEY = (process.env.DEEPSEEK_API_KEY ?? '').trim();
registerSecrets([...GEMINI_API_KEYS, GROQ_API_KEY, OPENAI_API_KEY, DEEPSEEK_API_KEY]);

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
export const GROQ_MODEL = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';
export const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
export const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
export const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
export const DEEPSEEK_BASE_URL = (process.env.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com').replace(/\/+$/, '');

const rawProviderIds =
  (process.env.AI_PROVIDER_ORDER?.trim() || PROVIDER_IDS.join(','))
    .split(',').map((id) => id.trim()).filter(Boolean);
const requestedProviderIds = [...new Set(rawProviderIds.map((id) => id.toLowerCase()))];
const unknownProviderIds = rawProviderIds.filter((id) => !(PROVIDER_IDS as readonly string[]).includes(id.toLowerCase()));
export const AI_PROVIDER_ORDER: readonly ProviderId[] = requestedProviderIds.filter(
  (id): id is ProviderId => (PROVIDER_IDS as readonly string[]).includes(id)
);

/**
 * Upstream request deadlines. Without these a hung connection to the primary
 * provider means the fallback never fires and the request hangs until the
 * client gives up - which silently defeats the whole point of having two
 * providers.
 */
export const GEMINI_TIMEOUT_MS = timeout(process.env.GEMINI_TIMEOUT_MS, 35_000);
export const GROQ_TIMEOUT_MS = timeout(process.env.GROQ_TIMEOUT_MS, 20_000);
export const OPENAI_TIMEOUT_MS = timeout(process.env.OPENAI_TIMEOUT_MS, 35_000);
export const DEEPSEEK_TIMEOUT_MS = timeout(process.env.DEEPSEEK_TIMEOUT_MS, 35_000);

/**
 * Generation budget. Reasoning-capable models spend tokens on thoughts that are
 * billed as output, so a tight budget can truncate a JSON response mid-object.
 * Truncation is detected explicitly (see `providers/gemini.ts`) rather than
 * being left to fail as a parse error.
 */
export const MAX_OUTPUT_TOKENS = num(process.env.MAX_OUTPUT_TOKENS, 8_192);

/** Shared generation temperature. */
export const TEMPERATURE = 0.3;

// --- Server ----------------------------------------------------------------

export const PORT = num(
  process.env.AI_PROXY_PORT ?? process.env.PORT ?? process.env.SERVER_PORT,
  3002
);

/**
 * Number of trusted reverse proxies in front of this server.
 *
 * Behind Render / Railway / Fly / Cloudflare, `req.ip` without this is the
 * *proxy's* address, so every user shares one rate-limit bucket - an effective
 * 30 req/min cap for the entire deployment, and a trivial one-client DoS.
 * Raise it if you add another hop; keep it exact, since over-trusting lets a
 * client spoof `X-Forwarded-For` and escape its own bucket.
 */
export const TRUST_PROXY_HOPS = num(process.env.TRUST_PROXY_HOPS, IS_PRODUCTION ? 1 : 0);

export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

// --- Cache -----------------------------------------------------------------

export const CACHE_TTL_MS = 1000 * 60 * 30;
export const MAX_CACHE_ENTRIES = 200;

// --- Request limits --------------------------------------------------------

export const MIN_PROMPT_LENGTH = 3;
export const MAX_PROMPT_LENGTH = 10_000;

/**
 * `MAX_PROMPT_LENGTH` used to be the only input cap, leaving `categories`
 * unbounded - a client could post thousands of category strings that get joined
 * straight into the upstream prompt, amplifying cost against *our* API quota.
 */
export const MAX_CATEGORIES = 64;
export const MAX_CATEGORIES_TOTAL_LENGTH = 2_000;

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX = 30;

// --- Startup validation ----------------------------------------------------

/**
 * Fail fast on configurations that are unsafe in production, rather than
 * booting into a subtly broken state. Only throws in production; development
 * gets warnings so the app stays easy to run without keys.
 */
export function validateConfig(): void {
  const fatal: string[] = [];

  if (unknownProviderIds.length > 0) {
    const message = redactSecrets(`Unknown AI_PROVIDER_ORDER provider IDs: ${unknownProviderIds.join(', ')}.`);
    if (IS_PRODUCTION) fatal.push(message);
    else console.warn(`[ai-proxy] ${message} Ignoring unknown providers.`);
  }

  // Match registry dispatch without importing adapters into their own config.
  // A config -> registry -> adapter -> config cycle would read uninitialized keys.
  const configured: Record<ProviderId, boolean> = {
    gemini: HAS_GEMINI,
    groq: Boolean(GROQ_API_KEY),
    openai: Boolean(OPENAI_API_KEY),
    deepseek: Boolean(DEEPSEEK_API_KEY),
  };
  if (!AI_PROVIDER_ORDER.some((id) => configured[id])) {
    const message = 'No API keys configured for providers in AI_PROVIDER_ORDER. Set GEMINI_API_KEYS (or GEMINI_API_KEY), ' +
      'GROQ_API_KEY, OPENAI_API_KEY, or DEEPSEEK_API_KEY and include that provider in AI_PROVIDER_ORDER.';
    if (IS_PRODUCTION) fatal.push(message);
    else console.error(`[ai-proxy] ⚠  ${message} The AI Librarian will not work.`);
  }

  // Previously an empty allowlist fell back to `Access-Control-Allow-Origin: *`
  // in production, which is the opposite of what an empty allowlist implies.
  // Refusing to start matches the existing "refuse without API keys" precedent.
  if (IS_PRODUCTION && ALLOWED_ORIGINS.length === 0) {
    fatal.push(
      'ALLOWED_ORIGINS is empty. Set an explicit comma-separated origin allowlist; ' +
        'the server will not fall back to "Access-Control-Allow-Origin: *" in production.'
    );
  }

  if (fatal.length > 0) {
    for (const message of fatal) console.error(`[ai-proxy] ✖  ${message}`);
    console.error('[ai-proxy] Refusing to start in production with the configuration above.');
    throw new Error(fatal.join(' '));
  }
}
