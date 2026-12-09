// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DevUtilityDrawer from '../../src/features/devtools/DevUtilityDrawer.tsx';
import { devtoolsShellLabels } from '../../src/features/devtools/labels.ts';
import {
  devtoolsEn,
  devtoolsZhCN,
} from '../../src/features/devtools/messages/index.ts';
import { useKeyboardShortcuts } from '../../src/hooks/useKeyboardShortcuts.ts';
import { I18nProvider, useI18n } from '../../src/i18n/index.tsx';
import { SUPPORTED_LOCALES } from '../../src/i18n/locales.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setTextareaValue(textarea: HTMLTextAreaElement | null | undefined, value: string) {
  if (!textarea) throw new Error('Textarea element not found');
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    'value',
  )?.set;
  nativeSetter?.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.dispatchEvent(new Event('change', { bubbles: true }));
}

function collectLeafEntries(
  obj: Record<string, unknown>,
  prefix = '',
): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      entries.push([fullKey, value]);
    } else if (value && typeof value === 'object') {
      entries.push(...collectLeafEntries(value as Record<string, unknown>, fullKey));
    }
  }
  return entries.sort(([a], [b]) => a.localeCompare(b));
}

function extractPlaceholders(text: string): string[] {
  const matches = text.match(/\{[a-zA-Z0-9_]+\}/g) ?? [];
  return [...new Set(matches)].sort();
}

describe('DevUtilityDrawer', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders XSS payloads strictly as inert text across all tabs with zero img or script elements (M3-AC4)', () => {
    const imgPayload = '<img src=x onerror=alert(1)>';
    const scriptPayload = '</textarea><script>alert(1)</script>';
    const combinedPayload = `${imgPayload}\n${scriptPayload}`;

    act(() => {
      root.render(<DevUtilityDrawer isOpen={true} onClose={vi.fn()} />);
    });

    // 1. Snippet Formatter tab
    const formatInput = container.querySelector('textarea');
    act(() => {
      setTextareaValue(formatInput, combinedPayload);
    });

    expect(container.querySelectorAll('img').length).toBe(0);
    expect(container.querySelectorAll('script').length).toBe(0);
    const formatPre = container.querySelector('pre');
    expect(formatPre?.textContent).toContain(imgPayload);
    expect(formatPre?.textContent).toContain(scriptPayload);

    // 2. Token Estimator tab
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    act(() => {
      tabs[1]?.click();
    });

    const tokenInput = container.querySelector('textarea');
    act(() => {
      setTextareaValue(tokenInput, combinedPayload);
    });

    expect(container.querySelectorAll('img').length).toBe(0);
    expect(container.querySelectorAll('script').length).toBe(0);

    // 3. JSON Validator tab
    act(() => {
      tabs[2]?.click();
    });

    const jsonInput = container.querySelector('textarea');
    const jsonXss = JSON.stringify({ html: imgPayload, script: scriptPayload });
    act(() => {
      setTextareaValue(jsonInput, jsonXss);
    });

    expect(container.querySelectorAll('img').length).toBe(0);
    expect(container.querySelectorAll('script').length).toBe(0);
    const jsonPre = container.querySelector('pre');
    expect(jsonPre?.textContent).toContain(imgPayload);
    expect(jsonPre?.textContent).toContain(scriptPayload);
  });

  it('wipes all pasted input and output state immediately upon unmount (lock boundary, M3-AC5)', () => {
    const secretSnippet = 'API_SECRET=top-secret-token-value';
    const secretPrompt = 'Confidential customer prompt payload';
    const secretJson = '{"secret":"do-not-persist"}';

    act(() => {
      root.render(<DevUtilityDrawer isOpen={true} onClose={vi.fn()} />);
    });

    // Populate all three tabs.
    act(() => {
      setTextareaValue(container.querySelector('textarea'), secretSnippet);
    });
    expect(container.querySelector('pre')?.textContent).toContain(secretSnippet);

    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    act(() => {
      tabs[1]?.click();
    });
    act(() => {
      setTextareaValue(container.querySelector('textarea'), secretPrompt);
    });
    expect(container.querySelector('[data-testid="devtools-token-count"]')?.textContent).not.toBe('0');

    act(() => {
      tabs[2]?.click();
    });
    act(() => {
      setTextareaValue(container.querySelector('textarea'), secretJson);
    });
    expect(container.querySelector('pre')?.textContent).toContain('do-not-persist');

    // Simulate vault.lock() unmounting the unlocked component tree.
    act(() => {
      root.render(null);
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    // Remount after unlock: every tab must be completely wiped.
    act(() => {
      root.render(<DevUtilityDrawer isOpen={true} onClose={vi.fn()} />);
    });

    expect(container.querySelector('textarea')?.value).toBe('');
    expect(container.textContent).not.toContain(secretSnippet);

    const remountTabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    act(() => {
      remountTabs[1]?.click();
    });
    expect(container.querySelector('textarea')?.value).toBe('');
    expect(container.querySelector('[data-testid="devtools-token-count"]')?.textContent).toBe('0');

    act(() => {
      remountTabs[2]?.click();
    });
    expect(container.querySelector('textarea')?.value).toBe('');
    expect(container.textContent).not.toContain('do-not-persist');
  });

  it('supports ARIA dialog/tablist semantics, keyboard tab switching, focus trap, and Escape closing', () => {
    const onClose = vi.fn();
    act(() => {
      root.render(<DevUtilityDrawer isOpen={true} onClose={onClose} />);
    });

    const dialog = container.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    const titleId = dialog?.getAttribute('aria-labelledby');
    expect(titleId).toBeTruthy();
    expect(document.getElementById(titleId!)?.textContent).toBe(devtoolsEn.title);

    const tablist = container.querySelector('[role="tablist"]');
    expect(tablist).not.toBeNull();

    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs).toHaveLength(3);
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('false');
    expect(tabs[2]?.getAttribute('aria-selected')).toBe('false');

    const panel = container.querySelector('[role="tabpanel"]');
    expect(panel?.getAttribute('aria-labelledby')).toBe(tabs[0]?.id);

    // ArrowRight moves to Tokens tab and selects it.
    act(() => {
      tabs[0]?.focus();
      tabs[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[1]);

    // End moves to JSON tab.
    act(() => {
      tabs[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(tabs[2]?.getAttribute('aria-selected')).toBe('true');

    // Home returns to Format tab.
    act(() => {
      tabs[2]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');

    // Focus trap wraps Tab from last focusable element back to first.
    const focusable = Array.from(
      dialog!.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;

    act(() => {
      last.focus();
      dialog!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(first);

    act(() => {
      first.focus();
      dialog!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(last);

    // Pressing Escape invokes onClose exactly once.
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('handles clipboard copy success, unavailable API, and writeText rejection visibly (X6)', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    act(() => {
      root.render(<DevUtilityDrawer isOpen={true} onClose={vi.fn()} />);
    });

    act(() => {
      setTextareaValue(container.querySelector('textarea'), '  hello  ');
    });

    const findCopyButton = () =>
      Array.from(container.querySelectorAll('button')).find(
        (btn) =>
          btn.textContent?.includes(devtoolsEn.actions.copy) ||
          btn.textContent?.includes(devtoolsEn.actions.copied),
      );

    // 1. Copy succeeds
    await act(async () => {
      findCopyButton()?.click();
    });
    expect(writeText).toHaveBeenCalledWith('hello');
    expect(container.textContent).toContain(devtoolsEn.actions.copied);

    // 2. Copy rejects
    writeText.mockRejectedValueOnce(new Error('Permission denied'));
    await act(async () => {
      findCopyButton()?.click();
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      devtoolsEn.actions.copyFailed,
    );

    // 3. Clipboard API unavailable
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    await act(async () => {
      findCopyButton()?.click();
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      devtoolsEn.actions.copyFailed,
    );
  });

  it('enforces en and zh-CN dictionary key and placeholder parity and renders zh-CN locale cleanly', () => {
    const enEntries = collectLeafEntries(devtoolsEn as unknown as Record<string, unknown>);
    const zhEntries = collectLeafEntries(devtoolsZhCN as unknown as Record<string, unknown>);

    expect(zhEntries.map(([k]) => k)).toEqual(enEntries.map(([k]) => k));

    for (let i = 0; i < enEntries.length; i++) {
      const [key, enValue] = enEntries[i]!;
      const [, zhValue] = zhEntries[i]!;
      expect(enValue.trim().length, `en.${key} must be non-empty`).toBeGreaterThan(0);
      expect(zhValue.trim().length, `zh-CN.${key} must be non-empty`).toBeGreaterThan(0);
      expect(
        extractPlaceholders(zhValue),
        `Placeholder mismatch for key ${key}`,
      ).toEqual(extractPlaceholders(enValue));
    }

    // Both locales explicitly label token counts as an estimate.
    expect(devtoolsEn.tokens.estimateBadge.toLowerCase()).toContain('estimate');
    expect(devtoolsZhCN.tokens.estimateBadge).toContain('估算');

    // Render with zh-CN locale and verify localized labels appear.
    act(() => {
      root.render(<DevUtilityDrawer isOpen={true} onClose={vi.fn()} locale="zh-CN" initialTab="tokens" />);
    });

    expect(container.textContent).toContain(devtoolsZhCN.title);
    expect(container.textContent).toContain(devtoolsZhCN.tokens.estimateBadge);
    expect(container.textContent).toContain(devtoolsZhCN.tokens.estimateDisclaimer);
  });

  it('reacts to I18nProvider locale switches between en and zh-CN and covers all supported shell labels', () => {
    for (const loc of SUPPORTED_LOCALES) {
      expect(devtoolsShellLabels[loc].openDrawer.trim().length).toBeGreaterThan(0);
      expect(devtoolsShellLabels[loc].shortcutLabel.trim().length).toBeGreaterThan(0);
    }

    // Ensure clean starting locale in storage.
    window.localStorage.clear();

    function Harness() {
      const { setLocale } = useI18n();
      return (
        <>
          <button type="button" data-testid="switch-zh" onClick={() => setLocale('zh-CN')}>
            zh
          </button>
          <button type="button" data-testid="switch-en" onClick={() => setLocale('en')}>
            en
          </button>
          <DevUtilityDrawer isOpen={true} onClose={vi.fn()} initialTab="tokens" />
        </>
      );
    }

    act(() => {
      root.render(
        <I18nProvider>
          <Harness />
        </I18nProvider>,
      );
    });

    expect(container.textContent).toContain(devtoolsEn.title);
    expect(container.textContent).toContain(devtoolsEn.tokens.estimateBadge);

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="switch-zh"]')?.click();
    });
    expect(container.textContent).toContain(devtoolsZhCN.title);
    expect(container.textContent).toContain(devtoolsZhCN.tokens.estimateBadge);

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="switch-en"]')?.click();
    });
    expect(container.textContent).toContain(devtoolsEn.title);
  });

  it('triggers toggleDevTools on Cmd/Ctrl+. only when enabled and focus is not inside editable fields', () => {
    const toggleDevTools = vi.fn();

    function ShortcutHarness({ enabled }: { enabled: boolean }) {
      useKeyboardShortcuts(enabled, {
        toggleSidebar: vi.fn(),
        focusSearch: vi.fn(),
        newPrompt: vi.fn(),
        closeOverlays: vi.fn(),
        toggleShortcuts: vi.fn(),
        toggleDevTools,
      });
      return (
        <div>
          <input data-testid="plain-input" />
          <textarea data-testid="plain-textarea" />
          <div data-testid="editable-div" contentEditable="true" suppressContentEditableWarning />
        </div>
      );
    }

    act(() => {
      root.render(<ShortcutHarness enabled={true} />);
    });

    // Global window shortcut triggers when outside editable targets.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true, bubbles: true }));
    });
    expect(toggleDevTools).toHaveBeenCalledTimes(1);

    // Ignored inside <input>, <textarea>, and contentEditable elements.
    const input = container.querySelector<HTMLInputElement>('[data-testid="plain-input"]')!;
    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="plain-textarea"]')!;
    const editable = container.querySelector<HTMLDivElement>('[data-testid="editable-div"]')!;
    // jsdom does not always reflect contentEditable attribute into isContentEditable; define explicitly.
    Object.defineProperty(editable, 'isContentEditable', { value: true, configurable: true });

    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true, bubbles: true }));
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: '.', metaKey: true, bubbles: true }));
      editable.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true, bubbles: true }));
    });
    expect(toggleDevTools).toHaveBeenCalledTimes(1);

    // Ignored when vault is locked (enabled=false).
    act(() => {
      root.render(<ShortcutHarness enabled={false} />);
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true, bubbles: true }));
    });
    expect(toggleDevTools).toHaveBeenCalledTimes(1);
  });
});
