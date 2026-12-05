import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { SgaDb } from './db.js';
import { auditEvents } from './schema.js';

export interface AuditEntry {
  actor: string;
  action: string;
  entityType?: string;
  entityId?: string | number;
  detail?: Record<string, unknown>;
}

/**
 * Audit ledger: every meaningful action is written TWICE —
 *  1. atomically into the SQLite audit_events table (same DB transaction
 *     semantics as the rest of the app), and
 *  2. appended as one JSON line to the append-only JSONL log file,
 * so the record survives even if one store is lost.
 */
export class AuditLedger {
  constructor(
    private readonly db: SgaDb,
    private readonly jsonlPath: string,
  ) {}

  record(entry: AuditEntry): void {
    const ts = Date.now();
    const detailJson = entry.detail ? JSON.stringify(entry.detail) : null;
    this.db
      .insert(auditEvents)
      .values({
        ts,
        actor: entry.actor,
        action: entry.action,
        entityType: entry.entityType ?? null,
        entityId: entry.entityId != null ? String(entry.entityId) : null,
        detailJson,
      })
      .run();
    const line = JSON.stringify({
      ts,
      iso: new Date(ts).toISOString(),
      actor: entry.actor,
      action: entry.action,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      detail: entry.detail ?? null,
    });
    mkdirSync(dirname(resolve(this.jsonlPath)), { recursive: true });
    appendFileSync(this.jsonlPath, line + '\n', 'utf8');
  }
}
