import {
  InvestigationChannel,
  InvestigationReconcileFieldStatus,
  PaymentGatewayCode,
} from '@prisma/client';
import {
  buildProcessingJournal,
  productCategoryLabel,
} from './investigation-processing-journal';
import { RECONCILE_FIELD_KEYS, type ReconcileFieldKey } from './investigation.constants';
import { readMegapayMerchantTrxId, readMegapayTransactionId } from './megapay-ids';

type Decimalish = { toString(): string } | string | number | null | undefined;

export type SnapshotPayment = {
  id: string;
  paymentReference: string;
  gateway: PaymentGatewayCode | string;
  gatewayTransactionId: string | null;
  bankTransactionId: string | null;
  bankReference: string | null;
  amount: Decimalish;
  currency: string | null;
  status: string;
  paidAt: Date | string | null;
  methodCode: string | null;
  gatewayResponse?: unknown;
};

export type SnapshotOrder = {
  id: string;
  orderCode: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  totalAmount: Decimalish;
  customerPaid: Decimalish;
  sellAmount: Decimalish;
  channel: string;
  guestEmail: string | null;
  guestPhone?: string | null;
  isGuestOrder?: boolean;
  clientTrace?: unknown;
  user?: {
    id: string;
    email: string | null;
    fullName: string | null;
    phone: string | null;
  } | null;
  paymentGateway: string | null;
  paymentMethodCode: string | null;
  createdAt: Date | string;
  updatedAt?: Date | string | null;
  orderItems?: Array<{
    quantity: number;
    unitPrice: Decimalish;
    variant: {
      sku: string;
      name: string;
      type: string;
      product: { name: string; homeService: string | null } | null;
    } | null;
    cardRecords?: Array<{
      status: string;
      createdAt: Date | string;
      firstViewedAt?: Date | string | null;
      pinFirstViewedAt?: Date | string | null;
    }>;
  }>;
  orderEvents?: Array<{
    eventType: string;
    message?: string | null;
    createdAt: Date | string;
  }>;
  providerTransactions?: Array<{
    id: string;
    requestId: string;
    status: string;
    action: string;
    providerTransactionId: string | null;
    providerReference: string | null;
    createdAt: Date | string;
    provider?: { code: string; name: string } | null;
  }>;
};

function readClientTrace(raw: unknown): {
  customerId: string | null;
  customerEmail: string | null;
  phone: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  locale: string | null;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      customerId: null,
      customerEmail: null,
      phone: null,
      ipAddress: null,
      userAgent: null,
      locale: null,
    };
  }
  const t = raw as Record<string, unknown>;
  const str = (key: string) => {
    const v = t[key];
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  };
  return {
    customerId: str('customerId'),
    customerEmail: str('customerEmail'),
    phone: str('phone'),
    ipAddress: str('ipAddress'),
    userAgent: str('userAgent'),
    locale: str('locale'),
  };
}

/** Customer/account facts for partner PDF — no secrets. */
export function buildCustomerAccount(order: SnapshotOrder) {
  const trace = readClientTrace(order.clientTrace);
  const email =
    order.guestEmail?.trim() ||
    order.user?.email?.trim() ||
    trace.customerEmail ||
    null;
  const phone =
    order.guestPhone?.trim() || order.user?.phone?.trim() || trace.phone || null;
  const fullName = order.user?.fullName?.trim() || null;
  const registered = Boolean(order.user?.id) && order.isGuestOrder !== true;
  return {
    email,
    fullName,
    phone,
    ipAddress: trace.ipAddress,
    userAgent: trace.userAgent,
    locale: trace.locale,
    accountType: registered ? 'REGISTERED' : 'GUEST',
    userId: order.user?.id ?? trace.customerId,
  };
}

function money(v: Decimalish): string {
  if (v == null) return '';
  return typeof v === 'object' && 'toString' in v ? v.toString() : String(v);
}

function iso(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return typeof v === 'string' ? v : v.toISOString();
}

/** Redact secrets from gateway response — keep identifiers only. */
export function sanitizeGatewayResponse(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const src = raw as Record<string, unknown>;
  const keep = [
    'resultCode',
    'resultMsg',
    'resultCd',
    'transId',
    'transactionId',
    'merTrxId',
    'trxId',
    'trxDt',
    'trxTm',
    'amount',
    'currency',
    'payType',
    'status',
    'bankCode',
    'bankId',
  ];
  const out: Record<string, unknown> = {};
  for (const key of keep) {
    if (src[key] !== undefined) out[key] = src[key];
  }
  return out;
}

export function buildCaseSnapshot(input: {
  caseCode: string;
  channel: InvestigationChannel;
  counterpartyName: string;
  counterpartyRequestCode: string;
  reason: string;
  order: SnapshotOrder;
  payment: SnapshotPayment;
}) {
  const items = (input.order.orderItems ?? []).map((it) => {
    const homeService = it.variant?.product?.homeService ?? null;
    const productType = it.variant?.type ?? null;
    return {
      sku: it.variant?.sku ?? null,
      name: it.variant?.name ?? it.variant?.product?.name ?? null,
      productType,
      homeService,
      categoryLabel: productCategoryLabel({ homeService, productType }),
      quantity: it.quantity,
      unitPrice: money(it.unitPrice),
      cardsIssued: (it.cardRecords ?? []).length,
    };
  });

  const providers = (input.order.providerTransactions ?? []).map((pt) => ({
    id: pt.id,
    requestId: pt.requestId,
    status: pt.status,
    action: pt.action,
    providerCode: pt.provider?.code ?? null,
    providerName: pt.provider?.name ?? null,
    providerTransactionId: pt.providerTransactionId,
    providerReference: pt.providerReference,
    createdAt: iso(pt.createdAt),
  }));

  const journal = buildProcessingJournal({
    orderCode: input.order.orderCode,
    createdAt: input.order.createdAt,
    updatedAt: input.order.updatedAt,
    paymentStatus: input.order.paymentStatus,
    fulfillmentStatus: input.order.fulfillmentStatus,
    paidAt: input.payment.paidAt,
    orderEvents: input.order.orderEvents,
    providerTransactions: (input.order.providerTransactions ?? []).map((pt) => ({
      status: pt.status,
      action: pt.action,
      providerName: pt.provider?.name ?? null,
      providerCode: pt.provider?.code ?? null,
      createdAt: pt.createdAt,
    })),
    items: (input.order.orderItems ?? []).map((it) => ({
      quantity: it.quantity,
      variantType: it.variant?.type ?? null,
      homeService: it.variant?.product?.homeService ?? null,
      name: it.variant?.name ?? it.variant?.product?.name ?? null,
      cardRecords: it.cardRecords,
    })),
  });

  const customer = buildCustomerAccount(input.order);

  return {
    generatedAt: new Date().toISOString(),
    caseCode: input.caseCode,
    channel: input.channel,
    counterpartyName: input.counterpartyName,
    counterpartyRequestCode: input.counterpartyRequestCode,
    reason: input.reason,
    purpose:
      'Xác nhận đơn hàng CardOn đã thanh toán và đã giao sản phẩm thẻ điện tử; sản phẩm số đã phát hành nên không thể thu hồi.',
    customer,
    order: {
      id: input.order.id,
      orderCode: input.order.orderCode,
      paymentStatus: input.order.paymentStatus,
      fulfillmentStatus: input.order.fulfillmentStatus,
      totalAmount: money(input.order.totalAmount),
      customerPaid: money(input.order.customerPaid),
      sellAmount: money(input.order.sellAmount),
      channel: input.order.channel,
      guestEmail: customer.email,
      guestPhone: customer.phone,
      paymentGateway: input.order.paymentGateway,
      paymentMethodCode: input.order.paymentMethodCode,
      createdAt: iso(input.order.createdAt),
      items,
      delivered: journal.delivered,
      cardsIssued: journal.cardsIssued,
      productSummary: journal.productSummary,
      processingJournal: journal.events,
      // Facts only — never claim "delivered / non-refundable" from payment alone.
      providerAttempts: providers,
    },
    payment: {
      id: input.payment.id,
      paymentReference: input.payment.paymentReference,
      /** MegaPay Merchant trx Id */
      merchantTrxId: readMegapayMerchantTrxId(input.payment),
      gateway: input.payment.gateway,
      gatewayTransactionId:
        input.payment.gatewayTransactionId ?? readMegapayTransactionId(input.payment),
      /** MegaPay Transaction ID (trxId) */
      megapayTransactionId: readMegapayTransactionId(input.payment),
      bankTransactionId: input.payment.bankTransactionId,
      bankReference: input.payment.bankReference,
      amount: money(input.payment.amount),
      currency: input.payment.currency ?? 'VND',
      status: input.payment.status,
      paidAt: iso(input.payment.paidAt),
      methodCode: input.payment.methodCode,
      gatewayEvidence: sanitizeGatewayResponse(input.payment.gatewayResponse),
    },
    policyNotes: {
      paymentVsFulfillment:
        'Payment success does not equal delivery success. Fulfillment is tracked separately.',
      secretsExcluded: 'Card PIN, eSIM QR/activation credentials and gateway secrets are excluded.',
      nonRefundableDigital:
        'Digital card / topup products already issued cannot be recalled or reversed by CardOn.',
    },
  };
}

function compareStatus(
  cardon: string | null,
  gateway: string | null,
  bank: string | null,
  opts: { bankApplicable: boolean; gatewayApplicable?: boolean },
): InvestigationReconcileFieldStatus {
  if (opts.gatewayApplicable === false) {
    return InvestigationReconcileFieldStatus.NOT_APPLICABLE;
  }
  if (!cardon && !gateway) return InvestigationReconcileFieldStatus.MISSING;
  if (!cardon || !gateway) return InvestigationReconcileFieldStatus.MISSING;
  if (cardon === gateway) {
    if (!opts.bankApplicable) return InvestigationReconcileFieldStatus.MATCHED;
    if (!bank) return InvestigationReconcileFieldStatus.NEEDS_REVIEW;
    return bank === cardon
      ? InvestigationReconcileFieldStatus.MATCHED
      : InvestigationReconcileFieldStatus.MISMATCHED;
  }
  return InvestigationReconcileFieldStatus.MISMATCHED;
}

export function seedReconcileRows(input: {
  channel: InvestigationChannel;
  order: SnapshotOrder;
  payment: SnapshotPayment;
  bankValues?: Partial<Record<ReconcileFieldKey, string | null>>;
  computedAt?: Date;
}) {
  const bankApplicable = input.channel === InvestigationChannel.BANK_TRANSFER;
  const gatewayLabel =
    input.payment.gateway === PaymentGatewayCode.MEGAPAY
      ? 'MegaPay'
      : String(input.payment.gateway);
  const bank = input.bankValues ?? {};
  const amount = money(input.payment.amount);
  const paidAt = iso(input.payment.paidAt);
  const merchantTrxId = readMegapayMerchantTrxId(input.payment);
  const megapayTrxId = readMegapayTransactionId(input.payment);

  const values: Record<
    ReconcileFieldKey,
    { cardon: string | null; gateway: string | null; bank: string | null; gatewayApplicable?: boolean }
  > = {
    order_code: {
      cardon: input.order.orderCode,
      gateway: null,
      bank: bank.order_code ?? null,
      gatewayApplicable: false,
    },
    payment_reference: {
      cardon: merchantTrxId ?? input.payment.paymentReference,
      gateway: merchantTrxId ?? input.payment.paymentReference,
      bank: bank.payment_reference ?? null,
    },
    gateway_transaction_id: {
      cardon: megapayTrxId ?? input.payment.gatewayTransactionId,
      gateway: megapayTrxId ?? input.payment.gatewayTransactionId,
      bank: bank.gateway_transaction_id ?? null,
    },
    bank_reference: {
      cardon: input.payment.bankReference ?? input.payment.bankTransactionId,
      gateway: input.payment.bankReference ?? input.payment.bankTransactionId,
      bank: bank.bank_reference ?? null,
    },
    amount: {
      cardon: amount,
      gateway: amount,
      bank: bank.amount ?? null,
    },
    paid_at: {
      cardon: paidAt,
      gateway: paidAt,
      bank: bank.paid_at ?? null,
    },
    payment_status: {
      cardon: input.order.paymentStatus,
      gateway: input.payment.status,
      bank: bank.payment_status ?? null,
    },
    fulfillment_status: {
      cardon: input.order.fulfillmentStatus,
      gateway: null,
      bank: bank.fulfillment_status ?? null,
      gatewayApplicable: false,
    },
    transfer_memo: {
      cardon: `CardOn ${input.order.orderCode}`,
      gateway: null,
      bank: bank.transfer_memo ?? null,
      gatewayApplicable: input.channel === InvestigationChannel.BANK_TRANSFER,
    },
  };

  return RECONCILE_FIELD_KEYS.map((fieldKey) => {
    const row = values[fieldKey];
    let status: InvestigationReconcileFieldStatus;
    if (row.gatewayApplicable === false && !bankApplicable) {
      status =
        row.cardon != null && row.cardon !== ''
          ? InvestigationReconcileFieldStatus.MATCHED
          : InvestigationReconcileFieldStatus.MISSING;
      if (fieldKey === 'order_code' || fieldKey === 'fulfillment_status') {
        status =
          row.cardon != null && row.cardon !== ''
            ? InvestigationReconcileFieldStatus.NEEDS_REVIEW
            : InvestigationReconcileFieldStatus.MISSING;
      }
    } else if (row.gatewayApplicable === false) {
      status = compareStatus(row.cardon, row.cardon, row.bank, {
        bankApplicable: true,
        gatewayApplicable: true,
      });
    } else {
      status = compareStatus(row.cardon, row.gateway, row.bank, {
        bankApplicable,
        gatewayApplicable: row.gatewayApplicable,
      });
    }

    return {
      fieldKey,
      cardonValue: row.cardon,
      gatewayValue: row.gatewayApplicable === false ? null : row.gateway,
      bankValue: bankApplicable ? row.bank : null,
      status,
      cardonSource: 'CardOn',
      gatewaySource: row.gatewayApplicable === false ? null : gatewayLabel,
      bankSource: bankApplicable ? 'Bank statement' : null,
      computedAt: input.computedAt ?? new Date(),
    };
  });
}
