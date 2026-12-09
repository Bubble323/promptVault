import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('dotenv', () => ({ default: { config: vi.fn() } }));

const SENTINEL = 'sk-TEST-SENTINEL-KEY-999';
const ids = ['gemini', 'groq', 'openai', 'deepseek'] as const;
type Id = (typeof ids)[number];
const now = new Date('2026-01-01T00:00:00Z');
const input = (prompt = 'Evaluate this useful prompt') => ({ prompt, categories: ['Coding'], mode: 'analyze' as const });
const load = () => import('../../server/suggest.ts');

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  for (const name of ['GEMINI_API_KEY', 'GEMINI_API_KEYS', 'GROQ_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY',
    'AI_PROVIDER_ORDER', 'OPENAI_BASE_URL', 'DEEPSEEK_BASE_URL', 'MAX_OUTPUT_TOKENS']) vi.stubEnv(name, '');
  for (const id of ids) {
    vi.stubEnv(`${id.toUpperCase()}_MODEL`, `${id}-fixture-model`);
    vi.stubEnv(`${id.toUpperCase()}_TIMEOUT_MS`, '1000');
  }
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

function configure(...providers: Id[]): void {
  for (const id of providers) vi.stubEnv(`${id.toUpperCase()}_API_KEY`, SENTINEL);
}

function providerForUrl(url: unknown): Id {
  const text = String(url);
  if (text.includes('googleapis.com')) return 'gemini';
  if (text.includes('groq.com')) return 'groq';
  if (text.includes('deepseek.com')) return 'deepseek';
  return 'openai';
}

function answer(id: Id, content = '{"qualityScore":8,"title":"A useful prompt","category":"Coding","tags":["code"]}'): Response {
  return Response.json(id === 'gemini'
    ? { candidates: [{ content: { parts: [{ text: content }] }, finishReason: 'STOP' }] }
    : { choices: [{ message: { content }, finish_reason: 'stop' }] });
}

it('honors AI_PROVIDER_ORDER across all four providers', async () => {
  configure(...ids);
  vi.stubEnv('AI_PROVIDER_ORDER', 'deepseek,openai,groq,gemini');
  const attempted: Id[] = [];
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    const id = providerForUrl(url);
    attempted.push(id);
    return id === 'gemini' ? answer(id) : new Response('temporarily down', { status: 500 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  expect(await generateSuggestion(input())).toMatchObject({ provider: 'gemini', qualityScore: 8 });
  expect(attempted).toEqual(['deepseek', 'openai', 'groq', 'gemini']);
});

it('preserves default provider order and tries independent Gemini keys in order', async () => {
  configure('groq', 'openai', 'deepseek');
  vi.stubEnv('GEMINI_API_KEYS', 'fixture-key-one,fixture-key-two');
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('revoked', { status: 403 }))
    .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
    .mockResolvedValueOnce(new Response('bad model', { status: 400 }))
    .mockResolvedValueOnce(answer('openai'));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion, getProviderStatus } = await load();
  expect((await generateSuggestion(input())).provider).toBe('openai');
  expect(fetchMock.mock.calls.map(([url]) => providerForUrl(url))).toEqual(['gemini', 'gemini', 'groq', 'openai']);
  expect(fetchMock.mock.calls.slice(0, 2).map(([, init]) => (init!.headers as Record<string, string>)['x-goog-api-key']))
    .toEqual(['fixture-key-one', 'fixture-key-two']);
  expect(getProviderStatus()).toMatchObject({
    'gemini[0]': { lastFailure: { kind: 'auth', status: 403 } },
    'gemini[1]': { lastFailure: { kind: 'rate_limited', status: 429 } },
  });
});

it('silently skips unconfigured providers', async () => {
  configure('deepseek');
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(answer('deepseek'));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  expect((await generateSuggestion(input())).provider).toBe('deepseek');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(providerForUrl(fetchMock.mock.calls[0]![0])).toBe('deepseek');
  expect(console.warn).not.toHaveBeenCalled();
});

it('only dispatches providers listed in the configured order', async () => {
  configure(...ids);
  vi.stubEnv('AI_PROVIDER_ORDER', 'openai');
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('down', { status: 500 }));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  await expect(generateSuggestion(input())).rejects.toMatchObject({ name: 'UpstreamError', status: 502 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(providerForUrl(fetchMock.mock.calls[0]![0])).toBe('openai');
});

describe.each(ids)('%s reliability', (id) => {
  it.each([
    { status: 429, kind: 'rate_limited', duration: 3000 },
    { status: 401, kind: 'auth', duration: 3600000 },
    { status: 403, kind: 'auth', duration: 3600000 },
    { status: 500, kind: 'upstream_error', duration: 60000 },
  ])('skips a cooling slot after HTTP $status and recovers after its deadline', async ({ status, kind, duration }) => {
    configure(id);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(`error ${SENTINEL}`, {
      status, headers: { 'Retry-After': '3' },
    })).mockResolvedValueOnce(answer(id));
    vi.stubGlobal('fetch', fetchMock);
    const { generateSuggestion, getProviderStatus } = await load();
    await expect(generateSuggestion(input())).rejects.toMatchObject({ name: 'UpstreamError', status: 502 });
    expect(Object.values(getProviderStatus()).find((value) => value.configured)?.lastFailure).toMatchObject({ kind, status });
    vi.setSystemTime(now.getTime() + duration - 1);
    await expect(generateSuggestion(input())).rejects.toMatchObject({ status: 502 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(now.getTime() + duration);
    expect((await generateSuggestion(input())).provider).toBe(id);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('backs off a timeout for 60 seconds', async () => {
    configure(id);
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValueOnce(new DOMException(SENTINEL, 'TimeoutError'))
      .mockResolvedValueOnce(answer(id));
    vi.stubGlobal('fetch', fetchMock);
    const { generateSuggestion } = await load();
    await expect(generateSuggestion(input())).rejects.toMatchObject({ status: 502 });
    await expect(generateSuggestion(input('Another prompt'))).rejects.toMatchObject({ status: 502 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(now.getTime() + 60000);
    expect((await generateSuggestion(input())).provider).toBe(id);
  });

  it('coalesces identical requests and caches a successful result', async () => {
    configure(id);
    let release!: (response: Response) => void;
    const pendingResponse = new Promise<Response>((resolve) => { release = resolve; });
    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(pendingResponse);
    vi.stubGlobal('fetch', fetchMock);
    const { generateSuggestion, getCacheStats } = await load();
    const first = generateSuggestion(input());
    const second = generateSuggestion(input());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getCacheStats()).toEqual({ entries: 0, pending: 1 });
    release(answer(id));
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual(b);
    expect(await generateSuggestion(input())).toEqual(a);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getCacheStats()).toEqual({ entries: 1, pending: 0 });
  });

  it('serves two distinct concurrent prompts when its only slot is busy', async () => {
    configure(id);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => {
      await pending;
      return answer(id);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { generateSuggestion } = await load();
    const first = generateSuggestion(input());
    const second = generateSuggestion(input('A different prompt'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    release();
    const results = await Promise.all([first, second]);
    expect(results.map((result) => result.provider)).toEqual([id, id]);
  });
});

it('prefers the free second Gemini key while the first key is in flight', async () => {
  vi.stubEnv('GEMINI_API_KEYS', 'fixture-key-one,fixture-key-two');
  let releaseFirst!: (response: Response) => void;
  const fetchMock = vi.fn<typeof fetch>()
    .mockReturnValueOnce(new Promise<Response>((resolve) => { releaseFirst = resolve; }))
    .mockResolvedValueOnce(answer('gemini'));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  const first = generateSuggestion(input());
  expect((await generateSuggestion(input('A distinct concurrent prompt'))).provider).toBe('gemini');
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls.map(([, init]) => (init!.headers as Record<string, string>)['x-goog-api-key']))
    .toEqual(['fixture-key-one', 'fixture-key-two']);
  releaseFirst(answer('gemini'));
  expect((await first).provider).toBe('gemini');
});

it('skips a deferred busy slot if its concurrent request trips cooldown before pass two', async () => {
  configure('groq', 'openai');
  let releaseGroq!: (response: Response) => void;
  let releaseOpenai!: (response: Response) => void;
  const fetchMock = vi.fn<typeof fetch>()
    .mockReturnValueOnce(new Promise<Response>((resolve) => { releaseGroq = resolve; }))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { releaseOpenai = resolve; }))
    .mockResolvedValueOnce(answer('openai'));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion, getProviderStatus } = await load();
  const first = generateSuggestion(input());
  const deferred = generateSuggestion(input('A distinct concurrent prompt'));
  expect(fetchMock.mock.calls.map(([url]) => providerForUrl(url))).toEqual(['groq', 'openai']);
  // The first request trips Groq's cooldown and completes through busy OpenAI.
  releaseGroq(new Response('rate limited', { status: 429 }));
  expect((await first).provider).toBe('openai');
  expect(getProviderStatus().groq?.lastFailure).toMatchObject({ kind: 'rate_limited', status: 429 });
  // The other request must not retry its deferred Groq slot after OpenAI fails.
  releaseOpenai(new Response('invalid model', { status: 400 }));
  await expect(deferred).rejects.toMatchObject({ name: 'UpstreamError', status: 502 });
  expect(fetchMock.mock.calls.map(([url]) => providerForUrl(url))).toEqual(['groq', 'openai', 'openai']);
});

it('keeps an overlapping slot busy until every request using it has settled', async () => {
  vi.stubEnv('GEMINI_API_KEYS', 'fixture-key-one,fixture-key-two');
  let releaseFirst!: (response: Response) => void;
  let releaseOverlap!: (response: Response) => void;
  let reportOverlap!: () => void;
  const firstResponse = new Promise<Response>((resolve) => { releaseFirst = resolve; });
  const overlapResponse = new Promise<Response>((resolve) => { releaseOverlap = resolve; });
  const overlapStarted = new Promise<void>((resolve) => { reportOverlap = resolve; });
  let primaryCalls = 0;
  let secondaryCalls = 0;
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
    const key = (init!.headers as Record<string, string>)['x-goog-api-key'];
    if (key === 'fixture-key-one') {
      primaryCalls++;
      if (primaryCalls === 1) return firstResponse;
      if (primaryCalls === 2) {
        reportOverlap();
        return overlapResponse;
      }
    } else if (++secondaryCalls === 1) {
      return new Response('invalid model', { status: 400 });
    }
    return answer('gemini');
  });
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  const first = generateSuggestion(input());
  const overlap = generateSuggestion(input('A second prompt'));
  await overlapStarted;
  releaseFirst(answer('gemini'));
  expect((await first).provider).toBe('gemini');
  expect((await generateSuggestion(input('A third prompt'))).provider).toBe('gemini');
  // Slot 0 is still occupied by overlap, so the third request must use slot 1.
  expect(primaryCalls).toBe(2);
  expect(secondaryCalls).toBe(2);
  releaseOverlap(answer('gemini'));
  expect((await overlap).provider).toBe('gemini');
});

it('logs redacted upstream diagnostics while health retains only closed failure fields', async () => {
  configure('groq');
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response(`model not found for key ${SENTINEL}`, { status: 400 })));
  const { generateSuggestion, getProviderStatus } = await load();
  await expect(generateSuggestion(input())).rejects.toMatchObject({ status: 502 });
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('model not found for key [REDACTED]'));
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(SENTINEL);
  expect(getProviderStatus().groq?.lastFailure).toEqual({ at: now.toISOString(), kind: 'bad_request', status: 400 });
  expect(JSON.stringify(getProviderStatus())).not.toContain('model not found');
});

it.each([
  { headers: new Headers(), body: 'rate limited', duration: 60000 },
  { headers: new Headers({ 'Retry-After': 'not-a-date' }), body: 'rate limited', duration: 60000 },
  { headers: new Headers({ 'Retry-After': '-1' }), body: 'rate limited', duration: 60000 },
  { headers: new Headers({ 'Retry-After': new Date(now.getTime() + 5000).toUTCString() }), body: 'rate limited', duration: 5000 },
  { headers: new Headers(), body: 'Please retry in 2.5s.', duration: 2500 },
])('honors rate-limit retry hints ($duration ms)', async ({ headers, body, duration }) => {
  configure('gemini');
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body, { status: 429, headers }))
    .mockResolvedValueOnce(answer('gemini'));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  await expect(generateSuggestion(input())).rejects.toMatchObject({ status: 502 });
  vi.setSystemTime(now.getTime() + duration - 1);
  await expect(generateSuggestion(input())).rejects.toMatchObject({ status: 502 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.setSystemTime(now.getTime() + duration);
  expect((await generateSuggestion(input())).provider).toBe('gemini');
});

it.each([
  { id: 'openai' as const, status: 400, body: 'insufficient_quota' },
  { id: 'deepseek' as const, status: 402, body: 'Insufficient Balance' },
])('classifies $id quota failures as rate_limited', async ({ id, status, body }) => {
  configure(id);
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(`${body} ${SENTINEL}`, { status }));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion, getProviderStatus } = await load();
  await expect(generateSuggestion(input())).rejects.toMatchObject({ status: 502 });
  expect(getProviderStatus()[id]?.lastFailure).toMatchObject({ kind: 'rate_limited', status });
  await expect(generateSuggestion(input())).rejects.toMatchObject({ status: 502 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it.each([
  { status: 401, kind: 'auth' }, { status: 403, kind: 'auth' },
  { status: 429, kind: 'rate_limited' }, { status: 500, kind: 'upstream_error' },
])('gives HTTP $status precedence over incidental error-body wording', async ({ status, kind }) => {
  configure('openai');
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response('blocked or truncated response', { status })));
  const { generateSuggestion, getProviderStatus } = await load();
  await expect(generateSuggestion(input())).rejects.toMatchObject({ status: 502 });
  expect(getProviderStatus().openai?.lastFailure).toMatchObject({ status, kind });
});

it('returns UpstreamError 502 after every configured provider fails without leaking keys', async () => {
  configure(...ids);
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async () => new Response(`denied ${SENTINEL}`, { status: 401 })));
  const { generateSuggestion, getProviderStatus } = await load();
  const { UpstreamError } = await import('../../server/errors.ts');
  const error = await generateSuggestion(input()).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(UpstreamError);
  expect(error).toMatchObject({ status: 502, message: 'Every AI provider failed. Check API keys, quota, and network connectivity.' });
  expect(inspect(error)).not.toContain(SENTINEL);
  expect(JSON.stringify(getProviderStatus())).not.toContain(SENTINEL);
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(SENTINEL);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(SENTINEL);
});

it('returns HttpError 503 without a network call when no provider is configured', async () => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  const { HttpError } = await import('../../server/errors.ts');
  const error = await generateSuggestion(input()).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(HttpError);
  expect(error).toMatchObject({ status: 503, message: 'The AI service is not configured on this server.' });
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each(['fixture-key-one', 'fixture-key-one,fixture-key-two'])('returns only gemini on the wire for pool %s', async (keys) => {
  vi.stubEnv('GEMINI_API_KEYS', keys);
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(answer('gemini')));
  const { generateSuggestion, getProviderStatus } = await load();
  const result = await generateSuggestion(input());
  expect(result.provider).toBe('gemini');
  expect(result.provider).not.toMatch(/\[\d+\]/);
  expect(getProviderStatus()).toHaveProperty('gemini[0]');
});

it('repairs invalid JSON once through the full provider chain', async () => {
  configure('openai', 'deepseek');
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(answer('openai', 'not JSON'))
    .mockResolvedValueOnce(new Response('revoked', { status: 401 })).mockResolvedValueOnce(answer('deepseek'));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  const { REPAIR_NOTICE } = await import('../../server/prompts/shared.ts');
  expect((await generateSuggestion(input())).provider).toBe('deepseek');
  expect(fetchMock).toHaveBeenCalledTimes(3);
  const prompts = fetchMock.mock.calls.map(([, init]) => JSON.parse(init!.body as string).messages[1].content);
  expect(prompts[0]).not.toContain(REPAIR_NOTICE);
  expect(prompts[1]).toContain(REPAIR_NOTICE);
  expect(prompts[2]).toContain(REPAIR_NOTICE);
});

it('stops after a second invalid JSON response', async () => {
  configure('openai');
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => answer('openai', `{"bad": ${SENTINEL}}`));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  await expect(generateSuggestion(input())).rejects.toMatchObject({ name: 'UpstreamError', status: 502, message: 'The AI provider did not return valid JSON.' });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(SENTINEL);
});

it('normalizes improve responses and rejects an empty improved prompt', async () => {
  configure('deepseek');
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(answer('deepseek', '{"improvedPrompt":"  Better prompt  ","improvementsMade":["Clarity"]}'))
    .mockResolvedValueOnce(answer('deepseek', '{"improvedPrompt":""}'));
  vi.stubGlobal('fetch', fetchMock);
  const { generateSuggestion } = await load();
  expect(await generateSuggestion({ ...input(), mode: 'improve' })).toEqual({ improvedPrompt: 'Better prompt', improvementsMade: ['Clarity'], provider: 'deepseek' });
  await expect(generateSuggestion({ ...input('Another prompt'), mode: 'improve' })).rejects.toMatchObject({ status: 502, message: expect.stringContaining('empty improved prompt') });
});
