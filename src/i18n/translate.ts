/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 *
 * Pure translation core. No React, no DOM: `src/utils/**` may import this.
 */

import type { SupportedLocale } from './locales.ts';
import { en } from './messages/en.ts';
import { getMessages } from './messages/index.ts';

/** Dot-path union of every leaf key, derived from the `en` dictionary. */
export type MessageKey = {
  [N in keyof typeof en]: `${N}.${Extract<keyof (typeof en)[N], string>}`;
}[keyof typeof en];

export type MessageParams = Record<string, string | number>;

function interpolate(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

function lookup(messages: unknown, key: string): string {
  let current: unknown = messages;
  for (const part of key.split('.')) {
    if (typeof current !== 'object' || current === null) return key;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : key;
}

/** Translate a dot-path key for a locale, interpolating `{param}` placeholders. */
export function translate(
  locale: SupportedLocale,
  key: MessageKey,
  params?: MessageParams,
): string {
  return interpolate(lookup(getMessages(locale), key), params);
}
