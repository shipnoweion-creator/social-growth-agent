#!/usr/bin/env node
import { copyFileSync, existsSync, openSync, closeSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Command } from 'commander';
import { loadConfig, type LoadedConfig } from '../../core/config/index.js';
import { buildContext, type AppContext } from '../../core/services/context.js';
import { BrandAnalyzer } from '../../core/services/brand-analyzer.js';
import { TrendTracker } from '../../core/services/trend-tracker.js';
import { AudienceMapper } from '../../core/services/audience-mapper.js';
import { OpportunityFinder } from '../../core/services/opportunity-finder.js';
import { DraftEngine } from '../../core/services/draft-engine.js';
import { Publisher } from '../../core/services/publisher.js';
import { DigestMailer } from '../../core/services/digest-mailer.js';
import { Reporter } from '../../core/services/reporter.js';
import { FashionRssSource } from '../../adapters/trends/fashion-rss.js';
import { GoogleTrendsSource } from '../../adapters/trends/google-trends.js';
import { IgHashtagSource } from '../../adapters/trends/ig-hashtag.js';
import { drafts, assistedQueue } from '../../core/storage/schema.js';
import { eq } from 'drizzle-orm';

/**
 * Cron-safe file lock: one sga-<name>.lock per command in the lock dir.
 * If the lock exists, the command exits 75 (EX_TEMPFAIL) without running —
 * overlapping cron invocations must never double-publish.
 */
function withLock<T>(loaded: LoadedConfig, name: string, fn: () => Promise<T> | T): Promise<T> {
  const lockPath = resolve(loaded.config.storage.lockDir, `sga-${name}.lock`);
  let fd: number;
  try {
    fd = openSync(lockPath, 'wx');
  } catch {
    console.error(`Another "sga ${name}" run holds ${lockPath} — exiting.`);
    process.exit(75);
  }
  writeFileSync(fd, String(process.pid));
  const release = () => {
    try {
      closeSync(fd);
      unlinkSync(lockPath);
    } catch {
      /* already gone */
    }
  };
  process.on('exit', release);
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      process.removeListener('exit', release);
      release();
    });
}

async function withContext<T>(fn: (ctx: AppContext) => Promise<T> | T): Promise<T> {
  const loaded = loadConfig();
  const ctx = buildContext(loaded);
  try {
    return await fn(ctx);
  } finally {
    ctx.close();
  }
}

function trendSources(ctx: AppContext) {
  const cfg = ctx.loaded.config;
  const hashtagCandidates = cfg.brand.keywords
    .map((k) => k.replace(/\s+/g, ''))
    .filter((k) => k.length > 2)
    .slice(0, 5);
  return [
    new FashionRssSource(cfg.trends.rssFeeds),
    new GoogleTrendsSource(cfg.trends.googleTrendsGeo),
    new IgHashtagSource(ctx.db, ctx.platform, hashtagCandidates, {
      maxUniquePerWindow: cfg.trends.hashtagBudget.maxUniquePerWindow,
      windowDays: cfg.trends.hashtagBudget.windowDays,
    }),
  ];
}

const program = new Command();
program.name('sga').description('Social Growth Agent — human-in-the-loop social growth for small clothing brands').version('0.1.0');

program
  .command('init')
  .description('Create config/sga.yaml from the example (if missing) and initialize the database')
  .action(async () => {
    const loaded = loadConfig();
    const target = resolve(loaded.rootDir, 'config/sga.yaml');
    if (!existsSync(target) && loaded.configPath) {
      copyFileSync(loaded.configPath, target);
      console.log(`Created ${target} from the example config.`);
    }
    await withContext((ctx) => {
      ctx.trustStore.load(ctx.trustConfig, ctx.loaded.config.trust.startPhase);
      ctx.audit.record({ actor: 'cli', action: 'system.init' });
      console.log(`Database ready at ${ctx.loaded.config.storage.dbPath}`);
      console.log(`Brand: ${ctx.loaded.config.brand.name} (${ctx.loaded.config.brand.storeUrl})`);
      console.log(`Trust: Phase ${ctx.loaded.config.trust.startPhase} (human approval required for every publish)`);
    });
  });

program
  .command('analyze-brand')
  .description('Crawl the brand store (robots.txt-compliant, JSON-LD) and refresh the brand profile')
  .action(async () => {
    const loaded = loadConfig();
    await withLock(loaded, 'analyze-brand', () =>
      withContext(async (ctx) => {
        const result = await new BrandAnalyzer(ctx).analyze();
        console.log(`Brand profile #${result.profileId}: ${result.productCount} products, ${result.keywords.length} keywords`);
        console.log(`Keywords: ${result.keywords.join(', ')}`);
      }),
    );
  });

program
  .command('track-trends')
  .description('Pull all trend sources (RSS, Google Trends, IG hashtag search within budget) and store observations')
  .action(async () => {
    const loaded = loadConfig();
    await withLock(loaded, 'track-trends', () =>
      withContext(async (ctx) => {
        const tracked = await new TrendTracker(ctx, trendSources(ctx)).track();
        console.log(`Tracked ${tracked.length} trend observations.`);
        for (const t of tracked.slice(0, 10)) console.log(`  [${t.source}] ${t.topic} (velocity ${t.velocity.toFixed(2)})`);
      }),
    );
  });

program
  .command('audience')
  .description('Show aggregate audience stats for the brand account (aggregate only — no individual data)')
  .action(async () => {
    await withContext(async (ctx) => {
      const a = await new AudienceMapper(ctx).map();
      console.log(`Platform: ${a.platform}`);
      console.log(`Followers: ${a.followers ?? 'unknown'}`);
      console.log(`Avg engagement rate: ${a.avgEngagementRate != null ? (a.avgEngagementRate * 100).toFixed(2) + '%' : 'unknown'}`);
      console.log(`Top content themes: ${a.topContentThemes.join(', ') || '—'}`);
    });
  });

program
  .command('find-opportunities')
  .description('Score stored trends against the brand and create opportunities (third-party comments go to the assisted queue)')
  .action(async () => {
    const loaded = loadConfig();
    await withLock(loaded, 'find-opportunities', () =>
      withContext((ctx) => {
        const found = new OpportunityFinder(ctx).find();
        console.log(`Own-post opportunities: ${found.ownPosts}`);
        console.log(`Assisted queue items (human Copy-and-Open): ${found.assistedQueued}`);
        console.log(`Skipped (low brand fit): ${found.skippedLowFit}`);
      }),
    );
  });

program
  .command('draft')
  .description('Generate drafts for new own-post opportunities and run the policy gate')
  .option('--opportunity <id>', 'draft a single opportunity by id')
  .action(async (opts: { opportunity?: string }) => {
    const loaded = loadConfig();
    await withLock(loaded, 'draft', () =>
      withContext(async (ctx) => {
        const engine = new DraftEngine(ctx);
        const outcomes = opts.opportunity
          ? [await engine.draftForOpportunity(Number(opts.opportunity))]
          : await engine.draftAllPending();
        if (outcomes.length === 0) console.log('No new own-post opportunities to draft.');
        for (const o of outcomes) {
          console.log(`Draft #${o.draftId}: ${o.status}${o.violations.length ? ` — ${o.violations.join('; ')}` : ''}`);
        }
      }),
    );
  });

const review = program.command('review').description('Human review queue');
review
  .command('list')
  .description('List drafts waiting for review')
  .action(async () => {
    await withContext((ctx) => {
      const pending = ctx.db.select().from(drafts).where(eq(drafts.status, 'pending')).all();
      const approved = ctx.db.select().from(drafts).where(eq(drafts.status, 'approved')).all();
      console.log(`Pending (${pending.length}):`);
      for (const d of pending) console.log(`  #${d.id} [${d.platform}] ${d.caption.slice(0, 90)}`);
      console.log(`Approved, waiting to publish (${approved.length}):`);
      for (const d of approved) console.log(`  #${d.id} [${d.platform}] ${d.caption.slice(0, 90)}`);
      const assisted = ctx.db.select().from(assistedQueue).where(eq(assistedQueue.status, 'pending')).all();
      console.log(`Assisted queue — Copy-and-Open, human posts these by hand (${assisted.length}):`);
      for (const a of assisted) console.log(`  #${a.id} ${a.targetUrl}\n      ${a.draftText}`);
    });
  });
review
  .command('approve <id>')
  .description('Approve a pending draft (counts toward trust-ladder graduation)')
  .action(async (id: string) => {
    await withContext((ctx) => {
      new Publisher(ctx).approveDraft(Number(id), 'cli');
      console.log(`Draft #${id} approved.`);
    });
  });
review
  .command('reject <id>')
  .description('Reject a draft (resets the approval streak)')
  .action(async (id: string) => {
    await withContext((ctx) => {
      new Publisher(ctx).rejectDraft(Number(id), 'cli');
      console.log(`Draft #${id} rejected.`);
    });
  });

program
  .command('publish')
  .description('Publish an approved draft, or (Phase 2) auto-publish the policy-passed queue')
  .option('--draft <id>', 'publish one draft by id')
  .option('--auto', 'Phase 2: auto-publish all pending policy-passed drafts within caps')
  .action(async (opts: { draft?: string; auto?: boolean }) => {
    const loaded = loadConfig();
    await withLock(loaded, 'publish', () =>
      withContext(async (ctx) => {
        const publisher = new Publisher(ctx);
        if (opts.auto) {
          const result = await publisher.publishAutoBatch();
          console.log(`Auto-published: ${result.published}`);
          for (const b of result.blocked) console.log(`  blocked: ${b}`);
          return;
        }
        if (!opts.draft) throw new Error('Give --draft <id> or --auto');
        const result = await publisher.publishDraft(Number(opts.draft));
        console.log(`Published draft #${opts.draft}: ${result.url}`);
      }),
    );
  });

program
  .command('digest')
  .description('Send the daily digest email (or write it to logs/ when SMTP is not configured)')
  .action(async () => {
    const loaded = loadConfig();
    await withLock(loaded, 'digest', () =>
      withContext(async (ctx) => {
        const result = await new DigestMailer(ctx).sendDigest();
        console.log(result.reason);
      }),
    );
  });

program
  .command('report')
  .description('Print the current status report')
  .action(async () => {
    await withContext((ctx) => {
      const reporter = new Reporter(ctx);
      console.log(reporter.renderText(reporter.report()));
    });
  });

program
  .command('serve')
  .description('Serve the review dashboard (127.0.0.1, port from SGA_DASHBOARD_PORT or config)')
  .action(async () => {
    const { startDashboard } = await import('../dashboard/server.js');
    await startDashboard();
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
