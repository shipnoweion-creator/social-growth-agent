import { eq } from 'drizzle-orm';
import { StoreCrawler } from '../../adapters/store/store-crawler.js';
import { tokenize } from '../domain/scoring.js';
import { brandProfiles } from '../storage/schema.js';
import type { AppContext } from './context.js';

export interface BrandAnalysis {
  profileId: number;
  name: string;
  productCount: number;
  keywords: string[];
}

/**
 * Brand analyzer: reads the brand's own storefront (robots.txt-compliant,
 * JSON-LD only) and distills a brand profile — product names plus the
 * keyword vocabulary used for brand-fit scoring.
 */
export class BrandAnalyzer {
  constructor(
    private readonly ctx: AppContext,
    private readonly crawler: StoreCrawler = new StoreCrawler(),
  ) {}

  async analyze(): Promise<BrandAnalysis> {
    const { config } = this.ctx.loaded;
    const products = await this.crawler.fetchProducts(config.brand.storeUrl);
    const productNames = products.map((p) => p.name);

    const freq = new Map<string, number>();
    for (const name of productNames) {
      for (const token of tokenize(name)) freq.set(token, (freq.get(token) ?? 0) + 1);
    }
    const derived = [...freq.entries()]
      .filter(([, n]) => n >= 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([token]) => token);
    const keywords = [...new Set([...config.brand.keywords, ...derived])];

    const now = Date.now();
    const existing = this.ctx.db
      .select()
      .from(brandProfiles)
      .where(eq(brandProfiles.storeUrl, config.brand.storeUrl))
      .get();
    let profileId: number;
    if (existing) {
      this.ctx.db
        .update(brandProfiles)
        .set({
          name: config.brand.name,
          tone: config.brand.tone,
          keywordsJson: JSON.stringify(keywords),
          productNamesJson: JSON.stringify(productNames),
          updatedAt: now,
        })
        .where(eq(brandProfiles.id, existing.id))
        .run();
      profileId = existing.id;
    } else {
      const inserted = this.ctx.db
        .insert(brandProfiles)
        .values({
          name: config.brand.name,
          storeUrl: config.brand.storeUrl,
          tone: config.brand.tone,
          keywordsJson: JSON.stringify(keywords),
          productNamesJson: JSON.stringify(productNames),
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: brandProfiles.id })
        .get();
      profileId = inserted.id;
    }

    this.ctx.audit.record({
      actor: 'brand-analyzer',
      action: 'brand.analyzed',
      entityType: 'brand_profile',
      entityId: profileId,
      detail: { productCount: productNames.length, keywordCount: keywords.length },
    });
    return { profileId, name: config.brand.name, productCount: productNames.length, keywords };
  }
}
