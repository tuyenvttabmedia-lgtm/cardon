/**
 * MegaPay investigation identifiers (as used by MegaPay ops / chargeback desk):
 * - Merchant trx Id  = CardOn paymentReference (merTrxId, e.g. PAY-…)
 * - Transaction ID   = MegaPay trxId (often only in gateway_response.trxId; column may be empty)
 */

export function readMegapayMerchantTrxId(payment: {
  paymentReference?: string | null;
  gatewayResponse?: unknown;
}): string | null {
  const fromRef = payment.paymentReference?.trim();
  if (fromRef) return fromRef;
  const raw = asRecord(payment.gatewayResponse);
  const mer = firstString(raw, ['merTrxId', 'MerTrxId', 'merchantTrxId']);
  return mer;
}

export function readMegapayTransactionId(payment: {
  gatewayTransactionId?: string | null;
  gatewayResponse?: unknown;
}): string | null {
  const fromCol = payment.gatewayTransactionId?.trim();
  if (fromCol) return fromCol;
  const raw = asRecord(payment.gatewayResponse);
  return firstString(raw, ['trxId', 'TrxId', 'transId', 'TransId', 'transactionId', 'gatewayTransactionId']);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function firstString(raw: Record<string, unknown> | null, keys: string[]): string | null {
  if (!raw) return null;
  for (const key of keys) {
    const v = raw[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return null;
}
