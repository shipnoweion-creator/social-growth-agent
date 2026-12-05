/**
 * Trigram Jaccard near-duplicate detection.
 * Text is normalized (lowercase, non-alphanumerics collapsed), split into
 * character trigrams, and compared with the Jaccard index. Two texts with
 * similarity >= threshold are treated as near-duplicates by the policy gate.
 */

export function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function trigrams(text: string): Set<string> {
  const normalized = `  ${normalizeText(text)}  `;
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= normalized.length; i++) {
    grams.add(normalized.slice(i, i + 3));
  }
  return grams;
}

export function trigramJaccard(a: string, b: string): number {
  const ga = trigrams(a);
  const gb = trigrams(b);
  if (ga.size === 0 && gb.size === 0) return 1;
  if (ga.size === 0 || gb.size === 0) return 0;
  let intersection = 0;
  for (const g of ga) if (gb.has(g)) intersection++;
  const union = ga.size + gb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export const NEAR_DUPLICATE_THRESHOLD = 0.72;

/** Returns the most similar text in `existing` if it crosses the threshold, else null. */
export function findNearDuplicate(
  candidate: string,
  existing: string[],
  threshold: number = NEAR_DUPLICATE_THRESHOLD,
): { match: string; similarity: number } | null {
  let best: { match: string; similarity: number } | null = null;
  for (const text of existing) {
    const sim = trigramJaccard(candidate, text);
    if (sim >= threshold && (best === null || sim > best.similarity)) {
      best = { match: text, similarity: sim };
    }
  }
  return best;
}
