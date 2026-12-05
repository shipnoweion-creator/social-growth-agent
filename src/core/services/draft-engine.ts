import { desc, eq } from 'drizzle-orm';
import { runPolicyGate } from '../domain/policy-gate.js';
import { recordPolicyViolation } from '../domain/trust-ladder.js';
import { brandProfiles, drafts, opportunities } from '../storage/schema.js';
import type { AppContext } from './context.js';

export interface DraftOutcome {
  draftId: number;
  status: 'pending' | 'policy-rejected';
  violations: string[];
}

/**
 * Draft engine: asks the configured LLM for a caption, then runs the
 * DETERMINISTIC policy gate. Passing drafts land in the human review queue
 * as 'pending'. Failing drafts are stored as 'policy-rejected' with the
 * violations recorded, and the failure counts as a trust-ladder violation.
 */
export class DraftEngine {
  constructor(private readonly ctx: AppContext) {}

  async draftForOpportunity(opportunityId: number): Promise<DraftOutcome> {
    const { db, audit } = this.ctx;
    const opp = db.select().from(opportunities).where(eq(opportunities.id, opportunityId)).get();
    if (!opp) throw new Error(`Opportunity ${opportunityId} not found`);
    if (opp.kind !== 'own-post') {
      throw new Error(
        `Opportunity ${opportunityId} is a third-party-comment — those go to the assisted queue, never to the draft engine`,
      );
    }
    const profile = db.select().from(brandProfiles).orderBy(desc(brandProfiles.updatedAt)).limit(1).get();
    const productNames: string[] = profile ? (JSON.parse(profile.productNamesJson) as string[]) : [];

    const generated = await this.ctx.llm.generateDraft({
      brandName: this.ctx.loaded.config.brand.name,
      tone: this.ctx.loaded.config.brand.tone,
      topic: opp.title,
      rationale: opp.rationale ?? '',
      maxHashtags: this.ctx.loaded.config.caps.maxHashtagsPerPost,
      productNames,
    });

    const existingTexts = db
      .select({ caption: drafts.caption })
      .from(drafts)
      .all()
      .map((r) => r.caption);
    const policy = runPolicyGate(
      { caption: generated.caption, hashtags: generated.hashtags, promotional: generated.promotional },
      {
        maxHashtags: this.ctx.loaded.config.caps.maxHashtagsPerPost,
        blocklist: this.ctx.loaded.config.blocklist,
        existingTexts,
      },
    );

    const status = policy.ok ? 'pending' : 'policy-rejected';
    const inserted = db
      .insert(drafts)
      .values({
        opportunityId: opp.id,
        platform: opp.platform,
        caption: generated.caption,
        hashtagsJson: JSON.stringify(generated.hashtags),
        promotional: generated.promotional ? 1 : 0,
        status,
        policyJson: JSON.stringify(policy),
        createdAt: Date.now(),
      })
      .returning({ id: drafts.id })
      .get();

    db.update(opportunities).set({ status: 'drafted' }).where(eq(opportunities.id, opp.id)).run();

    if (!policy.ok) {
      const trust = this.ctx.trustStore.load(this.ctx.trustConfig, this.ctx.loaded.config.trust.startPhase);
      const transition = recordPolicyViolation(trust, this.ctx.trustConfig);
      this.ctx.trustStore.save(transition.state);
      for (const event of transition.events) {
        audit.record({ actor: 'draft-engine', action: 'trust.transition', detail: { event } });
      }
    }

    audit.record({
      actor: 'draft-engine',
      action: policy.ok ? 'draft.created' : 'draft.policy_rejected',
      entityType: 'draft',
      entityId: inserted.id,
      detail: { opportunityId: opp.id, violations: policy.violations.map((v) => v.rule) },
    });
    return { draftId: inserted.id, status, violations: policy.violations.map((v) => `${v.rule}: ${v.detail}`) };
  }

  /** Draft every 'new' own-post opportunity. Returns per-opportunity outcomes. */
  async draftAllPending(limit = 10): Promise<DraftOutcome[]> {
    const pending = this.ctx.db
      .select()
      .from(opportunities)
      .where(eq(opportunities.status, 'new'))
      .limit(limit)
      .all()
      .filter((o) => o.kind === 'own-post');
    const outcomes: DraftOutcome[] = [];
    for (const opp of pending) {
      outcomes.push(await this.draftForOpportunity(opp.id));
    }
    return outcomes;
  }
}
