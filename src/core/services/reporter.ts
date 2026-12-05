import { desc, eq } from 'drizzle-orm';
import { assistedQueue, drafts, opportunities, publications, trends } from '../storage/schema.js';
import type { AppContext } from './context.js';

export interface ReportData {
  generatedAt: string;
  brand: string;
  trust: { phase: number; killSwitch: boolean; consecutiveApprovals: number };
  drafts: { pending: number; approved: number; rejected: number; policyRejected: number; published: number; failed: number };
  publicationsToday: number;
  opportunitiesNew: number;
  assistedPending: number;
  topTrends: Array<{ topic: string; source: string; velocity: number }>;
}

/** Reporter: one honest snapshot of the whole operation, from SQLite only. */
export class Reporter {
  constructor(private readonly ctx: AppContext) {}

  report(): ReportData {
    const { db } = this.ctx;
    const trust = this.ctx.trustStore.load(this.ctx.trustConfig, this.ctx.loaded.config.trust.startPhase);
    const countByStatus = (status: string) =>
      db.select().from(drafts).where(eq(drafts.status, status)).all().length;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const pubsToday = db
      .select()
      .from(publications)
      .all()
      .filter((p) => p.publishedAt >= startOfDay.getTime()).length;
    const topTrends = db
      .select()
      .from(trends)
      .orderBy(desc(trends.velocity))
      .limit(5)
      .all()
      .map((t) => ({ topic: t.topic, source: t.source, velocity: t.velocity }));
    return {
      generatedAt: new Date().toISOString(),
      brand: this.ctx.loaded.config.brand.name,
      trust: { phase: trust.phase, killSwitch: trust.killSwitch, consecutiveApprovals: trust.consecutiveApprovals },
      drafts: {
        pending: countByStatus('pending'),
        approved: countByStatus('approved'),
        rejected: countByStatus('rejected'),
        policyRejected: countByStatus('policy-rejected'),
        published: countByStatus('published'),
        failed: countByStatus('failed'),
      },
      publicationsToday: pubsToday,
      opportunitiesNew: db.select().from(opportunities).where(eq(opportunities.status, 'new')).all().length,
      assistedPending: db.select().from(assistedQueue).where(eq(assistedQueue.status, 'pending')).all().length,
      topTrends,
    };
  }

  renderText(data: ReportData): string {
    const lines = [
      `Social Growth Agent — report for ${data.brand}`,
      `Generated: ${data.generatedAt}`,
      `Trust: Phase ${data.trust.phase}${data.trust.killSwitch ? ' (KILL SWITCH ON)' : ''}, approval streak ${data.trust.consecutiveApprovals}`,
      `Drafts: ${data.drafts.pending} pending · ${data.drafts.approved} approved · ${data.drafts.published} published · ` +
        `${data.drafts.rejected} rejected · ${data.drafts.policyRejected} policy-rejected · ${data.drafts.failed} failed`,
      `Publications today: ${data.publicationsToday}`,
      `New opportunities waiting: ${data.opportunitiesNew}`,
      `Assisted queue (human Copy-and-Open): ${data.assistedPending} pending`,
      `Top trends by velocity:`,
      ...data.topTrends.map((t) => `  - [${t.source}] ${t.topic} (velocity ${t.velocity.toFixed(2)})`),
    ];
    return lines.join('\n');
  }
}
