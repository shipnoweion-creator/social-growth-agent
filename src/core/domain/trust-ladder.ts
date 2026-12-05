import type { TrustPhase } from './types.js';

/**
 * Trust ladder state machine.
 *
 * Phase 1 (default): every publish needs a human approval in the review queue.
 * Phase 2: the publisher may auto-publish policy-passed drafts within caps.
 *
 * Graduation (1 → 2) requires ALL of:
 *  - at least `consecutiveApprovals` approvals in a row (a rejection resets the streak)
 *  - zero policy violations inside the rolling `windowDays` window
 *    (configurable via maxViolationsInWindow)
 *
 * Auto-demotion (2 → 1) is instant on:
 *  - ANY new policy violation, or
 *  - an error spike: >= `errorSpikeCount` publish errors within `errorWindowHours`.
 *
 * The kill switch is separate state: when on, NOTHING publishes in either phase.
 * All transitions are pure functions over TrustStateData so they are unit-testable;
 * persistence lives in the storage layer.
 */

export interface TrustConfig {
  consecutiveApprovals: number;
  windowDays: number;
  maxViolationsInWindow: number;
  errorSpikeCount: number;
  errorWindowHours: number;
}

export interface TrustStateData {
  phase: TrustPhase;
  killSwitch: boolean;
  consecutiveApprovals: number;
  /** Timestamps (epoch ms) of policy violations, pruned to the window on read. */
  violationTimestamps: number[];
  /** Timestamps (epoch ms) of publish errors, pruned to the window on read. */
  errorTimestamps: number[];
  updatedAt: number;
}

export function initialTrustState(cfg: TrustConfig, startPhase: TrustPhase = 1, now = Date.now()): TrustStateData {
  void cfg;
  return {
    phase: startPhase,
    killSwitch: false,
    consecutiveApprovals: 0,
    violationTimestamps: [],
    errorTimestamps: [],
    updatedAt: now,
  };
}

function prune(timestamps: number[], windowMs: number, now: number): number[] {
  return timestamps.filter((t) => now - t <= windowMs);
}

export interface Transition {
  state: TrustStateData;
  /** Human-readable reasons for any phase change this event caused. */
  events: string[];
}

export function recordApproval(state: TrustStateData, cfg: TrustConfig, now = Date.now()): Transition {
  const events: string[] = [];
  const next: TrustStateData = {
    ...state,
    consecutiveApprovals: state.consecutiveApprovals + 1,
    violationTimestamps: prune(state.violationTimestamps, cfg.windowDays * 86_400_000, now),
    updatedAt: now,
  };
  if (next.phase === 1 && canGraduate(next, cfg, now)) {
    next.phase = 2;
    events.push(
      `Graduated to Phase 2: ${next.consecutiveApprovals} consecutive approvals, ` +
        `${next.violationTimestamps.length} violations in ${cfg.windowDays}d window`,
    );
  }
  return { state: next, events };
}

export function recordRejection(state: TrustStateData, now = Date.now()): Transition {
  // A human rejection breaks the approval streak but is not itself a violation.
  return { state: { ...state, consecutiveApprovals: 0, updatedAt: now }, events: [] };
}

export function recordPolicyViolation(state: TrustStateData, cfg: TrustConfig, now = Date.now()): Transition {
  const events: string[] = [];
  const next: TrustStateData = {
    ...state,
    consecutiveApprovals: 0,
    violationTimestamps: prune([...state.violationTimestamps, now], cfg.windowDays * 86_400_000, now),
    updatedAt: now,
  };
  if (next.phase === 2) {
    next.phase = 1;
    events.push('Demoted to Phase 1: policy violation');
  }
  return { state: next, events };
}

export function recordPublishError(state: TrustStateData, cfg: TrustConfig, now = Date.now()): Transition {
  const events: string[] = [];
  const errors = prune([...state.errorTimestamps, now], cfg.errorWindowHours * 3_600_000, now);
  const next: TrustStateData = { ...state, errorTimestamps: errors, updatedAt: now };
  if (next.phase === 2 && errors.length >= cfg.errorSpikeCount) {
    next.phase = 1;
    events.push(
      `Demoted to Phase 1: error spike (${errors.length} errors in ${cfg.errorWindowHours}h)`,
    );
  }
  return { state: next, events };
}

export function recordPublishSuccess(state: TrustStateData, now = Date.now()): Transition {
  return { state: { ...state, updatedAt: now }, events: [] };
}

export function canGraduate(state: TrustStateData, cfg: TrustConfig, now = Date.now()): boolean {
  const violations = prune(state.violationTimestamps, cfg.windowDays * 86_400_000, now);
  return (
    state.consecutiveApprovals >= cfg.consecutiveApprovals &&
    violations.length <= cfg.maxViolationsInWindow
  );
}

/** May this draft be published without a fresh human approval right now? */
export function canAutoPublish(state: TrustStateData): boolean {
  return state.phase === 2 && !state.killSwitch;
}

/** May anything publish at all right now (either phase)? */
export function publishingHalted(state: TrustStateData): boolean {
  return state.killSwitch;
}
