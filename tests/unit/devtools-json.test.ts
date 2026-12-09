import { describe, expect, it } from 'vitest';

import {
  MAX_JSON_INPUT_BYTES,
  validateJson,
} from '../../src/utils/devtools/validateJson.ts';

describe('validateJson', () => {
  it('validates and pretty-prints valid JSON with configurable indent', () => {
    const res = validateJson('{"name":"PromptVault","items":[1,true,null]}');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value).toEqual({ name: 'PromptVault', items: [1, true, null] });
    expect(res.pretty).toBe(
      '{\n  "name": "PromptVault",\n  "items": [\n    1,\n    true,\n    null\n  ]\n}',
    );

    const res4 = validateJson('{"a":1}', { indent: 4 });
    expect(res4.ok).toBe(true);
    if (res4.ok) {
      expect(res4.pretty).toBe('{\n    "a": 1\n}');
    }
  });

  it('reports accurate 1-based line and column for errors on line 1', () => {
    const missingVal = validateJson('{"a": }');
    expect(missingVal.ok).toBe(false);
    if (!missingVal.ok) {
      expect(missingVal.line).toBe(1);
      expect(missingVal.column).toBe(7);
    }

    const unquotedKey = validateJson('{a: 1}');
    expect(unquotedKey.ok).toBe(false);
    if (!unquotedKey.ok) {
      expect(unquotedKey.line).toBe(1);
      expect(unquotedKey.column).toBe(2);
    }

    const trailingTokens = validateJson('{"a": 1} extra');
    expect(trailingTokens.ok).toBe(false);
    if (!trailingTokens.ok) {
      expect(trailingTokens.line).toBe(1);
      expect(trailingTokens.column).toBe(10);
    }
  });

  it('reports accurate 1-based line and column for mid-document errors (LF and CRLF)', () => {
    const trailingComma = [
      '{',
      '  "first": 1,',
      '  "second": [1, 2,],',
      '  "third": 3',
      '}',
    ].join('\n');

    const resTrailing = validateJson(trailingComma);
    expect(resTrailing.ok).toBe(false);
    if (!resTrailing.ok) {
      expect(resTrailing.line).toBe(3);
      expect(resTrailing.column).toBe(19);
    }

    const missingCommaCrlf = [
      '{',
      '  "first": 1',
      '  "second": 2',
      '}',
    ].join('\r\n');

    const resMissing = validateJson(missingCommaCrlf);
    expect(resMissing.ok).toBe(false);
    if (!resMissing.ok) {
      expect(resMissing.line).toBe(3);
      expect(resMissing.column).toBe(3);
    }

    const badEscape = '{\n  "bad": "\\x41"\n}';
    const resEscape = validateJson(badEscape);
    expect(resEscape.ok).toBe(false);
    if (!resEscape.ok) {
      expect(resEscape.line).toBe(2);
      expect(resEscape.column).toBe(11);
    }
  });

  it('reports accurate 1-based line and column for EOF / unterminated errors', () => {
    const emptyRes = validateJson('');
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.line).toBe(1);
      expect(emptyRes.column).toBe(1);
    }

    const unterminatedString = '{\n  "key": "unterminated';
    const strRes = validateJson(unterminatedString);
    expect(strRes.ok).toBe(false);
    if (!strRes.ok) {
      expect(strRes.line).toBe(2);
      expect(strRes.column).toBe(23);
    }

    const unterminatedObject = '{\n  "a": 1\n  ';
    const objRes = validateJson(unterminatedObject);
    expect(objRes.ok).toBe(false);
    if (!objRes.ok) {
      expect(objRes.line).toBe(3);
      expect(objRes.column).toBe(3);
    }

    const unterminatedArray = '[1, 2';
    const arrRes = validateJson(unterminatedArray);
    expect(arrRes.ok).toBe(false);
    if (!arrRes.ok) {
      expect(arrRes.line).toBe(1);
      expect(arrRes.column).toBe(6);
    }
  });

  it('enforces the 1 MB input size cap for both ASCII and multi-byte UTF-8 payloads', () => {
    const oversizedAscii = `"${'a'.repeat(MAX_JSON_INPUT_BYTES)}"`;
    const asciiRes = validateJson(oversizedAscii);
    expect(asciiRes.ok).toBe(false);
    if (!asciiRes.ok) {
      expect(asciiRes.message).toMatch(/1 MB/i);
      expect(asciiRes.line).toBe(1);
      expect(asciiRes.column).toBe(1);
    }

    // 400,000 CJK chars = 1,200,000 UTF-8 bytes (> 1 MiB) even though string.length < 1 MiB.
    const oversizedUtf8 = `"${'中'.repeat(400_000)}"`;
    expect(oversizedUtf8.length).toBeLessThan(MAX_JSON_INPUT_BYTES);
    const utf8Res = validateJson(oversizedUtf8);
    expect(utf8Res.ok).toBe(false);
    if (!utf8Res.ok) {
      expect(utf8Res.message).toMatch(/1 MB/i);
    }
  });

  it('handles __proto__ keys safely without polluting Object.prototype', () => {
    const payload = '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted2":true}},"ok":1}';
    const res = validateJson(payload);

    expect(res.ok).toBe(true);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(({} as Record<string, unknown>)['polluted2']).toBeUndefined();

    if (res.ok) {
      expect(Object.getPrototypeOf(res.value)).toBe(Object.prototype);
      expect(res.pretty).toContain('"__proto__"');
      expect(res.pretty).toContain('"ok": 1');
    }
  });
});
