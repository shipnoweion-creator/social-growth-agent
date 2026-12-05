import { z } from 'zod';
import type { SgaEnv } from '../../core/config/env.js';
import type { AggregateAudience } from '../../core/domain/types.js';
import type { HashtagMediaItem, PlatformAdapter, PublishInput, PublishResult } from './interface.js';

const GraphErrorSchema = z.object({
  error: z.object({ message: z.string(), type: z.string().optional(), code: z.number().optional() }).optional(),
});
const ContainerSchema = z.object({ id: z.string() });
const PublishSchema = z.object({ id: z.string() });
const TokenSchema = z.object({ access_token: z.string(), token_type: z.string().optional(), expires_in: z.number().optional() });
const HashtagIdSchema = z.object({ data: z.array(z.object({ id: z.string() })).min(1) });
const MediaListSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      caption: z.string().optional(),
      like_count: z.number().optional(),
      comments_count: z.number().optional(),
      permalink: z.string().optional(),
    }),
  ),
});
const InsightsSchema = z.object({
  data: z
    .array(
      z.object({
        name: z.string(),
        values: z.array(z.object({ value: z.number() })).optional(),
      }),
    )
    .default([]),
});
const OwnMediaSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      like_count: z.number().optional(),
      comments_count: z.number().optional(),
    }),
  ),
});

/**
 * Instagram via the official Meta Graph API (Instagram API with Facebook Login).
 * Publishing is the documented two-step flow: create a media container, then
 * publish it. No scraping, no unofficial endpoints.
 */
export class InstagramGraphAdapter implements PlatformAdapter {
  readonly id = 'instagram' as const;
  readonly capabilities = {
    canPublishOwnPosts: true,
    canCommentThirdParty: false as const,
    canReadOwnInsights: true,
    supportsHashtagSearch: true,
  };

  private accessToken: string;
  private readonly base: string;

  constructor(private readonly env: SgaEnv) {
    if (!env.META_ACCESS_TOKEN || !env.META_IG_USER_ID) {
      throw new Error('Instagram Graph adapter requires META_ACCESS_TOKEN and META_IG_USER_ID in .env');
    }
    this.accessToken = env.META_ACCESS_TOKEN;
    this.base = `https://graph.facebook.com/${env.META_GRAPH_VERSION ?? 'v21.0'}`;
  }

  private async graph<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.base}${path}`, init);
    const json: unknown = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = GraphErrorSchema.safeParse(json);
      throw new Error(`Meta Graph API ${res.status}: ${err.data?.error?.message ?? 'unknown error'}`);
    }
    return schema.parse(json);
  }

  /** Exchange the current token for a fresh long-lived token (60 days). */
  async refreshToken(): Promise<{ accessToken: string; expiresIn?: number }> {
    if (!this.env.META_APP_ID || !this.env.META_APP_SECRET) {
      throw new Error('Token refresh requires META_APP_ID and META_APP_SECRET in .env');
    }
    const params = new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: this.env.META_APP_ID,
      client_secret: this.env.META_APP_SECRET,
      fb_exchange_token: this.accessToken,
    });
    const data = await this.graph(`/oauth/access_token?${params.toString()}`, TokenSchema);
    this.accessToken = data.access_token;
    return { accessToken: data.access_token, expiresIn: data.expires_in };
  }

  async publishPost(input: PublishInput): Promise<PublishResult> {
    if (!input.mediaUrl) {
      throw new Error('Instagram publishing requires a mediaUrl (image/video) — text-only posts are not supported by the Graph API');
    }
    const igUserId = this.env.META_IG_USER_ID!;
    const caption = [input.caption, input.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')]
      .filter(Boolean)
      .join('\n');
    const container = await this.graph(`/${igUserId}/media`, ContainerSchema, {
      method: 'POST',
      body: new URLSearchParams({ image_url: input.mediaUrl, caption, access_token: this.accessToken }),
    });
    const published = await this.graph(`/${igUserId}/media_publish`, PublishSchema, {
      method: 'POST',
      body: new URLSearchParams({ creation_id: container.id, access_token: this.accessToken }),
    });
    return { externalId: published.id, url: `https://instagram.com/p/${published.id}/` };
  }

  async getAggregateAudience(): Promise<AggregateAudience> {
    const igUserId = this.env.META_IG_USER_ID!;
    const account = await this.graph(
      `/${igUserId}?fields=followers_count&access_token=${this.accessToken}`,
      z.object({ followers_count: z.number().optional() }),
    );
    const media = await this.graph(
      `/${igUserId}/media?fields=like_count,comments_count&limit=25&access_token=${this.accessToken}`,
      OwnMediaSchema,
    );
    void InsightsSchema; // insights endpoint shape reserved for richer aggregates
    const rates = media.data
      .filter((m) => account.followers_count && account.followers_count > 0)
      .map((m) => ((m.like_count ?? 0) + (m.comments_count ?? 0)) / (account.followers_count ?? 1));
    const avg = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null;
    return {
      platform: this.id,
      followers: account.followers_count ?? null,
      avgEngagementRate: avg,
      topContentThemes: [],
      measuredAt: new Date(),
    };
  }

  /** Official IG Hashtag Search: resolve the hashtag id, then read recent media.
   *  Callers must pass through the budget-enforcing trend source first. */
  async searchHashtag(hashtag: string): Promise<HashtagMediaItem[]> {
    const igUserId = this.env.META_IG_USER_ID!;
    const clean = hashtag.replace(/^#/, '');
    const found = await this.graph(
      `/ig_hashtag_search?user_id=${igUserId}&q=${encodeURIComponent(clean)}&access_token=${this.accessToken}`,
      HashtagIdSchema,
    );
    const hashtagId = found.data[0]!.id;
    const media = await this.graph(
      `/${hashtagId}/recent_media?user_id=${igUserId}&fields=id,caption,like_count,comments_count,permalink&limit=25&access_token=${this.accessToken}`,
      MediaListSchema,
    );
    return media.data.map((m) => ({
      id: m.id,
      caption: m.caption,
      likeCount: m.like_count,
      commentsCount: m.comments_count,
      permalink: m.permalink,
    }));
  }
}
