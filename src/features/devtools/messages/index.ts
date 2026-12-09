import { devtoolsEn, type DevtoolsMessages } from './en.ts';
import { devtoolsZhCN } from './zh-CN.ts';

export type DevtoolsLocale = 'en' | 'zh-CN';

export const devtoolsMessagesByLocale: Readonly<Record<DevtoolsLocale, DevtoolsMessages>> = {
  en: devtoolsEn,
  'zh-CN': devtoolsZhCN,
};

export function getDevtoolsMessages(locale: DevtoolsLocale = 'en'): DevtoolsMessages {
  return devtoolsMessagesByLocale[locale];
}

/**
 * Pure string placeholder interpolation (`{name}` -> `String(params.name)`).
 * Never injects HTML or interprets markup.
 */
export function interpolateMessage(
  template: string,
  params?: Readonly<Record<string, string | number>>,
): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      return String(params[key]);
    }
    return match;
  });
}

export { devtoolsEn, devtoolsZhCN, type DevtoolsMessages };
