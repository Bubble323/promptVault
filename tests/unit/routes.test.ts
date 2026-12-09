import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('dotenv', () => ({ default: { config: vi.fn() } }));

const SENTINEL = 'sk-TEST-SENTINEL-KEY-999';
const ids = ['gemini', 'groq', 'openai', 'deepseek'] as const;

beforeEach(() => {
  vi.resetModules();
  for (const name of ['GEMINI_API_KEY', 'GEMINI_API_KEYS', 'GROQ_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY',
    'AI_PROVIDER_ORDER', 'OPENAI_BASE_URL', 'DEEPSEEK_BASE_URL', 'MAX_OUTPUT_TOKENS']) vi.stubEnv(name, '');
  for (const id of ids) {
    vi.stubEnv(`${id.toUpperCase()}_MODEL`, `${id}-fixture-model`);
    vi.stubEnv(`${id.toUpperCase()}_TIMEOUT_MS`, '1000');
  }
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

function response() {
  const res = { json: vi.fn(), setHeader: vi.fn(), status: vi.fn(), headersSent: false, destroy: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}
type TestResponse = ReturnType<typeof response>;
type Handler = (req: { body?: unknown }, res: TestResponse, next: (error?: unknown) => void) => void | Promise<void>;

/** Invoke the registered Express handler directly: no server, sockets, or network. */
async function route(path: string): Promise<Handler> {
  const { createApiRouter } = await import('../../server/routes.ts');
  const layers = createApiRouter().stack as unknown as Array<{
    route?: { path: string; stack: Array<{ handle: Handler }> };
  }>;
  const handler = layers.find((layer) => layer.route?.path === path)?.route?.stack[0]?.handle;
  if (!handler) throw new Error(`Missing route ${path}`);
  return handler;
}

function answer(id: string): Response {
  const text = JSON.stringify({ qualityScore: 8, title: `A useful prompt ${SENTINEL}`, tags: [] });
  return Response.json(id === 'gemini'
    ? { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }
    : { choices: [{ message: { content: text }, finish_reason: 'stop' }] });
}

it('reports every registered model and per-slot configuration with no secrets', async () => {
  vi.stubEnv('GEMINI_API_KEYS', `${SENTINEL},fixture-second-key`);
  vi.stubEnv('OPENAI_API_KEY', SENTINEL);
  vi.stubEnv('OPENAI_MODEL', `fixture-model-${SENTINEL}`);
  const handler = await route('/health');
  const res = response();
  await handler({}, res, vi.fn());
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  const health = res.json.mock.calls[0]![0];
  expect(Object.keys(health.models)).toEqual(ids);
  expect(health).toMatchObject({
    status: 'ok', cache: { entries: 0, pending: 0 }, geminiStructuredOutput: true,
    models: { openai: 'fixture-model-[REDACTED]' },
    providers: {
      'gemini[0]': { configured: true, lastFailure: null },
      'gemini[1]': { configured: true, lastFailure: null },
      groq: { configured: false, lastFailure: null },
      openai: { configured: true, lastFailure: null },
      deepseek: { configured: false, lastFailure: null },
    },
  });
  expect(JSON.stringify(health)).not.toContain(SENTINEL);
  expect(JSON.stringify(health)).not.toContain('fixture-second-key');
});

it.each(ids)('returns only the %s provider ID and redacts secrets in suggest output', async (id) => {
  vi.stubEnv(`${id.toUpperCase()}_API_KEY`, SENTINEL);
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(answer(id));
  vi.stubGlobal('fetch', fetchMock);
  const handler = await route('/suggest');
  const res = response();
  const next = vi.fn();
  await handler({ body: { prompt: 'Evaluate this useful prompt', categories: ['Coding'] } }, res, next);
  expect(next).not.toHaveBeenCalled();
  const body = res.json.mock.calls[0]![0];
  expect(body.provider).toBe(id);
  expect(body.provider).not.toMatch(/\[\d+\]/);
  expect(JSON.stringify(body)).not.toContain(SENTINEL);
});

it('reports closed-vocabulary health failures and a safe 502 response after an echoed-key error', async () => {
  vi.stubEnv('DEEPSEEK_API_KEY', SENTINEL);
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response(`Insufficient balance for ${SENTINEL}`, { status: 402 })));
  const handler = await route('/suggest');
  const next = vi.fn();
  await handler({ body: { prompt: 'Evaluate this prompt' } }, response(), next);
  const error: unknown = next.mock.calls[0]![0];
  expect(error).toMatchObject({ name: 'UpstreamError', status: 502 });
  const { errorHandler } = await import('../../server/middleware/errors.ts');
  const handleError = errorHandler as unknown as (error: unknown, req: object, res: TestResponse, next: () => void) => void;
  const res = response();
  handleError(error, {}, res, vi.fn());
  expect(res.status).toHaveBeenCalledWith(502);
  expect(JSON.stringify(res.json.mock.calls)).not.toContain(SENTINEL);
  const healthRes = response();
  await (await route('/health'))({}, healthRes, vi.fn());
  expect(healthRes.json.mock.calls[0]![0].providers.deepseek.lastFailure).toMatchObject({ kind: 'rate_limited', status: 402 });
  expect(JSON.stringify(healthRes.json.mock.calls)).not.toContain(SENTINEL);
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(SENTINEL);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(SENTINEL);
});

it('redacts unexpected error messages and nested causes at the logging boundary', async () => {
  vi.stubEnv('OPENAI_API_KEY', SENTINEL);
  await route('/health');
  const { errorHandler } = await import('../../server/middleware/errors.ts');
  const handleError = errorHandler as unknown as (error: unknown, req: object, res: TestResponse, next: () => void) => void;
  const res = response();
  handleError(new Error(`request failed ${SENTINEL}`, { cause: new Error(SENTINEL) }), {}, res, vi.fn());
  expect(res.json).toHaveBeenCalledWith({ error: 'Internal server error.' });
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(SENTINEL);
});

it.each([
  { body: undefined, message: 'Prompt is required.' },
  { body: { prompt: '  ' }, message: 'Prompt must be at least 3 characters.' },
  { body: { prompt: 'x'.repeat(10001) }, message: 'Prompt exceeds maximum length of 10000 characters.' },
])('keeps invalid requests away from the provider', async ({ body, message }) => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  const handler = await route('/suggest');
  const next = vi.fn();
  await handler({ body }, response(), next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ name: 'HttpError', status: 400, message }));
  expect(fetchMock).not.toHaveBeenCalled();
});
