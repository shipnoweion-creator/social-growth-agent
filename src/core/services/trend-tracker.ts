import { desc, eq } from 'drizzle-orm';
import { trendVelocity } from '../domain/scoring.js';
import type { TrendSignal } from '../domain/types.js';
import { trends } from '../storage/schema.js';
import type { TrendSource } from '../../adapters/trends/interface.js';
import type { AppContext } from './context.js';

export interface TrackedTrend {
  id: number;
  topic: string;
  source: string;
  velocity: number;
  volume?: number;
}

/**
 * Trend tracker: pulls every configured trend source, computes velocity for
 * each topic from its observation history in SQLite, and stores the new
 * observations. A failing source never blocks the others.
 */
export class TrendTracker {
  constructor(
    private readonly ctx: AppContext,
    private readonly sources: TrendSource[],
  ) {}

  async track(): Promise<TrackedTrend[]> {
    const tracked: TrackedTrend[] = [];
    for (const source of this.sources) {
      let signals: TrendSignal[] = [];
      try {
        signals = await source.fetchTrends();
      } catch (err) {
        this.ctx.audit.record({
          actor: 'trend-tracker',
          action: 'trend.source_failed',
          detail: { source: source.id, error: err instanceof Error ? err.message : String(err) },
        });
        continue;
      }
      for (const signal of signals) {
        const history = this.ctx.db
          .select()
          .from(trends)
          .where(eq(trends.topic, signal.topic))
          .orderBy(desc(trends.observedAt))
          .limit(24)
          .all()
          .filter((r) => r.volume != null)
          .map((r) => ({ observedAt: new Date(r.observedAt), volume: r.volume! }));
        const observations = signal.volume != null ? [...history, { observedAt: signal.observedAt, volume: signal.volume }] : history;
        const velocity = trendVelocity(observations);
        const inserted = this.ctx.db
          .insert(trends)
          .values({
            source: signal.source,
            topic: signal.topic,
            hashtag: signal.hashtag ?? null,
            volume: signal.volume ?? null,
            velocity,
            url: signal.url ?? null,
            observedAt: signal.observedAt.getTime(),
            rawJson: JSON.stringify({ url: signal.url ?? null }),
          })
          .returning({ id: trends.id })
          .get();
        tracked.push({ id: inserted.id, topic: signal.topic, source: signal.source, velocity, volume: signal.volume });
      }
    }
    this.ctx.audit.record({
      actor: 'trend-tracker',
      action: 'trend.tracked',
      detail: { count: tracked.length },
    });
    return tracked;
  }
}
