import { describe, expect, it } from 'vitest';
import { brandFit, opportunityScore, trendVelocity } from '../../src/core/domain/scoring.js';

const KEYWORDS = ['streetwear', 'premium basics', 'graphic tees', 'hoodies', 'capsule wardrobe'];

describe('trendVelocity', () => {
  it('is 0 with fewer than 2 observations', () => {
    expect(trendVelocity([{ observedAt: new Date(), volume: 100 }])).toBe(0);
  });
  it('is positive for fast growth and ~0 for flat series', () => {
    const t0 = new Date('2026-01-01T00:00:00Z');
    const growing = trendVelocity([
      { observedAt: t0, volume: 100 },
      { observedAt: new Date(t0.getTime() + 3_600_000), volume: 400 },
    ]);
    expect(growing).toBeGreaterThan(0.5);
    const flat = trendVelocity([
      { observedAt: t0, volume: 1000 },
      { observedAt: new Date(t0.getTime() + 3_600_000), volume: 1005 },
    ]);
    expect(Math.abs(flat)).toBeLessThan(0.2);
  });
});

describe('brandFit', () => {
  it('scores on-brand topics high', () => {
    expect(brandFit('streetwear capsule wardrobe essentials', KEYWORDS)).toBeGreaterThan(0.6);
  });
  it('scores off-brand topics at 0', () => {
    expect(brandFit('quantum computing breakthroughs in chip design', KEYWORDS)).toBe(0);
  });
});

describe('opportunityScore', () => {
  it('combines fit and velocity into 0..100', () => {
    const score = opportunityScore({ velocity: 2.5, fit: 1, volume: 100_000 });
    expect(score).toBeGreaterThan(70);
    expect(score).toBeLessThanOrEqual(100);
  });
  it('caps off-brand trends at 40 no matter the velocity', () => {
    expect(opportunityScore({ velocity: 5, fit: 0.05, volume: 1_000_000 })).toBeLessThanOrEqual(40);
  });
});
