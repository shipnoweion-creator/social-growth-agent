import { describe, expect, it } from 'vitest';
import {
  canAutoPublish,
  canGraduate,
  initialTrustState,
  recordApproval,
  recordPolicyViolation,
  recordPublishError,
  recordRejection,
  type TrustConfig,
} from '../../src/core/domain/trust-ladder.js';

const cfg: TrustConfig = {
  consecutiveApprovals: 3,
  windowDays: 14,
  maxViolationsInWindow: 0,
  errorSpikeCount: 3,
  errorWindowHours: 24,
};
const T0 = new Date('2026-01-01T00:00:00Z').getTime();

describe('trust ladder', () => {
  it('starts in Phase 1 with auto-publish off', () => {
    const state = initialTrustState(cfg, 1, T0);
    expect(state.phase).toBe(1);
    expect(canAutoPublish(state)).toBe(false);
  });

  it('graduates after N consecutive approvals with a clean window', () => {
    let state = initialTrustState(cfg, 1, T0);
    state = recordApproval(state, cfg, T0).state;
    state = recordApproval(state, cfg, T0).state;
    expect(state.phase).toBe(1);
    const third = recordApproval(state, cfg, T0);
    expect(third.state.phase).toBe(2);
    expect(third.events.join(' ')).toMatch(/Graduated to Phase 2/);
    expect(canAutoPublish(third.state)).toBe(true);
  });

  it('a rejection resets the streak', () => {
    let state = initialTrustState(cfg, 1, T0);
    state = recordApproval(state, cfg, T0).state;
    state = recordApproval(state, cfg, T0).state;
    state = recordRejection(state, T0).state;
    expect(state.consecutiveApprovals).toBe(0);
    state = recordApproval(state, cfg, T0).state;
    expect(state.phase).toBe(1);
  });

  it('a policy violation in the window blocks graduation', () => {
    let state = initialTrustState(cfg, 1, T0);
    state = recordPolicyViolation(state, cfg, T0).state;
    for (let i = 0; i < 5; i++) state = recordApproval(state, cfg, T0).state;
    expect(canGraduate(state, cfg, T0)).toBe(false);
    expect(state.phase).toBe(1);
  });

  it('demotes instantly on a policy violation in Phase 2', () => {
    let state = initialTrustState(cfg, 2, T0);
    const demoted = recordPolicyViolation(state, cfg, T0);
    expect(demoted.state.phase).toBe(1);
    expect(demoted.events.join(' ')).toMatch(/Demoted to Phase 1/);
    state = demoted.state;
    expect(canAutoPublish(state)).toBe(false);
  });

  it('demotes on an error spike in Phase 2', () => {
    let state = initialTrustState(cfg, 2, T0);
    state = recordPublishError(state, cfg, T0).state;
    state = recordPublishError(state, cfg, T0 + 60_000).state;
    expect(state.phase).toBe(2);
    const third = recordPublishError(state, cfg, T0 + 120_000);
    expect(third.state.phase).toBe(1);
  });

  it('kill switch halts auto-publish even in Phase 2', () => {
    const state = { ...initialTrustState(cfg, 2, T0), killSwitch: true };
    expect(canAutoPublish(state)).toBe(false);
  });
});
