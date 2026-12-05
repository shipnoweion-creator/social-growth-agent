import Fastify, { type FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { loadConfig } from '../../core/config/index.js';
import { buildContext, type AppContext } from '../../core/services/context.js';
import { Publisher } from '../../core/services/publisher.js';
import { assistedQueue, drafts } from '../../core/storage/schema.js';
import { renderDashboard, renderQueueSection, type DashboardData } from './views/templates.js';

/**
 * Review dashboard: pending drafts with approve/reject, approved drafts with
 * publish, the assisted Copy-and-Open queue, the kill switch, and manual
 * phase control. Binds 127.0.0.1 only by default — put your own auth proxy
 * in front of it if you ever expose it.
 */
export function buildDashboard(ctx: AppContext): FastifyInstance {
  const app = Fastify({ logger: false });
  const publisher = new Publisher(ctx);

  const gather = (): DashboardData => {
    const trust = ctx.trustStore.load(ctx.trustConfig, ctx.loaded.config.trust.startPhase);
    const pending = ctx.db
      .select()
      .from(drafts)
      .where(eq(drafts.status, 'pending'))
      .all()
      .map((d) => ({
        id: d.id,
        platform: d.platform,
        caption: d.caption,
        hashtags: JSON.parse(d.hashtagsJson) as string[],
        promotional: d.promotional === 1,
      }));
    const approved = ctx.db
      .select()
      .from(drafts)
      .where(eq(drafts.status, 'approved'))
      .all()
      .map((d) => ({ id: d.id, platform: d.platform, caption: d.caption }));
    const assisted = ctx.db
      .select()
      .from(assistedQueue)
      .where(eq(assistedQueue.status, 'pending'))
      .all()
      .map((a) => ({ id: a.id, draftText: a.draftText, targetUrl: a.targetUrl }));
    return {
      brand: ctx.loaded.config.brand.name,
      phase: trust.phase,
      killSwitch: trust.killSwitch,
      consecutiveApprovals: trust.consecutiveApprovals,
      pending,
      approved,
      assisted,
      publicationsToday: publisher.publishedToday('instagram'),
      dailyCap: ctx.loaded.config.platforms.instagram.dailyPostCap,
    };
  };

  const queueOrPage = (req: { headers: Record<string, unknown> }, reply: { type: (t: string) => { send: (b: string) => unknown } }) => {
    const data = gather();
    const isHtmx = req.headers['hx-request'] === 'true';
    return reply.type('text/html').send(isHtmx ? renderQueueSection(data) : renderDashboard(data));
  };

  app.get('/', async (req, reply) => queueOrPage(req, reply));

  app.post<{ Params: { id: string } }>('/drafts/:id/approve', async (req, reply) => {
    publisher.approveDraft(Number(req.params.id), 'dashboard');
    return queueOrPage(req, reply);
  });
  app.post<{ Params: { id: string } }>('/drafts/:id/reject', async (req, reply) => {
    publisher.rejectDraft(Number(req.params.id), 'dashboard');
    return queueOrPage(req, reply);
  });
  app.post<{ Params: { id: string } }>('/drafts/:id/publish', async (req, reply) => {
    await publisher.publishDraft(Number(req.params.id));
    return queueOrPage(req, reply);
  });
  app.post<{ Params: { id: string } }>('/assisted/:id/done', async (req, reply) => {
    ctx.db
      .update(assistedQueue)
      .set({ status: 'done', completedAt: Date.now() })
      .where(eq(assistedQueue.id, Number(req.params.id)))
      .run();
    ctx.audit.record({ actor: 'dashboard', action: 'assisted.done', entityType: 'assisted_queue', entityId: req.params.id });
    return queueOrPage(req, reply);
  });
  app.post<{ Params: { id: string } }>('/assisted/:id/dismiss', async (req, reply) => {
    ctx.db
      .update(assistedQueue)
      .set({ status: 'dismissed', completedAt: Date.now() })
      .where(eq(assistedQueue.id, Number(req.params.id)))
      .run();
    ctx.audit.record({ actor: 'dashboard', action: 'assisted.dismissed', entityType: 'assisted_queue', entityId: req.params.id });
    return queueOrPage(req, reply);
  });
  app.post('/killswitch/halt', async (req, reply) => {
    ctx.trustStore.setKillSwitch(true, ctx.trustConfig);
    ctx.audit.record({ actor: 'dashboard', action: 'killswitch.on' });
    return queueOrPage(req, reply);
  });
  app.post('/killswitch/resume', async (req, reply) => {
    ctx.trustStore.setKillSwitch(false, ctx.trustConfig);
    ctx.audit.record({ actor: 'dashboard', action: 'killswitch.off' });
    return queueOrPage(req, reply);
  });
  app.post<{ Params: { phase: string } }>('/phase/:phase', async (req, reply) => {
    const phase = Number(req.params.phase) === 2 ? 2 : 1;
    ctx.trustStore.setPhase(phase as 1 | 2, ctx.trustConfig);
    ctx.audit.record({ actor: 'dashboard', action: 'trust.phase_set', detail: { phase } });
    return queueOrPage(req, reply);
  });

  return app;
}

export async function startDashboard(): Promise<void> {
  const loaded = loadConfig();
  const ctx = buildContext(loaded);
  const app = buildDashboard(ctx);
  const { host, port } = loaded.config.dashboard;
  await app.listen({ host, port });
  console.log(`Social Growth Agent dashboard: http://${host}:${port} (brand: ${loaded.config.brand.name})`);
}
