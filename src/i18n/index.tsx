/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 *
 * React i18n context: locale state, persistence (outside the encrypted vault),
 * and the `t` / `formatRelative` / `formatDate` helpers.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { LOCALE_STORAGE_KEY } from '../constants.ts';
import { readJson, writeJson } from '../utils/storage.ts';
import { formatTimestamp } from '../utils/vault.ts';
import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  resolveInitialLocale,
  type SupportedLocale,
} from './locales.ts';
import { translate, type MessageKey, type MessageParams } from './translate.ts';

export interface I18nContextValue {
  locale: SupportedLocale;
  setLocale: (locale: SupportedLocale) => void;
  t: (key: MessageKey, params?: MessageParams) => string;
  formatRelative: (value: number | null) => string;
  formatDate: (value: number) => string;
}

const navigatorLanguages = (): readonly string[] => {
  if (typeof navigator === 'undefined' || !Array.isArray(navigator.languages)) return [];
  return navigator.languages;
};

function formatDateFor(locale: SupportedLocale, value: number): string {
  return new Intl.DateTimeFormat(locale).format(new Date(value));
}

const fallbackT = (key: MessageKey, params?: MessageParams) => translate(DEFAULT_LOCALE, key, params);

const defaultContext: I18nContextValue = {
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: fallbackT,
  formatRelative: (value) => formatTimestamp(value),
  formatDate: (value) => formatDateFor(DEFAULT_LOCALE, value),
};

const I18nContext = createContext<I18nContextValue>(defaultContext);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<SupportedLocale>(() =>
    resolveInitialLocale(readJson(LOCALE_STORAGE_KEY, isSupportedLocale), navigatorLanguages()),
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: SupportedLocale) => {
    setLocaleState(next);
    writeJson(LOCALE_STORAGE_KEY, next);
  }, []);

  const value = useMemo<I18nContextValue>(() => ({
    locale,
    setLocale,
    t: (key, params) => translate(locale, key, params),
    formatRelative: (v) => formatTimestamp(v, { locale }),
    formatDate: (v) => formatDateFor(locale, v),
  }), [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
