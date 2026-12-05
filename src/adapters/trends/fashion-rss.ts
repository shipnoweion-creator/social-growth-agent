import { XMLParser } from 'fast-xml-parser';
import type { TrendSignal } from '../../core/domain/types.js';
import type { TrendSource } from './interface.js';

interface RssItem {
  title?: string;
  link?: string;
}
interface RssDoc {
  rss?: { channel?: { item?: RssItem | RssItem[] } };
  feed?: { entry?: Array<{ title?: string | { '#text'?: string }; link?: Array<{ '@_href'?: string }> | { '@_href'?: string } }> };
}

/** Public fashion RSS/Atom feeds (Vogue, Hypebeast, Highsnobiety, …).
 *  Headlines become trend topics; no login, no scraping — just the feeds
 *  the publishers syndicate on purpose. */
export class FashionRssSource implements TrendSource {
  readonly id = 'fashion-rss' as const;
  private readonly parser = new XMLParser({ ignoreAttributes: false });

  constructor(
    private readonly feedUrls: string[],
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async fetchTrends(): Promise<TrendSignal[]> {
    const signals: TrendSignal[] = [];
    const now = new Date();
    for (const url of this.feedUrls) {
      try {
        const res = await this.fetchFn(url, { headers: { 'User-Agent': 'SocialGrowthAgent/0.1 (+rss-reader)' } });
        if (!res.ok) continue;
        const doc = this.parser.parse(await res.text()) as RssDoc;
        const rssItems = doc.rss?.channel?.item;
        if (rssItems) {
          for (const item of Array.isArray(rssItems) ? rssItems : [rssItems]) {
            if (item.title) signals.push({ source: this.id, topic: String(item.title).trim(), url: item.link, observedAt: now });
          }
          continue;
        }
        const entries = doc.feed?.entry ?? [];
        for (const entry of entries) {
          const title = typeof entry.title === 'string' ? entry.title : entry.title?.['#text'];
          if (title) signals.push({ source: this.id, topic: title.trim(), observedAt: now });
        }
      } catch {
        // A dead feed must never kill the run — skip it.
      }
    }
    return signals;
  }
}
