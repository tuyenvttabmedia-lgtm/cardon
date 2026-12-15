import { calculateCustomerPaid } from './payment-fee';
import type { PaymentFeeBearerMode } from './payment-fee-mode';

export type CustomerPriceView = {
  faceValue: number;
  sellPrice: number;
  discountAmount: number;
  /** Customer-facing fee line (0 when absorbed / waived). */
  paymentFee: number;
  /** Estimated gateway settlement fee (always computed; may equal paymentFee when gross-up). */
  estimatedGatewayFee: number;
  totalPayment: number;
  feeBearerMode: PaymentFeeBearerMode;
  /** True when CardOn absorbs fee — UI shows «Miễn phí». */
  paymentFeeWaived: boolean;
};

export function buildCustomerPriceView(params: {
  faceValue: number;
  sellPrice: number;
  percentageFee?: number;
  fixedFee?: number;
  feeBearerMode?: PaymentFeeBearerMode;
}): CustomerPriceView {
  const mode = params.feeBearerMode ?? 'MERCHANT_ABSORBED';
  const discountAmount = Math.max(0, params.faceValue - params.sellPrice);
  const { paymentFee, totalPayment } = calculateCustomerPaid(
    params.sellPrice,
    params.percentageFee ?? 0,
    params.fixedFee ?? 0,
    mode,
  );
  const waived = mode === 'MERCHANT_ABSORBED';

  return {
    faceValue: params.faceValue,
    sellPrice: params.sellPrice,
    discountAmount,
    paymentFee: waived ? 0 : paymentFee,
    estimatedGatewayFee: paymentFee,
    totalPayment,
    feeBearerMode: mode,
    paymentFeeWaived: waived,
  };
}

export function buildCustomerPriceViewFromVariant(
  variant: { faceValue: string; sellPrice: string },
  quantity: number,
  paymentMethod?: { percentageFee: number; fixedFee: number } | null,
  feeBearerMode: PaymentFeeBearerMode = 'MERCHANT_ABSORBED',
): CustomerPriceView {
  const unitFace = parseFloat(variant.faceValue);
  const unitSell = parseFloat(variant.sellPrice);
  return buildCustomerPriceView({
    faceValue: unitFace * quantity,
    sellPrice: unitSell * quantity,
    percentageFee: paymentMethod?.percentageFee,
    fixedFee: paymentMethod?.fixedFee,
    feeBearerMode,
  });
}
