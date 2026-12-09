/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 *
 * The message registry: one namespace per feature area, collected so later
 * milestones (e.g. M3's `devtools`) can register an extra namespace cleanly.
 */

import type { SupportedLocale } from '../locales.ts';

import { en, type Messages } from './en.ts';
import { zhCN } from './zh-CN.ts';

export type { Messages };
export { en, zhCN };

/** A namespace's dictionary keyed by locale. */
export const messages: Record<SupportedLocale, Messages> = {
  'en': en,
  'zh-CN': zhCN,
};

export function getMessages(locale: SupportedLocale): Messages {
  return messages[locale];
}
