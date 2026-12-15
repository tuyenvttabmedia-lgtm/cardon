/**
 * Retail checkout fee math — keep in sync with API payment-fee.engine.
 * CardOn default absorbs gateway fees; CUSTOMER_GROSS_UP mirrors HPCode.
 */
import type { PaymentFeeBearerMode } from './payment-fee-mode';

export type { PaymentFeeBearerMode } from './payment-fee-mode';

export function computeGatewayFeeOnCharge(
  chargeAmount: number,
  percentageFee: number,
  fixedFee: number,
): number {
  const charge = Math.round(Math.max(0, chargeAmount));
  const fixed = Math.round(Math.max(0, fixedFee));
  const rate = Math.max(0, percentageFee) / 100;
  if (rate >= 1) {
    throw new Error('percentageFee must be less than 100');
  }
  return Math.round(charge * rate) + fixed;
}

export function customerChargeFromGoods(
  goodsAmount: number,
  percentageFee: number,
  fixedFee: number,
): { chargeAmount: number; feeAmount: number } {
  const goods = Math.round(Math.max(0, goodsAmount));
  const fixed = Math.round(Math.max(0, fixedFee));
  const rate = Math.max(0, percentageFee) / 100;
  if (rate >= 1) {
    throw new Error('percentageFee must be less than 100');
  }
  if (goods <= 0) {
    return { chargeAmount: 0, feeAmount: 0 };
  }
  if (rate === 0 && fixed === 0) {
    return { chargeAmount: goods, feeAmount: 0 };
  }

  let chargeAmount = goods;
  for (let i = 0; i < 20; i += 1) {
    const feeAmount = Math.round(chargeAmount * rate) + fixed;
    const next = goods + feeAmount;
    if (next === chargeAmount) {
      return { chargeAmount, feeAmount };
    }
    chargeAmount = next;
  }
  const feeAmount = Math.round(chargeAmount * rate) + fixed;
  return { chargeAmount: goods + feeAmount, feeAmount };
}

export function calculateCustomerPaid(
  sellPrice: number,
  percentageFee: number,
  fixedFee: number,
  mode: PaymentFeeBearerMode = 'MERCHANT_ABSORBED',
): { paymentFee: number; totalPayment: number; mode: PaymentFeeBearerMode } {
  const sell = Math.round(Math.max(0, sellPrice));

  if (mode === 'CUSTOMER_GROSS_UP') {
    const { chargeAmount, feeAmount } = customerChargeFromGoods(
      sell,
      percentageFee,
      fixedFee,
    );
    return { paymentFee: feeAmount, totalPayment: chargeAmount, mode };
  }

  const paymentFee = computeGatewayFeeOnCharge(sell, percentageFee, fixedFee);
  return { paymentFee, totalPayment: sell, mode };
}

export function calculatePaymentFee(
  sellPrice: number,
  percentageFee: number,
  fixedFee: number,
  mode: PaymentFeeBearerMode = 'MERCHANT_ABSORBED',
): number {
  return calculateCustomerPaid(sellPrice, percentageFee, fixedFee, mode).paymentFee;
}

export function calculateProfit(
  customerPaid: number,
  paymentFee: number,
  providerCost: number,
): number {
  return customerPaid - paymentFee - providerCost;
}
