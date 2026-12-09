// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { StrictMode } from 'react';

import { I18nProvider, useI18n } from '../../src/i18n/index.tsx';
import { LOCALE_STORAGE_KEY } from '../../src/constants.ts';
import { PinLock } from '../../src/components/PinLock.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="msg">{t('lock.vaultLocked')}</span>
      <button data-testid="to-zh" onClick={() => setLocale('zh-CN')}>zh</button>
      <button data-testid="to-en" onClick={() => setLocale('en')}>en</button>
    </div>
  );
}

function render(node: React.ReactNode) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return { container, root };
}

describe('I18nProvider', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = 'en';
  });

  afterEach(() => {
    act(() => { root?.unmount(); });
    container?.remove();
  });

  it('defaults to English and syncs document.documentElement.lang', () => {
    ({ container, root } = render(
      <StrictMode>
        <I18nProvider><Probe /></I18nProvider>
      </StrictMode>,
    ));
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('persists a locale switch to storage and syncs the document lang', () => {
    ({ container, root } = render(
      <StrictMode>
        <I18nProvider><Probe /></I18nProvider>
      </StrictMode>,
    ));
    const button = container.querySelector('[data-testid="to-zh"]') as HTMLButtonElement;
    act(() => { button.click(); });

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe('zh-CN');
    expect(container.querySelector('[data-testid="msg"]')?.textContent).toBe('库已锁定');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('"zh-CN"');
  });

  it('reloads the persisted locale on remount', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, '"zh-CN"');
    ({ container, root } = render(
      <StrictMode>
        <I18nProvider><Probe /></I18nProvider>
      </StrictMode>,
    ));
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
  });

  it('localizes the lock screen before unlock', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, '"zh-CN"');
    ({ container, root } = render(
      <StrictMode>
        <I18nProvider>
          <PinLock mode="unlock" secretMode="pin" onSubmit={async () => false} />
        </I18nProvider>
      </StrictMode>,
    ));
    expect(container.textContent).toContain('库已锁定');
  });
});
