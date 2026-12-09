import { describe, expect, it } from 'vitest';

import { formatSnippet } from '../../src/utils/devtools/formatSnippet.ts';

describe('formatSnippet', () => {
  it('returns empty output for empty or whitespace-only input', () => {
    expect(formatSnippet('')).toEqual({
      output: '',
      fenceLength: 0,
      jsonPrettyPrinted: false,
    });

    expect(formatSnippet('   \r\n\t  \n  ', { wrapInFence: true, language: 'ts' })).toEqual({
      output: '',
      fenceLength: 0,
      jsonPrettyPrinted: false,
    });
  });

  it('normalizes CRLF and lone CR line endings to LF', () => {
    const res = formatSnippet('line1\r\nline2\rline3\r\n');
    expect(res.output).toBe('line1\nline2\nline3');
  });

  it('converts tabs to configurable spaces and strips trailing whitespace', () => {
    const input = '\tconst a = 1;   \n\t\tconst b = 2;\t \n';
    expect(formatSnippet(input).output).toBe('const a = 1;\n  const b = 2;');
    expect(formatSnippet(input, { tabSize: 4 }).output).toBe('const a = 1;\n    const b = 2;');
  });

  it('dedents mixed tab and space indentation and trims outer blank lines', () => {
    const input = [
      '',
      '   ',
      '\t\tfunction greet() {   ',
      '      return "hi";\t',
      '    ',
      '\t\t}',
      '',
      '\t',
    ].join('\r\n');

    const res = formatSnippet(input, { tabSize: 2 });
    expect(res.output).toBe('function greet() {\n  return "hi";\n\n}');
  });

  it('wraps output in a Markdown code fence with a language tag', () => {
    const res = formatSnippet('  const x = `hi`;  ', {
      wrapInFence: true,
      language: 'ts',
    });

    expect(res.fenceLength).toBe(3);
    expect(res.output).toBe('```ts\nconst x = `hi`;\n```');
  });

  it('expands Markdown fence backticks when content contains triple or quadruple backticks', () => {
    const withTriple = '```js\nconsole.log(1);\n```';
    const res4 = formatSnippet(withTriple, { wrapInFence: true, language: 'md' });
    expect(res4.fenceLength).toBe(4);
    expect(res4.output).toBe('````md\n```js\nconsole.log(1);\n```\n````');

    const withQuad = '````md\n```ts\n1\n```\n````';
    const res5 = formatSnippet(withQuad, { wrapInFence: true, language: 'markdown' });
    expect(res5.fenceLength).toBe(5);
    expect(res5.output).toBe('`````markdown\n````md\n```ts\n1\n```\n````\n`````');
  });

  it('sanitizes unsafe characters in the language tag', () => {
    const res = formatSnippet('echo ok', {
      wrapInFence: true,
      language: ' bash`\ninjected ',
    });
    expect(res.output).toBe('```bashinjected\necho ok\n```');
  });

  it('pretty-prints valid JSON when prettyPrintJson is enabled', () => {
    const res = formatSnippet('  {"b":1,"a":[true,null]}  ', {
      prettyPrintJson: true,
      tabSize: 2,
      wrapInFence: true,
      language: 'json',
    });

    expect(res.jsonPrettyPrinted).toBe(true);
    expect(res.jsonError).toBeUndefined();
    expect(res.output).toBe('```json\n{\n  "b": 1,\n  "a": [\n    true,\n    null\n  ]\n}\n```');
  });

  it('falls back to cleaned text with structured error when prettyPrintJson receives invalid JSON', () => {
    const res = formatSnippet('  {"a": }  ', {
      prettyPrintJson: true,
    });

    expect(res.jsonPrettyPrinted).toBe(false);
    expect(res.output).toBe('{"a": }');
    expect(res.jsonError).toBeDefined();
    expect(res.jsonError?.line).toBe(1);
    expect(res.jsonError?.column).toBe(7);
  });
});
