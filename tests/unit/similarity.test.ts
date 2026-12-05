import { describe, expect, it } from 'vitest';
import { findNearDuplicate, trigramJaccard } from '../../src/core/domain/similarity.js';

describe('trigramJaccard', () => {
  it('identical texts score 1', () => {
    expect(trigramJaccard('premium streetwear drop', 'premium streetwear drop')).toBe(1);
  });
  it('unrelated texts score low', () => {
    expect(trigramJaccard('premium streetwear drop', 'grandma knits sweaters quietly')).toBeLessThan(0.3);
  });
  it('small edits stay highly similar', () => {
    const sim = trigramJaccard(
      'New capsule drop: heavyweight hoodies in black and stone',
      'New capsule drop: heavyweight hoodies in black and stone!',
    );
    expect(sim).toBeGreaterThan(0.8);
  });
  it('empty texts are handled', () => {
    expect(trigramJaccard('', '')).toBe(1);
    expect(trigramJaccard('abc', '')).toBe(0);
  });
});

describe('findNearDuplicate', () => {
  it('finds a near-duplicate above threshold', () => {
    const found = findNearDuplicate('the vault house premium hoodie drop is live now', [
      'totally different caption about summer dresses',
      'the vault house premium hoodie drop is live now!',
    ]);
    expect(found).not.toBeNull();
    expect(found!.similarity).toBeGreaterThanOrEqual(0.72);
  });
  it('returns null when nothing is close', () => {
    expect(findNearDuplicate('fresh linen shirts for spring', ['heavyweight hoodie drop'])).toBeNull();
  });
});
