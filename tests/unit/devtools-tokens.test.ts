import { describe, expect, it } from 'vitest';

import { estimateTokens } from '../../src/utils/devtools/estimateTokens.ts';

describe('estimateTokens', () => {
  it('returns all zeros for empty input', () => {
    expect(estimateTokens('')).toEqual({
      tokens: 0,
      characters: 0,
      words: 0,
      lines: 0,
    });
  });

  it('returns zero tokens and words for whitespace-only input while counting chars and lines', () => {
    expect(estimateTokens('   \n\t  ')).toEqual({
      tokens: 0,
      characters: 7,
      words: 0,
      lines: 2,
    });
  });

  it('estimates pure English prose within documented bounds and respects word lower bound', () => {
    const prose = 'The quick brown fox jumps over the lazy dog.';
    const proseResult = estimateTokens(prose);
    expect(proseResult.characters).toBe(prose.length);
    expect(proseResult.words).toBe(9);
    expect(proseResult.lines).toBe(1);
    // Math.ceil(44 / 4) = 11 >= 9 words.
    expect(proseResult.tokens).toBe(11);

    // Short words exercise the word-based lower bound (7 words > ceil(13 / 4) = 4).
    const shortWords = 'a b c d e f g';
    const shortResult = estimateTokens(shortWords);
    expect(shortResult.words).toBe(7);
    expect(shortResult.tokens).toBe(7);
  });

  it('estimates pure Chinese, Japanese kana, and Korean Hangul at ~1 token per character', () => {
    const zh = '人工智能提示词管理工具';
    const zhResult = estimateTokens(zh);
    expect(zhResult.characters).toBe(11);
    expect(zhResult.words).toBe(11);
    expect(zhResult.tokens).toBe(11);

    const zhWithPunct = '你好，世界！';
    const zhPunctResult = estimateTokens(zhWithPunct);
    expect(zhPunctResult.characters).toBe(6);
    expect(zhPunctResult.words).toBe(4);
    expect(zhPunctResult.tokens).toBe(6);

    const ja = 'こんにちはカタカナ';
    expect(estimateTokens(ja).tokens).toBe(9);

    const ko = '안녕하세요';
    expect(estimateTokens(ko).tokens).toBe(5);
  });

  it('estimates mixed English and Chinese text within documented bounds', () => {
    const mixed = 'Use PromptVault 管理本地加密提示词\r\nSecond line.';
    const res = estimateTokens(mixed);

    expect(res.lines).toBe(2);
    // 9 CJK chars -> 9 tokens; non-CJK has 29 chars & 4 words -> max(ceil(29/4)=8, 4) = 8; total = 17.
    expect(res.tokens).toBeGreaterThanOrEqual(15);
    expect(res.tokens).toBeLessThanOrEqual(20);
    expect(res.words).toBe(13); // 4 English words + 9 CJK chars
  });

  it('is strictly deterministic across repeated invocations', () => {
    const sample = 'System prompt: 总结以下 JSON payload {"ok": true}\nLine 2';
    const first = estimateTokens(sample);
    const second = estimateTokens(sample);
    expect(second).toEqual(first);
  });

  it('completes 1 MB input in under 50 ms', () => {
    // 1,048,576 ASCII characters (~1 MiB).
    const oneMb = 'hello world 1234'.repeat(65_536);
    expect(oneMb.length).toBe(1_048_576);

    // Warm up JIT once with a small sample before timing the 1 MB call.
    estimateTokens('warmup prompt 预热');

    const start = performance.now();
    const res = estimateTokens(oneMb);
    const elapsedMs = performance.now() - start;

    expect(res.characters).toBe(1_048_576);
    expect(res.tokens).toBeGreaterThan(200_000);
    expect(elapsedMs).toBeLessThan(50);
  });
});
