/**
 * Pure, engine-independent JSON validator and pretty-printer.
 *
 * - Enforces a strict 1 MB input size cap to protect the UI thread.
 * - Computes 1-based line and column positions directly from the input text via
 *   an RFC 8259 recursive-descent scanner so error locations are identical across
 *   V8, SpiderMonkey, and JavaScriptCore.
 * - Uses standard `JSON.parse` without a reviver; `__proto__` keys remain inert
 *   own data properties and never mutate `Object.prototype`.
 */

export const MAX_JSON_INPUT_BYTES = 1_048_576; // 1 MiB
const MAX_NESTING_DEPTH = 512;

export interface ValidateJsonOptions {
  /** Number of spaces for pretty-printing (0–8). Defaults to 2. */
  indent?: number;
}

export type JsonValidationResult =
  | { ok: true; value: unknown; pretty: string }
  | { ok: false; message: string; line: number; column: number };

interface ScanError {
  message: string;
  line: number;
  column: number;
}

/**
 * Computes UTF-8 byte length in a single pass without allocating a buffer.
 */
function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      // High surrogate: pair with following low surrogate if present.
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function isHexDigit(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) || // 0-9
    (code >= 0x41 && code <= 0x46) || // A-F
    (code >= 0x61 && code <= 0x66) // a-f
  );
}

function isDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

function describeChar(ch: string): string {
  if (ch === '\n') return 'newline';
  if (ch === '\r') return 'carriage return';
  if (ch === '\t') return 'tab';
  return `'${ch}'`;
}

/**
 * Deterministic RFC 8259 scanner that returns the exact 1-based line and column
 * of the first syntax error in `input`, or `null` if the input is valid JSON.
 */
function locateJsonSyntaxError(input: string): ScanError | null {
  const len = input.length;
  let pos = 0;
  let line = 1;
  let column = 1;
  let depth = 0;

  const fail = (message: string, errLine = line, errColumn = column): ScanError => ({
    message,
    line: errLine,
    column: errColumn,
  });

  const advance = (): void => {
    if (pos >= len) return;
    const ch = input.charCodeAt(pos);
    pos += 1;
    if (ch === 0x0d) {
      // Treat CRLF as a single line break.
      if (pos < len && input.charCodeAt(pos) === 0x0a) {
        pos += 1;
      }
      line += 1;
      column = 1;
    } else if (ch === 0x0a) {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  };

  const skipWhitespace = (): void => {
    while (pos < len) {
      const ch = input.charCodeAt(pos);
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
        advance();
      } else {
        break;
      }
    }
  };

  const scanString = (): ScanError | null => {
    // Consume opening quote.
    advance();
    while (pos < len) {
      const code = input.charCodeAt(pos);
      if (code === 0x22) {
        // Closing quote.
        advance();
        return null;
      }
      if (code === 0x5c) {
        // Escape sequence.
        const escLine = line;
        const escCol = column;
        advance();
        if (pos >= len) {
          return fail('Unterminated escape sequence in string.', line, column);
        }
        const esc = input.charCodeAt(pos);
        if (
          esc === 0x22 || // "
          esc === 0x5c || // \
          esc === 0x2f || // /
          esc === 0x62 || // b
          esc === 0x66 || // f
          esc === 0x6e || // n
          esc === 0x72 || // r
          esc === 0x74 // t
        ) {
          advance();
        } else if (esc === 0x75) {
          // \uXXXX
          advance();
          for (let h = 0; h < 4; h++) {
            if (pos >= len) {
              return fail('Incomplete Unicode escape sequence in string.', line, column);
            }
            if (!isHexDigit(input.charCodeAt(pos))) {
              return fail(
                `Invalid Unicode escape digit ${describeChar(input.charAt(pos))}.`,
                line,
                column,
              );
            }
            advance();
          }
        } else {
          return fail(
            `Invalid escape sequence \\${input.charAt(pos)}.`,
            escLine,
            escCol,
          );
        }
      } else if (code < 0x20) {
        return fail('Unescaped control character in string.', line, column);
      } else {
        advance();
      }
    }
    return fail('Unterminated string literal.', line, column);
  };

  const scanNumber = (): ScanError | null => {
    if (input.charCodeAt(pos) === 0x2d) {
      // Leading minus.
      advance();
      if (pos >= len || !isDigit(input.charCodeAt(pos))) {
        return fail('Expected digit after minus sign in number.');
      }
    }

    if (input.charCodeAt(pos) === 0x30) {
      // Single leading zero.
      advance();
      if (pos < len && isDigit(input.charCodeAt(pos))) {
        return fail('Leading zeros are not allowed in JSON numbers.');
      }
    } else if (isDigit(input.charCodeAt(pos))) {
      while (pos < len && isDigit(input.charCodeAt(pos))) {
        advance();
      }
    } else {
      return fail(`Unexpected character ${describeChar(input.charAt(pos))} in number.`);
    }

    // Fractional part.
    if (pos < len && input.charCodeAt(pos) === 0x2e) {
      advance();
      if (pos >= len || !isDigit(input.charCodeAt(pos))) {
        return fail('Expected digit after decimal point in number.');
      }
      while (pos < len && isDigit(input.charCodeAt(pos))) {
        advance();
      }
    }

    // Exponent part.
    if (pos < len && (input.charCodeAt(pos) === 0x65 || input.charCodeAt(pos) === 0x45)) {
      advance();
      if (pos < len && (input.charCodeAt(pos) === 0x2b || input.charCodeAt(pos) === 0x2d)) {
        advance();
      }
      if (pos >= len || !isDigit(input.charCodeAt(pos))) {
        return fail('Expected digit in number exponent.');
      }
      while (pos < len && isDigit(input.charCodeAt(pos))) {
        advance();
      }
    }

    return null;
  };

  const scanLiteral = (expected: string): ScanError | null => {
    const startLine = line;
    const startCol = column;
    for (let i = 0; i < expected.length; i++) {
      if (pos >= len) {
        return fail(`Unexpected end of JSON input while reading '${expected}'.`, line, column);
      }
      if (input.charCodeAt(pos) !== expected.charCodeAt(i)) {
        return fail(
          `Unexpected token ${describeChar(input.charAt(pos))} (expected '${expected}').`,
          startLine,
          startCol,
        );
      }
      advance();
    }
    return null;
  };

  const scanArray = (): ScanError | null => {
    depth += 1;
    if (depth > MAX_NESTING_DEPTH) {
      return fail(`JSON nesting depth exceeds maximum of ${MAX_NESTING_DEPTH}.`);
    }

    // Consume '['.
    advance();
    skipWhitespace();

    if (pos >= len) {
      return fail('Unexpected end of JSON input: unterminated array.');
    }
    if (input.charCodeAt(pos) === 0x5d) {
      advance();
      depth -= 1;
      return null;
    }

    while (true) {
      const valueErr = scanValue();
      if (valueErr) return valueErr;

      skipWhitespace();
      if (pos >= len) {
        return fail('Unexpected end of JSON input: expected "," or "]".');
      }
      const next = input.charCodeAt(pos);
      if (next === 0x5d) {
        advance();
        depth -= 1;
        return null;
      }
      if (next === 0x2c) {
        advance();
        skipWhitespace();
        if (pos >= len) {
          return fail('Unexpected end of JSON input after comma in array.');
        }
        if (input.charCodeAt(pos) === 0x5d) {
          return fail('Trailing comma is not allowed in JSON arrays.');
        }
        continue;
      }
      return fail(`Expected "," or "]" in array, found ${describeChar(input.charAt(pos))}.`);
    }
  };

  const scanObject = (): ScanError | null => {
    depth += 1;
    if (depth > MAX_NESTING_DEPTH) {
      return fail(`JSON nesting depth exceeds maximum of ${MAX_NESTING_DEPTH}.`);
    }

    // Consume '{'.
    advance();
    skipWhitespace();

    if (pos >= len) {
      return fail('Unexpected end of JSON input: unterminated object.');
    }
    if (input.charCodeAt(pos) === 0x7d) {
      advance();
      depth -= 1;
      return null;
    }

    while (true) {
      if (pos >= len) {
        return fail('Unexpected end of JSON input: expected property name.');
      }
      if (input.charCodeAt(pos) !== 0x22) {
        return fail(
          `Expected double-quoted property name, found ${describeChar(input.charAt(pos))}.`,
        );
      }

      const keyErr = scanString();
      if (keyErr) return keyErr;

      skipWhitespace();
      if (pos >= len) {
        return fail('Unexpected end of JSON input: expected ":" after property name.');
      }
      if (input.charCodeAt(pos) !== 0x3a) {
        return fail(`Expected ":" after property name, found ${describeChar(input.charAt(pos))}.`);
      }
      advance();

      const valueErr = scanValue();
      if (valueErr) return valueErr;

      skipWhitespace();
      if (pos >= len) {
        return fail('Unexpected end of JSON input: expected "," or "}".');
      }
      const next = input.charCodeAt(pos);
      if (next === 0x7d) {
        advance();
        depth -= 1;
        return null;
      }
      if (next === 0x2c) {
        advance();
        skipWhitespace();
        if (pos >= len) {
          return fail('Unexpected end of JSON input after comma in object.');
        }
        if (input.charCodeAt(pos) === 0x7d) {
          return fail('Trailing comma is not allowed in JSON objects.');
        }
        continue;
      }
      return fail(`Expected "," or "}" in object, found ${describeChar(input.charAt(pos))}.`);
    }
  };

  const scanValue = (): ScanError | null => {
    skipWhitespace();
    if (pos >= len) {
      return fail('Unexpected end of JSON input.');
    }

    const code = input.charCodeAt(pos);
    if (code === 0x7b) return scanObject();
    if (code === 0x5b) return scanArray();
    if (code === 0x22) return scanString();
    if (code === 0x74) return scanLiteral('true');
    if (code === 0x66) return scanLiteral('false');
    if (code === 0x6e) return scanLiteral('null');
    if (code === 0x2d || isDigit(code)) return scanNumber();

    return fail(`Unexpected token ${describeChar(input.charAt(pos))}.`);
  };

  skipWhitespace();
  if (pos >= len) {
    return fail('Input is empty.');
  }

  const rootErr = scanValue();
  if (rootErr) return rootErr;

  skipWhitespace();
  if (pos < len) {
    return fail(`Unexpected trailing character ${describeChar(input.charAt(pos))}.`);
  }

  return null;
}

/**
 * Validates and pretty-prints a JSON string without relying on JS-engine error
 * message formats.
 */
export function validateJson(
  input: string,
  options: ValidateJsonOptions = {},
): JsonValidationResult {
  if (input.length > MAX_JSON_INPUT_BYTES || utf8ByteLength(input) > MAX_JSON_INPUT_BYTES) {
    return {
      ok: false,
      message: 'Input exceeds the 1 MB size limit.',
      line: 1,
      column: 1,
    };
  }

  const indent = Math.max(0, Math.min(8, Math.trunc(options.indent ?? 2)));

  try {
    const value: unknown = JSON.parse(input);
    const pretty = JSON.stringify(value, null, indent);
    return { ok: true, value, pretty };
  } catch {
    const scanError = locateJsonSyntaxError(input);
    if (scanError) {
      return {
        ok: false,
        message: scanError.message,
        line: scanError.line,
        column: scanError.column,
      };
    }
    return {
      ok: false,
      message: 'Invalid JSON syntax.',
      line: 1,
      column: 1,
    };
  }
}
