import { describe, expect, it } from 'vitest';

import { formatTimestamp } from '../../src/utils/vault.ts';

// Deterministic clock: no fake timers, no reliance on the host locale or wall clock.
const NOW = new Date('2026-08-27T12:00:00Z').getTime();
const MINUTE = 60_000;
const DAY = 86_400_000;

describe('formatTimestamp', () => {
  describe('defaults to English and is locale-hermetic', () => {
    it('formats recent sync times relatively with an explicit now', () => {
      expect(formatTimestamp(NOW - 2 * MINUTE, { now: NOW })).toBe('2 minutes ago');
      expect(formatTimestamp(NOW + DAY, { now: NOW })).toBe('tomorrow');
      expect(formatTimestamp(null, { now: NOW })).toBe('Never');
    });
  });

  describe.each(['en', 'zh-CN'] as const)('%s', (locale) => {
    const expected = {
      'en': { never: 'Never', justNow: 'just now', minutesAgo: '2 minutes ago', tomorrow: 'tomorrow', month: 'last month', year: 'last year' },
      'zh-CN': { never: '从未', justNow: '刚刚', minutesAgo: '2分钟前', tomorrow: '明天', month: '上个月', year: '去年' },
    }[locale];

    it('renders the localized sentinel for null', () => {
      expect(formatTimestamp(null, { locale, now: NOW })).toBe(expected.never);
    });

    it('renders the localized just-now sentinel within 45s', () => {
      expect(formatTimestamp(NOW - 10_000, { locale, now: NOW })).toBe(expected.justNow);
    });

    it('formats past minutes', () => {
      expect(formatTimestamp(NOW - 2 * MINUTE, { locale, now: NOW })).toBe(expected.minutesAgo);
    });

    it('formats a future day', () => {
      expect(formatTimestamp(NOW + DAY, { locale, now: NOW })).toBe(expected.tomorrow);
    });

    it('formats a past month', () => {
      expect(formatTimestamp(NOW - 30 * DAY, { locale, now: NOW })).toBe(expected.month);
    });

    it('formats a past year', () => {
      expect(formatTimestamp(NOW - 365 * DAY, { locale, now: NOW })).toBe(expected.year);
    });
  });

  it('defaults now to Date.now() when omitted', () => {
    const justNow = formatTimestamp(Date.now() - 1_000);
    expect(justNow).toBe('just now');
  });
});
