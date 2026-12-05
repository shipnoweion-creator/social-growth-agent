CREATE TABLE `accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`platform` text NOT NULL,
	`external_id` text NOT NULL,
	`username` text,
	`token_env_var` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `assisted_queue` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`opportunity_id` integer,
	`draft_text` text NOT NULL,
	`target_url` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	`completed_at` integer,
	FOREIGN KEY (`opportunity_id`) REFERENCES `opportunities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `assisted_status_idx` ON `assisted_queue` (`status`);--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ts` integer NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text,
	`entity_id` text,
	`detail_json` text
);
--> statement-breakpoint
CREATE INDEX `audit_ts_idx` ON `audit_events` (`ts`);--> statement-breakpoint
CREATE TABLE `brand_profiles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`store_url` text NOT NULL,
	`tone` text,
	`keywords_json` text DEFAULT '[]' NOT NULL,
	`product_names_json` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `drafts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`opportunity_id` integer,
	`platform` text DEFAULT 'instagram' NOT NULL,
	`caption` text NOT NULL,
	`hashtags_json` text DEFAULT '[]' NOT NULL,
	`media_url` text,
	`promotional` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`policy_json` text,
	`created_at` integer NOT NULL,
	`decided_at` integer,
	`decided_by` text,
	FOREIGN KEY (`opportunity_id`) REFERENCES `opportunities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `drafts_status_idx` ON `drafts` (`status`);--> statement-breakpoint
CREATE TABLE `hashtag_budget` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`hashtag` text NOT NULL,
	`queried_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `hashtag_budget_idx` ON `hashtag_budget` (`hashtag`,`queried_at`);--> statement-breakpoint
CREATE TABLE `opportunities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`platform` text DEFAULT 'instagram' NOT NULL,
	`kind` text NOT NULL,
	`trend_id` integer,
	`title` text NOT NULL,
	`rationale` text,
	`score` real DEFAULT 0 NOT NULL,
	`brand_fit` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`target_url` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`trend_id`) REFERENCES `trends`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `opportunities_status_idx` ON `opportunities` (`status`);--> statement-breakpoint
CREATE TABLE `publications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`draft_id` integer NOT NULL,
	`platform` text NOT NULL,
	`external_id` text NOT NULL,
	`url` text,
	`published_at` integer NOT NULL,
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `publications_day_idx` ON `publications` (`platform`,`published_at`);--> statement-breakpoint
CREATE TABLE `trends` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`topic` text NOT NULL,
	`hashtag` text,
	`volume` real,
	`velocity` real DEFAULT 0 NOT NULL,
	`url` text,
	`observed_at` integer NOT NULL,
	`raw_json` text
);
--> statement-breakpoint
CREATE INDEX `trends_topic_idx` ON `trends` (`topic`,`observed_at`);--> statement-breakpoint
CREATE TABLE `trust_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`phase` integer DEFAULT 1 NOT NULL,
	`kill_switch` integer DEFAULT 0 NOT NULL,
	`consecutive_approvals` integer DEFAULT 0 NOT NULL,
	`violation_timestamps_json` text DEFAULT '[]' NOT NULL,
	`error_timestamps_json` text DEFAULT '[]' NOT NULL,
	`updated_at` integer NOT NULL
);
