import { eq } from 'drizzle-orm';
import type { TrustConfig, TrustStateData } from '../domain/trust-ladder.js';
import { initialTrustState } from '../domain/trust-ladder.js';
import type { SgaDb } from './db.js';
import { trustState } from './schema.js';

/** Persistence for the singleton trust-ladder row (id = 1). */
export class TrustStore {
  constructor(private readonly db: SgaDb) {}

  load(cfg: TrustConfig, startPhase: 1 | 2 = 1): TrustStateData {
    const row = this.db.select().from(trustState).where(eq(trustState.id, 1)).get();
    if (!row) {
      const fresh = initialTrustState(cfg, startPhase);
      this.save(fresh);
      return fresh;
    }
    return {
      phase: (row.phase === 2 ? 2 : 1) as 1 | 2,
      killSwitch: row.killSwitch === 1,
      consecutiveApprovals: row.consecutiveApprovals,
      violationTimestamps: JSON.parse(row.violationTimestampsJson) as number[],
      errorTimestamps: JSON.parse(row.errorTimestampsJson) as number[],
      updatedAt: row.updatedAt,
    };
  }

  save(state: TrustStateData): void {
    const values = {
      id: 1,
      phase: state.phase,
      killSwitch: state.killSwitch ? 1 : 0,
      consecutiveApprovals: state.consecutiveApprovals,
      violationTimestampsJson: JSON.stringify(state.violationTimestamps),
      errorTimestampsJson: JSON.stringify(state.errorTimestamps),
      updatedAt: state.updatedAt,
    };
    this.db.insert(trustState).values(values).onConflictDoUpdate({ target: trustState.id, set: values }).run();
  }

  setKillSwitch(on: boolean, cfg: TrustConfig): TrustStateData {
    const state = this.load(cfg);
    const next = { ...state, killSwitch: on, updatedAt: Date.now() };
    this.save(next);
    return next;
  }

  setPhase(phase: 1 | 2, cfg: TrustConfig): TrustStateData {
    const state = this.load(cfg);
    const next = { ...state, phase, updatedAt: Date.now() };
    this.save(next);
    return next;
  }
}

export function trustConfigFrom(config: {
  trust: {
    graduation: { consecutiveApprovals: number; windowDays: number; maxViolationsInWindow: number };
    demotion: { errorSpikeCount: number; errorWindowHours: number };
  };
}): TrustConfig {
  return {
    consecutiveApprovals: config.trust.graduation.consecutiveApprovals,
    windowDays: config.trust.graduation.windowDays,
    maxViolationsInWindow: config.trust.graduation.maxViolationsInWindow,
    errorSpikeCount: config.trust.demotion.errorSpikeCount,
    errorWindowHours: config.trust.demotion.errorWindowHours,
  };
}
