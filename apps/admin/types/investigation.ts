export type InvestigationStatus =
  | 'DRAFT'
  | 'OPEN'
  | 'WAITING_DOCUMENTS'
  | 'READY_FOR_SEND'
  | 'SENT'
  | 'WAITING_RESPONSE'
  | 'COMPLETED'
  | 'CANCELLED';

export type InvestigationChannel = 'MEGAPAY' | 'BANK_TRANSFER';

export type InvestigationListItem = {
  id: string;
  code: string;
  status: InvestigationStatus;
  channel: InvestigationChannel;
  counterpartyName: string;
  counterpartyRequestCode: string;
  reason: string;
  createdAt: string;
  openedAt: string | null;
  caseOrders: Array<{
    order: { id: string; orderCode: string };
    payment: {
      id: string;
      paymentReference: string;
      gateway: string;
      amount: string;
      status: string;
    };
  }>;
  createdBy?: { id: string; email: string; fullName: string | null };
  _count?: { reportVersions: number; sendRecords: number };
};

export type InvestigationLookupPayment = {
  id: string;
  paymentReference: string;
  gateway: string;
  gatewayTransactionId: string | null;
  bankReference: string | null;
  amount: string;
  currency: string | null;
  status: string;
  paidAt: string | null;
  orderId: string;
  order: {
    id: string;
    orderCode: string;
    paymentStatus: string;
    fulfillmentStatus: string;
  };
  /** MegaPay Merchant trx Id (merTrxId / PAY-…) */
  merchantTrxId?: string | null;
  /** MegaPay Transaction ID (trxId) */
  megapayTransactionId?: string | null;
};

export type InvestigationReconcileField = {
  id: string;
  fieldKey: string;
  cardonValue: string | null;
  gatewayValue: string | null;
  bankValue: string | null;
  status: string;
  staffNote: string | null;
};

export type InvestigationCaseDetail = {
  id: string;
  code: string;
  status: InvestigationStatus;
  outcome: string | null;
  channel: InvestigationChannel;
  requestType: string;
  counterpartyName: string;
  counterpartyRequestCode: string;
  counterpartyRequestBody: string;
  reason: string;
  receivedAt: string | null;
  dueAt: string | null;
  bankName: string;
  bankFtRef: string | null;
  caseSnapshot: Record<string, unknown> | null;
  openedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  caseOrders: Array<{
    id: string;
    orderId: string;
    paymentId: string;
    order: {
      id: string;
      orderCode: string;
      paymentStatus: string;
      fulfillmentStatus: string;
      totalAmount: string;
      customerPaid: string;
      guestEmail: string | null;
    };
    payment: {
      id: string;
      paymentReference: string;
      gateway: string;
      gatewayTransactionId: string | null;
      bankReference: string | null;
      amount: string;
      currency: string | null;
      status: string;
      paidAt: string | null;
    };
    reconcileFields: InvestigationReconcileField[];
    bankEvidence: Array<{
      id: string;
      kind: string;
      sourceLabel: string;
      rawChecksum: string | null;
      collectedAt: string;
    }>;
  }>;
  reconcileFields: InvestigationReconcileField[];
  reportVersions: Array<{
    id: string;
    versionNo: number;
    kind: string;
    sha256: string;
    note: string | null;
    createdAt: string;
  }>;
  sendRecords: Array<{
    id: string;
    versionId: string;
    sentAt: string;
    recipient: string;
    channel: string | null;
    note: string | null;
  }>;
  statusEvents: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    createdAt: string;
  }>;
  createdBy?: { id: string; email: string; fullName: string | null };
  assignee?: { id: string; email: string; fullName: string | null } | null;
};

export type CreateInvestigationBody = {
  orderId: string;
  paymentId: string;
  channel?: InvestigationChannel;
  requestType?: string;
  counterpartyName?: string;
  counterpartyRequestCode?: string;
  counterpartyRequestBody?: string;
  reason?: string;
  receivedAt?: string;
  bankName?: string;
  bankFtRef?: string;
  note?: string;
};

export type CreateInvestigationFromOrderBody = {
  paymentId?: string;
  channel?: InvestigationChannel;
  requestType?: string;
  counterpartyName?: string;
  counterpartyRequestCode?: string;
  reason?: string;
  bankName?: string;
  bankFtRef?: string;
};

export type PatchInvestigationDraftBody = {
  channel?: InvestigationChannel;
  requestType?: string;
  counterpartyName?: string;
  counterpartyRequestCode?: string;
  counterpartyRequestBody?: string;
  reason?: string;
  receivedAt?: string | null;
  bankName?: string;
  bankFtRef?: string | null;
};

export type InvestigationRatioRow = {
  key: string;
  paidOrders: number;
  complaintOrders: number;
  ratePercent: number | null;
};

export type InvestigationCount = { key: string; count: number };

export type InvestigationStats = {
  range: { days: number; from: string | null; to: string };
  paid: { orders: number; amount: number };
  complaints: {
    cases: number;
    orders: number;
    amount: number;
    draftCases: number;
    cancelledCases: number;
    orderRatePercent: number | null;
    amountRatePercent: number | null;
    byGateway: InvestigationRatioRow[];
    byChannel: InvestigationCount[];
    byRequestType: InvestigationCount[];
    byOutcome: InvestigationCount[];
  };
  workload: {
    active: number;
    overdue: number;
    dueWithin3Days: number;
    byStatus: InvestigationCount[];
  };
  resolution: { completedCases: number; avgResolutionDays: number | null };
};
