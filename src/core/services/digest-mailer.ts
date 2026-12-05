import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import nodemailer from 'nodemailer';
import type { AppContext } from './context.js';
import { Reporter } from './reporter.js';

export interface DigestResult {
  sent: boolean;
  reason: string;
}

/**
 * Digest mailer: emails the daily report via SMTP when configured in .env.
 * Without SMTP it writes the digest to logs/ instead and says so — it never
 * pretends an email went out.
 */
export class DigestMailer {
  constructor(private readonly ctx: AppContext) {}

  async sendDigest(): Promise<DigestResult> {
    const reporter = new Reporter(this.ctx);
    const text = reporter.renderText(reporter.report());
    const env = this.ctx.loaded.env;
    const subject = `Social Growth Agent digest — ${this.ctx.loaded.config.brand.name} — ${new Date().toISOString().slice(0, 10)}`;

    if (!env.SMTP_HOST || !env.DIGEST_TO) {
      const outPath = resolve(this.ctx.loaded.rootDir, 'logs', `digest-${new Date().toISOString().slice(0, 10)}.txt`);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, text, 'utf8');
      this.ctx.audit.record({ actor: 'digest-mailer', action: 'digest.written_to_file', detail: { path: outPath } });
      return { sent: false, reason: `SMTP not configured (SMTP_HOST/DIGEST_TO missing) — digest written to ${outPath}` };
    }

    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
    await transport.sendMail({
      from: env.SMTP_FROM ?? env.SMTP_USER,
      to: env.DIGEST_TO,
      subject,
      text,
    });
    this.ctx.audit.record({ actor: 'digest-mailer', action: 'digest.sent', detail: { to: env.DIGEST_TO } });
    return { sent: true, reason: `Digest emailed to ${env.DIGEST_TO}` };
  }
}
