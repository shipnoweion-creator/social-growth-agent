import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Social Growth Agent — SQLite schema (drizzle-orm).
 * Dialect is kept deliberately portable (no SQLite-only types beyond
 * integer/text/real) so a future Postgres migration stays mechanical.
 * Timestamps are epoch milliseconds (integer) everywhere.
 */

export const accounts = sqliteTable('accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  platform: text('platform').notNull(), // instagram | pinterest | tiktok | facebook
  externalId: text('external_id').notNull(),
  username: text('username'),
  /** Name of the .env variable holding the token — never the token itself. */
  tokenEnvVar: text('token_env_var'),
  createdAt: integer('created_at').notNull(),
});

export const brandProfiles = sqliteTable('brand_profiles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  storeUrl: text('store_url').notNull(),
  tone: text('tone'),
  keywordsJson: text('keywords_json').notNull().default('[]'),
  productNamesJson: text('product_names_json').notNull().default('[]'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const trends = sqliteTable(
  'trends',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    source: text('source').notNull(), // fashion-rss | google-trends | ig-hashtag | manual
    topic: text('topic').notNull(),
    hashtag: text('hashtag'),
    volume: real('volume'),
    velocity: real('velocity').notNull().default(0),
    url: text('url'),
    observedAt: integer('observed_at').notNull(),
    rawJson: text('raw_json'),
  },
  (t) => [index('trends_topic_idx').on(t.topic, t.observedAt)],
);

export const opportunities = sqliteTable(
  'opportunities',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    platform: text('platform').notNull().default('instagram'),
    kind: text('kind').notNull(), // own-post | third-party-comment
    trendId: integer('trend_id').references(() => trends.id),
    title: text('title').notNull(),
    rationale: text('rationale'),
    score: real('score').notNull().default(0),
    brandFit: real('brand_fit').notNull().default(0),
    status: text('status').notNull().default('new'), // new | drafted | queued-assisted | done | dismissed
    /** For third-party-comment: the URL a human would open. Never auto-acted on. */
    targetUrl: text('target_url'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('opportunities_status_idx').on(t.status)],
);

export const drafts = sqliteTable(
  'drafts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    opportunityId: integer('opportunity_id').references(() => opportunities.id),
    platform: text('platform').notNull().default('instagram'),
    caption: text('caption').notNull(),
    hashtagsJson: text('hashtags_json').notNull().default('[]'),
    mediaUrl: text('media_url'),
    promotional: integer('promotional').notNull().default(0), // 0/1
    status: text('status').notNull().default('pending'),
    /** JSON PolicyResult from the deterministic policy gate. */
    policyJson: text('policy_json'),
    createdAt: integer('created_at').notNull(),
    decidedAt: integer('decided_at'),
    decidedBy: text('decided_by'),
  },
  (t) => [index('drafts_status_idx').on(t.status)],
);

export const publications = sqliteTable(
  'publications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    draftId: integer('draft_id')
      .notNull()
      .references(() => drafts.id),
    platform: text('platform').notNull(),
    externalId: text('external_id').notNull(),
    url: text('url'),
    publishedAt: integer('published_at').notNull(),
  },
  (t) => [index('publications_day_idx').on(t.platform, t.publishedAt)],
);

export const auditEvents = sqliteTable(
  'audit_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ts: integer('ts').notNull(),
    actor: text('actor').notNull(), // cli | dashboard | system | publisher | …
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    detailJson: text('detail_json'),
  },
  (t) => [index('audit_ts_idx').on(t.ts)],
);

/** Singleton row (id = 1): the trust-ladder state + kill switch. */
export const trustState = sqliteTable('trust_state', {
  id: integer('id').primaryKey(),
  phase: integer('phase').notNull().default(1),
  killSwitch: integer('kill_switch').notNull().default(0), // 0/1
  consecutiveApprovals: integer('consecutive_approvals').notNull().default(0),
  violationTimestampsJson: text('violation_timestamps_json').notNull().default('[]'),
  errorTimestampsJson: text('error_timestamps_json').notNull().default('[]'),
  updatedAt: integer('updated_at').notNull(),
});

/** Copy-and-Open assisted queue: third-party comment ideas for a HUMAN.
 *  SGA never posts these itself. */
export const assistedQueue = sqliteTable(
  'assisted_queue',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    opportunityId: integer('opportunity_id').references(() => opportunities.id),
    draftText: text('draft_text').notNull(),
    targetUrl: text('target_url').notNull(),
    status: text('status').notNull().default('pending'), // pending | done | dismissed
    createdAt: integer('created_at').notNull(),
    completedAt: integer('completed_at'),
  },
  (t) => [index('assisted_status_idx').on(t.status)],
);

/** IG Hashtag Search budget: one row per hashtag query. The adapter enforces
 *  Meta's limit of 30 unique hashtags per rolling 7 days before any API call. */
export const hashtagBudget = sqliteTable(
  'hashtag_budget',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    hashtag: text('hashtag').notNull(), // normalized, no leading '#'
    queriedAt: integer('queried_at').notNull(),
  },
  (t) => [index('hashtag_budget_idx').on(t.hashtag, t.queriedAt)],
);
