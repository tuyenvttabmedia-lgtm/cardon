import { productCategoryLabel } from './investigation-processing-journal';

type Decimalish = { toString(): string } | string | number | null | undefined;

/** DB row shape for partner PDF — serial ciphertext only; PIN is never selected. */
export type CardDeliveryOrderItemRow = {
  quantity: number;
  unitPrice: Decimalish;
  variant: {
    sku: string;
    name: string;
    type: string;
    faceValue: Decimalish;
    product: { name: string; homeService: string | null } | null;
  } | null;
  cardRecords: Array<{
    id: string;
    encryptedSerial: string;
    providerResponse: unknown;
    status: string;
    createdAt: Date | string;
    firstViewedAt?: Date | string | null;
  }>;
};

/**
 * One delivered card line for MegaPay / bank tra soát PDF.
 * Intentionally has no PIN / card code field.
 */
export type CardDeliveryRow = {
  index: number;
  category: string;
  brandName: string;
  variantName: string;
  sku: string;
  faceValue: string;
  sellPrice: string;
  serial: string;
  expiredAt: string | null;
  status: string;
  issuedAt: string;
  customerViewedAt: string | null;
};

function money(v: Decimalish): string {
  if (v == null) return '';
  return typeof v === 'object' && 'toString' in v ? v.toString() : String(v);
}

function iso(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return typeof v === 'string' ? v : v.toISOString();
}

function readExpiredAt(providerResponse: unknown): string | null {
  if (!providerResponse || typeof providerResponse !== 'object' || Array.isArray(providerResponse)) {
    return null;
  }
  const raw = (providerResponse as Record<string, unknown>).expiredAt;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

const MAX_CARD_ROWS = 80;

/** Build serial/face/type rows. Decrypts serial only — never touches encryptedPin. */
export function buildCardDeliveryRows(
  items: CardDeliveryOrderItemRow[],
  decryptSerial: (payload: string) => string,
): { rows: CardDeliveryRow[]; omitted: number } {
  const rows: CardDeliveryRow[] = [];
  let total = 0;
  for (const item of items) {
    const homeService = item.variant?.product?.homeService ?? null;
    const productType = item.variant?.type ?? null;
    const category = productCategoryLabel({ homeService, productType });
    const brandName = item.variant?.product?.name ?? item.variant?.name ?? '—';
    const variantName = item.variant?.name ?? '—';
    const sku = item.variant?.sku ?? '—';
    const faceValue = money(item.variant?.faceValue);
    const sellPrice = money(item.unitPrice);
    for (const card of item.cardRecords) {
      total += 1;
      if (rows.length >= MAX_CARD_ROWS) continue;
      let serial = '—';
      try {
        serial = decryptSerial(card.encryptedSerial) || '—';
      } catch {
        serial = '(không giải mã được)';
      }
      rows.push({
        index: rows.length + 1,
        category,
        brandName,
        variantName,
        sku,
        faceValue,
        sellPrice,
        serial,
        expiredAt: readExpiredAt(card.providerResponse),
        status: card.status,
        issuedAt: iso(card.createdAt) ?? '—',
        customerViewedAt: iso(card.firstViewedAt),
      });
    }
  }
  return { rows, omitted: Math.max(0, total - rows.length) };
}
