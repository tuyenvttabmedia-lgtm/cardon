export type PaymentFeeBearerMode = 'MERCHANT_ABSORBED' | 'CUSTOMER_GROSS_UP';

export function parsePaymentFeeBearerMode(value: unknown): PaymentFeeBearerMode {
  return value === 'CUSTOMER_GROSS_UP' ? 'CUSTOMER_GROSS_UP' : 'MERCHANT_ABSORBED';
}
