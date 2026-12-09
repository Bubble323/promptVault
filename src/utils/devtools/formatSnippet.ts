/**
 * Pure, dependency-free code snippet formatter.
 *
 * Normalizes line endings, expands tabs, strips trailing whitespace, trims
 * outer blank lines, dedents common leading indentation, optionally pretty-prints
 * JSON (via `validateJson`), and optionally wraps output in a Markdown code
 * fence whose backtick length strictly exceeds any backtick run in the content.
 */

import { validateJson } from './validateJson.ts';

export interface FormatSnippetOptions {
  /** Number of spaces per tab (1–8). Defaults to 2. */
  tabSize?: number;
  /** Wrap formatted output in a Markdown fenced code block. Defaults to false. */
  wrapInFence?: boolean;
  /** Optional language identifier placed after the opening fence. */
  language?: string;
  /** Pretty-print input as JSON via `validateJson` when valid. Defaults to false. */
  prettyPrintJson?: boolean;
}

export interface FormatSnippetResult {
  output: string;
  /** Backtick length used for wrapping fence, or 0 when not wrapped. */
  fenceLength: number;
  /** True when `prettyPrintJson` succeeded and produced formatted JSON. */
  jsonPrettyPrinted: boolean;
  /** Present when `prettyPrintJson` was requested but the input is not valid JSON. */
  jsonError?: {
    message: string;
    line: number;
    column: number;
  };
}

function longestBacktickRun(text: string): number {
  let maxRun = 0;
  let currentRun = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0x60) {
      currentRun += 1;
      if (currentRun > maxRun) maxRun = currentRun;
    } else {
      currentRun = 0;
    }
  }
  return maxRun;
}

function sanitizeFenceLanguage(language: string | undefined): string {
  if (!language) return '';
  return language.trim().replace(/[`\r\n\s]/g, '');
}

/**
 * Formats a code snippet deterministically without external formatters.
 */
export function formatSnippet(
  input: string,
  options: FormatSnippetOptions = {},
): FormatSnippetResult {
  const tabSize = Math.max(1, Math.min(8, Math.trunc(options.tabSize ?? 2)));
  const tabSpaces = ' '.repeat(tabSize);

  // 1. Normalize CRLF and lone CR to LF.
  const normalized = input.replace(/\r\n?/g, '\n');

  // 2. Expand tabs to spaces and strip trailing whitespace on each line.
  const rawLines = normalized
    .split('\n')
    .map((line) => line.replace(/\t/g, tabSpaces).replace(/[ \t]+$/g, ''));

  // 3. Trim leading and trailing blank lines.
  let start = 0;
  while (start < rawLines.length && rawLines[start] === '') {
    start += 1;
  }
  let end = rawLines.length - 1;
  while (end >= start && rawLines[end] === '') {
    end -= 1;
  }

  if (start > end) {
    return {
      output: '',
      fenceLength: 0,
      jsonPrettyPrinted: false,
    };
  }

  const trimmedLines = rawLines.slice(start, end + 1);

  // 4. Compute minimum common leading spaces across non-empty lines and dedent.
  let minIndent = Number.POSITIVE_INFINITY;
  for (const line of trimmedLines) {
    if (line.length === 0) continue;
    let spaces = 0;
    while (spaces < line.length && line.charCodeAt(spaces) === 0x20) {
      spaces += 1;
    }
    if (spaces < minIndent) {
      minIndent = spaces;
      if (minIndent === 0) break;
    }
  }

  const dedentBy = Number.isFinite(minIndent) ? minIndent : 0;
  let body = trimmedLines
    .map((line) => (line.length === 0 ? '' : line.slice(dedentBy)))
    .join('\n');

  let jsonPrettyPrinted = false;
  let jsonError: FormatSnippetResult['jsonError'];

  // 5. Optional JSON pretty-print via validateJson.
  if (options.prettyPrintJson) {
    const validation = validateJson(body, { indent: tabSize });
    if (validation.ok) {
      body = validation.pretty;
      jsonPrettyPrinted = true;
    } else {
      jsonError = {
        message: validation.message,
        line: validation.line,
        column: validation.column,
      };
    }
  }

  // 6. Optional Markdown fence wrapping.
  if (options.wrapInFence) {
    const fenceLength = Math.max(3, longestBacktickRun(body) + 1);
    const fence = '`'.repeat(fenceLength);
    const lang = sanitizeFenceLanguage(options.language);
    return {
      output: `${fence}${lang}\n${body}\n${fence}`,
      fenceLength,
      jsonPrettyPrinted,
      ...(jsonError ? { jsonError } : {}),
    };
  }

  return {
    output: body,
    fenceLength: 0,
    jsonPrettyPrinted,
    ...(jsonError ? { jsonError } : {}),
  };
}
