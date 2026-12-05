import { and, eq, gte } from 'drizzle-orm';
import {
  canAutoPublish,
  publishingHalted,
  recordApproval,
  recordPublishError,
  recordPublishSuccess,
  recordRejection,
  type TrustStateData,
} from '../domain/trust-ladder.js';
import { drafts, publications } from '../storage/schema.js';
import type { AppContext } from './context.js';

export class PublishBlockedError extends Error {}

/**
 * Publisher + review queue governance.
 *
 * Hard rules, in order, before any platform call:
 *  1. Kill switch on → nothing publishes, in either phase.
 *  2. Policy-rejected / rejected drafts → never publishable.
 *  3. Phase 1 → the draft must be human-'approved'.
 *     Phase 2 → 'pending' (policy-passed) drafts may auto-publish.
 *  4. Per-platform daily cap from config → enforced against publications.
 * Every outcome (publish, block, error, approval, rejection, trust
 * transition) is written to the audit ledger.
 */
export class Publisher {
  constructor(private readonly ctx: AppContext) {}

  private loadTrust(): TrustStateData {
    return this.ctx.trustStore.load(this.ctx.trustConfig, this.ctx.loaded.config.trust.startPhase);
  }

  private applyTransition(events: string[], actor: string): void {
    for (const event of events) {
      this.ctx.audit.record({ actor, action: 'trust.transition', detail: { event } });
    }
  }

  approveDraft(draftId: number, decidedBy: string): void {
    const draft = this.mustGetDraft(draftId);
    if (draft.status !== 'pending') throw new Error(`Draft ${draftId} is "${draft.status}", not pending`);
    this.ctx.db
      .update(drafts)
      .set({ status: 'approved', decidedAt: Date.now(), decidedBy })
      .where(eq(drafts.id, draftId))
      .run();
    const transition = recordApproval(this.loadTrust(), this.ctx.trustConfig);
    this.ctx.trustStore.save(transition.state);
    this.applyTransition(transition.events, 'publisher');
    this.ctx.audit.record({
      actor: decidedBy,
      action: 'draft.approved',
      entityType: 'draft',
      entityId: draftId,
      detail: { phase: transition.state.phase, streak: transition.state.consecutiveApprovals },
    });
  }

  rejectDraft(draftId: number, decidedBy: string): void {
    const draft = this.mustGetDraft(draftId);
    if (draft.status !== 'pending' && draft.status !== 'approved') {
      throw new Error(`Draft ${draftId} is "${draft.status}" and cannot be rejected`);
    }
    this.ctx.db
      .update(drafts)
      .set({ status: 'rejected', decidedAt: Date.now(), decidedBy })
      .where(eq(drafts.id, draftId))
      .run();
    const transition = recordRejection(this.loadTrust());
    this.ctx.trustStore.save(transition.state);
    this.ctx.audit.record({ actor: decidedBy, action: 'draft.rejected', entityType: 'draft', entityId: draftId });
  }

  publishedToday(platform: string): number {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const rows = this.ctx.db
      .select()
      .from(publications)
      .where(and(eq(publications.platform, platform), gte(publications.publishedAt, startOfDay.getTime())))
      .all();
    return rows.length;
  }

  async publishDraft(draftId: number, opts: { auto?: boolean } = {}): Promise<{ externalId: string; url: string }> {
    const { db, audit } = this.ctx;
    const trust = this.loadTrust();
    const draft = this.mustGetDraft(draftId);

    if (publishingHalted(trust)) {
      throw new PublishBlockedError('Kill switch is ON — all publishing is halted');
    }
    if (draft.status === 'policy-rejected' || draft.status === 'rejected') {
      throw new PublishBlockedError(`Draft ${draftId} is "${draft.status}" and can never be published`);
    }
    if (draft.status === 'published') {
      throw new PublishBlockedError(`Draft ${draftId} is already published`);
    }
    if (trust.phase === 1 && draft.status !== 'approved') {
      throw new PublishBlockedError(`Phase 1: draft ${draftId} needs human approval before publishing`);
    }
    if (trust.phase === 2 && opts.auto && draft.status === 'pending' && !canAutoPublish(trust)) {
      throw new PublishBlockedError('Auto-publish is not available in the current trust state');
    }

    const cap = this.ctx.loaded.config.platforms.instagram.dailyPostCap;
    if (this.publishedToday(draft.platform) >= cap) {
      throw new PublishBlockedError(`Daily cap reached for ${draft.platform} (${cap}/day)`);
    }

    const hashtags = JSON.parse(draft.hashtagsJson) as string[];
    try {
      const result = await this.ctx.platform.publishPost({
        caption: draft.caption,
        hashtags,
        mediaUrl: draft.mediaUrl ?? undefined,
      });
      db.insert(publications)
        .values({
          draftId: draft.id,
          platform: draft.platform,
          externalId: result.externalId,
          url: result.url,
          publishedAt: Date.now(),
        })
        .run();
      db.update(drafts).set({ status: 'published' }).where(eq(drafts.id, draft.id)).run();
      const transition = recordPublishSuccess(this.loadTrust());
      this.ctx.trustStore.save(transition.state);
      audit.record({
        actor: 'publisher',
        action: 'draft.published',
        entityType: 'draft',
        entityId: draft.id,
        detail: { externalId: result.externalId, url: result.url, auto: Boolean(opts.auto), phase: trust.phase },
      });
      return result;
    } catch (err) {
      db.update(drafts).set({ status: 'failed' }).where(eq(drafts.id, draft.id)).run();
      const transition = recordPublishError(this.loadTrust(), this.ctx.trustConfig);
      this.ctx.trustStore.save(transition.state);
      this.applyTransition(transition.events, 'publisher');
      audit.record({
        actor: 'publisher',
        action: 'draft.publish_failed',
        entityType: 'draft',
        entityId: draft.id,
        detail: { error: err instanceof Error ? err.message : String(err) },
      });
      throw err;
    }
  }

  /** Phase 2 only: publish every policy-passed pending draft, within caps. */
  async publishAutoBatch(): Promise<{ published: number; blocked: string[] }> {
    const trust = this.loadTrust();
    if (!canAutoPublish(trust)) {
      return { published: 0, blocked: [`Auto-publish unavailable (phase ${trust.phase}, killSwitch ${trust.killSwitch})`] };
    }
    const pending = this.ctx.db.select().from(drafts).where(eq(drafts.status, 'pending')).all();
    let published = 0;
    const blocked: string[] = [];
    for (const draft of pending) {
      try {
        await this.publishDraft(draft.id, { auto: true });
        published++;
      } catch (err) {
        blocked.push(`draft ${draft.id}: ${err instanceof Error ? err.message : String(err)}`);
        if (err instanceof PublishBlockedError) break; // cap or kill switch — stop the batch
      }
    }
    return { published, blocked };
  }

  private mustGetDraft(draftId: number) {
    const draft = this.ctx.db.select().from(drafts).where(eq(drafts.id, draftId)).get();
    if (!draft) throw new Error(`Draft ${draftId} not found`);
    return draft;
  }
}
