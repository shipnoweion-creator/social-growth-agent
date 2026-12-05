import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppConfigSchema, type LoadedConfig } from '../src/core/config/index.js';
import { parseEnv } from '../src/core/config/env.js';
import { AuditLedger } from '../src/core/storage/audit-ledger.js';
import { openDb } from '../src/core/storage/db.js';
import { TrustStore, trustConfigFrom } from '../src/core/storage/trust-store.js';
import type { AppContext } from '../src/core/services/context.js';
import { MockPlatformAdapter } from '../src/adapters/platforms/mock.js';
import { MockLlmProvider } from '../src/adapters/llm/mock.js';

export function makeTestContext(overrides: Record<string, unknown> = {}): AppContext & {
  platform: MockPlatformAdapter;
  llm: MockLlmProvider;
} {
  const dir = mkdtempSync(join(tmpdir(), 'sga-test-'));
  const config = AppConfigSchema.parse({
    brand: {
      name: 'TheVaultHouse',
      storeUrl: 'https://shopvaulthouse.com',
      tone: 'premium, confident, warm',
      keywords: ['streetwear', 'premium basics', 'graphic tees', 'hoodies', 'limited drop', 'capsule wardrobe'],
    },
    trust: {
      startPhase: 1,
      graduation: { consecutiveApprovals: 3, windowDays: 14, maxViolationsInWindow: 0 },
      demotion: { errorSpikeCount: 3, errorWindowHours: 24 },
    },
    ...overrides,
  });
  const loaded: LoadedConfig = { config, env: parseEnv({}), configPath: null, rootDir: dir };
  const opened = openDb(':memory:');
  const platform = new MockPlatformAdapter();
  const llm = new MockLlmProvider();
  return {
    loaded,
    db: opened.db,
    close: opened.close,
    audit: new AuditLedger(opened.db, join(dir, 'audit.jsonl')),
    trustStore: new TrustStore(opened.db),
    trustConfig: trustConfigFrom(config),
    platform,
    llm,
  };
}
