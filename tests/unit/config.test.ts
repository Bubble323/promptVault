import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('dotenv', () => ({ default: { config: vi.fn() } }));

beforeEach(() => {
  vi.resetModules();
  for (const name of ['GEMINI_API_KEY', 'GEMINI_API_KEYS', 'GROQ_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY',
    'GEMINI_MODEL', 'GROQ_MODEL', 'OPENAI_MODEL', 'DEEPSEEK_MODEL', 'GEMINI_TIMEOUT_MS', 'GROQ_TIMEOUT_MS',
    'OPENAI_TIMEOUT_MS', 'DEEPSEEK_TIMEOUT_MS', 'OPENAI_BASE_URL', 'DEEPSEEK_BASE_URL', 'AI_PROVIDER_ORDER',
    'MAX_OUTPUT_TOKENS', 'ALLOWED_ORIGINS']) vi.stubEnv(name, '');
  vi.stubEnv('NODE_ENV', 'development');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const load = () => import('../../server/config.ts');

it('resolves provider defaults at import time', async () => {
  const config = await load();
  expect(config.AI_PROVIDER_ORDER).toEqual(['gemini', 'groq', 'openai', 'deepseek']);
  expect(config.GEMINI_API_KEYS).toEqual([]);
  expect(config.HAS_GEMINI).toBe(false);
  expect(config.OPENAI_API_KEY).toBe('');
  expect(config.DEEPSEEK_API_KEY).toBe('');
  expect(config).toMatchObject({
    GEMINI_MODEL: 'gemini-3.6-flash', GROQ_MODEL: 'qwen/qwen3.8-27b',
    OPENAI_MODEL: 'gpt-4o-mini', DEEPSEEK_MODEL: 'deepseek-chat',
    OPENAI_BASE_URL: 'https://api.openai.com/v1', DEEPSEEK_BASE_URL: 'https://api.deepseek.com',
    GEMINI_TIMEOUT_MS: 35000, GROQ_TIMEOUT_MS: 20000,
    OPENAI_TIMEOUT_MS: 35000, DEEPSEEK_TIMEOUT_MS: 35000, MAX_OUTPUT_TOKENS: 8192,
  });
});

it('accepts base URL, model, key, and deadline overrides', async () => {
  vi.stubEnv('OPENAI_BASE_URL', ' https://gateway.example/api/v1/// ');
  vi.stubEnv('DEEPSEEK_BASE_URL', 'https://deepseek-gateway.example/v1/');
  vi.stubEnv('OPENAI_MODEL', 'custom-openai');
  vi.stubEnv('DEEPSEEK_MODEL', 'custom-deepseek');
  vi.stubEnv('OPENAI_TIMEOUT_MS', '1234');
  vi.stubEnv('DEEPSEEK_TIMEOUT_MS', '5678');
  vi.stubEnv('OPENAI_API_KEY', ' fixture-openai-key ');
  vi.stubEnv('DEEPSEEK_API_KEY', ' fixture-deepseek-key ');
  expect(await load()).toMatchObject({
    OPENAI_BASE_URL: 'https://gateway.example/api/v1', DEEPSEEK_BASE_URL: 'https://deepseek-gateway.example/v1',
    OPENAI_MODEL: 'custom-openai', DEEPSEEK_MODEL: 'custom-deepseek',
    OPENAI_TIMEOUT_MS: 1234, DEEPSEEK_TIMEOUT_MS: 5678,
    OPENAI_API_KEY: 'fixture-openai-key', DEEPSEEK_API_KEY: 'fixture-deepseek-key',
  });
});

it.each(['', '  ', 'invalid', '-1', '0', '1.5', 'Infinity', '4294967296'])('falls back for invalid timeout %j', async (value) => {
  for (const id of ['GEMINI', 'GROQ', 'OPENAI', 'DEEPSEEK']) vi.stubEnv(`${id}_TIMEOUT_MS`, value);
  expect(await load()).toMatchObject({
    GEMINI_TIMEOUT_MS: 35000, GROQ_TIMEOUT_MS: 20000, OPENAI_TIMEOUT_MS: 35000, DEEPSEEK_TIMEOUT_MS: 35000,
  });
});

it('deduplicates and trims Gemini keys with legacy single-key fallback', async () => {
  vi.stubEnv('GEMINI_API_KEYS', ' first, , second, first ');
  vi.stubEnv('GEMINI_API_KEY', 'legacy');
  expect((await load()).GEMINI_API_KEYS).toEqual(['first', 'second']);
  vi.resetModules();
  vi.stubEnv('GEMINI_API_KEYS', ' , ');
  expect((await load()).GEMINI_API_KEYS).toEqual(['legacy']);
});

it('parses provider order, trims blanks, and removes duplicate IDs', async () => {
  vi.stubEnv('AI_PROVIDER_ORDER', ' DeepSeek, openai, ,GROQ,deepseek,gemini ');
  expect((await load()).AI_PROVIDER_ORDER).toEqual(['deepseek', 'openai', 'groq', 'gemini']);
});

it('uses default order for an empty setting', async () => {
  vi.stubEnv('AI_PROVIDER_ORDER', '   ');
  expect((await load()).AI_PROVIDER_ORDER).toEqual(['gemini', 'groq', 'openai', 'deepseek']);
});

describe('startup validation', () => {
  it('warns about unknown IDs in development and excludes them from dispatch', async () => {
    vi.stubEnv('AI_PROVIDER_ORDER', 'openai,unknown,deepseek');
    vi.stubEnv('OPENAI_API_KEY', 'fixture-key');
    const config = await load();
    expect(config.AI_PROVIDER_ORDER).toEqual(['openai', 'deepseek']);
    expect(() => config.validateConfig()).not.toThrow();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Unknown AI_PROVIDER_ORDER provider IDs: unknown'));
  });

  it('throws a fatal configuration error for unknown IDs in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AI_PROVIDER_ORDER', 'openai,unknown');
    vi.stubEnv('OPENAI_API_KEY', 'fixture-key');
    vi.stubEnv('ALLOWED_ORIGINS', 'https://app.example');
    const config = await load();
    expect(() => config.validateConfig()).toThrow('Unknown AI_PROVIDER_ORDER provider IDs: unknown');
  });

  it.each(['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY'])('accepts %s as the only configured provider', async (key) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOWED_ORIGINS', 'https://app.example');
    vi.stubEnv(key, 'fixture-key');
    const config = await load();
    expect(() => config.validateConfig()).not.toThrow();
  });

  it('warns without keys in development', async () => {
    const config = await load();
    expect(() => config.validateConfig()).not.toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('No API keys configured'));
  });

  it('rejects a production server without any keys', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOWED_ORIGINS', 'https://app.example');
    const config = await load();
    expect(() => config.validateConfig()).toThrow('No API keys configured');
  });

  it.each(['development', 'production'])('requires a configured provider inside the active order in %s', async (environment) => {
    vi.stubEnv('NODE_ENV', environment);
    vi.stubEnv('ALLOWED_ORIGINS', 'https://app.example');
    vi.stubEnv('OPENAI_API_KEY', 'fixture-openai-key');
    vi.stubEnv('AI_PROVIDER_ORDER', 'gemini,deepseek');
    const config = await load();
    if (environment === 'production') {
      expect(() => config.validateConfig()).toThrow('No API keys configured for providers in AI_PROVIDER_ORDER');
    } else {
      expect(() => config.validateConfig()).not.toThrow();
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('No API keys configured for providers in AI_PROVIDER_ORDER'));
    }
  });

  it('accepts an active configured provider while other configured providers are excluded', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOWED_ORIGINS', 'https://app.example');
    vi.stubEnv('OPENAI_API_KEY', 'fixture-openai-key');
    vi.stubEnv('GROQ_API_KEY', 'fixture-groq-key');
    vi.stubEnv('AI_PROVIDER_ORDER', 'deepseek,groq');
    const config = await load();
    expect(() => config.validateConfig()).not.toThrow();
  });

  it('retains the production origin allowlist requirement', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DEEPSEEK_API_KEY', 'fixture-key');
    const config = await load();
    expect(() => config.validateConfig()).toThrow('ALLOWED_ORIGINS is empty');
  });

  it('redacts a credential accidentally entered as an unknown provider ID', async () => {
    const key = 'sk-TEST-SENTINEL-KEY-999';
    vi.stubEnv('OPENAI_API_KEY', key);
    vi.stubEnv('AI_PROVIDER_ORDER', `openai,${key}`);
    const config = await load();
    config.validateConfig();
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(key);
  });
});
