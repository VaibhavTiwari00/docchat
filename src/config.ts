import { z } from 'zod';

// Environment variables are always strings, so numbers must be converted.
// min(1) makes an empty value (PORT=) count as missing instead of becoming 0.
const numeric = z.string().min(1).transform(Number);
const int = numeric.pipe(z.number().int().positive());

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: int,
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']),
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must start with postgres://'),
    LLM_API_KEY: z.string().min(1),
    LLM_MODEL: z.string().min(1),
    EMBEDDING_PROVIDER: z.enum(['openai', 'voyage']),
    EMBEDDING_API_KEY: z.string().min(1),
    EMBEDDING_MODEL: z.string().min(1),
    EMBEDDING_DIM: int,
    MAX_UPLOAD_MB: int,
    CHUNK_SIZE: int,
    CHUNK_OVERLAP: numeric.pipe(z.number().int().nonnegative()),
    MAX_CHUNKS_PER_DOC: int,
    TOP_K: int,
    MIN_SIMILARITY: numeric.pipe(z.number().min(0).max(1)),
    RATE_LIMIT_PER_MIN: int,
    // How many proxies sit in front of the app: 0 locally, 1 on Render.
    TRUST_PROXY: numeric.pipe(z.number().int().min(0).max(5)),
    // Comma-separated list of browser origins allowed to call the API, e.g. the frontend.
    CORS_ORIGINS: z
      .string()
      .min(1)
      .transform((value) => value.split(',').map((origin) => origin.trim()))
      .pipe(z.array(z.url())),
    // Part 6. These have defaults, so a server whose environment predates Part 6 still starts.
    // How many earlier messages a follow-up sees; 0 turns conversation memory off.
    HISTORY_MESSAGES: numeric.pipe(z.number().int().min(0).max(50)).default(6),
    // Upper limit for the size of that history in the prompt, in estimated tokens.
    HISTORY_MAX_TOKENS: numeric.pipe(z.number().int().min(100).max(20_000)).default(1000),
    // The model that rewrites follow-ups into standalone questions; defaults to LLM_MODEL.
    REWRITE_MODEL: z.string().min(1).optional(),
    // Agent mode: the most model calls that may use tools before a best-effort answer.
    AGENT_MAX_STEPS: numeric.pipe(z.number().int().min(1).max(10)).default(5),
    // The mode used when a request does not choose one.
    DEFAULT_ASK_MODE: z.enum(['simple', 'agent']).default('simple'),
  })
  .refine((env) => env.CHUNK_OVERLAP < env.CHUNK_SIZE, {
    path: ['CHUNK_OVERLAP'],
    message: 'must be smaller than CHUNK_SIZE',
  })
  .transform((env) => ({ ...env, REWRITE_MODEL: env.REWRITE_MODEL ?? env.LLM_MODEL }));

export type Config = z.infer<typeof envSchema>;

function loadConfig(): Config {
  const result = envSchema.safeParse(process.env);
  if (result.success) return result.data;

  // Print variable names and reasons only, never the values: they may be secrets.
  console.error('Invalid environment configuration:');
  for (const issue of result.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  console.error('Compare your .env file with .env.example.');
  process.exit(1);
}

export const config = loadConfig();
