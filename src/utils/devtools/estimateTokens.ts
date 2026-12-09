/**
 * Deterministic, local prompt token estimator.
 *
 * Heuristic model (zero external vocabulary downloads):
 * - CJK ideographs, Hiragana, Katakana, Hangul, and CJK punctuation count as
 *   ~1 token per character.
 * - Non-CJK text counts as `Math.ceil(chars / 4)` blended with a word-based
 *   lower bound (`Math.max(Math.ceil(nonCjkChars / 4), nonCjkWords)`).
 * - Single-pass code-point scan completes in well under 50 ms for 1 MB inputs.
 */

export interface TokenEstimate {
  tokens: number;
  characters: number;
  words: number;
  lines: number;
}

function isWhitespaceCode(code: number): boolean {
  return (
    code === 0x20 || // space
    code === 0x09 || // tab
    code === 0x0a || // LF
    code === 0x0d || // CR
    code === 0x0b || // VT
    code === 0x0c || // FF
    code === 0xa0 || // NBSP
    code === 0x3000 // ideographic space
  );
}

/**
 * CJK ideographs, Hiragana, Katakana, and Hangul characters (word-bearing).
 */
function isCjkWordCodePoint(cp: number): boolean {
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
    (cp >= 0x3400 && cp <= 0x4dbf) || // CJK Extension A
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK Compatibility Ideographs
    (cp >= 0x3040 && cp <= 0x309f) || // Hiragana
    (cp >= 0x30a0 && cp <= 0x30ff) || // Katakana
    (cp >= 0x31f0 && cp <= 0x31ff) || // Katakana Phonetic Extensions
    (cp >= 0xac00 && cp <= 0xd7af) || // Hangul Syllables
    (cp >= 0x1100 && cp <= 0x11ff) || // Hangul Jamo
    (cp >= 0x3130 && cp <= 0x318f) || // Hangul Compatibility Jamo
    (cp >= 0x20000 && cp <= 0x2fa1f) // CJK Extensions B–F & Compatibility Supplement
  );
}

/**
 * CJK symbols and fullwidth punctuation (~1 token each, not counted as words).
 */
function isCjkPunctuationCodePoint(cp: number): boolean {
  return (
    (cp >= 0x3001 && cp <= 0x303f) || // CJK Symbols and Punctuation (excluding 0x3000 space)
    (cp >= 0xff01 && cp <= 0xff60) || // Fullwidth ASCII variants
    (cp >= 0xffe0 && cp <= 0xffee) // Fullwidth symbol variants
  );
}

/**
 * Estimates prompt token count along with character, word, and line counts.
 */
export function estimateTokens(input: string): TokenEstimate {
  const len = input.length;
  if (len === 0) {
    return { tokens: 0, characters: 0, words: 0, lines: 0 };
  }

  let characters = 0;
  let lines = 1;
  let cjkTokenChars = 0;
  let cjkWords = 0;
  let nonCjkChars = 0;
  let nonCjkNonWsChars = 0;
  let nonCjkWords = 0;
  let inNonCjkWord = false;

  for (let i = 0; i < len; i++) {
    const code = input.charCodeAt(i);
    let cp = code;

    // Handle UTF-16 surrogate pairs.
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i += 1;
      }
    }

    characters += 1;

    // Count line breaks (CRLF counts as one break).
    if (cp === 0x0a) {
      lines += 1;
    } else if (cp === 0x0d && (i + 1 >= len || input.charCodeAt(i + 1) !== 0x0a)) {
      lines += 1;
    }

    if (isCjkWordCodePoint(cp)) {
      cjkTokenChars += 1;
      cjkWords += 1;
      inNonCjkWord = false;
    } else if (isCjkPunctuationCodePoint(cp)) {
      cjkTokenChars += 1;
      inNonCjkWord = false;
    } else if (isWhitespaceCode(cp)) {
      nonCjkChars += 1;
      inNonCjkWord = false;
    } else {
      nonCjkChars += 1;
      nonCjkNonWsChars += 1;
      if (!inNonCjkWord) {
        nonCjkWords += 1;
        inNonCjkWord = true;
      }
    }
  }

  const nonCjkTokens =
    nonCjkNonWsChars === 0
      ? 0
      : Math.max(Math.ceil(nonCjkChars / 4), nonCjkWords);

  return {
    tokens: cjkTokenChars + nonCjkTokens,
    characters,
    words: cjkWords + nonCjkWords,
    lines,
  };
}
