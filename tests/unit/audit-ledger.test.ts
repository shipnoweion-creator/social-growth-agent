import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { auditEvents } from '../../src/core/storage/schema.js';
import { makeTestContext } from '../helpers.js';

describe('audit ledger', () => {
  it('writes every event to BOTH SQLite and the JSONL log', () => {
    const ctx = makeTestContext();
    ctx.audit.record({ actor: 'test', action: 'draft.created', entityType: 'draft', entityId: 7, detail: { ok: true } });
    ctx.audit.record({ actor: 'test', action: 'draft.published', entityType: 'draft', entityId: 7 });

    const rows = ctx.db.select().from(auditEvents).all();
    expect(rows).toHaveLength(2);
    expect(rows[0]!.action).toBe('draft.created');
    expect(JSON.parse(rows[0]!.detailJson!)).toEqual({ ok: true });

    const jsonlPath = (ctx.loaded.config.storage.auditJsonlPath as string) ?? '';
    void jsonlPath;
    // The ledger path used by makeTestContext is <tmpdir>/audit.jsonl via the AuditLedger instance.
    const lines = readFileSync((ctx.audit as unknown as { jsonlPath: string }).jsonlPath, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0]!) as { action: string; entityId: number };
    expect(first.action).toBe('draft.created');
    expect(first.entityId).toBe(7);
    ctx.close();
  });
});
