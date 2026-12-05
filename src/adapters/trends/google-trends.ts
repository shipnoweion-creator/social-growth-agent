import { XMLParser } from 'fast-xml-parser';
import type { TrendSignal } from '../../core/domain/types.js';
import type { TrendSource } from './interface.js';

interface TrendsItem {
  title?: string;
  'ht:approx_traffic'?: string;
  link?: string;
}
interface TrendsDoc {
  rss?: { channel?: { item?: TrendsItem | TrendsItem[] } };
}

function parseTraffic(raw?: string): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw.replace(/[^0-9]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Google Trends public RSS (trending searches by geo). Public feed, no key. */
export class GoogleTrendsSource implements TrendSource {
  readonly id = 'google-trends' as const;
  private readonly parser = new XMLParser({ ignoreAttributes: false });

  constructor(
    private readonly geo: string = 'US',
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async fetchTrends(): Promise<TrendSignal[]> {
    const url = `https://trends.google.com/trending/rss?geo=${encodeURIComponent(this.geo)}`;
    const res = await this.fetchFn(url, { headers: { 'User-Agent': 'SocialGrowthAgent/0.1 (+rss-reader)' } });
    if (!res.ok) return [];
    const doc = this.parser.parse(await res.text()) as TrendsDoc;
    const items = doc.rss?.channel?.item;
    if (!items) return [];
    const now = new Date();
    return (Array.isArray(items) ? items : [items])
      .filter((i) => i.title)
      .map((i) => ({
        source: this.id,
        topic: String(i.title).trim(),
        volume: parseTraffic(i['ht:approx_traffic']),
        url: i.link,
        observedAt: now,
      }));
  }
}
