import { describe, expect, it } from 'vitest';
import { HashtagBudgetExceededError, IgHashtagSource } from '../../src/adapters/trends/ig-hashtag.js';
import { makeTestContext } from '../helpers.js';

describe('IG hashtag budget (30 unique / rolling 7 days)', () => {
  it('allows up to the unique cap, then refuses BEFORE any API call', async () => {
    const ctx = makeTestContext();
    const source = new IgHashtagSource(ctx.db, ctx.platform, [], { maxUniquePerWindow: 2, windowDays: 7 });
    await source.searchHashtag('streetwear');
    await source.searchHashtag('#Hoodies'); // normalized to "hoodies"
    expect(source.uniqueUsedInWindow()).toHaveLength(2);
    await expect(source.searchHashtag('newtag')).rejects.toBeInstanceOf(HashtagBudgetExceededError);
    ctx.close();
  });

  it('re-querying an already-used hashtag is free', async () => {
    const ctx = makeTestContext();
    const source = new IgHashtagSource(ctx.db, ctx.platform, [], { maxUniquePerWindow: 1, windowDays: 7 });
    await source.searchHashtag('streetwear');
    await source.searchHashtag('streetwear'); // same tag — allowed
    await expect(source.searchHashtag('other')).rejects.toBeInstanceOf(HashtagBudgetExceededError);
    ctx.close();
  });

  it('old queries fall out of the rolling window', async () => {
    const ctx = makeTestContext();
    const source = new IgHashtagSource(ctx.db, ctx.platform, [], { maxUniquePerWindow: 1, windowDays: 7 });
    const eightDaysAgo = Date.now() - 8 * 86_400_000;
    await source.searchHashtag('oldtag', eightDaysAgo);
    // Window has rolled past the old query, so a new unique tag fits again.
    await source.searchHashtag('newtag');
    expect(source.uniqueUsedInWindow()).toEqual(['newtag']);
    ctx.close();
  });
});
