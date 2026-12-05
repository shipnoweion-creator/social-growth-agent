import type { LoadedConfig } from '../config/index.js';
import { AuditLedger } from '../storage/audit-ledger.js';
import { openDb, type SgaDb } from '../storage/db.js';
import { TrustStore, trustConfigFrom } from '../storage/trust-store.js';
import type { TrustConfig } from '../domain/trust-ladder.js';
import type { PlatformAdapter } from '../../adapters/platforms/interface.js';
import { MockPlatformAdapter } from '../../adapters/platforms/mock.js';
import { InstagramGraphAdapter } from '../../adapters/platforms/instagram.js';
import { PostizAdapter } from '../../adapters/platforms/postiz.js';
import type { LlmProvider } from '../../adapters/llm/interface.js';
import { MockLlmProvider } from '../../adapters/llm/mock.js';
import { OpenAiProvider } from '../../adapters/llm/openai.js';
import { GeminiProvider } from '../../adapters/llm/gemini.js';

export interface AppContext {
  loaded: LoadedConfig;
  db: SgaDb;
  close: () => void;
  audit: AuditLedger;
  trustStore: TrustStore;
  trustConfig: TrustConfig;
  platform: PlatformAdapter;
  llm: LlmProvider;
}

export function createPlatformAdapter(loaded: LoadedConfig): PlatformAdapter {
  switch (loaded.config.platforms.instagram.adapter) {
    case 'graph':
      return new InstagramGraphAdapter(loaded.env);
    case 'postiz':
      return new PostizAdapter(loaded.env);
    case 'mock':
    default:
      return new MockPlatformAdapter();
  }
}

export function createLlmProvider(loaded: LoadedConfig): LlmProvider {
  switch (loaded.config.llm.provider) {
    case 'openai':
      return new OpenAiProvider(loaded.env.OPENAI_API_KEY ?? '', loaded.config.llm.model ?? loaded.env.OPENAI_MODEL);
    case 'gemini':
      return new GeminiProvider(loaded.env.GEMINI_API_KEY ?? '', loaded.config.llm.model ?? loaded.env.GEMINI_MODEL);
    case 'mock':
    default:
      return new MockLlmProvider();
  }
}

/** Wire the whole app from loaded config. Used by both the CLI and the dashboard. */
export function buildContext(loaded: LoadedConfig): AppContext {
  const opened = openDb(loaded.config.storage.dbPath);
  const trustConfig = trustConfigFrom(loaded.config);
  return {
    loaded,
    db: opened.db,
    close: opened.close,
    audit: new AuditLedger(opened.db, loaded.config.storage.auditJsonlPath),
    trustStore: new TrustStore(opened.db),
    trustConfig,
    platform: createPlatformAdapter(loaded),
    llm: createLlmProvider(loaded),
  };
}
