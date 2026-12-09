export const INVESTIGATION_PERMISSIONS = {
  READ: 'investigation.read',
  WRITE: 'investigation.write',
  EXPORT: 'investigation.export',
  SEND: 'investigation.send',
} as const;

export const INVESTIGATION_READ_PERMISSIONS = [
  INVESTIGATION_PERMISSIONS.READ,
  INVESTIGATION_PERMISSIONS.WRITE,
  INVESTIGATION_PERMISSIONS.EXPORT,
  INVESTIGATION_PERMISSIONS.SEND,
] as const;

/** Allowed status transitions. COMPLETED/CANCELLED are terminal. */
export const INVESTIGATION_TRANSITIONS: Record<string, readonly string[]> = {
  DRAFT: ['OPEN', 'CANCELLED'],
  OPEN: ['WAITING_DOCUMENTS', 'READY_FOR_SEND', 'CANCELLED'],
  WAITING_DOCUMENTS: ['OPEN', 'READY_FOR_SEND', 'CANCELLED'],
  READY_FOR_SEND: ['SENT', 'WAITING_DOCUMENTS', 'CANCELLED'],
  SENT: ['WAITING_RESPONSE', 'COMPLETED', 'WAITING_DOCUMENTS', 'CANCELLED'],
  WAITING_RESPONSE: ['WAITING_DOCUMENTS', 'READY_FOR_SEND', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const RECONCILE_FIELD_KEYS = [
  'order_code',
  'payment_reference',
  'gateway_transaction_id',
  'bank_reference',
  'amount',
  'paid_at',
  'payment_status',
  'fulfillment_status',
  'transfer_memo',
] as const;

export type ReconcileFieldKey = (typeof RECONCILE_FIELD_KEYS)[number];
