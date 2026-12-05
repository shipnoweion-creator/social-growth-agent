import { describe, expect, it } from 'vitest';
import { countHashtags, runPolicyGate } from '../../src/core/domain/policy-gate.js';
import type { Blocklist } from '../../src/core/config/index.js';

const blocklist: Blocklist = {
  sensitiveTopics: ['politics', 'war'],
  bannedPhrases: ['get rich quick', 'knockoff'],
};
const base = { maxHashtags: 5, blocklist, existingTexts: [] as string[] };

describe('policy gate', () => {
  it('passes a clean non-promotional draft', () => {
    const result = runPolicyGate(
      { caption: 'Heavyweight hoodies, cut clean. Built to be worn on repeat.', hashtags: ['#streetwear'], promotional: false },
      base,
    );
    expect(result.ok).toBe(true);
    expect(result.violations).toHaveLength(0);
  });

  it('rejects more than 5 hashtags (array + inline combined)', () => {
    const result = runPolicyGate(
      { caption: 'New drop #one #two #three', hashtags: ['#four', '#five', '#six'], promotional: false },
      base,
    );
    expect(result.ok).toBe(false);
    expect(result.violations.map((v) => v.rule)).toContain('hashtag-cap');
    expect(countHashtags({ caption: 'New drop #one #two #three', hashtags: ['#four', '#five', '#six'], promotional: false })).toBe(6);
  });

  it('rejects promotional drafts without FTC disclosure', () => {
    const result = runPolicyGate(
      { caption: 'Shop the new drop — link in bio, 20% off today', hashtags: [], promotional: true },
      base,
    );
    expect(result.ok).toBe(false);
    expect(result.violations.map((v) => v.rule)).toContain('ftc-disclosure');
  });

  it('accepts promotional drafts with a disclosure', () => {
    const result = runPolicyGate(
      { caption: '#ad Shop the new drop — link in bio', hashtags: ['#streetwear'], promotional: true },
      base,
    );
    expect(result.ok).toBe(true);
  });

  it('rejects blocklist phrases and sensitive topics', () => {
    const phrase = runPolicyGate({ caption: 'This knockoff look costs nothing', hashtags: [], promotional: false }, base);
    expect(phrase.violations.map((v) => v.rule)).toContain('blocklist-phrase');
    const topic = runPolicyGate({ caption: 'Our take on politics and fashion', hashtags: [], promotional: false }, base);
    expect(topic.violations.map((v) => v.rule)).toContain('blocklist-topic');
  });

  it('rejects near-duplicates of existing drafts', () => {
    const existing = 'The Vault House premium hoodie drop is live now, heavyweight and clean';
    const result = runPolicyGate(
      { caption: 'The Vault House premium hoodie drop is live now, heavyweight and clean!', hashtags: [], promotional: false },
      { ...base, existingTexts: [existing] },
    );
    expect(result.ok).toBe(false);
    expect(result.violations.map((v) => v.rule)).toContain('near-duplicate');
  });
});
