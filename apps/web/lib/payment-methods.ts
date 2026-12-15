import type { PaymentGatewayCode } from '@/types/api';

export type PublicPaymentMethod = {
  methodCode: string;
  displayName: string;
  description: string;
  iconUrl: string | null;
  logoUrl: string | null;
  enabled: boolean;
  /** eSIM VN MegaPay arm — independent of retail `enabled`. */
  esimEnabled?: boolean;
  percentageFee: number;
  fixedFee: number;
  gatewayCode: PaymentGatewayCode;
};

const METHOD_ICONS: Record<string, string> = {
  VIETQR: '🏦',
  NAPAS_247: '🔷',
  DEPOSIT_CODE: '🏦',
  ZALOPAY: '👛',
  VNPAYQR: '📱',
  ATM: '🏦',
  VISA: '📱',
  WALLET: '👛',
};

export function methodIcon(methodCode: string): string {
  return METHOD_ICONS[methodCode.toUpperCase()] ?? '💳';
}

/**
 * Retail checkout fee hint. Absorbed mode → null (UI shows «Miễn phí»).
 * Gross-up mode → short label; exact VND comes from CustomerPriceBreakdown.
 */
export function formatPaymentFeeHint(
  percentageFee: number,
  fixedFee: number,
  feeBearerMode: 'MERCHANT_ABSORBED' | 'CUSTOMER_GROSS_UP' = 'MERCHANT_ABSORBED',
): string | null {
  if (feeBearerMode !== 'CUSTOMER_GROSS_UP') return null;
  if (percentageFee <= 0 && fixedFee <= 0) return null;
  const parts: string[] = [];
  if (percentageFee > 0) parts.push(`${percentageFee}%`);
  if (fixedFee > 0) parts.push(`${fixedFee.toLocaleString('vi-VN')}đ`);
  return parts.length ? `Phí giao dịch ${parts.join(' + ')}` : null;
}

export function enabledMethods(methods: PublicPaymentMethod[]): PublicPaymentMethod[] {
  return methods.filter((m) => m.enabled);
}

export function findPaymentMethod(
  methods: PublicPaymentMethod[],
  methodCode: string | null,
): PublicPaymentMethod | null {
  if (!methodCode) return null;
  const normalized = methodCode.toUpperCase();
  return methods.find((m) => m.methodCode.toUpperCase() === normalized && m.enabled) ?? null;
}

export function methodGateway(method: PublicPaymentMethod): PaymentGatewayCode {
  return method.gatewayCode;
}

/** @deprecated use method.gatewayCode */
export function publicCodeToGateway(code: string): PaymentGatewayCode | null {
  if (code === 'PAYPAL') return 'PAYPAL';
  if (code === 'BANK_QR' || code.startsWith('SEPAY') || code === 'VIETQR' || code === 'NAPAS_247') {
    return 'SEPAY';
  }
  if (
    code === 'BANK_GATEWAY' ||
    code.startsWith('MEGAPAY') ||
    code === 'ATM' ||
    code === 'VISA' ||
    code === 'WALLET' ||
    code === 'ZALOPAY' ||
    code === 'DEPOSIT_CODE' ||
    code === 'VNPAYQR'
  ) {
    return 'MEGAPAY';
  }
  return null;
}
