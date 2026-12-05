import { desc, eq } from 'drizzle-orm';
import { brandFit, opportunityScore } from '../domain/scoring.js';
import { assistedQueue, brandProfiles, opportunities, trends } from '../storage/schema.js';
import type { AppContext } from './context.js';

export interface FoundOpportunities {
  ownPosts: number;
  assistedQueued: number;
  skippedLowFit: number;
}

const MIN_SCORE = 35;

/**
 * Opportunity finder: joins stored trends with the brand profile.
 *  - On-brand, moving trends become 'own-post' opportunities for the draft engine.
 *  - Trends that point at a THIRD-PARTY post (e.g. IG hashtag media) become
 *    'third-party-comment' opportunities — and those are routed straight to
 *    the assisted Copy-and-Open queue. SGA never comments on third-party
 *    posts itself; a human copies the suggested text and opens the link.
 */
export class OpportunityFinder {
  constructor(private readonly ctx: AppContext) {}

  find(limit = 50): FoundOpportunities {
    const { db, audit } = this.ctx;
    const profile = db.select().from(brandProfiles).orderBy(desc(brandProfiles.updatedAt)).limit(1).get();
    const keywords: string[] = profile ? (JSON.parse(profile.keywordsJson) as string[]) : this.ctx.loaded.config.brand.keywords;
    const productNames: string[] = profile ? (JSON.parse(profile.productNamesJson) as string[]) : [];

    const recentTrends = db.select().from(trends).orderBy(desc(trends.observedAt)).limit(limit).all();
    let ownPosts = 0;
    let assistedQueued = 0;
    let skippedLowFit = 0;
    const now = Date.now();

    for (const trend of recentTrends) {
      const fit = brandFit(trend.topic, keywords, productNames);
      const score = opportunityScore({ velocity: trend.velocity, fit, volume: trend.volume ?? undefined });
      const already = db
        .select()
        .from(opportunities)
        .where(eq(opportunities.trendId, trend.id))
        .get();
      if (already) continue;

      const isThirdParty = trend.source === 'ig-hashtag' && Boolean(trend.url);
      if (isThirdParty) {
        // Third-party comment idea → assisted queue only, regardless of score.
        const opp = db
          .insert(opportunities)
          .values({
            platform: 'instagram',
            kind: 'third-party-comment',
            trendId: trend.id,
            title: `Engage with ${trend.topic}`,
            rationale: 'Hashtag conversation the brand could join — human-posted only.',
            score,
            brandFit: fit,
            status: 'queued-assisted',
            targetUrl: trend.url,
            createdAt: now,
          })
          .returning({ id: opportunities.id })
          .get();
        if (this.ctx.loaded.config.caps.assistedQueueEnabled) {
          db.insert(assistedQueue)
            .values({
              opportunityId: opp.id,
              draftText:
                `Suggested comment (edit freely): "Clean work — the fit on this is exactly right. ` +
                `We build ours the same way at ${this.ctx.loaded.config.brand.name}."`,
              targetUrl: trend.url!,
              status: 'pending',
              createdAt: now,
            })
            .run();
          assistedQueued++;
        }
        continue;
      }

      if (score < MIN_SCORE) {
        skippedLowFit++;
        continue;
      }
      db.insert(opportunities)
        .values({
          platform: 'instagram',
          kind: 'own-post',
          trendId: trend.id,
          title: trend.topic,
          rationale: `Trend velocity ${trend.velocity.toFixed(2)}, brand fit ${(fit * 100).toFixed(0)}%`,
          score,
          brandFit: fit,
          status: 'new',
          targetUrl: trend.url ?? null,
          createdAt: now,
        })
        .run();
      ownPosts++;
    }

    audit.record({
      actor: 'opportunity-finder',
      action: 'opportunities.found',
      detail: { ownPosts, assistedQueued, skippedLowFit },
    });
    return { ownPosts, assistedQueued, skippedLowFit };
  }
}
