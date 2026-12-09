/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 *
 * Locale model. Pure, no DOM: safe to import from `src/utils/**`.
 */

export const SUPPORTED_LOCALES = ['en', 'zh-CN'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: SupportedLocale = 'en';

/** Narrow a runtime value to the supported set. */
export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** Any BCP-47 tag in the `zh` family collapses to `zh-CN`; everything else is unsupported. */
function isZhTag(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const tag = value.toLowerCase();
  return tag === 'zh' || tag.startsWith('zh-');
}

/**
 * Resolve the initial locale from the persisted choice (highest precedence) and,
 * failing that, the browser's language list. Any `zh*` tag maps to `zh-CN`;
 * anything else — including empty and invalid values — maps to `en`.
 */
export function resolveInitialLocale(
  stored: unknown,
  navigatorLanguages: readonly string[],
): SupportedLocale {
  if (isSupportedLocale(stored)) return stored;
  if (isZhTag(stored)) return 'zh-CN';

  for (const language of navigatorLanguages) {
    if (isZhTag(language)) return 'zh-CN';
  }

  return DEFAULT_LOCALE;
}
