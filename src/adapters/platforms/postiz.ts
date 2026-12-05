import { z } from 'zod';
import type { SgaEnv } from '../../core/config/env.js';
import type { AggregateAudience } from '../../core/domain/types.js';
import type { PlatformAdapter, PublishInput, PublishResult } from './interface.js';

const PostizCreateSchema = z.object({
  id: z.string().optional(),
  postId: z.string().optional(),
  posts: z.array(z.object({ id: z.string(), postId: z.string().optional() })).optional(),
});

/**
 * Publishing via a self-hosted Postiz instance (official REST API).
 * Postiz itself talks to the platforms' official APIs; SGA only ever calls
 * the Postiz API you control.
 */
export class PostizAdapter implements PlatformAdapter {
  readonly id = 'instagram' as const;
  readonly capabilities = {
    canPublishOwnPosts: true,
    canCommentThirdParty: false as const,
    canReadOwnInsights: false,
    supportsHashtagSearch: false,
  };

  constructor(private readonly env: SgaEnv) {
    if (!env.POSTIZ_API_URL || !env.POSTIZ_API_KEY) {
      throw new Error('Postiz adapter requires POSTIZ_API_URL and POSTIZ_API_KEY in .env');
    }
  }

  async publishPost(input: PublishInput): Promise<PublishResult> {
    const content = [input.caption, input.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')]
      .filter(Boolean)
      .join('\n');
    const res = await fetch(`${this.env.POSTIZ_API_URL!.replace(/\/$/, '')}/posts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: this.env.POSTIZ_API_KEY!,
      },
      body: JSON.stringify({
        type: 'now',
        date: new Date().toISOString(),
        shortLink: false,
        posts: [
          {
            integration: { id: 'instagram' },
            value: [
              {
                content,
                image: input.mediaUrl ? [{ path: input.mediaUrl }] : [],
              },
            ],
            settings: {},
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Postiz API ${res.status}: ${await res.text()}`);
    const data = PostizCreateSchema.parse(await res.json());
    const externalId = data.postId ?? data.id ?? data.posts?.[0]?.postId ?? data.posts?.[0]?.id ?? 'unknown';
    return { externalId, url: `${this.env.POSTIZ_API_URL!.replace(/\/$/, '')}/posts` };
  }

  async getAggregateAudience(): Promise<AggregateAudience> {
    // Postiz does not expose audience insights through this adapter.
    return { platform: this.id, followers: null, avgEngagementRate: null, topContentThemes: [], measuredAt: new Date() };
  }
}
