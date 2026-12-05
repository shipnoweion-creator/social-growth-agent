import type { AggregateAudience } from '../domain/types.js';
import type { AppContext } from './context.js';

/**
 * Audience mapper — AGGREGATE ONLY.
 * Returns platform-level aggregates about the brand's OWN account
 * (follower count, mean engagement rate, best-performing content themes).
 * It never fetches, infers, or stores anything about individual people:
 * no per-user records, no demographic inference, no gender inference.
 */
export class AudienceMapper {
  constructor(private readonly ctx: AppContext) {}

  async map(): Promise<AggregateAudience> {
    const audience = await this.ctx.platform.getAggregateAudience();
    this.ctx.audit.record({
      actor: 'audience-mapper',
      action: 'audience.mapped',
      detail: {
        platform: audience.platform,
        followers: audience.followers,
        avgEngagementRate: audience.avgEngagementRate,
        // Deliberately aggregate-only: counts and rates, never people.
      },
    });
    return audience;
  }
}
