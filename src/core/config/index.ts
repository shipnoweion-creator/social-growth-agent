import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { loadEnv, type SgaEnv } from './env.js';

export const BlocklistSchema = z.object({
  sensitiveTopics: z.array(z.string()).default([]),
  bannedPhrases: z.array(z.string()).default([]),
});
export type Blocklist = z.infer<typeof BlocklistSchema>;

export const AppConfigSchema = z.object({
  brand: z.object({
    name: z.string().min(1).default('TheVaultHouse'),
    storeUrl: z.string().url().default('https://shopvaulthouse.com'),
    tone: z.string().default('premium, confident, warm'),
    keywords: z.array(z.string()).default([]),
  }).default({}),
  llm: z.object({
    provider: z.enum(['openai', 'gemini', 'mock']).default('mock'),
    model: z.string().optional(),
  }).default({}),
  platforms: z.object({
    instagram: z.object({
      enabled: z.boolean().default(true),
      adapter: z.enum(['mock', 'graph', 'postiz']).default('mock'),
      dailyPostCap: z.number().int().positive().default(3),
    }).default({}),
  }).default({}),
  caps: z.object({
    maxHashtagsPerPost: z.number().int().positive().max(30).default(5),
    assistedQueueEnabled: z.boolean().default(true),
  }).default({}),
  trust: z.object({
    startPhase: z.union([z.literal(1), z.literal(2)]).default(1),
    graduation: z.object({
      consecutiveApprovals: z.number().int().positive().default(10),
      windowDays: z.number().int().positive().default(14),
      maxViolationsInWindow: z.number().int().min(0).default(0),
    }).default({}),
    demotion: z.object({
      errorSpikeCount: z.number().int().positive().default(3),
      errorWindowHours: z.number().int().positive().default(24),
    }).default({}),
  }).default({}),
  trends: z.object({
    rssFeeds: z.array(z.string().url()).default([]),
    googleTrendsGeo: z.string().default('US'),
    hashtagBudget: z.object({
      maxUniquePerWindow: z.number().int().positive().default(30),
      windowDays: z.number().int().positive().default(7),
    }).default({}),
  }).default({}),
  schedule: z.record(z.string()).default({}),
  storage: z.object({
    dbPath: z.string().default('./data/sga.db'),
    auditJsonlPath: z.string().default('./logs/audit.jsonl'),
    lockDir: z.string().default('/tmp'),
  }).default({}),
  dashboard: z.object({
    host: z.string().default('127.0.0.1'),
    port: z.number().int().positive().default(4173),
  }).default({}),
  blocklist: BlocklistSchema.default({}),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

export interface LoadedConfig {
  config: AppConfig;
  env: SgaEnv;
  configPath: string | null;
  rootDir: string;
}

function findRoot(start: string): string {
  // Walk up until we find package.json (repo root) or give up.
  let dir = resolve(start);
  for (let i = 0; i < 6; i++) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(start);
}

/**
 * Load config/sga.yaml (falling back to the example file, then pure defaults),
 * merge config/blocklist.yaml, and apply .env overrides for runtime paths/ports.
 */
export function loadConfig(opts: { configPath?: string; cwd?: string } = {}): LoadedConfig {
  const env = loadEnv();
  const rootDir = findRoot(opts.cwd ?? process.cwd());
  const configPath =
    opts.configPath ??
    (existsSync(resolve(rootDir, 'config/sga.yaml'))
      ? resolve(rootDir, 'config/sga.yaml')
      : existsSync(resolve(rootDir, 'config/sga.example.yaml'))
        ? resolve(rootDir, 'config/sga.example.yaml')
        : null);

  const raw: Record<string, unknown> = configPath
    ? ((parseYaml(readFileSync(configPath, 'utf8')) as Record<string, unknown>) ?? {})
    : {};

  const blocklistPath = resolve(rootDir, 'config/blocklist.yaml');
  if (existsSync(blocklistPath)) {
    const bl = parseYaml(readFileSync(blocklistPath, 'utf8')) as Record<string, unknown>;
    raw.blocklist = BlocklistSchema.parse(bl);
  }

  const config = AppConfigSchema.parse(raw);

  // .env overrides win for deployment-specific values.
  if (env.SGA_DB_PATH) config.storage.dbPath = env.SGA_DB_PATH;
  if (env.SGA_AUDIT_JSONL) config.storage.auditJsonlPath = env.SGA_AUDIT_JSONL;
  if (env.SGA_LOCK_DIR) config.storage.lockDir = env.SGA_LOCK_DIR;
  if (env.SGA_DASHBOARD_PORT) config.dashboard.port = env.SGA_DASHBOARD_PORT;

  // Resolve storage paths relative to the repo root, not the caller's cwd.
  config.storage.dbPath = resolve(rootDir, config.storage.dbPath);
  config.storage.auditJsonlPath = resolve(rootDir, config.storage.auditJsonlPath);

  return { config, env, configPath, rootDir };
}
