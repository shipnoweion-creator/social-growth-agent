import { describe, expect, it } from 'vitest';
import { extractJsonLdProducts, isPathAllowed, parseRobotsDisallows } from '../../src/adapters/store/store-crawler.js';

describe('robots.txt handling', () => {
  it('parses Disallow rules for the wildcard group', () => {
    const rules = parseRobotsDisallows('User-agent: *\nDisallow: /admin/\nDisallow: /checkout\n\nUser-agent: otherbot\nDisallow: /x\n');
    expect(rules).toContain('/admin/');
    expect(rules).toContain('/checkout');
    expect(rules).not.toContain('/x');
  });
  it('checks paths against the rules', () => {
    expect(isPathAllowed('/products/hoodie', ['/admin/'])).toBe(true);
    expect(isPathAllowed('/admin/panel', ['/admin/'])).toBe(false);
  });
});

describe('JSON-LD product extraction', () => {
  it('extracts schema.org Product entries', () => {
    const html = `<html><head>
      <script type="application/ld+json">
      {"@context":"https://schema.org","@type":"Product","name":"Heavyweight Hoodie — Black",
       "url":"/products/hoodie","image":"https://example.com/hoodie.jpg",
       "offers":{"@type":"Offer","price":"89.99","priceCurrency":"USD"}}
      </script></head><body></body></html>`;
    const products = extractJsonLdProducts(html, 'https://shopvaulthouse.com/');
    expect(products).toHaveLength(1);
    expect(products[0]!.name).toBe('Heavyweight Hoodie — Black');
    expect(products[0]!.price).toBe(89.99);
    expect(products[0]!.currency).toBe('USD');
    expect(products[0]!.url).toBe('https://shopvaulthouse.com/products/hoodie');
  });
  it('ignores malformed JSON-LD blocks', () => {
    const html = `<script type="application/ld+json">{not json</script>`;
    expect(extractJsonLdProducts(html, 'https://example.com/')).toEqual([]);
  });
});
