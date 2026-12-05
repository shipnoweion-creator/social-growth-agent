import { createHash } from 'node:crypto';
import type { AggregateAudience } from '../../core/domain/types.js';
import type { HashtagMediaItem, PlatformAdapter, PublishInput, PublishResult } from './interface.js';

/**
 * Deterministic mock adapter for tests and dry-runs. No network, no side
 * effects beyond its in-memory log. Publish IDs are a stable hash of the
 * caption so repeated runs produce identical results.
 */
export class MockPlatformAdapter implements PlatformAdapter {
  readonly id = 'instagram' as const;
  readonly capabilities = {
    canPublishOwnPosts: true,
    canCommentThirdParty: false as const,
    canReadOwnInsights: true,
    supportsHashtagSearch: true,
  };
  readonly published: PublishInput[] = [];
  failNextPublish = false;

  async publishPost(input: PublishInput): Promise<PublishResult> {
    if (this.failNextPublish) {
      this.failNextPublish = false;
      throw new Error('Mock publish failure (injected)');
    }
    this.published.push(input);
    const externalId = `mock-${createHash('sha256').update(input.caption).digest('hex').slice(0, 12)}`;
    return { externalId, url: `https://instagram.com/p/${externalId}/` };
  }

  async getAggregateAudience(): Promise<AggregateAudience> {
    return {
      platform: this.id,
      followers: 1234,
      avgEngagementRate: 0.042,
      topContentThemes: ['product showcase', 'behind the seams', 'styling tips'],
      measuredAt: new Date(),
    };
  }

  async searchHashtag(hashtag: string): Promise<HashtagMediaItem[]> {
    return [
      {
        id: `mock-media-${hashtag}-1`,
        caption: `Fresh drop energy around #${hashtag}`,
        likeCount: 120,
        commentsCount: 8,
        permalink: `https://instagram.com/p/mock-${hashtag}-1/`,
      },
      {
        id: `mock-media-${hashtag}-2`,
        caption: `Styling notes featuring #${hashtag}`,
        likeCount: 64,
        commentsCount: 3,
        permalink: `https://instagram.com/p/mock-${hashtag}-2/`,
      },
    ];
  }
}
