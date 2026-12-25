import { afterEach, describe, expect, it, vi } from 'vitest';

// config.ts reads process.env when it is imported, so each test sets the environment,
// clears the module cache and imports it again.
const validEnv = {
  NODE_ENV: 'test',
  PORT: '3000',
  LOG_LEVEL: 'info',
  DATABASE_URL: 'postgres://u:p@localhost:5433/db',
  LLM_API_KEY: 'llm-secret-value',
  LLM_MODEL: 'some-model',
  EMBEDDING_PROVIDER: 'voyage',
  EMBEDDING_API_KEY: 'embedding-secret-value',
  EMBEDDING_MODEL: 'voyage-4-lite',
  EMBEDDING_DIM: '1024',
  MAX_UPLOAD_MB: '10',
  CHUNK_SIZE: '800',
  CHUNK_OVERLAP: '120',
  MAX_CHUNKS_PER_DOC: '2000',
  TOP_K: '5',
  MIN_SIMILARITY: '0.35',
  RATE_LIMIT_PER_MIN: '20',
  TRUST_PROXY: '0',
  CORS_ORIGINS: 'http://localhost:5173, https://docchat.example',
};

const originalEnv = process.env;

async function loadWith(env: Record<string, string | undefined>) {
  process.env = { ...env };
  vi.resetModules();
  const errors: string[] = [];
  vi.spyOn(console, 'error').mockImplementation((line: string) => void errors.push(line));
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Error(`exit ${code}`);
  });
  try {
    const { config } = await import('../src/config.js');
    return { config, errors, exit: null };
  } catch (err) {
    return { config: null, errors, exit: (err as Error).message };
  }
}

afterEach(() => {
  process.env = originalEnv;
  vi.restoreAllMocks();
});

describe('config', () => {
  it('parses a valid environment into typed values', async () => {
    const { config } = await loadWith(validEnv);

    expect(config).toMatchObject({
      PORT: 3000,
      CHUNK_SIZE: 800,
      MIN_SIMILARITY: 0.35,
      CORS_ORIGINS: ['http://localhost:5173', 'https://docchat.example'],
    });
  });

  it('uses the Part 6 defaults when those variables are missing', async () => {
    const { config } = await loadWith(validEnv);

    expect(config).toMatchObject({
      HISTORY_MESSAGES: 6,
      HISTORY_MAX_TOKENS: 1000,
      REWRITE_MODEL: 'some-model',
      AGENT_MAX_STEPS: 5,
      DEFAULT_ASK_MODE: 'simple',
    });
  });

  it('reads the Part 6 variables when they are set', async () => {
    const { config } = await loadWith({
      ...validEnv,
      HISTORY_MESSAGES: '0',
      HISTORY_MAX_TOKENS: '2000',
      REWRITE_MODEL: 'cheap-model',
      AGENT_MAX_STEPS: '3',
      DEFAULT_ASK_MODE: 'agent',
    });

    expect(config).toMatchObject({
      HISTORY_MESSAGES: 0,
      HISTORY_MAX_TOKENS: 2000,
      REWRITE_MODEL: 'cheap-model',
      AGENT_MAX_STEPS: 3,
      DEFAULT_ASK_MODE: 'agent',
    });
  });

  it('exits with code 1 and names the missing variable', async () => {
    const { exit, errors } = await loadWith({ ...validEnv, LLM_MODEL: undefined });

    expect(exit).toBe('exit 1');
    expect(errors.join('\n')).toContain('LLM_MODEL');
  });

  it('never prints secret values in the error', async () => {
    const { errors } = await loadWith({ ...validEnv, PORT: 'abc' });

    expect(errors.join('\n')).toContain('PORT');
    expect(errors.join('\n')).not.toMatch(/secret-value|u:p@/);
  });

  it.each([
    ['an overlap not smaller than the chunk size', { CHUNK_OVERLAP: '800' }, 'CHUNK_OVERLAP'],
    ['an empty number', { TOP_K: '' }, 'TOP_K'],
    ['a similarity above 1', { MIN_SIMILARITY: '1.5' }, 'MIN_SIMILARITY'],
    ['an origin that is not a URL', { CORS_ORIGINS: 'not a url' }, 'CORS_ORIGINS'],
    ['a negative history size', { HISTORY_MESSAGES: '-1' }, 'HISTORY_MESSAGES'],
    ['a tiny history budget', { HISTORY_MAX_TOKENS: '10' }, 'HISTORY_MAX_TOKENS'],
    ['no agent steps', { AGENT_MAX_STEPS: '0' }, 'AGENT_MAX_STEPS'],
    ['too many agent steps', { AGENT_MAX_STEPS: '11' }, 'AGENT_MAX_STEPS'],
    ['an unknown ask mode', { DEFAULT_ASK_MODE: 'turbo' }, 'DEFAULT_ASK_MODE'],
  ])('rejects %s', async (_name, override, variable) => {
    const { exit, errors } = await loadWith({ ...validEnv, ...override });

    expect(exit).toBe('exit 1');
    expect(errors.join('\n')).toContain(variable);
  });
});
