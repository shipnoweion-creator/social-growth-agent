import type { Blocklist } from '../config/index.js';
import { findNearDuplicate } from './similarity.js';
import type { DraftContent, PolicyResult, PolicyViolation } from './types.js';

/**
 * The policy gate is DETERMINISTIC — no LLM, no network. A draft either passes
 * every rule or it is policy-rejected with the exact violations recorded.
 * Rules:
 *  1. Hashtag cap (default 5, from config) — counting both the hashtags array
 *     and any #tags written inline in the caption.
 *  2. FTC disclosure: promotional drafts must carry a clear disclosure
 *     (#ad, "paid partnership", "sponsored", "gifted", "#sponsored", "ad:" …).
 *  3. Blocklist: banned phrases and sensitive topics (config/blocklist.yaml).
 *  4. Near-duplicate: trigram Jaccard against existing drafts/publications.
 */

const FTC_PATTERNS: RegExp[] = [
  /#ad\b/i,
  /\bad:\s/i,
  /paid partnership/i,
  /sponsored/i,
  /gifted/i,
  /in partnership with/i,
  /thanks to .* for (sending|gifting)/i,
];

export function countHashtags(content: DraftContent): number {
  const inline = content.caption.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  const listed = content.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`));
  const all = new Set([...inline.map((t) => t.toLowerCase()), ...listed.map((t) => t.toLowerCase())]);
  return all.size;
}

export interface PolicyGateOptions {
  maxHashtags: number;
  blocklist: Blocklist;
  /** Captions of existing drafts + publications, for near-duplicate detection. */
  existingTexts: string[];
  nearDuplicateThreshold?: number;
}

export function runPolicyGate(content: DraftContent, opts: PolicyGateOptions): PolicyResult {
  const violations: PolicyViolation[] = [];
  const text = `${content.caption} ${content.hashtags.join(' ')}`;

  const tagCount = countHashtags(content);
  if (tagCount > opts.maxHashtags) {
    violations.push({
      rule: 'hashtag-cap',
      detail: `${tagCount} hashtags exceeds the cap of ${opts.maxHashtags}`,
    });
  }

  if (content.promotional && !FTC_PATTERNS.some((re) => re.test(text))) {
    violations.push({
      rule: 'ftc-disclosure',
      detail: 'Promotional draft has no FTC disclosure (#ad, "paid partnership", "sponsored", …)',
    });
  }

  const lower = text.toLowerCase();
  for (const phrase of opts.blocklist.bannedPhrases) {
    if (phrase && lower.includes(phrase.toLowerCase())) {
      violations.push({ rule: 'blocklist-phrase', detail: `Banned phrase: "${phrase}"` });
    }
  }
  for (const topic of opts.blocklist.sensitiveTopics) {
    if (topic && lower.includes(topic.toLowerCase())) {
      violations.push({ rule: 'blocklist-topic', detail: `Sensitive topic: "${topic}"` });
    }
  }

  const dup = findNearDuplicate(content.caption, opts.existingTexts, opts.nearDuplicateThreshold);
  if (dup) {
    violations.push({
      rule: 'near-duplicate',
      detail: `Caption is ${(dup.similarity * 100).toFixed(0)}% similar to an existing draft/publication`,
    });
  }

  return { ok: violations.length === 0, violations };
}
