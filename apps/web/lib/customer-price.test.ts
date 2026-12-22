import { describe, expect, it } from 'vitest';
import { buildCustomerPriceView } from './customer-price';
import { denomSellPriceLabelForList } from './denom-list-price';

describe('buildCustomerPriceView service fee (sell > face)', () => {
  it('marks sell−face as serviceFee; absorb keeps gateway fee waived', () => {
    const view = buildCustomerPriceView({
      faceValue: 100_000,
      sellPrice: 100_500,
      percentageFee: 0.77,
      fixedFee: 0,
      feeBearerMode: 'MERCHANT_ABSORBED',
      showServiceFee: true,
    });
    expect(view.serviceFeeAmount).toBe(500);
    expect(view.discountAmount).toBe(0);
    expect(view.paymentFee).toBe(0);
    expect(view.paymentFeeWaived).toBe(true);
    expect(view.totalPayment).toBe(100_500);
    expect(view.estimatedGatewayFee).toBeGreaterThan(0);
  });

  it('flag OFF (default) hides service fee but total stays the same', () => {
    const view = buildCustomerPriceView({
      faceValue: 100_000,
      sellPrice: 100_500,
      feeBearerMode: 'MERCHANT_ABSORBED',
    });
    expect(view.serviceFeeAmount).toBe(0);
    expect(view.sellPrice).toBe(100_500);
    expect(view.totalPayment).toBe(100_500);
    expect(view.paymentFeeWaived).toBe(true);
  });

  it('discount path has no service fee', () => {
    const view = buildCustomerPriceView({
      faceValue: 100_000,
      sellPrice: 99_500,
      feeBearerMode: 'MERCHANT_ABSORBED',
    });
    expect(view.discountAmount).toBe(500);
    expect(view.serviceFeeAmount).toBe(0);
    expect(view.totalPayment).toBe(99_500);
  });
});

describe('denomSellPriceLabelForList', () => {
  const fmt = (n: number) => `${n}`;

  it('lists face as Giá bán when sell >= face (markup or par)', () => {
    expect(denomSellPriceLabelForList(100_000, 100_500, fmt)).toBe('100000');
    expect(denomSellPriceLabelForList(100_000, 100_000, fmt)).toBe('100000');
  });

  it('lists real sell when discounted', () => {
    expect(denomSellPriceLabelForList(100_000, 99_500, fmt)).toBe('99500');
  });
});
