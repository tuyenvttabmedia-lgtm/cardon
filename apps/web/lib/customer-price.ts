import { calculateCustomerPaid } from './payment-fee';
import type { PaymentFeeBearerMode } from './payment-fee-mode';

export type CustomerPriceView = {
  faceValue: number;
  sellPrice: number;
  discountAmount: number;
  /**
   * Soft «Phí dịch vụ / xử lý» when catalog sell > face (margin padding).
   * Not gateway MDR — never written to order paymentFee.
   */
  serviceFeeAmount: number;
  /** Customer-facing gateway fee line (0 when absorbed / waived). */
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
  /** Admin flag (default OFF): show sell−face as soft «Phí dịch vụ». Display only. */
  showServiceFee?: boolean;
}): CustomerPriceView {
  const mode = params.feeBearerMode ?? 'MERCHANT_ABSORBED';
  const face = Math.round(Math.max(0, params.faceValue));
  const sell = Math.round(Math.max(0, params.sellPrice));
  const discountAmount = Math.max(0, face - sell);
  const serviceFeeAmount = params.showServiceFee === true ? Math.max(0, sell - face) : 0;
  const { paymentFee, totalPayment } = calculateCustomerPaid(
    sell,
    params.percentageFee ?? 0,
    params.fixedFee ?? 0,
    mode,
  );
  const waived = mode === 'MERCHANT_ABSORBED';

  return {
    faceValue: face,
    sellPrice: sell,
    discountAmount,
    serviceFeeAmount,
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
  showServiceFee = false,
): CustomerPriceView {
  const unitFace = parseFloat(variant.faceValue);
  const unitSell = parseFloat(variant.sellPrice);
  return buildCustomerPriceView({
    faceValue: unitFace * quantity,
    sellPrice: unitSell * quantity,
    percentageFee: paymentMethod?.percentageFee,
    fixedFee: paymentMethod?.fixedFee,
    feeBearerMode,
    showServiceFee,
  });
}
