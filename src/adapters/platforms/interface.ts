import type { AggregateAudience, PlatformId } from '../../core/domain/types.js';

export interface PlatformCapabilities {
  canPublishOwnPosts: boolean;
  /** ALWAYS false for every adapter: SGA never auto-comments on third-party posts. */
  canCommentThirdParty: false;
  canReadOwnInsights: boolean;
  supportsHashtagSearch: boolean;
}

export interface PublishInput {
  caption: string;
  hashtags: string[];
  mediaUrl?: string;
}

export interface PublishResult {
  externalId: string;
  url: string;
}

export interface HashtagMediaItem {
  id: string;
  caption?: string;
  likeCount?: number;
  commentsCount?: number;
  permalink?: string;
}

/**
 * The strict platform boundary. Core domain logic depends ONLY on this
 * interface, so Pinterest (API v5), TikTok, and Facebook adapters can be
 * added without touching services or the policy/trust layers.
 * Implementations may use OFFICIAL APIs and permitted public feeds only —
 * no logged-in scraping, ever.
 */
export interface PlatformAdapter {
  readonly id: PlatformId;
  readonly capabilities: PlatformCapabilities;
  publishPost(input: PublishInput): Promise<PublishResult>;
  getAggregateAudience(): Promise<AggregateAudience>;
  /** IG Hashtag Search (official Graph API). Budget enforcement lives in the trend source. */
  searchHashtag?(hashtag: string): Promise<HashtagMediaItem[]>;
}
