/**
 * Scoring: trend velocity, brand fit, and the combined opportunity score.
 * All functions are pure and deterministic — same inputs, same outputs.
 */

export interface TrendObservation {
  observedAt: Date;
  volume: number;
}

/**
 * Trend velocity: growth per hour, normalized against the series mean so a
 * topic jumping 100 → 400 scores higher than one drifting 10_000 → 10_400.
 * Returns 0 for flat/insufficient data, clamped to [-1, 5].
 */
export function trendVelocity(observations: TrendObservation[]): number {
  if (observations.length < 2) return 0;
  const sorted = [...observations].sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const hours = (last.observedAt.getTime() - first.observedAt.getTime()) / 3_600_000;
  if (hours <= 0) return 0;
  const mean = sorted.reduce((sum, o) => sum + o.volume, 0) / sorted.length;
  if (mean <= 0) return 0;
  const perHourRelativeGrowth = (last.volume - first.volume) / mean / hours;
  // Compress: ~+10%/hour relative growth ≈ velocity 1.
  const velocity = perHourRelativeGrowth * 10;
  return Math.max(-1, Math.min(5, velocity));
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'for', 'with', 'in', 'on', 'of', 'to', 'how', 'what',
  'why', 'is', 'are', 'this', 'that', 'your', 'you', 'new', 'best', 'top',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9# ]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^#/, ''))
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

/**
 * Brand fit 0..1: how much a topic overlaps the brand's keyword set and the
 * store's own product vocabulary. Exact keyword hits weigh most; shared
 * meaningful tokens weigh less.
 */
export function brandFit(topic: string, brandKeywords: string[], productNames: string[] = []): number {
  const topicTokens = new Set(tokenize(topic));
  if (topicTokens.size === 0) return 0;
  const keywordTokens = new Set(brandKeywords.flatMap((k) => tokenize(k)));
  const productTokens = new Set(productNames.flatMap((n) => tokenize(n)));

  let score = 0;
  // Full keyword phrase appearing in the topic is the strongest signal.
  const topicLower = topic.toLowerCase();
  for (const kw of brandKeywords) {
    if (kw.trim().length > 2 && topicLower.includes(kw.toLowerCase())) score += 0.45;
  }
  for (const token of topicTokens) {
    if (keywordTokens.has(token)) score += 0.18;
    else if (productTokens.has(token)) score += 0.08;
  }
  return Math.max(0, Math.min(1, score));
}

export interface OpportunityScoreInput {
  velocity: number; // from trendVelocity, -1..5
  fit: number; // from brandFit, 0..1
  /** Optional source volume signal, log-scaled. */
  volume?: number;
}

/** Combined opportunity score, 0..100. Fit gates: an off-brand trend can
 *  never score above 40 no matter how fast it moves. */
export function opportunityScore(input: OpportunityScoreInput): number {
  const velocityPart = Math.max(0, Math.min(1, input.velocity / 2.5)); // velocity 2.5+ saturates
  const volumePart = input.volume && input.volume > 0 ? Math.min(1, Math.log10(input.volume) / 6) : 0;
  let score = 100 * (0.5 * input.fit + 0.35 * velocityPart + 0.15 * volumePart);
  if (input.fit < 0.15) score = Math.min(score, 40);
  return Math.round(Math.max(0, Math.min(100, score)));
}
