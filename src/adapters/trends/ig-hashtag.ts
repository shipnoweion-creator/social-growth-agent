import { gte } from 'drizzle-orm';
import type { SgaDb } from '../../core/storage/db.js';
import { hashtagBudget } from '../../core/storage/schema.js';
import type { TrendSignal } from '../../core/domain/types.js';
import type { PlatformAdapter } from '../platforms/interface.js';
import type { TrendSource } from './interface.js';

export class HashtagBudgetExceededError extends Error {
  constructor(hashtag: string, uniqueUsed: number, max: number) {
    super(
      `IG hashtag budget exceeded: "${hashtag}" would be unique hashtag #${uniqueUsed + 1} ` +
        `in the rolling window (max ${max}). No API call was made.`,
    );
    this.name = 'HashtagBudgetExceededError';
  }
}

export interface HashtagBudgetOptions {
  maxUniquePerWindow: number; // Meta's rule: 30
  windowDays: number; // rolling 7 days
}

export function normalizeHashtag(tag: string): string {
  return tag.replace(/^#/, '').trim().toLowerCase();
}

/**
 * IG Hashtag Search trend source with a HARD budget gate.
 * Meta allows only 30 UNIQUE hashtags queried per rolling 7 days per account.
 * The budget is persisted in SQLite and checked BEFORE any API call:
 * re-querying an already-queried hashtag is free; a new hashtag that would
 * exceed the budget throws HashtagBudgetExceededError and no call is made.
 */
export class IgHashtagSource implements TrendSource {
  readonly id = 'ig-hashtag' as const;

  constructor(
    private readonly db: SgaDb,
    private readonly adapter: PlatformAdapter,
    private readonly hashtags: string[],
    private readonly budget: HashtagBudgetOptions = { maxUniquePerWindow: 30, windowDays: 7 },
  ) {}

  /** Unique hashtags queried inside the current rolling window. */
  uniqueUsedInWindow(now = Date.now()): string[] {
    const since = now - this.budget.windowDays * 86_400_000;
    const rows = this.db
      .select()
      .from(hashtagBudget)
      .where(gte(hashtagBudget.queriedAt, since))
      .all();
    return [...new Set(rows.map((r) => r.hashtag))];
  }

  /** Throws HashtagBudgetExceededError if querying `tag` would break the budget. */
  assertBudgetFor(tag: string, now = Date.now()): void {
    const clean = normalizeHashtag(tag);
    const used = this.uniqueUsedInWindow(now);
    if (!used.includes(clean) && used.length >= this.budget.maxUniquePerWindow) {
      throw new HashtagBudgetExceededError(clean, used.length, this.budget.maxUniquePerWindow);
    }
  }

  async searchHashtag(tag: string, now = Date.now()): Promise<TrendSignal> {
    const clean = normalizeHashtag(tag);
    this.assertBudgetFor(clean, now);
    if (!this.adapter.searchHashtag) {
      throw new Error(`Platform adapter "${this.adapter.id}" does not support hashtag search`);
    }
    const media = await this.adapter.searchHashtag(clean);
    this.db.insert(hashtagBudget).values({ hashtag: clean, queriedAt: now }).run();
    const volume = media.reduce((sum, m) => sum + (m.likeCount ?? 0) + (m.commentsCount ?? 0), 0);
    return {
      source: this.id,
      topic: `#${clean}`,
      hashtag: `#${clean}`,
      volume,
      observedAt: new Date(now),
    };
  }

  async fetchTrends(): Promise<TrendSignal[]> {
    const signals: TrendSignal[] = [];
    for (const tag of this.hashtags) {
      try {
        signals.push(await this.searchHashtag(tag));
      } catch (err) {
        if (err instanceof HashtagBudgetExceededError) break; // budget spent — stop quietly
        throw err;
      }
    }
    return signals;
  }
}
