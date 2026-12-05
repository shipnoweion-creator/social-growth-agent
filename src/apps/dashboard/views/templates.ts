/** Server-rendered HTML for the SGA dashboard. Plain, mobile-friendly,
 *  no build step — HTMX via CDN for in-place queue updates. */

export interface DashboardData {
  brand: string;
  phase: number;
  killSwitch: boolean;
  consecutiveApprovals: number;
  pending: Array<{ id: number; platform: string; caption: string; hashtags: string[]; promotional: boolean }>;
  approved: Array<{ id: number; platform: string; caption: string }>;
  assisted: Array<{ id: number; draftText: string; targetUrl: string }>;
  publicationsToday: number;
  dailyCap: number;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function renderQueueSection(data: DashboardData): string {
  const draftCard = (d: DashboardData['pending'][number], actions: string) => `
    <article class="card">
      <p class="caption">${esc(d.caption)}</p>
      <p class="meta">#${d.id} · ${esc(d.platform)}${d.promotional ? ' · promotional' : ''}</p>
      <div class="actions">${actions}</div>
    </article>`;
  const approveReject = (id: number) => `
      <button hx-post="/drafts/${id}/approve" hx-target="#queue" hx-swap="innerHTML">Approve</button>
      <button class="danger" hx-post="/drafts/${id}/reject" hx-target="#queue" hx-swap="innerHTML">Reject</button>`;
  const publishBtn = (id: number) => `
      <button hx-post="/drafts/${id}/publish" hx-target="#queue" hx-swap="innerHTML">Publish now</button>`;

  return `
  <section>
    <h2>Review queue — pending (${data.pending.length})</h2>
    ${data.pending.map((d) => draftCard(d, approveReject(d.id))).join('') || '<p class="empty">Nothing waiting.</p>'}
  </section>
  <section>
    <h2>Approved — ready to publish (${data.approved.length})</h2>
    ${data.approved.map((d) => draftCard({ ...d, hashtags: [], promotional: false }, publishBtn(d.id))).join('') || '<p class="empty">Nothing approved.</p>'}
  </section>
  <section>
    <h2>Assisted queue — Copy-and-Open (${data.assisted.length})</h2>
    <p class="hint">SGA never comments on other people's posts. Copy the text, open the link, post it yourself, then mark it done.</p>
    ${data.assisted
      .map(
        (a) => `
    <article class="card">
      <p class="caption">${esc(a.draftText)}</p>
      <p class="meta"><a href="${esc(a.targetUrl)}" target="_blank" rel="noopener">${esc(a.targetUrl)}</a></p>
      <div class="actions">
        <button onclick="navigator.clipboard.writeText(${JSON.stringify(a.draftText)})">Copy text</button>
        <button hx-post="/assisted/${a.id}/done" hx-target="#queue" hx-swap="innerHTML">Mark done</button>
        <button class="danger" hx-post="/assisted/${a.id}/dismiss" hx-target="#queue" hx-swap="innerHTML">Dismiss</button>
      </div>
    </article>`,
      )
      .join('') || '<p class="empty">Queue is clear.</p>'}
  </section>`;
}

export function renderDashboard(data: DashboardData): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Social Growth Agent — ${esc(data.brand)}</title>
<script src="https://unpkg.com/htmx.org@2.0.4"></script>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; background: #0f1115; color: #e8eaf0; }
  main { max-width: 720px; margin: 0 auto; padding: 16px; }
  h1 { font-size: 20px; } h2 { font-size: 16px; margin-top: 28px; }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; background: #171a21; border: 1px solid #262b36; border-radius: 10px; padding: 12px; }
  .pill { border-radius: 999px; padding: 3px 10px; font-size: 12px; background: #232836; }
  .pill.on { background: #7a1f1f; } .pill.phase { background: #1f3a5f; }
  .card { background: #171a21; border: 1px solid #262b36; border-radius: 10px; padding: 12px; margin: 10px 0; }
  .caption { white-space: pre-wrap; margin: 0 0 6px; }
  .meta { color: #9aa3b5; font-size: 12px; margin: 0 0 8px; } .meta a { color: #8ab4ff; }
  .hint, .empty { color: #9aa3b5; font-size: 13px; }
  button { background: #2b6cb0; color: #fff; border: 0; border-radius: 8px; padding: 8px 14px; font-size: 14px; cursor: pointer; }
  button.danger { background: #4a2323; } button.kill { background: #7a1f1f; } button.resume { background: #276749; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
</style>
</head>
<body>
<main>
  <h1>Social Growth Agent — ${esc(data.brand)}</h1>
  <div class="bar">
    <span class="pill phase">Trust Phase ${data.phase}${data.phase === 1 ? ' · human approval required' : ' · auto-publish within caps'}</span>
    <span class="pill">Approval streak: ${data.consecutiveApprovals}</span>
    <span class="pill">Published today: ${data.publicationsToday}/${data.dailyCap}</span>
    ${
      data.killSwitch
        ? `<span class="pill on">KILL SWITCH ON — publishing halted</span>
           <button class="resume" hx-post="/killswitch/resume" hx-target="body" hx-swap="outerHTML">Resume publishing</button>`
        : `<button class="kill" hx-post="/killswitch/halt" hx-target="body" hx-swap="outerHTML">Halt all publishing</button>`
    }
    ${
      data.phase === 1
        ? `<button hx-post="/phase/2" hx-target="body" hx-swap="outerHTML">Move to Phase 2</button>`
        : `<button hx-post="/phase/1" hx-target="body" hx-swap="outerHTML">Back to Phase 1</button>`
    }
  </div>
  <div id="queue">${renderQueueSection(data)}</div>
</main>
</body>
</html>`;
}
