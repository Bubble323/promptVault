/**
 * Source-of-truth English dictionary for the `devtools` i18n namespace.
 *
 * Designed to plug directly into `src/i18n/messages/index.ts` in Phase B.
 */

export type DeepStringRecord<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : DeepStringRecord<T[K]>;
};

export const devtoolsEn = {
  title: 'Developer Utilities',
  subtitle: '100% local · Zero network · Cleared on lock',
  close: 'Close developer utilities',
  tablistLabel: 'Developer utility tools',
  offlineBadge: 'Local Only',
  tabs: {
    format: 'Snippet Formatter',
    tokens: 'Token Estimator',
    json: 'JSON Validator',
  },
  actions: {
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Clipboard unavailable — select and copy manually.',
    clear: 'Clear',
  },
  formatter: {
    inputLabel: 'Raw Snippet',
    inputPlaceholder:
      'Paste code or text to normalize indentation, line endings, and Markdown fences…',
    outputLabel: 'Formatted Output',
    outputEmpty: 'Formatted output will appear here.',
    tabSizeLabel: 'Tab width',
    tabSizeOption: '{count} spaces',
    wrapFenceLabel: 'Markdown fence',
    languageLabel: 'Language tag',
    languagePlaceholder: 'e.g. ts, json, bash',
    prettyJsonLabel: 'Pretty-print JSON',
    jsonFallbackWarning:
      'Invalid JSON (line {line}, col {column}) — showing cleaned text.',
    fenceInfo: 'Fence: {count} backticks',
  },
  tokens: {
    inputLabel: 'Prompt Text',
    inputPlaceholder:
      'Paste or type a prompt to estimate token usage locally…',
    estimateBadge: 'Estimate',
    estimateDisclaimer:
      'Heuristic estimate only — actual model tokenizers may vary.',
    metrics: {
      tokens: 'Estimated Tokens',
      characters: 'Characters',
      words: 'Words',
      lines: 'Lines',
    },
  },
  json: {
    inputLabel: 'JSON Input',
    inputPlaceholder:
      'Paste JSON to validate and pretty-print locally (up to 1 MB)…',
    indentLabel: 'Indent',
    outputLabel: 'Pretty-Printed JSON',
    outputEmpty: 'Enter JSON above to validate and format.',
    statusValid: 'Valid JSON',
    statusInvalid: 'Invalid JSON',
    errorLocation: 'Line {line}, Column {column}',
    sizeLimitHint: 'Max 1 MB',
  },
} as const;

export type DevtoolsMessages = DeepStringRecord<typeof devtoolsEn>;
