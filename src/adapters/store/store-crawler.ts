import type { StoreProduct } from '../../core/domain/types.js';

/**
 * Store crawler: reads the brand's OWN storefront politely —
 *  - fetches /robots.txt first and honors Disallow rules for our user agent
 *  - extracts products from JSON-LD structured data (schema.org/Product),
 *    the markup stores publish precisely so machines can read it
 *  - identifies itself with an honest User-Agent, one request at a time
 */

export const SGA_USER_AGENT = 'SocialGrowthAgent/0.1 (+https://shopvaulthouse.com; brand-store-reader)';

export class RobotsDisallowedError extends Error {
  constructor(url: string) {
    super(`robots.txt disallows crawling ${url}`);
    this.name = 'RobotsDisallowedError';
  }
}

export function parseRobotsDisallows(robotsTxt: string, userAgent: string = '*'): string[] {
  const rules: string[] = [];
  const groups = robotsTxt.split(/\n\s*\n/);
  for (const group of groups) {
    const lines = group.split('\n').map((l) => l.trim());
    const agents = lines
      .filter((l) => /^user-agent:/i.test(l))
      .map((l) => l.replace(/^user-agent:/i, '').trim().toLowerCase());
    const applies =
      agents.includes('*') || agents.some((a) => userAgent.toLowerCase().includes(a)) || agents.includes('socialgrowthagent');
    if (!applies) continue;
    for (const line of lines) {
      if (/^disallow:/i.test(line)) {
        const path = line.replace(/^disallow:/i, '').trim();
        if (path) rules.push(path);
      }
    }
  }
  return rules;
}

export function isPathAllowed(pathname: string, disallows: string[]): boolean {
  return !disallows.some((rule) => pathname.startsWith(rule));
}

interface JsonLdProduct {
  '@type'?: string;
  name?: string;
  url?: string;
  image?: string | string[];
  category?: string;
  offers?: { price?: number | string; priceCurrency?: string } | Array<{ price?: number | string; priceCurrency?: string }>;
}

function collectProducts(node: unknown, out: JsonLdProduct[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectProducts(item, out);
    return;
  }
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown> & JsonLdProduct;
    if (obj['@type'] === 'Product') out.push(obj);
    if (Array.isArray(obj['@graph'])) collectProducts(obj['@graph'], out);
    if (Array.isArray(obj.itemListElement)) {
      for (const el of obj.itemListElement as Array<Record<string, unknown>>) {
        if (el.item) collectProducts(el.item, out);
      }
    }
  }
}

export function extractJsonLdProducts(html: string, pageUrl: string): StoreProduct[] {
  const blocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const products: StoreProduct[] = [];
  for (const block of blocks) {
    try {
      const parsed: unknown = JSON.parse(block[1]!.trim());
      const found: JsonLdProduct[] = [];
      collectProducts(parsed, found);
      for (const p of found) {
        if (!p.name) continue;
        const offers = Array.isArray(p.offers) ? p.offers[0] : p.offers;
        const price = offers?.price != null ? Number(offers.price) : undefined;
        products.push({
          name: p.name,
          url: p.url ? new URL(p.url, pageUrl).toString() : pageUrl,
          price: price != null && Number.isFinite(price) ? price : undefined,
          currency: offers?.priceCurrency,
          image: Array.isArray(p.image) ? p.image[0] : p.image,
          category: p.category,
        });
      }
    } catch {
      // Malformed JSON-LD block — skip it, keep crawling.
    }
  }
  return products;
}

export class StoreCrawler {
  constructor(private readonly fetchFn: typeof fetch = fetch) {}

  async getDisallows(storeUrl: string): Promise<string[]> {
    const robotsUrl = new URL('/robots.txt', storeUrl).toString();
    try {
      const res = await this.fetchFn(robotsUrl, { headers: { 'User-Agent': SGA_USER_AGENT } });
      if (!res.ok) return [];
      return parseRobotsDisallows(await res.text());
    } catch {
      return []; // No robots.txt reachable → nothing declared disallowed.
    }
  }

  async fetchProducts(storeUrl: string, extraPaths: string[] = []): Promise<StoreProduct[]> {
    const disallows = await this.getDisallows(storeUrl);
    const pages = [storeUrl, ...extraPaths.map((p) => new URL(p, storeUrl).toString())];
    const products: StoreProduct[] = [];
    const seen = new Set<string>();
    for (const page of pages) {
      const pathname = new URL(page).pathname;
      if (!isPathAllowed(pathname, disallows)) {
        if (page === storeUrl) throw new RobotsDisallowedError(page);
        continue;
      }
      const res = await this.fetchFn(page, { headers: { 'User-Agent': SGA_USER_AGENT } });
      if (!res.ok) continue;
      for (const product of extractJsonLdProducts(await res.text(), page)) {
        if (!seen.has(product.url + product.name)) {
          seen.add(product.url + product.name);
          products.push(product);
        }
      }
    }
    return products;
  }
}
