import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

const EnvSchema = z.object({
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_ACCESS_TOKEN: z.string().optional(),
  META_IG_USER_ID: z.string().optional(),
  META_GRAPH_VERSION: z.string().default('v21.0'),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-2.0-flash'),
  POSTIZ_API_URL: z.string().optional(),
  POSTIZ_API_KEY: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  DIGEST_TO: z.string().optional(),
  SGA_DASHBOARD_PORT: z.coerce.number().int().positive().optional(),
  SGA_DB_PATH: z.string().optional(),
  SGA_LOCK_DIR: z.string().optional(),
  SGA_AUDIT_JSONL: z.string().optional(),
});

export type SgaEnv = z.infer<typeof EnvSchema>;

let cached: SgaEnv | undefined;

/** Load and validate .env (idempotent). Secrets live here only — never in YAML. */
export function loadEnv(envPath?: string): SgaEnv {
  if (cached) return cached;
  if (envPath) loadDotenv({ path: envPath });
  else loadDotenv();
  cached = EnvSchema.parse(process.env);
  return cached;
}

/** For tests: parse an explicit environment object without touching process.env. */
export function parseEnv(source: Record<string, string | undefined>): SgaEnv {
  return EnvSchema.parse(source);
}
