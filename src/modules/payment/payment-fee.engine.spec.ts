import {
  calculateCustomerPaid,
  calculatePaymentFee,
  calculateProfit,
  computeGatewayFeeOnCharge,
  customerChargeFromGoods,
} from './entities/payment-fee.engine';

describe('payment-fee.engine (merchant-absorbed)', () => {
  it('SePay VA QR — fixed 300đ absorbed; customer pays sell only', () => {
    expect(calculatePaymentFee(99_000, 0, 300)).toBe(300);
    expect(calculateCustomerPaid(99_000, 0, 300)).toEqual({
      paymentFee: 300,
      totalPayment: 99_000,
      mode: 'MERCHANT_ABSORBED',
    });
  });

  it('SePay Napas QR — 0.3% of charged sell (absorbed)', () => {
    expect(calculatePaymentFee(99_000, 0.3, 0)).toBe(297);
    expect(calculateCustomerPaid(99_000, 0.3, 0)).toEqual({
      paymentFee: 297,
      totalPayment: 99_000,
      mode: 'MERCHANT_ABSORBED',
    });
  });

  it('MegaPay VietQR / VNPAYQR — 0.77% of sell; customer pays sell', () => {
    const { paymentFee, totalPayment } = calculateCustomerPaid(99_000, 0.77, 0);
    expect(paymentFee).toBe(762);
    expect(totalPayment).toBe(99_000);
    expect(Math.round(totalPayment * 0.0077)).toBe(762);
  });

  it('MegaPay Visa — 2.2% + 2200đ absorbed', () => {
    expect(calculatePaymentFee(99_000, 2.2, 2200)).toBe(4378);
    expect(calculateCustomerPaid(99_000, 2.2, 2200)).toEqual({
      paymentFee: 4378,
      totalPayment: 99_000,
      mode: 'MERCHANT_ABSORBED',
    });
  });

  it('DATA package — 14.100đ sell, 0.3% absorbed', () => {
    expect(calculatePaymentFee(14_100, 0.3, 0)).toBe(42);
    expect(calculateCustomerPaid(14_100, 0.3, 0)).toEqual({
      paymentFee: 42,
      totalPayment: 14_100,
      mode: 'MERCHANT_ABSORBED',
    });
  });

  it('profit = customerPaid - fee - providerCost', () => {
    expect(calculateProfit(99_000, 300, 97_500)).toBe(1200);
  });
});

describe('payment-fee.engine (customer gross-up)', () => {
  it('1% only — charge = round(goods / 0.99); MDR on charge = fee', () => {
    const { chargeAmount, feeAmount } = customerChargeFromGoods(1_000_000, 1, 0);
    expect(chargeAmount).toBe(1_010_101);
    expect(feeAmount).toBe(10_101);
    expect(computeGatewayFeeOnCharge(chargeAmount, 1, 0)).toBe(feeAmount);
    expect(chargeAmount - feeAmount).toBe(1_000_000);
  });

  it('MegaPay 0.77% gross-up on 99.000 — customer pays more than sell', () => {
    const result = calculateCustomerPaid(99_000, 0.77, 0, 'CUSTOMER_GROSS_UP');
    expect(result.mode).toBe('CUSTOMER_GROSS_UP');
    expect(result.totalPayment).toBeGreaterThan(99_000);
    expect(result.paymentFee).toBe(result.totalPayment - 99_000);
    expect(computeGatewayFeeOnCharge(result.totalPayment, 0.77, 0)).toBe(result.paymentFee);
  });

  it('SePay fixed 300đ gross-up — charge = sell + 300', () => {
    expect(calculateCustomerPaid(99_000, 0, 300, 'CUSTOMER_GROSS_UP')).toEqual({
      paymentFee: 300,
      totalPayment: 99_300,
      mode: 'CUSTOMER_GROSS_UP',
    });
  });

  it('percent + fixed converges (Visa-like 2.2% + 2200)', () => {
    const result = calculateCustomerPaid(99_000, 2.2, 2200, 'CUSTOMER_GROSS_UP');
    expect(result.totalPayment).toBe(99_000 + result.paymentFee);
    expect(computeGatewayFeeOnCharge(result.totalPayment, 2.2, 2200)).toBe(result.paymentFee);
  });

  it('zero rates — same as sell', () => {
    expect(calculateCustomerPaid(50_000, 0, 0, 'CUSTOMER_GROSS_UP')).toEqual({
      paymentFee: 0,
      totalPayment: 50_000,
      mode: 'CUSTOMER_GROSS_UP',
    });
  });

  it('profit with pass-through fee ≈ sell − providerCost', () => {
    const { totalPayment, paymentFee } = calculateCustomerPaid(
      99_000,
      0.77,
      0,
      'CUSTOMER_GROSS_UP',
    );
    expect(calculateProfit(totalPayment, paymentFee, 97_500)).toBe(99_000 - 97_500);
  });
});
