import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { TrendTracker } from '../../src/core/services/trend-tracker.js';
import { OpportunityFinder } from '../../src/core/services/opportunity-finder.js';
import { DraftEngine } from '../../src/core/services/draft-engine.js';
import { PublishBlockedError, Publisher } from '../../src/core/services/publisher.js';
import { assistedQueue, auditEvents, drafts, publications, trends } from '../../src/core/storage/schema.js';
import type { TrendSource } from '../../src/adapters/trends/interface.js';
import { makeTestContext } from '../helpers.js';

const stubSource: TrendSource = {
  id: 'manual',
  async fetchTrends() {
    return [
      {
        source: 'manual' as const,
        topic: 'streetwear capsule wardrobe essentials',
        volume: 100_000,
        observedAt: new Date(),
      },
    ];
  },
};

describe('end-to-end dry run (mock platform + mock LLM)', () => {
  it('trend → opportunity → draft → approve → publish, with audit trail', async () => {
    const ctx = makeTestContext();

    const tracked = await new TrendTracker(ctx, [stubSource]).track();
    expect(tracked).toHaveLength(1);

    const found = new OpportunityFinder(ctx).find();
    expect(found.ownPosts).toBe(1);

    const outcomes = await new DraftEngine(ctx).draftAllPending();
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]!.status).toBe('pending');

    const publisher = new Publisher(ctx);
    const draftId = outcomes[0]!.draftId;

    // Phase 1: publishing an unapproved draft is blocked.
    await expect(publisher.publishDraft(draftId)).rejects.toBeInstanceOf(PublishBlockedError);

    publisher.approveDraft(draftId, 'test');
    const result = await publisher.publishDraft(draftId);
    expect(result.externalId).toMatch(/^mock-/);
    expect(ctx.platform.published).toHaveLength(1);

    const pubs = ctx.db.select().from(publications).all();
    expect(pubs).toHaveLength(1);
    const draft = ctx.db.select().from(drafts).where(eq(drafts.id, draftId)).get();
    expect(draft!.status).toBe('published');

    const actions = ctx.db.select().from(auditEvents).all().map((e) => e.action);
    expect(actions).toContain('draft.created');
    expect(actions).toContain('draft.approved');
    expect(actions).toContain('draft.published');
    ctx.close();
  });

  it('kill switch halts even approved publishing', async () => {
    const ctx = makeTestContext();
    await new TrendTracker(ctx, [stubSource]).track();
    new OpportunityFinder(ctx).find();
    const [outcome] = await new DraftEngine(ctx).draftAllPending();
    const publisher = new Publisher(ctx);
    publisher.approveDraft(outcome!.draftId, 'test');
    ctx.trustStore.setKillSwitch(true, ctx.trustConfig);
    await expect(publisher.publishDraft(outcome!.draftId)).rejects.toBeInstanceOf(PublishBlockedError);
    expect(ctx.platform.published).toHaveLength(0);
    ctx.close();
  });

  it('third-party comment opportunities land in the assisted queue, never in drafts', async () => {
    const ctx = makeTestContext();
    ctx.db
      .insert(trends)
      .values({
        source: 'ig-hashtag',
        topic: '#streetwear',
        hashtag: '#streetwear',
        volume: 500,
        velocity: 1.2,
        url: 'https://instagram.com/p/abc123/',
        observedAt: Date.now(),
      })
      .run();
    const found = new OpportunityFinder(ctx).find();
    expect(found.assistedQueued).toBe(1);
    const queued = ctx.db.select().from(assistedQueue).all();
    expect(queued).toHaveLength(1);
    expect(queued[0]!.targetUrl).toBe('https://instagram.com/p/abc123/');
    expect(ctx.db.select().from(drafts).all()).toHaveLength(0);
    ctx.close();
  });

  it('graduation: 3 consecutive approvals move to Phase 2 and auto-publish works', async () => {
    const ctx = makeTestContext();
    const publisher = new Publisher(ctx);
    // Seed three pending drafts directly (distinct captions to pass dedupe at publish time is not gated here).
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) {
      const row = ctx.db
        .insert(drafts)
        .values({ caption: `Caption number ${i} for the capsule`, hashtagsJson: '[]', promotional: 0, status: 'pending', createdAt: Date.now() })
        .returning({ id: drafts.id })
        .get();
      ids.push(row.id);
    }
    publisher.approveDraft(ids[0]!, 'test');
    publisher.approveDraft(ids[1]!, 'test');
    publisher.approveDraft(ids[2]!, 'test');
    const trust = ctx.trustStore.load(ctx.trustConfig);
    expect(trust.phase).toBe(2);

    const row = ctx.db
      .insert(drafts)
      .values({ caption: 'A fresh pending draft for auto publish', hashtagsJson: '[]', promotional: 0, status: 'pending', createdAt: Date.now() })
      .returning({ id: drafts.id })
      .get();
    const batch = await publisher.publishAutoBatch();
    expect(batch.published).toBe(1);
    const published = ctx.db.select().from(drafts).where(eq(drafts.id, row.id)).get();
    expect(published!.status).toBe('published');
    ctx.close();
  });

  it('daily cap blocks publishing beyond the configured limit', async () => {
    const ctx = makeTestContext({ platforms: { instagram: { enabled: true, adapter: 'mock', dailyPostCap: 1 } } });
    const publisher = new Publisher(ctx);
    const mk = (caption: string) =>
      ctx.db
        .insert(drafts)
        .values({ caption, hashtagsJson: '[]', promotional: 0, status: 'pending', createdAt: Date.now() })
        .returning({ id: drafts.id })
        .get().id;
    const first = mk('First caption of the day');
    const second = mk('Second caption of the day');
    publisher.approveDraft(first, 'test');
    publisher.approveDraft(second, 'test');
    await publisher.publishDraft(first);
    await expect(publisher.publishDraft(second)).rejects.toThrow(/Daily cap/);
    ctx.close();
  });
});
