import {
  productStatusFromActiveVariantCount,
  variantShouldBeOnSale,
} from './esim-catalogue.rules';

describe('eSIM Airalo hourly sale invariants', () => {
  it('only PUBLISHED packages keep variants on sale', () => {
    expect(variantShouldBeOnSale('PUBLISHED')).toBe(true);
    for (const lifecycle of ['IMPORTED', 'MAPPED', 'REVIEW_REQUIRED', 'INACTIVE'] as const) {
      expect(variantShouldBeOnSale(lifecycle)).toBe(false);
    }
  });

  it('product sale status follows active variant count (no ACTIVE shell)', () => {
    expect(productStatusFromActiveVariantCount(0)).toBe('INACTIVE');
    expect(productStatusFromActiveVariantCount(1)).toBe('ACTIVE');
  });
});
