import { describe, expect, it } from 'vitest';
import { articleHubCtaForCategory } from './seo-pillar-guides';

describe('seo pillar guides', () => {
  it('maps phone category to phone hub', () => {
    expect(articleHubCtaForCategory('the-dien-thoai').hubHref).toBe('/the-dien-thoai');
  });
});
