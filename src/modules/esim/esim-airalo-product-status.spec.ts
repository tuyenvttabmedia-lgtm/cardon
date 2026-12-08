import { CatalogProductStatus, ProductVariantStatus } from '@prisma/client';

/**
 * Mirrors EsimAiraloCatalogueService.reconcileEsimProductSaleStatus rule:
 * product sale status follows whether any ACTIVE variant remains.
 */
function nextProductStatus(activeVariantCount: number): CatalogProductStatus {
  return activeVariantCount > 0
    ? CatalogProductStatus.ACTIVE
    : CatalogProductStatus.INACTIVE;
}

describe('eSIM Airalo product sale status reconcile', () => {
  it('keeps product ACTIVE when at least one variant is ACTIVE', () => {
    expect(nextProductStatus(1)).toBe(CatalogProductStatus.ACTIVE);
    expect(nextProductStatus(3)).toBe(CatalogProductStatus.ACTIVE);
  });

  it('sets product INACTIVE when every variant is non-ACTIVE (UAE shell case)', () => {
    expect(nextProductStatus(0)).toBe(CatalogProductStatus.INACTIVE);
  });

  it('does not treat INACTIVE variants as sellable', () => {
    const variants: Array<{ status: ProductVariantStatus }> = [
      { status: ProductVariantStatus.INACTIVE },
      { status: ProductVariantStatus.INACTIVE },
    ];
    const active = variants.filter((v) => v.status === ProductVariantStatus.ACTIVE).length;
    expect(nextProductStatus(active)).toBe(CatalogProductStatus.INACTIVE);
  });
});
