/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 */

import { redactSecrets } from './secrets.ts';

/**
 * An error carrying the HTTP status the client should see.
 *
 * `message` is sent to the client verbatim, so only ever construct these with
 * text that is safe to expose. Anything internal belongs in `cause`.
 */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string, options?: ErrorOptions) {
    super(redactSecrets(message), options);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** An upstream provider (or the whole provider chain) failed. */
export class UpstreamError extends HttpError {
  constructor(message: string, options?: ErrorOptions) {
    super(502, message, options);
    this.name = 'UpstreamError';
  }
}

/**
 * A single provider call failed. Carries the upstream HTTP status when there was
 * one so the pipeline can log it and `/api/health` can report which provider is
 * degraded.
 */
export class ProviderError extends Error {
  readonly provider: string;
  readonly status: number | undefined;
  readonly retryAfterMs: number | undefined;

  constructor(provider: string, message: string, status?: number, options?: { retryAfterMs?: number }) {
    // Never retain an untrusted cause: Node's error inspector prints cause chains.
    super(redactSecrets(message));
    this.name = 'ProviderError';
    this.provider = redactSecrets(provider);
    this.status = status;
    this.retryAfterMs = options?.retryAfterMs;
  }
}
