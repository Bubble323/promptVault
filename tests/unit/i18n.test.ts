import { describe, expect, it } from 'vitest';

import { resolveInitialLocale, SUPPORTED_LOCALES, DEFAULT_LOCALE, isSupportedLocale } from '../../src/i18n/locales.ts';
import { translate } from '../../src/i18n/translate.ts';
import { en, zhCN } from '../../src/i18n/messages/index.ts';

function flatten(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    flatten(child, prefix ? `${prefix}.${key}` : key),
  );
}

function valueAt(root: unknown, key: string): string {
  let current: unknown = root;
  for (const part of key.split('.')) {
    current = (current as Record<string, unknown>)[part];
  }
  return current as string;
}

describe('i18n dictionary parity', () => {
  it('en and zh-CN expose identical key sets at runtime', () => {
    const enKeys = flatten(en).sort();
    const zhKeys = flatten(zhCN).sort();
    expect(zhKeys).toEqual(enKeys);
  });

  it('en and zh-CN use identical {param} placeholders per key', () => {
    const enKeys = flatten(en);
    for (const key of enKeys) {
      const enValue = valueAt(en, key);
      const zhValue = valueAt(zhCN, key);

      const params = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      expect(params(zhValue)).toEqual(params(enValue));
    }
  });

  it('every supported locale is a valid string key', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en', 'zh-CN']);
    expect(DEFAULT_LOCALE).toBe('en');
  });
});

describe('translate', () => {
  it('interpolates {param} placeholders', () => {
    expect(translate('en', 'app.promptsBadge', { count: 5 })).toBe('5 prompts');
    expect(translate('zh-CN', 'app.promptsBadge', { count: 5 })).toBe('5 条提示词');
  });

  it('preserves a placeholder whose param is missing', () => {
    expect(translate('en', 'lock.waitSeconds', {})).toBe('Wait {seconds}s…');
  });

  it('returns the localized sentinel strings', () => {
    expect(translate('en', 'vault.never')).toBe('Never');
    expect(translate('zh-CN', 'vault.never')).toBe('从未');
  });
});

describe('isSupportedLocale', () => {
  it('narrows supported tags', () => {
    expect(isSupportedLocale('en')).toBe(true);
    expect(isSupportedLocale('zh-CN')).toBe(true);
    expect(isSupportedLocale('fr')).toBe(false);
    expect(isSupportedLocale(null)).toBe(false);
  });
});

describe('resolveInitialLocale', () => {
  it('keeps a valid stored locale', () => {
    expect(resolveInitialLocale('en', [])).toBe('en');
    expect(resolveInitialLocale('zh-CN', ['fr'])).toBe('zh-CN');
  });

  it('maps zh* navigator tags to zh-CN', () => {
    expect(resolveInitialLocale(null, ['zh-TW'])).toBe('zh-CN');
    expect(resolveInitialLocale(null, ['zh-HK'])).toBe('zh-CN');
    expect(resolveInitialLocale(null, ['zh'])).toBe('zh-CN');
  });

  it('maps zh* stored tags to zh-CN', () => {
    expect(resolveInitialLocale('zh-TW', [])).toBe('zh-CN');
    expect(resolveInitialLocale('zh-HK', ['fr'])).toBe('zh-CN');
  });

  it('falls back to en for non-zh navigator languages', () => {
    expect(resolveInitialLocale(null, ['fr'])).toBe('en');
    expect(resolveInitialLocale(null, ['de-DE', 'es'])).toBe('en');
  });

  it('falls back to en for invalid stored values', () => {
    expect(resolveInitialLocale('fr', [])).toBe('en');
    expect(resolveInitialLocale('garbage', [])).toBe('en');
  });

  it('falls back to en for an empty navigator', () => {
    expect(resolveInitialLocale(null, [])).toBe('en');
  });
});
