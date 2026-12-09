import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  AlertCircle,
  Braces,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Hash,
  ShieldCheck,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';

import { useI18n } from '../../i18n/index.tsx';
import { estimateTokens } from '../../utils/devtools/estimateTokens.ts';
import { formatSnippet } from '../../utils/devtools/formatSnippet.ts';
import { validateJson } from '../../utils/devtools/validateJson.ts';
import {
  getDevtoolsMessages,
  interpolateMessage,
  type DevtoolsLocale,
  type DevtoolsMessages,
} from './messages/index.ts';

export type DevUtilityTab = 'format' | 'tokens' | 'json';

export interface DevUtilityDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  locale?: DevtoolsLocale;
  messages?: DevtoolsMessages;
  initialTab?: DevUtilityTab;
}

type CopyStatus = 'idle' | 'copied' | 'error';

const TAB_ORDER: readonly DevUtilityTab[] = ['format', 'tokens', 'json'];
const TAB_SIZE_OPTIONS: readonly number[] = [2, 4];

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const numberFormatterCache = new Map<DevtoolsLocale, Intl.NumberFormat>();

function formatCount(value: number, locale: DevtoolsLocale): string {
  let formatter = numberFormatterCache.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale);
    numberFormatterCache.set(locale, formatter);
  }
  return formatter.format(value);
}

/**
 * Offline-first Developer Utility Drawer with three local tools:
 * Code Snippet Formatter, Prompt Token Estimator, and JSON Validator.
 *
 * All state lives solely in React state inside this component and is discarded
 * immediately upon unmount (lock boundary).
 */
export function DevUtilityDrawer({
  isOpen,
  onClose,
  locale,
  messages,
  initialTab = 'format',
}: DevUtilityDrawerProps) {
  const { locale: contextLocale } = useI18n();
  const activeLocale: DevtoolsLocale = locale ?? contextLocale;
  const m = messages ?? getDevtoolsMessages(activeLocale);

  const baseId = useId();
  const titleId = `${baseId}-title`;

  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const startedInsideRef = useRef(false);
  const tabButtonRefs = useRef<Partial<Record<DevUtilityTab, HTMLButtonElement | null>>>({});
  const copyTimerRef = useRef<number | null>(null);

  const [activeTab, setActiveTab] = useState<DevUtilityTab>(initialTab);

  // Snippet Formatter state (ephemeral, cleared on unmount).
  const [formatInput, setFormatInput] = useState('');
  const [tabSize, setTabSize] = useState<number>(2);
  const [wrapInFence, setWrapInFence] = useState(false);
  const [language, setLanguage] = useState('');
  const [prettyPrintJson, setPrettyPrintJson] = useState(false);

  // Prompt Token Estimator state (ephemeral, cleared on unmount).
  const [tokenInput, setTokenInput] = useState('');

  // JSON Validator state (ephemeral, cleared on unmount).
  const [jsonInput, setJsonInput] = useState('');
  const [jsonIndent, setJsonIndent] = useState<number>(2);

  // Clipboard feedback state.
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');

  const clearCopyTimer = useCallback(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearCopyTimer();
    };
  }, [clearCopyTimer]);

  // Reset copy banner when switching tabs.
  useEffect(() => {
    clearCopyTimer();
    setCopyStatus('idle');
  }, [activeTab, clearCopyTimer]);

  // Move focus into the drawer when opened and restore focus on close/unmount.
  useEffect(() => {
    if (!isOpen) return;

    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.setTimeout(() => {
      const firstFocusable =
        dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (firstFocusable ?? dialogRef.current)?.focus();
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
      openerRef.current?.focus();
    };
  }, [isOpen]);

  // Handle Escape reliably even if focus has not yet entered a descendant.
  useEffect(() => {
    if (!isOpen) return;

    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    document.addEventListener('keydown', handleDocumentKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDocumentKeyDown);
    };
  }, [isOpen, onClose]);

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || !dialogRef.current) return;

    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    );
    if (focusable.length === 0) {
      event.preventDefault();
      dialogRef.current.focus();
      return;
    }

    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;

    if (event.shiftKey) {
      if (active === first || !dialogRef.current.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !dialogRef.current.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % TAB_ORDER.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = TAB_ORDER.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = TAB_ORDER[nextIndex]!;
    setActiveTab(nextTab);
    tabButtonRefs.current[nextTab]?.focus();
  };

  const handleCopy = useCallback(
    async (text: string) => {
      if (!text) return;
      clearCopyTimer();

      const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
      if (!clipboard || typeof clipboard.writeText !== 'function') {
        setCopyStatus('error');
        return;
      }

      try {
        await clipboard.writeText(text);
        setCopyStatus('copied');
        copyTimerRef.current = window.setTimeout(() => {
          setCopyStatus('idle');
          copyTimerRef.current = null;
        }, 2000);
      } catch {
        setCopyStatus('error');
      }
    },
    [clearCopyTimer],
  );

  // Derived utility outputs (pure, synchronous, local).
  const formattedResult = useMemo(
    () =>
      formatSnippet(formatInput, {
        tabSize,
        wrapInFence,
        language,
        prettyPrintJson,
      }),
    [formatInput, tabSize, wrapInFence, language, prettyPrintJson],
  );

  const tokenEstimate = useMemo(() => estimateTokens(tokenInput), [tokenInput]);

  const jsonResult = useMemo(() => {
    if (jsonInput.trim().length === 0) return null;
    return validateJson(jsonInput, { indent: jsonIndent });
  }, [jsonInput, jsonIndent]);

  if (!isOpen) return null;

  const getTabId = (tab: DevUtilityTab) => `${baseId}-tab-${tab}`;
  const getPanelId = (tab: DevUtilityTab) => `${baseId}-panel-${tab}`;

  const tabMeta: ReadonlyArray<{
    id: DevUtilityTab;
    label: string;
    icon: typeof Code2;
  }> = [
    { id: 'format', label: m.tabs.format, icon: Code2 },
    { id: 'tokens', label: m.tabs.tokens, icon: Hash },
    { id: 'json', label: m.tabs.json, icon: Braces },
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onPointerDown={() => {
          startedInsideRef.current = false;
        }}
        onClick={() => {
          if (!startedInsideRef.current) {
            onClose();
          }
          startedInsideRef.current = false;
        }}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
      />

      {/* Drawer Panel */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
        onPointerDown={() => {
          startedInsideRef.current = true;
        }}
        className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-vault-border bg-vault-panel text-vault-text shadow-2xl dark:border-vault-border dark:bg-vault-panel dark:text-vault-text"
      >
        {/* Top accent stripe */}
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-vault-accent/60 to-transparent" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-vault-border px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Wrench size={17} className="shrink-0 text-vault-accent" aria-hidden="true" />
              <h2
                id={titleId}
                className="truncate text-base font-bold tracking-tight text-vault-text"
              >
                {m.title}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-emerald-500 dark:text-emerald-400">
                <ShieldCheck size={11} aria-hidden="true" />
                {m.offlineBadge}
              </span>
            </div>
            <p className="mt-1 text-xs text-vault-text-muted">{m.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={m.close}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-vault-text-muted transition-colors hover:border-vault-border hover:bg-vault-panel-bright hover:text-vault-text"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Tablist (single-row, horizontal scroll when narrow, border underline indicator) */}
        <div
          role="tablist"
          aria-label={m.tablistLabel}
          className="flex flex-nowrap overflow-x-auto border-b border-vault-border bg-vault-bg/40 px-4 dark:bg-vault-bg/60"
        >
          {tabMeta.map(({ id, label, icon: Icon }, index) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  tabButtonRefs.current[id] = el;
                }}
                type="button"
                role="tab"
                id={getTabId(id)}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-xs font-medium transition-colors ${
                  selected
                    ? 'border-vault-accent text-vault-accent'
                    : 'border-transparent text-vault-text-muted hover:text-vault-text'
                }`}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Clipboard error banner */}
        {copyStatus === 'error' && (
          <div
            role="alert"
            className="mx-5 mt-3 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500 dark:text-red-400"
          >
            <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
            <span>{m.actions.copyFailed}</span>
          </div>
        )}

        {/* Active Tabpanel */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {activeTab === 'format' && (
            <div
              role="tabpanel"
              id={getPanelId('format')}
              aria-labelledby={getTabId('format')}
              tabIndex={0}
              className="space-y-4 outline-none"
            >
              {/* Controls */}
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-vault-border bg-vault-bg/60 p-3">
                <label className="flex items-center gap-2 text-xs text-vault-text-muted">
                  <span>{m.formatter.tabSizeLabel}</span>
                  <select
                    value={tabSize}
                    onChange={(e) => setTabSize(Number(e.target.value))}
                    className="rounded-md border border-vault-border bg-vault-panel px-2 py-1 font-mono text-xs text-vault-text"
                  >
                    {TAB_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {interpolateMessage(m.formatter.tabSizeOption, { count: size })}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-vault-text">
                  <input
                    type="checkbox"
                    checked={prettyPrintJson}
                    onChange={(e) => setPrettyPrintJson(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-vault-border accent-amber-500"
                  />
                  <span>{m.formatter.prettyJsonLabel}</span>
                </label>

                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-vault-text">
                  <input
                    type="checkbox"
                    checked={wrapInFence}
                    onChange={(e) => setWrapInFence(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-vault-border accent-amber-500"
                  />
                  <span>{m.formatter.wrapFenceLabel}</span>
                </label>

                {wrapInFence && (
                  <label className="flex items-center gap-2 text-xs text-vault-text-muted">
                    <span>{m.formatter.languageLabel}</span>
                    <input
                      type="text"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      placeholder={m.formatter.languagePlaceholder}
                      className="w-28 rounded-md border border-vault-border bg-vault-panel px-2 py-1 font-mono text-xs text-vault-text placeholder:text-vault-text-muted/60"
                    />
                  </label>
                )}
              </div>

              {/* Raw snippet input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor={`${baseId}-format-input`}
                    className="font-mono text-xs font-semibold uppercase tracking-wider text-vault-text-muted"
                  >
                    {m.formatter.inputLabel}
                  </label>
                  {formatInput.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setFormatInput('')}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-vault-text-muted transition-colors hover:bg-vault-panel-bright hover:text-vault-text"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      <span>{m.actions.clear}</span>
                    </button>
                  )}
                </div>
                <textarea
                  id={`${baseId}-format-input`}
                  value={formatInput}
                  onChange={(e) => setFormatInput(e.target.value)}
                  placeholder={m.formatter.inputPlaceholder}
                  rows={7}
                  spellCheck={false}
                  className="w-full resize-y rounded-xl border border-vault-border bg-vault-bg p-3 font-mono text-xs leading-relaxed text-vault-text placeholder:text-vault-text-muted/60 focus:border-vault-accent focus:outline-none"
                />
              </div>

              {/* JSON fallback warning when pretty-print JSON was requested on non-JSON */}
              {formattedResult.jsonError && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-400"
                >
                  <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    {interpolateMessage(m.formatter.jsonFallbackWarning, {
                      line: formattedResult.jsonError.line,
                      column: formattedResult.jsonError.column,
                    })}
                  </span>
                </div>
              )}

              {/* Formatted output */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold uppercase tracking-wider text-vault-text-muted">
                      {m.formatter.outputLabel}
                    </span>
                    {formattedResult.fenceLength > 0 && (
                      <span className="rounded-md border border-vault-border bg-vault-panel-bright px-1.5 py-0.5 font-mono text-[10px] text-vault-text-muted">
                        {interpolateMessage(m.formatter.fenceInfo, {
                          count: formattedResult.fenceLength,
                        })}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={formattedResult.output.length === 0}
                    onClick={() => {
                      void handleCopy(formattedResult.output);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-vault-border bg-vault-panel-bright px-2.5 py-1 text-xs font-medium text-vault-text transition-colors hover:border-vault-accent/60 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {copyStatus === 'copied' ? (
                      <>
                        <Check size={12} className="text-emerald-500" aria-hidden="true" />
                        <span>{m.actions.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy size={12} aria-hidden="true" />
                        <span>{m.actions.copy}</span>
                      </>
                    )}
                  </button>
                </div>

                <pre className="min-h-[8rem] max-h-72 overflow-auto whitespace-pre rounded-xl border border-vault-border bg-vault-bg p-3 font-mono text-xs leading-relaxed text-vault-text">
                  <code>
                    {formattedResult.output.length > 0
                      ? formattedResult.output
                      : m.formatter.outputEmpty}
                  </code>
                </pre>
              </div>
            </div>
          )}

          {activeTab === 'tokens' && (
            <div
              role="tabpanel"
              id={getPanelId('tokens')}
              aria-labelledby={getTabId('tokens')}
              tabIndex={0}
              className="space-y-4 outline-none"
            >
              {/* Estimate disclaimer banner */}
              <div className="flex items-start gap-2 rounded-xl border border-vault-accent/30 bg-vault-accent/10 px-3 py-2.5 text-xs text-vault-text">
                <span className="shrink-0 rounded-full border border-vault-accent/40 bg-vault-accent/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-vault-accent">
                  {m.tokens.estimateBadge}
                </span>
                <p className="leading-relaxed text-vault-text-muted">
                  {m.tokens.estimateDisclaimer}
                </p>
              </div>

              {/* Metrics grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-vault-accent/30 bg-vault-bg p-3">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-vault-text-muted">
                    {m.tokens.metrics.tokens}
                  </div>
                  <div
                    data-testid="devtools-token-count"
                    className="mt-1 font-mono text-xl font-bold text-vault-accent"
                  >
                    {formatCount(tokenEstimate.tokens, activeLocale)}
                  </div>
                </div>
                <div className="rounded-xl border border-vault-border bg-vault-bg p-3">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-vault-text-muted">
                    {m.tokens.metrics.characters}
                  </div>
                  <div
                    data-testid="devtools-char-count"
                    className="mt-1 font-mono text-xl font-bold text-vault-text"
                  >
                    {formatCount(tokenEstimate.characters, activeLocale)}
                  </div>
                </div>
                <div className="rounded-xl border border-vault-border bg-vault-bg p-3">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-vault-text-muted">
                    {m.tokens.metrics.words}
                  </div>
                  <div
                    data-testid="devtools-word-count"
                    className="mt-1 font-mono text-xl font-bold text-vault-text"
                  >
                    {formatCount(tokenEstimate.words, activeLocale)}
                  </div>
                </div>
                <div className="rounded-xl border border-vault-border bg-vault-bg p-3">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-vault-text-muted">
                    {m.tokens.metrics.lines}
                  </div>
                  <div
                    data-testid="devtools-line-count"
                    className="mt-1 font-mono text-xl font-bold text-vault-text"
                  >
                    {formatCount(tokenEstimate.lines, activeLocale)}
                  </div>
                </div>
              </div>

              {/* Prompt input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor={`${baseId}-token-input`}
                    className="font-mono text-xs font-semibold uppercase tracking-wider text-vault-text-muted"
                  >
                    {m.tokens.inputLabel}
                  </label>
                  {tokenInput.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTokenInput('')}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-vault-text-muted transition-colors hover:bg-vault-panel-bright hover:text-vault-text"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      <span>{m.actions.clear}</span>
                    </button>
                  )}
                </div>
                <textarea
                  id={`${baseId}-token-input`}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder={m.tokens.inputPlaceholder}
                  rows={12}
                  className="w-full resize-y rounded-xl border border-vault-border bg-vault-bg p-3 font-mono text-xs leading-relaxed text-vault-text placeholder:text-vault-text-muted/60 focus:border-vault-accent focus:outline-none"
                />
              </div>
            </div>
          )}

          {activeTab === 'json' && (
            <div
              role="tabpanel"
              id={getPanelId('json')}
              aria-labelledby={getTabId('json')}
              tabIndex={0}
              className="space-y-4 outline-none"
            >
              {/* Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-vault-border bg-vault-bg/60 p-3">
                <label className="flex items-center gap-2 text-xs text-vault-text-muted">
                  <span>{m.json.indentLabel}</span>
                  <select
                    value={jsonIndent}
                    onChange={(e) => setJsonIndent(Number(e.target.value))}
                    className="rounded-md border border-vault-border bg-vault-panel px-2 py-1 font-mono text-xs text-vault-text"
                  >
                    {TAB_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {interpolateMessage(m.formatter.tabSizeOption, { count: size })}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-vault-text-muted">
                    {m.json.sizeLimitHint}
                  </span>
                  {jsonResult && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        jsonResult.ok
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500 dark:text-emerald-400'
                          : 'border-red-500/30 bg-red-500/10 text-red-500 dark:text-red-400'
                      }`}
                    >
                      {jsonResult.ok ? (
                        <CheckCircle2 size={11} aria-hidden="true" />
                      ) : (
                        <AlertCircle size={11} aria-hidden="true" />
                      )}
                      <span>{jsonResult.ok ? m.json.statusValid : m.json.statusInvalid}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* JSON input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor={`${baseId}-json-input`}
                    className="font-mono text-xs font-semibold uppercase tracking-wider text-vault-text-muted"
                  >
                    {m.json.inputLabel}
                  </label>
                  {jsonInput.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setJsonInput('')}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-vault-text-muted transition-colors hover:bg-vault-panel-bright hover:text-vault-text"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      <span>{m.actions.clear}</span>
                    </button>
                  )}
                </div>
                <textarea
                  id={`${baseId}-json-input`}
                  value={jsonInput}
                  onChange={(e) => setJsonInput(e.target.value)}
                  placeholder={m.json.inputPlaceholder}
                  rows={7}
                  spellCheck={false}
                  className="w-full resize-y rounded-xl border border-vault-border bg-vault-bg p-3 font-mono text-xs leading-relaxed text-vault-text placeholder:text-vault-text-muted/60 focus:border-vault-accent focus:outline-none"
                />
              </div>

              {/* Validation error details */}
              {jsonResult && !jsonResult.ok && (
                <div
                  role="alert"
                  className="space-y-1 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500 dark:text-red-400"
                >
                  <div className="font-mono font-semibold">
                    {interpolateMessage(m.json.errorLocation, {
                      line: jsonResult.line,
                      column: jsonResult.column,
                    })}
                  </div>
                  <div className="font-mono text-[11px]">{jsonResult.message}</div>
                </div>
              )}

              {/* Pretty-printed output */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-vault-text-muted">
                    {m.json.outputLabel}
                  </span>
                  <button
                    type="button"
                    disabled={!jsonResult || !jsonResult.ok}
                    onClick={() => {
                      if (jsonResult && jsonResult.ok) {
                        void handleCopy(jsonResult.pretty);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-vault-border bg-vault-panel-bright px-2.5 py-1 text-xs font-medium text-vault-text transition-colors hover:border-vault-accent/60 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {copyStatus === 'copied' ? (
                      <>
                        <Check size={12} className="text-emerald-500" aria-hidden="true" />
                        <span>{m.actions.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy size={12} aria-hidden="true" />
                        <span>{m.actions.copy}</span>
                      </>
                    )}
                  </button>
                </div>

                <pre className="min-h-[8rem] max-h-72 overflow-auto whitespace-pre rounded-xl border border-vault-border bg-vault-bg p-3 font-mono text-xs leading-relaxed text-vault-text">
                  <code>
                    {jsonResult && jsonResult.ok ? jsonResult.pretty : m.json.outputEmpty}
                  </code>
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default DevUtilityDrawer;
