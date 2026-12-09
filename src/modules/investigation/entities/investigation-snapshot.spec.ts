import { InvestigationChannel, InvestigationReconcileFieldStatus } from '@prisma/client';
import {
  buildCaseSnapshot,
  sanitizeGatewayResponse,
  seedReconcileRows,
} from './investigation-snapshot';
import { INVESTIGATION_TRANSITIONS } from './investigation.constants';

describe('investigation snapshot', () => {
  it('sanitizes gateway response secrets', () => {
    const out = sanitizeGatewayResponse({
      resultCode: '00',
      transId: 'MP1',
      secretKey: 'nope',
      cardPin: '1234',
    });
    expect(out.resultCode).toBe('00');
    expect(out.transId).toBe('MP1');
    expect(out.secretKey).toBeUndefined();
    expect(out.cardPin).toBeUndefined();
  });

  it('keeps payment and fulfillment separate in snapshot', () => {
    const snap = buildCaseSnapshot({
      caseCode: 'INV-2026-000001',
      channel: InvestigationChannel.MEGAPAY,
      counterpartyName: 'MegaPay',
      counterpartyRequestCode: 'TK-1',
      reason: 'query',
      order: {
        id: 'o1',
        orderCode: 'CO1',
        paymentStatus: 'PAID',
        fulfillmentStatus: 'PENDING',
        totalAmount: '100000',
        customerPaid: '100000',
        sellAmount: '100000',
        channel: 'WEB',
        guestEmail: 'a@b.c',
        paymentGateway: 'MEGAPAY',
        paymentMethodCode: 'ATM',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        orderItems: [],
        providerTransactions: [],
      },
      payment: {
        id: 'p1',
        paymentReference: 'REF1',
        gateway: 'MEGAPAY',
        gatewayTransactionId: 'GT1',
        bankTransactionId: null,
        bankReference: null,
        amount: '100000',
        currency: 'VND',
        status: 'SUCCESS',
        paidAt: new Date('2026-01-01T00:01:00Z'),
        methodCode: 'ATM',
        gatewayResponse: { transId: 'GT1', apiKey: 'x' },
      },
    });

    expect(snap.order.paymentStatus).toBe('PAID');
    expect(snap.order.fulfillmentStatus).toBe('PENDING');
    expect(snap.order.delivered).toBe(false);
    expect(Array.isArray(snap.order.processingJournal)).toBe(true);
    expect(snap.purpose).toContain('không thể thu hồi');
    expect(snap.payment.gatewayEvidence).toEqual({ transId: 'GT1' });
    expect(snap.policyNotes.paymentVsFulfillment).toContain('separately');
  });

  it('marks SePay-specific columns N/A style for MegaPay bank column', () => {
    const rows = seedReconcileRows({
      channel: InvestigationChannel.MEGAPAY,
      order: {
        id: 'o1',
        orderCode: 'CO1',
        paymentStatus: 'PAID',
        fulfillmentStatus: 'COMPLETED',
        totalAmount: '50000',
        customerPaid: '50000',
        sellAmount: '50000',
        channel: 'WEB',
        guestEmail: null,
        paymentGateway: 'MEGAPAY',
        paymentMethodCode: 'QR',
        createdAt: new Date(),
      },
      payment: {
        id: 'p1',
        paymentReference: 'REF2',
        gateway: 'MEGAPAY',
        gatewayTransactionId: 'GT2',
        bankTransactionId: null,
        bankReference: null,
        amount: '50000',
        currency: 'VND',
        status: 'SUCCESS',
        paidAt: new Date(),
        methodCode: 'QR',
      },
    });

    const amount = rows.find((r) => r.fieldKey === 'amount');
    expect(amount?.status).toBe(InvestigationReconcileFieldStatus.MATCHED);
    expect(amount?.bankValue).toBeNull();
    expect(amount?.gatewaySource).toBe('MegaPay');

    const orderCode = rows.find((r) => r.fieldKey === 'order_code');
    expect(orderCode?.gatewayValue).toBeNull();
  });
});

describe('investigation transitions', () => {
  it('does not allow COMPLETED → OPEN', () => {
    expect(INVESTIGATION_TRANSITIONS.COMPLETED).toEqual([]);
    expect(INVESTIGATION_TRANSITIONS.DRAFT).toContain('OPEN');
    expect(INVESTIGATION_TRANSITIONS.READY_FOR_SEND).toContain('SENT');
  });
});
