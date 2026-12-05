export type PlatformId = 'instagram' | 'pinterest' | 'tiktok' | 'facebook';

export type TrustPhase = 1 | 2;

/** Where an opportunity came from. */
export type TrendSourceId = 'fashion-rss' | 'google-trends' | 'ig-hashtag' | 'manual';

export interface TrendSignal {
  source: TrendSourceId;
  topic: string;
  /** Optional hashtag form of the topic, e.g. "#quietluxury". */
  hashtag?: string;
  /** Source-reported volume/popularity, if any (e.g. Google Trends traffic). */
  volume?: number;
  url?: string;
  observedAt: Date;
}

export type OpportunityKind =
  /** Idea for a post on the brand's OWN account — may go through draft → review → publish. */
  | 'own-post'
  /** Idea that would require commenting on a THIRD-PARTY post. NEVER auto-posted:
   *  always routed to the assisted Copy-and-Open queue for a human. */
  | 'third-party-comment';

export type OpportunityStatus = 'new' | 'drafted' | 'queued-assisted' | 'done' | 'dismissed';

export type DraftStatus =
  | 'pending' // waiting in the human review queue
  | 'approved' // human approved (Phase 1) — publisher may send it
  | 'rejected' // human rejected
  | 'policy-rejected' // deterministic policy gate rejected it — never publishable
  | 'published'
  | 'failed';

export interface DraftContent {
  caption: string;
  hashtags: string[];
  mediaUrl?: string;
  /** True when the draft promotes a product/offer — triggers the FTC disclosure check. */
  promotional: boolean;
}

export interface PolicyViolation {
  rule: string;
  detail: string;
}

export interface PolicyResult {
  ok: boolean;
  violations: PolicyViolation[];
}

/** Aggregate-only audience data. SGA never stores per-person audience data and
 *  never infers or stores individual demographics or gender. */
export interface AggregateAudience {
  platform: PlatformId;
  followers: number | null;
  /** Mean engagement rate across recent own posts, 0..1. */
  avgEngagementRate: number | null;
  /** Themes of the brand's own best-performing posts (content labels, not people). */
  topContentThemes: string[];
  measuredAt: Date;
}

export interface StoreProduct {
  name: string;
  url: string;
  price?: number;
  currency?: string;
  image?: string;
  category?: string;
}
