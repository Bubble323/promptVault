import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiProvider } from '../../server/providers/types.ts';

vi.mock('dotenv', () => ({ default: { config: vi.fn() } }));

const SENTINEL = 'sk-TEST-SENTINEL-KEY-999';
const ids = ['gemini', 'groq', 'openai', 'deepseek'] as const;
type Id = (typeof ids)[number];
const schema = { type: 'object', properties: { ok: { type: 'boolean' } } };
const output = '{"ok":true}';

beforeEach(() => {
  vi.resetModules();
  for (const name of ['GEMINI_API_KEY', 'GEMINI_API_KEYS', 'GROQ_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY',
    'OPENAI_BASE_URL', 'DEEPSEEK_BASE_URL', 'AI_PROVIDER_ORDER', 'MAX_OUTPUT_TOKENS']) vi.stubEnv(name, '');
  for (const id of ids) {
    vi.stubEnv(`${id.toUpperCase()}_API_KEY`, SENTINEL);
    vi.stubEnv(`${id.toUpperCase()}_MODEL`, `${id}-fixture-model`);
    vi.stubEnv(`${id.toUpperCase()}_TIMEOUT_MS`, '1000');
  }
  vi.stubEnv('MAX_OUTPUT_TOKENS', '8192');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function load(id: Id): Promise<AiProvider> {
  const { providerRegistry } = await import('../../server/providers/registry.ts');
  return providerRegistry.find((provider) => provider.id === id)!;
}

function answer(id: Id, content: unknown = output, finish?: string): Response {
  return Response.json(id === 'gemini'
    ? { candidates: [{ content: { parts: [{ text: content }] }, finishReason: finish ?? 'STOP' }] }
    : { choices: [{ message: { content }, finish_reason: finish ?? 'stop' }] });
}

async function failure(promise: Promise<unknown>): Promise<Error> {
  return promise.then(() => { throw new Error('Expected a provider failure'); }, (error: unknown) => {
    expect(error).toBeInstanceOf(Error);
    return error as Error;
  });
}

describe.each(ids)('%s adapter', (id) => {
  it('returns model text and sends the expected authenticated JSON request', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(answer(id, `  ${output}  `));
    vi.stubGlobal('fetch', fetchMock);
    const provider = await load(id);
    expect(provider.isConfigured()).toBe(true);
    expect(await provider.request(provider.slots[0]!, 'Return JSON for this prompt', schema)).toBe(output);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    const body = JSON.parse(init!.body as string);
    expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' } });
    expect(init!.signal).toBeInstanceOf(AbortSignal);
    expect(String(url)).not.toContain(SENTINEL);
    expect(provider.model).toBe(`${id}-fixture-model`);
    if (id === 'gemini') {
      expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-fixture-model:generateContent');
      expect(init!.headers).toMatchObject({ 'x-goog-api-key': SENTINEL });
      expect(body).toMatchObject({
        contents: [{ role: 'user', parts: [{ text: 'Return JSON for this prompt' }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 8192, responseMimeType: 'application/json', responseSchema: schema },
      });
    } else {
      const bases = { groq: 'https://api.groq.com/openai/v1', openai: 'https://api.openai.com/v1', deepseek: 'https://api.deepseek.com' };
      expect(url).toBe(`${bases[id]}/chat/completions`);
      expect(init!.headers).toMatchObject({ Authorization: `Bearer ${SENTINEL}` });
      expect(body).toMatchObject({
        model: `${id}-fixture-model`, temperature: 0.3, top_p: 0.95,
        max_tokens: id === 'groq' ? 1024 : 8192,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: expect.stringContaining('JSON') }, { role: 'user', content: 'Return JSON for this prompt' }],
      });
    }
  });

  it.each([400, 401, 403, 429, 500, 402])('maps HTTP %i and redacts echoed keys', async (status) => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response(
      `Upstream rejected key ${SENTINEL}`, { status, headers: { 'Retry-After': '7' } }
    )));
    const provider = await load(id);
    const error = await failure(provider.request(provider.slots[0]!, 'JSON', schema));
    const { ProviderError } = await import('../../server/errors.ts');
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ provider: id, status, retryAfterMs: 7000 });
    expect(error.message).toContain(`HTTP ${status}`);
    expect(error.message).toContain('[REDACTED]');
    expect(inspect(error)).not.toContain(SENTINEL);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(SENTINEL);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(SENTINEL);
  });

  it.each(['TimeoutError', 'AbortError'])('maps %s to a safe timed out error', async (name) => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new DOMException(SENTINEL, name)));
    const provider = await load(id);
    const error = await failure(provider.request(provider.slots[0]!, 'JSON', schema));
    expect(error).toMatchObject({ name: 'ProviderError', message: 'timed out after 1000ms' });
    expect(inspect(error)).not.toContain(SENTINEL);
  });

  it('redacts network messages without retaining an unsafe cause', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new Error(`network ${SENTINEL}`, {
      cause: new Error(SENTINEL),
    })));
    const provider = await load(id);
    const error = await failure(provider.request(provider.slots[0]!, 'JSON', schema));
    expect(error).toMatchObject({ name: 'ProviderError', message: 'network error: network [REDACTED]' });
    expect(inspect(error)).not.toContain(SENTINEL);
  });

  it('detects truncated responses', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(answer(id, '{', id === 'gemini' ? 'MAX_TOKENS' : 'length')));
    const provider = await load(id);
    await expect(provider.request(provider.slots[0]!, 'JSON', schema)).rejects.toMatchObject({
      name: 'ProviderError', message: expect.stringContaining('truncated'),
    });
  });

  it.each(['', '  ', null, 42])('rejects empty or non-string content %j', async (content) => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(answer(id, content)));
    const provider = await load(id);
    await expect(provider.request(provider.slots[0]!, 'JSON', schema)).rejects.toMatchObject({
      name: 'ProviderError', message: expect.stringContaining('empty response'),
    });
  });

  it('rejects a missing completion as an empty response', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({})));
    const provider = await load(id);
    await expect(provider.request(provider.slots[0]!, 'JSON', schema)).rejects.toThrow('empty response');
  });

  it('does not expose JSON parser excerpts from a malformed upstream body', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response(`{"key":"${SENTINEL}"`)));
    const provider = await load(id);
    const error = await failure(provider.request(provider.slots[0]!, 'JSON', schema));
    expect(error).toMatchObject({ name: 'ProviderError', message: 'invalid JSON response' });
    expect(inspect(error)).not.toContain(SENTINEL);
  });

  it('maps a deadline expiring during the body read to timed out', async () => {
    const response = new Response();
    vi.spyOn(response, 'json').mockRejectedValue(new DOMException(SENTINEL, 'TimeoutError'));
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(response));
    const provider = await load(id);
    const error = await failure(provider.request(provider.slots[0]!, 'JSON', schema));
    expect(error).toMatchObject({ name: 'ProviderError', message: 'timed out after 1000ms' });
    expect(inspect(error)).not.toContain(SENTINEL);
  });

  it('rejects an invalid slot without making a network call', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const provider = await load(id);
    await expect(provider.request('wrong-slot', 'JSON', schema)).rejects.toThrow('not configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

it('preserves Groq input truncation, notice, and fixed token cap', async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(answer('groq'));
  vi.stubGlobal('fetch', fetchMock);
  const provider = await load('groq');
  await provider.request('groq', 'x'.repeat(7000), schema);
  const body = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
  expect(body.max_tokens).toBe(1024);
  expect(body.messages[1].content).toBe('x'.repeat(6000) +
    '\n\n[NOTE: Input was truncated to fit the fallback provider token limit. Evaluate what is present.]');
});

it.each(['openai', 'deepseek'] as const)('%s preserves long prompts and supports a custom base URL', async (id) => {
  vi.stubEnv(`${id.toUpperCase()}_BASE_URL`, 'https://gateway.example/custom/v1///');
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(answer(id));
  vi.stubGlobal('fetch', fetchMock);
  const provider = await load(id);
  await provider.request(id, 'x'.repeat(7000), schema);
  expect(fetchMock.mock.calls[0]![0]).toBe('https://gateway.example/custom/v1/chat/completions');
  expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string).messages[1].content).toHaveLength(7000);
});

describe('OpenAI token parameter downgrade', () => {
  const rejection = () => new Response(`Unsupported parameter: max_tokens. Use max_completion_tokens instead. ${SENTINEL}`, { status: 400 });

  it('retries once with max_completion_tokens and remembers the supported parameter', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(rejection())
      .mockResolvedValueOnce(answer('openai')).mockResolvedValueOnce(answer('openai'));
    vi.stubGlobal('fetch', fetchMock);
    const provider = await load('openai');
    expect(await provider.request('openai', 'JSON', schema)).toBe(output);
    await provider.request('openai', 'JSON again', schema);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(init!.body as string));
    expect(bodies[0]).toHaveProperty('max_tokens', 8192);
    for (const body of bodies.slice(1)) {
      expect(body).toHaveProperty('max_completion_tokens', 8192);
      expect(body).not.toHaveProperty('max_tokens');
    }
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(SENTINEL);
  });

  it('does not retry a failed downgrade again', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => rejection());
    vi.stubGlobal('fetch', fetchMock);
    const provider = await load('openai');
    await expect(provider.request('openai', 'JSON', schema)).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not downgrade unrelated validation failures', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('Invalid model', { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);
    const provider = await load('openai');
    await expect(provider.request('openai', 'JSON', schema)).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

it('ignores DeepSeek reasoning_content when content is present', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    choices: [{ message: { content: output, reasoning_content: `private reasoning ${SENTINEL}` }, finish_reason: 'stop' }],
  })));
  const provider = await load('deepseek');
  expect(await provider.request('deepseek', 'JSON', schema)).toBe(output);
});

it('does not treat DeepSeek reasoning alone as an answer', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    choices: [{ message: { reasoning_content: SENTINEL }, finish_reason: 'stop' }],
  })));
  const provider = await load('deepseek');
  await expect(provider.request('deepseek', 'JSON', schema)).rejects.toThrow('empty response');
});

it('preserves Gemini multipart text and block detection', async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    candidates: [{ content: { parts: [{ text: '{"ok":' }, { text: 'true}' }] } }],
  })).mockResolvedValueOnce(Response.json({ promptFeedback: { blockReason: `SAFETY ${SENTINEL}` } }));
  vi.stubGlobal('fetch', fetchMock);
  const provider = await load('gemini');
  expect(await provider.request(provider.slots[0]!, 'JSON', schema)).toBe(output);
  const error = await failure(provider.request(provider.slots[0]!, 'JSON', schema));
  expect(error.message).toContain('blocked');
  expect(inspect(error)).not.toContain(SENTINEL);
});

it('downgrades Gemini structured output once and remembers it', async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(`responseSchema unsupported ${SENTINEL}`, { status: 400 }))
    .mockResolvedValueOnce(answer('gemini')).mockResolvedValueOnce(answer('gemini'));
  vi.stubGlobal('fetch', fetchMock);
  const provider = await load('gemini');
  await provider.request(provider.slots[0]!, 'JSON', schema);
  await provider.request(provider.slots[0]!, 'JSON again', schema);
  const configs = fetchMock.mock.calls.map(([, init]) => JSON.parse(init!.body as string).generationConfig);
  expect(configs[0]).toHaveProperty('responseSchema', schema);
  for (const config of configs.slice(1)) {
    expect(config).not.toHaveProperty('responseSchema');
    expect(config).not.toHaveProperty('responseMimeType');
  }
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(SENTINEL);
});

it('does not loop when Gemini plain generation also fails', async () => {
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => new Response('responseSchema unsupported', { status: 400 }));
  vi.stubGlobal('fetch', fetchMock);
  const provider = await load('gemini');
  await expect(provider.request(provider.slots[0]!, 'JSON', schema)).rejects.toMatchObject({ status: 400 });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('ignores short misconfigured secrets so ordinary text remains intact', async () => {
  const { registerSecrets, redactSecrets } = await import('../../server/secrets.ts');
  registerSecrets(['', 'a', 'ok', 'seven77']);
  const message = 'a token is ok: seven77';
  expect(redactSecrets(message)).toBe(message);
});

it('redacts credentials at the eight-character minimum', async () => {
  const { registerSecrets, redactSecrets } = await import('../../server/secrets.ts');
  registerSecrets(['eight888']);
  expect(redactSecrets('credential eight888')).toBe('credential [REDACTED]');
});
