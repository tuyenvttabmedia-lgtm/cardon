import { EInvoiceDocumentStatus, Prisma } from '@prisma/client';
import { resolveEInvoiceSettings } from '../entities/einvoice-settings';
import { MisaApiError } from '../providers/misa-meinvoice.client';
import { EInvoiceIssuerService } from './einvoice-issuer.service';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    orderCode: 'CO100',
    createdAt: new Date('2026-12-08T02:00:00Z'),
    updatedAt: new Date('2026-12-08T02:05:00Z'),
    guestEmail: 'khach@example.com',
    chargeCurrency: null,
    sellAmount: new Prisma.Decimal(99000),
    invoiceRequired: false,
    invoiceMetadata: {},
    channel: 'B2C',
    agentId: null,
    paymentStatus: 'PAID',
    fulfillmentStatus: 'COMPLETED',
    deletedAt: null,
    user: null,
    orderEvents: [{ createdAt: new Date('2026-12-08T02:05:00Z'), eventType: 'CARD_DELIVERED' }],
    orderItems: [
      {
        quantity: 1,
        unitPrice: new Prisma.Decimal(99000),
        variant: {
          sku: 'VT100',
          name: 'Viettel 100K',
          type: 'CARD',
          faceValue: new Prisma.Decimal(100000),
          product: { slug: 'viettel-card', name: 'Viettel', homeService: 'PHONE_CARD' },
        },
        esimQuote: null,
      },
    ],
    ...overrides,
  };
}

function doc(overrides: Record<string, unknown> = {}) {
  return {
    id: 'doc-1',
    orderId: ORDER_ID,
    refId: ORDER_ID,
    status: EInvoiceDocumentStatus.PUBLISHING,
    attempts: 1,
    payload: {},
    ...overrides,
  };
}

function setup(stored: Record<string, unknown> = {}) {
  const settings = resolveEInvoiceSettings(
    {
      enabled: true,
      dryRun: false,
      issueMode: 'PUBLISH',
      startFrom: '2026-12-01T00:00:00Z',
      clientId: 'cid',
      taxCode: '0101',
      username: 'api@cardon.vn',
      invSeries: '1C26TAA',
      invTemplateNo: '1',
      ...stored,
    },
    () => 'secret',
  );
  const repository = {
    findEligibleOrders: jest.fn().mockResolvedValue([]),
    findOrderForInvoice: jest.fn().mockResolvedValue(orderRow()),
    createDocument: jest.fn().mockImplementation(async (data) => ({ id: 'doc-new', ...data })),
    releaseStalePublishing: jest.fn().mockResolvedValue({ count: 0 }),
    claimPending: jest.fn().mockResolvedValueOnce([doc()]).mockResolvedValue([]),
    update: jest.fn().mockResolvedValue({}),
    findById: jest.fn().mockResolvedValue(doc({ status: EInvoiceDocumentStatus.PENDING, order: { orderCode: 'CO100' } })),
    requeue: jest.fn().mockResolvedValue({ count: 0 }),
    findByOrderId: jest.fn().mockResolvedValue(null),
    findOrderIdByCode: jest.fn().mockResolvedValue({ id: ORDER_ID }),
    findOrderCode: jest.fn().mockResolvedValue({ orderCode: 'CO100' }),
    findGapOrders: jest.fn().mockResolvedValue([]),
    countGapOrders: jest.fn().mockResolvedValue(0),
    findOrderScope: jest.fn().mockResolvedValue({
      channel: 'B2C',
      agentId: null,
      paymentStatus: 'PAID',
      fulfillmentStatus: 'COMPLETED',
      invoiceRequired: false,
      deletedAt: null,
    }),
    claimOne: jest.fn().mockResolvedValue(doc()),
    acquireLease: jest.fn().mockResolvedValue(true),
    releaseLease: jest.fn().mockResolvedValue(undefined),
    promoteDryRuns: jest.fn().mockResolvedValue({ count: 0 }),
    updateIfStatus: jest.fn().mockResolvedValue({ count: 1 }),
    deleteIfUnchanged: jest.fn().mockResolvedValue({ count: 1 }),
    updateOrderInvoice: jest.fn().mockResolvedValue({}),
    findDraftedToSync: jest.fn().mockResolvedValue([]),
    findIssuedToCheck: jest.fn().mockResolvedValue([]),
    findIssuedRefunded: jest.fn().mockResolvedValue([]),
    wakePending: jest.fn().mockResolvedValue({ count: 0 }),
    holdBeforeStart: jest.fn().mockResolvedValue({ count: 0 }),
  };
  const client = {
    publish: jest.fn(),
    getCertificates: jest.fn().mockResolvedValue([{ CertificateSN: 'CERT1' }]),
    status: jest.fn().mockResolvedValue([]),
    webList: jest.fn().mockResolvedValue([]),
    resolveDraftTemplateId: jest.fn().mockResolvedValue('TPL-1'),
    insertDrafts: jest.fn(),
    getToken: jest.fn().mockResolvedValue('tok'),
    getWebToken: jest.fn().mockResolvedValue('webtok'),
    probeDraftInsert: jest.fn().mockResolvedValue({ results: [], workingVariant: null }),
  };
  const alerts = { alert: jest.fn().mockResolvedValue(undefined) };
  let pausedUntil = 0;
  const settingsService = {
    resolve: jest.fn().mockResolvedValue(settings),
    getPause: jest.fn(async () => ({ paused: pausedUntil > Date.now(), until: null, reason: null })),
    setPause: jest.fn(async (until: Date) => {
      pausedUntil = until.getTime();
    }),
    clearPause: jest.fn(async () => {
      pausedUntil = 0;
    }),
    getReconcileStamp: jest.fn().mockResolvedValue(null),
    setReconcileStamp: jest.fn().mockResolvedValue(undefined),
    recordAction: jest.fn().mockResolvedValue(undefined),
    update: jest.fn(async (_id: string, dto: { startFrom?: string }) => ({ ...settings, ...dto })),
  };
  const issuer = new EInvoiceIssuerService(
    repository as never,
    settingsService as never,
    client as never,
    alerts as never,
  );
  jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
    fn();
    return 0 as never;
  }) as never);
  return { issuer, repository, client, alerts, settingsService };
}

function lastUpdate(repository: { update: jest.Mock }) {
  return repository.update.mock.calls[repository.update.mock.calls.length - 1][1];
}

afterEach(() => jest.restoreAllMocks());

describe('EInvoiceIssuerService', () => {
  it('does nothing while the admin switch is off', async () => {
    const { issuer, repository, client } = setup({ enabled: false });
    const result = await issuer.runTick();
    expect(result.state).toBe('disabled');
    expect(repository.findEligibleOrders).not.toHaveBeenCalled();
    expect(client.publish).not.toHaveBeenCalled();
  });

  it('dry run stores the payload and never calls MISA', async () => {
    const { issuer, repository, client } = setup({ dryRun: true });
    repository.findEligibleOrders.mockResolvedValue([orderRow()]);
    const result = await issuer.runTick();
    expect(result).toMatchObject({ state: 'dry_run', created: 1 });
    expect(repository.createDocument.mock.calls[0][0]).toMatchObject({
      orderId: ORDER_ID,
      refId: ORDER_ID,
      status: EInvoiceDocumentStatus.DRY_RUN,
    });
    expect(client.publish).not.toHaveBeenCalled();
  });

  it('skips USD eSIM orders instead of guessing a VND invoice', async () => {
    const { issuer, repository } = setup({ dryRun: true });
    repository.findEligibleOrders.mockResolvedValue([orderRow({ chargeCurrency: 'USD' })]);
    await issuer.runTick();
    expect(repository.createDocument.mock.calls[0][0]).toMatchObject({
      status: EInvoiceDocumentStatus.SKIPPED,
      lastErrorCode: 'NON_VND_CURRENCY',
    });
  });

  it('marks the document ISSUED with MISA transaction id and number', async () => {
    const { issuer, repository, client } = setup();
    client.publish.mockResolvedValue({
      success: true,
      errorCode: null,
      description: null,
      items: [{ refId: ORDER_ID, transactionId: 'TX1', invNo: '0000001', invSeries: null, invDate: '2026-12-08', errorCode: null, description: null }],
      raw: {},
    });
    const result = await issuer.runTick();
    expect(result.issued).toBe(1);
    const invoices = client.publish.mock.calls[0][1];
    expect(invoices[0]).toMatchObject({ RefID: ORDER_ID, BuyerFullName: 'Bán cho người tiêu dùng', InvSeries: '1C26TAA' });
    expect(lastUpdate(repository)).toMatchObject({
      status: EInvoiceDocumentStatus.ISSUED,
      transactionId: 'TX1',
      invNo: '0000001',
    });
  });

  it('on DuplicateInvoiceRefID looks up MISA by RefID instead of republishing', async () => {
    const { issuer, repository, client } = setup();
    client.publish.mockResolvedValue({
      success: false,
      errorCode: null,
      description: null,
      items: [{ refId: ORDER_ID, transactionId: null, invNo: null, invSeries: null, invDate: null, errorCode: 'DuplicateInvoiceRefID', description: 'dup' }],
      raw: {},
    });
    client.status.mockResolvedValue([{ transactionId: 'TX9', invNo: '0000009', invDate: '2026-12-08', raw: {} }]);
    await issuer.runTick();
    expect(client.status).toHaveBeenCalledWith(expect.anything(), [ORDER_ID], 2);
    expect(client.publish).toHaveBeenCalledTimes(1);
    expect(lastUpdate(repository)).toMatchObject({ status: EInvoiceDocumentStatus.ISSUED, transactionId: 'TX9' });
  });

  it('pauses and alerts on blocking errors without burning the attempt', async () => {
    const { issuer, repository, client, alerts } = setup();
    client.publish.mockResolvedValue({
      success: false,
      errorCode: null,
      description: null,
      items: [{ refId: ORDER_ID, transactionId: null, invNo: null, invSeries: null, invDate: null, errorCode: 'LicenseInfo_OutOfInvoice', description: 'Hết hóa đơn' }],
      raw: {},
    });
    await issuer.runTick();
    expect(alerts.alert).toHaveBeenCalledWith('LicenseInfo_OutOfInvoice', expect.stringContaining('Tạm dừng'));
    expect(lastUpdate(repository)).toMatchObject({ status: EInvoiceDocumentStatus.PENDING, attempts: 0 });
    expect((await issuer.getPauseState()).paused).toBe(true);

    const next = await issuer.runTick();
    expect(next.state).toBe('paused');
    expect(client.publish).toHaveBeenCalledTimes(1);
  });

  it('network errors go back to PENDING with backoff (MISA dedupes RefID on retry)', async () => {
    const { issuer, repository, client } = setup();
    client.publish.mockRejectedValue(new MisaApiError('NETWORK_ERROR', 'timeout'));
    const result = await issuer.runTick();
    expect(result.retried).toBe(1);
    const update = lastUpdate(repository);
    expect(update.status).toBe(EInvoiceDocumentStatus.PENDING);
    expect(update.nextAttemptAt).toBeInstanceOf(Date);
  });

  it('gives up to NEEDS_REVIEW after max attempts', async () => {
    const { issuer, repository, client } = setup();
    repository.claimPending.mockReset().mockResolvedValueOnce([doc({ attempts: 8 })]).mockResolvedValue([]);
    client.publish.mockRejectedValue(new MisaApiError('HTTP_5XX', '502'));
    await issuer.runTick();
    expect(lastUpdate(repository)).toMatchObject({ status: EInvoiceDocumentStatus.NEEDS_REVIEW });
  });

  it('data errors go to NEEDS_REVIEW', async () => {
    const { issuer, repository, client, alerts } = setup();
    client.publish.mockResolvedValue({
      success: false,
      errorCode: null,
      description: null,
      items: [{ refId: ORDER_ID, transactionId: null, invNo: null, invSeries: null, invDate: null, errorCode: 'InvalidXMLContainEmoji', description: 'emoji' }],
      raw: {},
    });
    const result = await issuer.runTick();
    expect(result.review).toBe(1);
    expect(lastUpdate(repository)).toMatchObject({
      status: EInvoiceDocumentStatus.NEEDS_REVIEW,
      lastErrorCode: 'InvalidXMLContainEmoji',
    });
    expect(alerts.alert).toHaveBeenCalledWith(
      'NEEDS_REVIEW:CO100',
      expect.stringContaining('cần xem'),
    );
  });

  it('does not send an invoice whose total differs from the order amount', async () => {
    const { issuer, repository, client } = setup({ dryRun: true });
    repository.findEligibleOrders.mockResolvedValue([
      orderRow({
        sellAmount: new Prisma.Decimal(99000),
        customerPaid: new Prisma.Decimal(99000),
        orderItems: [
          {
            quantity: 1,
            unitPrice: new Prisma.Decimal(50000),
            variant: {
              sku: 'VT100',
              name: 'Viettel 100K',
              type: 'CARD',
              faceValue: new Prisma.Decimal(100000),
              product: { slug: 'viettel-card', name: 'Viettel', homeService: 'PHONE_CARD' },
            },
            esimQuote: null,
          },
        ],
      }),
    ]);
    await issuer.runTick();
    expect(repository.createDocument.mock.calls[0][0]).toMatchObject({
      status: EInvoiceDocumentStatus.NEEDS_REVIEW,
      lastErrorCode: 'AMOUNT_MISMATCH',
    });
    expect(client.publish).not.toHaveBeenCalled();
  });

  it('publish tick stops when InvTemplateNo is empty', async () => {
    const { issuer, client, alerts } = setup({ invTemplateNo: '' });
    const result = await issuer.runTick();
    expect(result.state).toBe('missing_credentials');
    expect(client.publish).not.toHaveBeenCalled();
    expect(alerts.alert).toHaveBeenCalledWith('MISSING_CREDENTIALS', expect.stringContaining('invTemplateNo'));
  });

  describe('draft mode (issueMode DRAFT)', () => {
    it('creates a MISA draft and never calls publishing', async () => {
      const { issuer, repository, client } = setup({ issueMode: 'DRAFT' });
      client.insertDrafts.mockResolvedValue({ success: true, errorCode: null, description: null, errors: [], raw: { Success: true } });
      const result = await issuer.runTick();
      expect(result.drafted).toBe(1);
      expect(client.publish).not.toHaveBeenCalled();
      expect(client.insertDrafts).toHaveBeenCalledTimes(1);
      const sent = client.insertDrafts.mock.calls[0][1][0];
      expect(sent).toMatchObject({ RefID: ORDER_ID, InvoiceTemplateID: 'TPL-1', InvSeries: '1C26TAA' });
      expect(lastUpdate(repository)).toMatchObject({ status: EInvoiceDocumentStatus.DRAFTED });
    });

    it('defaults to draft when issueMode is not stored', async () => {
      const { issuer, client } = setup({ issueMode: undefined });
      client.insertDrafts.mockResolvedValue({ success: true, errorCode: null, description: null, errors: [], raw: {} });
      await issuer.runTick();
      expect(client.publish).not.toHaveBeenCalled();
      expect(client.insertDrafts).toHaveBeenCalled();
    });

    it('a rejected draft goes to NEEDS_REVIEW with the raw response, no retry loop', async () => {
      const { issuer, repository, client } = setup({ issueMode: 'DRAFT' });
      client.insertDrafts.mockResolvedValue({ success: false, errorCode: null, description: null, errors: ['bad field'], raw: { Success: false } });
      const result = await issuer.runTick();
      expect(result.review).toBe(1);
      expect(lastUpdate(repository)).toMatchObject({ status: EInvoiceDocumentStatus.NEEDS_REVIEW, lastErrorCode: 'DRAFT_REJECTED' });
    });

    it('draftNow drafts one PENDING document and does not publish', async () => {
      const { issuer, client } = setup({ issueMode: 'DRAFT' });
      client.insertDrafts.mockResolvedValue({ success: true, errorCode: null, description: null, errors: [], raw: {} });
      await issuer.draftNow('doc-1');
      expect(client.insertDrafts).toHaveBeenCalledTimes(1);
      expect(client.publish).not.toHaveBeenCalled();
    });

    it('test flow: sample paid order → MISA draft, nothing stored or published', async () => {
      const { issuer, repository, client } = setup({ issueMode: 'DRAFT', dryRun: true, enabled: false });
      client.insertDrafts.mockResolvedValue({ success: true, errorCode: null, description: null, errors: [], raw: { Success: true } });
      const result = (await issuer.runDraftTestFlow()) as { ok: boolean; steps: Array<{ step: string; ok: boolean }>; buyerOrderCode: string };
      expect(result.ok).toBe(true);
      expect(result.steps.map((s) => s.step)).toEqual(['order', 'build', 'token', 'template', 'draft_token', 'draft']);
      expect(result.buyerOrderCode).toMatch(/^TEST-MAU-/);
      const sent = client.insertDrafts.mock.calls[0][1][0];
      expect(sent).toMatchObject({ InvoiceTemplateID: 'TPL-1', BuyerOrderCode: result.buyerOrderCode });
      expect(sent.InvoiceDetails.filter((d: { InventoryItemType: number }) => d.InventoryItemType === 0)).toHaveLength(2);
      expect(client.publish).not.toHaveBeenCalled();
      expect(repository.createDocument).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('test flow reports MISA rejection with the raw response', async () => {
      const { issuer, client } = setup({ issueMode: 'DRAFT' });
      client.insertDrafts.mockResolvedValue({ success: false, errorCode: 'InvalidData', description: 'sai', errors: [], raw: { Success: false } });
      const result = (await issuer.runDraftTestFlow()) as { ok: boolean; steps: Array<{ step: string; ok: boolean; detail: string }>; misaResponse: unknown };
      expect(result.ok).toBe(false);
      expect(result.steps[result.steps.length - 1]).toMatchObject({ step: 'draft', ok: false });
      expect(result.misaResponse).toEqual({ Success: false });
    });

    it('test flow: a 401 on insert attaches the auth probe result', async () => {
      const { issuer, client } = setup({ issueMode: 'DRAFT' });
      client.insertDrafts.mockRejectedValue(new MisaApiError('HTTP_401', 'UnAuthorize'));
      client.probeDraftInsert.mockResolvedValue({ results: [{ variant: 'x', status: 401, body: '' }], workingVariant: null });
      const result = (await issuer.runDraftTestFlow()) as unknown as { ok: boolean; probe: { results: unknown[] } };
      expect(result.ok).toBe(false);
      expect(client.probeDraftInsert).toHaveBeenCalledTimes(1);
      expect(result.probe.results).toHaveLength(1);
    });

    it('publishNow is refused while in draft mode', async () => {
      const { issuer, client } = setup({ issueMode: 'DRAFT' });
      await expect(issuer.publishNow('doc-1')).rejects.toThrow('chế độ chỉ tạo nháp');
      expect(client.publish).not.toHaveBeenCalled();
    });
  });

  it('refuses to enqueue an order that already has an issued invoice', async () => {
    const { issuer, repository } = setup();
    repository.findByOrderId.mockResolvedValue(doc({ status: EInvoiceDocumentStatus.ISSUED, invNo: '0000008' }));
    await expect(issuer.enqueueOrder('CO100')).rejects.toThrow('Không xuất lại');
    expect(repository.createDocument).not.toHaveBeenCalled();
  });

  it('test flow refuses a real order code', async () => {
    const { issuer, client } = setup({ issueMode: 'DRAFT' });
    const result = (await issuer.runDraftTestFlow('CO100')) as { ok: boolean; steps: Array<{ step: string; detail: string }> };
    expect(result.ok).toBe(false);
    expect(result.steps[0].detail).toContain('chỉ dùng đơn mẫu');
    expect(client.insertDrafts).not.toHaveBeenCalled();
  });

  it('does not reconcile gaps while auto-issue is off', async () => {
    const { issuer, repository } = setup({ enabled: false });
    await expect(issuer.listGaps()).resolves.toEqual({ since: null, total: 0, items: [] });
    expect(repository.countGapOrders).not.toHaveBeenCalled();
    expect(repository.findGapOrders).not.toHaveBeenCalled();
  });

  it('reconciles gaps from the auto-issue start date when enabled', async () => {
    const { issuer, repository } = setup();
    repository.countGapOrders.mockResolvedValue(0);
    repository.findGapOrders.mockResolvedValue([]);
    await expect(issuer.listGaps()).resolves.toEqual({ since: '2026-12-01T00:00:00.000Z', total: 0, items: [] });
    expect(repository.countGapOrders).toHaveBeenCalledWith(new Date('2026-12-01T00:00:00Z'));
  });

  it('end-of-day digest alerts when paid orders still lack a finished invoice', async () => {
    const { issuer, repository, alerts, settingsService } = setup();
    repository.countGapOrders.mockResolvedValue(2);
    repository.findGapOrders.mockResolvedValue([
      { id: ORDER_ID, orderCode: 'CO100', createdAt: new Date(), sellAmount: new Prisma.Decimal(99000), customerPaid: new Prisma.Decimal(99000), einvoiceDocument: null },
    ]);
    await issuer.maybeAlertGaps(new Date('2026-12-23T14:00:00Z')); // 21:00 VN
    expect(settingsService.setReconcileStamp).toHaveBeenCalledWith('2026-12-23');
    expect(alerts.alert).toHaveBeenCalledWith('GAP_DIGEST:2026-12-23', expect.stringContaining('CO100'));
  });

  it('refuses to draft or publish a document that is already issued', async () => {
    const { issuer, repository, client } = setup({ issueMode: 'PUBLISH' });
    repository.findById.mockResolvedValue(
      doc({ status: EInvoiceDocumentStatus.ISSUED, invNo: '0000008', order: { orderCode: 'CO100' } }),
    );
    await expect(issuer.draftNow('doc-1')).rejects.toThrow('Không xuất lại');
    await expect(issuer.publishNow('doc-1')).rejects.toThrow('Không xuất lại');
    expect(client.insertDrafts).not.toHaveBeenCalled();
    expect(client.publish).not.toHaveBeenCalled();
    expect(repository.claimOne).not.toHaveBeenCalled();
  });

  it('refuses to requeue an issued invoice', async () => {
    const { issuer, repository } = setup();
    repository.findById.mockResolvedValue(
      doc({ status: EInvoiceDocumentStatus.ISSUED, invNo: '0000008', order: { orderCode: 'CO100' } }),
    );
    await expect(issuer.requeue('doc-1')).rejects.toThrow('Không xuất lại');
    expect(repository.requeue).not.toHaveBeenCalled();
  });

  it('waits for a scheduled start date', async () => {
    const { issuer, repository } = setup({ startFrom: '2999-01-01T00:00:00Z' });
    expect((await issuer.runTick()).state).toBe('scheduled');
    expect(repository.findEligibleOrders).not.toHaveBeenCalled();
  });

  it('does not run while another process holds the lease', async () => {
    const { issuer, repository, client } = setup();
    repository.acquireLease.mockResolvedValue(false);
    expect((await issuer.runTick()).state).toBe('busy');
    await expect(issuer.publishNow('doc-1')).rejects.toThrow('đang gửi hóa đơn');
    expect(client.publish).not.toHaveBeenCalled();
  });

  it('moves rehearsal documents into the live queue', async () => {
    const { issuer, repository } = setup();
    repository.claimPending.mockReset().mockResolvedValue([]);
    await issuer.runTick();
    expect(repository.promoteDryRuns).toHaveBeenCalledWith(new Date('2026-12-01T00:00:00Z'));
    expect(repository.releaseLease).toHaveBeenCalled();
  });

  it('does not publish when the order was refunded meanwhile', async () => {
    const { issuer, repository, client } = setup();
    repository.findOrderForInvoice.mockResolvedValue(orderRow({ paymentStatus: 'REFUNDED' }));
    await issuer.runTick();
    expect(client.publish).not.toHaveBeenCalled();
    expect(lastUpdate(repository)).toMatchObject({
      status: EInvoiceDocumentStatus.NEEDS_REVIEW,
      lastErrorCode: 'ORDER_NOT_ELIGIBLE',
    });
  });

  it('sends a bad invoice date to review instead of pausing everything', async () => {
    const { issuer, repository, client } = setup();
    client.publish.mockResolvedValue({
      success: false,
      errorCode: null,
      description: null,
      items: [{ refId: ORDER_ID, transactionId: null, invNo: null, invSeries: null, invDate: null, errorCode: 'InvalidInvoiceDate', description: 'sai ngày' }],
      raw: {},
    });
    await issuer.runTick();
    expect(lastUpdate(repository)).toMatchObject({
      status: EInvoiceDocumentStatus.NEEDS_REVIEW,
      lastErrorCode: 'InvalidInvoiceDate',
    });
    expect((await issuer.getPauseState()).paused).toBe(false);
  });

  it('does not mark issued when MISA returns no number or transaction id', async () => {
    const { issuer, repository, client } = setup();
    client.publish.mockResolvedValue({
      success: true,
      errorCode: null,
      description: null,
      items: [{ refId: ORDER_ID, transactionId: null, invNo: null, invSeries: null, invDate: null, errorCode: null, description: null }],
      raw: {},
    });
    client.status.mockResolvedValue([]);
    await issuer.runTick();
    expect(lastUpdate(repository)).toMatchObject({ status: EInvoiceDocumentStatus.NEEDS_REVIEW });
  });

  it('alerts on unexpected skips only', async () => {
    const { issuer, repository, alerts } = setup({ dryRun: true, lines: { PHONE_CARD: { enabled: false } } });
    repository.findEligibleOrders.mockResolvedValue([orderRow()]);
    await issuer.runTick();
    expect(alerts.alert).not.toHaveBeenCalled();
    repository.findEligibleOrders.mockResolvedValue([orderRow({ chargeCurrency: 'USD' })]);
    await issuer.runTick();
    expect(alerts.alert).toHaveBeenCalledWith('SKIPPED:CO100', expect.stringContaining('NON_VND_CURRENCY'));
  });

  it('matches the customer-paid amount when the customer bears the fee', async () => {
    const { issuer, repository } = setup({ dryRun: true });
    const base = orderRow();
    repository.findEligibleOrders.mockResolvedValue([
      orderRow({
        sellAmount: new Prisma.Decimal(78 * 9_900),
        customerPaid: new Prisma.Decimal(780_001),
        orderItems: [{ ...base.orderItems[0], quantity: 78, unitPrice: new Prisma.Decimal(9_900) }],
      }),
    ]);
    await issuer.runTick();
    const created = repository.createDocument.mock.calls[0][0];
    expect(created.status).toBe(EInvoiceDocumentStatus.DRY_RUN);
    expect(Number(created.totalAmount)).toBe(780_001);
  });

  it('keeps the first delivery date when the delivery email is resent', async () => {
    const { issuer, repository } = setup({ dryRun: true });
    repository.findEligibleOrders.mockResolvedValue([
      orderRow({
        orderEvents: [
          { createdAt: new Date('2026-12-08T02:05:00Z'), eventType: 'ORDER_DELIVERED' },
          { createdAt: new Date('2026-12-10T02:05:00Z'), eventType: 'ORDER_DELIVERED' },
        ],
      }),
    ]);
    await issuer.runTick();
    expect(repository.createDocument.mock.calls[0][0].payload.InvDate).toBe('2026-12-08');
  });

  it('names eSIM top-up invoices after the top-up package', async () => {
    const { issuer, repository } = setup({ dryRun: true, lines: { ESIM: { enabled: true } } });
    repository.findEligibleOrders.mockResolvedValue([
      orderRow({
        clientTrace: { esimLane: 'topup', packageId: 'kr-3gb', packageTitle: 'Korea 3GB' },
        orderItems: [
          {
            quantity: 1,
            unitPrice: new Prisma.Decimal(99000),
            variant: {
              sku: 'ESIM1',
              name: '1GB',
              type: 'ESIM',
              faceValue: new Prisma.Decimal(99000),
              product: { slug: 'esim-kr', name: 'eSIM Korea', homeService: 'ESIM' },
            },
            esimQuote: null,
          },
        ],
      }),
    ]);
    await issuer.runTick();
    expect(repository.createDocument.mock.calls[0][0].payload.OriginalInvoiceDetail[0]).toMatchObject({
      ItemName: 'Gia hạn eSIM - Korea 3GB',
      ItemCode: 'ESIM_TOPUP_kr-3gb',
    });
  });

  it('monitor syncs published drafts and flags tax rejections and refunds', async () => {
    const { issuer, repository, client, alerts } = setup();
    repository.findIssuedRefunded.mockResolvedValue([doc({ id: 'r', status: 'ISSUED', order: { orderCode: 'CO9' } })]);
    repository.findDraftedToSync.mockResolvedValue([doc({ id: 'd', status: 'DRAFTED' })]);
    repository.findIssuedToCheck.mockResolvedValue([doc({ id: 'i', status: 'ISSUED', transactionId: 'TX2' })]);
    client.status
      .mockResolvedValueOnce([{ refId: ORDER_ID, transactionId: 'TX1', invNo: '1', publishStatus: 1, raw: {} }])
      .mockResolvedValueOnce([{ transactionId: 'TX2', invNo: '2', sendTaxStatus: 3, raw: { SendTaxStatus: 3 } }]);
    await issuer.maybeMonitor();
    expect(repository.update).toHaveBeenCalledWith('r', expect.objectContaining({ lastErrorCode: 'ORDER_REFUNDED' }));
    expect(repository.update).toHaveBeenCalledWith('d', expect.objectContaining({ status: 'ISSUED', transactionId: 'TX1' }));
    expect(repository.update).toHaveBeenCalledWith('i', expect.objectContaining({ lastErrorCode: 'TAX_REJECTED' }));
    expect(alerts.alert).toHaveBeenCalledWith('TAX_REJECTED:CO100', expect.any(String));
  });

  it('corrects buyer and date while keeping other order metadata', async () => {
    const { issuer, repository } = setup();
    repository.findById.mockResolvedValue(doc({ status: 'NEEDS_REVIEW', order: { orderCode: 'CO100' } }));
    repository.findOrderForInvoice.mockResolvedValue(orderRow({ invoiceMetadata: { operationsLocked: true } }));
    await issuer.correct(
      'doc-1',
      {
        buyerKind: 'company',
        companyName: 'Hộ KD A',
        taxCode: '012345678901',
        address: 'Hà Nội',
        invoiceEmail: 'a@b.vn',
        invDate: '2026-12-09',
      },
      'admin',
    );
    expect(repository.updateOrderInvoice).toHaveBeenCalledWith(
      ORDER_ID,
      true,
      expect.objectContaining({ operationsLocked: true, taxCode: '012345678901', einvoiceDateOverride: '2026-12-09' }),
    );
    expect(repository.updateIfStatus.mock.calls[0][2].payload).toMatchObject({
      InvDate: '2026-12-09',
      BuyerTaxCode: '012345678901',
    });
  });

  it('closes a document manually and refuses to requeue it afterwards', async () => {
    const { issuer, repository } = setup();
    repository.findById.mockResolvedValue(doc({ status: 'NEEDS_REVIEW', order: { orderCode: 'CO100' } }));
    await issuer.resolveManually('doc-1', { resolution: 'MANUAL_HANDLED', invNo: '42' }, 'admin');
    expect(repository.updateIfStatus.mock.calls[0][2]).toMatchObject({
      status: 'SKIPPED',
      lastErrorCode: 'MANUAL_HANDLED',
      invNo: '42',
    });
    repository.findById.mockResolvedValue(
      doc({ status: 'SKIPPED', lastErrorCode: 'MANUAL_HANDLED', order: { orderCode: 'CO100' } }),
    );
    await expect(issuer.requeue('doc-1')).rejects.toThrow('xử lý thủ công');
  });

  it('reopening a draft that MISA already published stores it as issued', async () => {
    const { issuer, repository, client } = setup();
    repository.findById.mockResolvedValue(doc({ status: 'DRAFTED', order: { orderCode: 'CO100' } }));
    client.status.mockResolvedValue([{ refId: ORDER_ID, transactionId: 'TX5', invNo: '5', publishStatus: 1, raw: {} }]);
    await expect(issuer.reopenDraft('doc-1', 'admin')).rejects.toThrow('đã được phát hành');
    expect(lastUpdate(repository)).toMatchObject({ status: 'ISSUED' });
  });

  it('syncs drafts published on the meInvoice web app', async () => {
    const { issuer, repository, client } = setup();
    repository.findDraftedToSync.mockResolvedValue([doc({ id: 'd', status: 'DRAFTED' })]);
    client.webList.mockResolvedValue([{ refId: ORDER_ID, transactionId: 'TX7', invNo: '7', publishStatus: 6, raw: {} }]);
    await issuer.maybeMonitor();
    expect(repository.update).toHaveBeenCalledWith('d', expect.objectContaining({ status: 'ISSUED', transactionId: 'TX7' }));
  });

  it('flags a draft that disappeared from MISA and clears the flag when it is back', async () => {
    const { issuer, repository, client, alerts } = setup();
    const now = new Date('2026-12-09T00:00:00Z');
    const draft = doc({ id: 'd', status: 'DRAFTED', lastErrorCode: null, publishingAt: new Date('2026-12-08T00:00:00Z') });
    repository.findDraftedToSync.mockResolvedValue([draft]);
    await issuer.maybeMonitor(now);
    expect(repository.updateIfStatus).toHaveBeenCalledWith('d', ['DRAFTED'], expect.objectContaining({ lastErrorCode: 'DRAFT_MISSING' }));
    expect(alerts.alert).toHaveBeenCalledWith('DRAFT_MISSING:CO100', expect.any(String));

    repository.findDraftedToSync.mockResolvedValue([{ ...draft, lastErrorCode: 'DRAFT_MISSING' }]);
    client.webList.mockResolvedValue([{ refId: ORDER_ID, transactionId: null, invNo: '<Chưa cấp số>', publishStatus: 0, raw: {} }]);
    await issuer.maybeMonitor(new Date(now.getTime() + 11 * 60_000));
    expect(repository.updateIfStatus).toHaveBeenLastCalledWith('d', ['DRAFTED'], { lastErrorCode: null, lastErrorMessage: null });
  });

  it('alerts after repeated monitor failures', async () => {
    const { issuer, repository, client, alerts } = setup();
    repository.findIssuedToCheck.mockResolvedValue([doc({ status: 'ISSUED', transactionId: 'TX2' })]);
    client.status.mockRejectedValue(new Error('down'));
    const start = Date.parse('2026-12-09T00:00:00Z');
    await issuer.maybeMonitor(new Date(start));
    await issuer.maybeMonitor(new Date(start + 11 * 60_000));
    expect(alerts.alert).not.toHaveBeenCalled();
    await issuer.maybeMonitor(new Date(start + 22 * 60_000));
    expect(alerts.alert).toHaveBeenCalledWith('MONITOR_FAILED', expect.stringContaining('down'));
  });

  it('labels partial refunds after issuing', async () => {
    const { issuer, repository, alerts } = setup();
    repository.findIssuedRefunded.mockResolvedValue([
      doc({ status: 'ISSUED', order: { orderCode: 'CO9', paymentStatus: 'PAID' } }),
    ]);
    await issuer.maybeMonitor();
    expect(alerts.alert).toHaveBeenCalledWith('ORDER_REFUNDED:CO9', expect.stringContaining('một phần'));
  });

  it('deletes a never-sent queued invoice and records the action', async () => {
    const { issuer, repository, client, settingsService } = setup();
    repository.findById.mockResolvedValue(doc({ status: 'PENDING', attempts: 0 }));
    await expect(issuer.remove('doc-1', 'admin')).resolves.toEqual({ id: 'doc-1', deleted: true });
    expect(client.status).not.toHaveBeenCalled();
    expect(repository.deleteIfUnchanged).toHaveBeenCalled();
    expect(settingsService.recordAction).toHaveBeenCalledWith('admin', ORDER_ID, 'DELETE', expect.anything());
  });

  it('only deletes an attempted invoice once MISA no longer has it', async () => {
    const { issuer, repository, client } = setup();
    repository.findById.mockResolvedValue(doc({ status: 'SKIPPED', lastErrorCode: 'CANCELLED_BY_ADMIN' }));
    client.webList.mockResolvedValueOnce([{ refId: ORDER_ID, transactionId: null, invNo: null, publishStatus: 0, raw: {} }]);
    await expect(issuer.remove('doc-1', 'admin')).rejects.toThrow('vẫn còn trên MISA');
    expect(repository.deleteIfUnchanged).not.toHaveBeenCalled();
    await expect(issuer.remove('doc-1', 'admin')).resolves.toMatchObject({ deleted: true });
  });

  it('refuses to delete sent, in-flight or manually handled invoices', async () => {
    const { issuer, repository } = setup();
    for (const status of ['DRAFTED', 'ISSUED', 'PUBLISHING']) {
      repository.findById.mockResolvedValue(doc({ status }));
      await expect(issuer.remove('doc-1', 'admin')).rejects.toThrow('Không thể xóa');
    }
    repository.findById.mockResolvedValue(doc({ status: 'SKIPPED', lastErrorCode: 'MANUAL_HANDLED' }));
    await expect(issuer.remove('doc-1', 'admin')).rejects.toThrow('xử lý thủ công');
    repository.findById.mockResolvedValue(doc({ status: 'PENDING', attempts: 0 }));
    repository.deleteIfUnchanged.mockResolvedValue({ count: 0 });
    await expect(issuer.remove('doc-1', 'admin')).rejects.toThrow('vừa đổi trạng thái');
  });

  it('cancels a queued invoice', async () => {
    const { issuer, repository } = setup();
    repository.findById.mockResolvedValue(doc({ status: 'PENDING', attempts: 0 }));
    await issuer.resolveManually('doc-1', { resolution: 'CANCELLED' }, 'admin');
    expect(repository.updateIfStatus).toHaveBeenCalledWith(
      'doc-1',
      ['PENDING'],
      expect.objectContaining({ status: 'SKIPPED', lastErrorCode: 'CANCELLED_BY_ADMIN' }),
    );
  });

  it('refuses to reopen a draft that still exists on MISA', async () => {
    const { issuer, repository, client } = setup();
    repository.findById.mockResolvedValue(doc({ status: 'DRAFTED', order: { orderCode: 'CO100' } }));
    client.webList.mockResolvedValue([{ refId: ORDER_ID, transactionId: null, invNo: '<Chưa cấp số>', publishStatus: 0, raw: {} }]);
    await expect(issuer.reopenDraft('doc-1', 'admin')).rejects.toThrow('vẫn còn trên MISA');
    expect(repository.updateIfStatus).not.toHaveBeenCalled();
  });

  it('checks the meInvoice web list before closing a draft', async () => {
    const { issuer, repository, client } = setup();
    repository.findById.mockResolvedValue(doc({ status: 'DRAFTED', order: { orderCode: 'CO100' } }));
    client.webList.mockResolvedValue([{ refId: ORDER_ID, transactionId: 'TX8', invNo: '8', publishStatus: 6, raw: {} }]);
    await expect(issuer.resolveManually('doc-1', { resolution: 'CANCELLED' }, 'admin')).rejects.toThrow('đã được phát hành');
    expect(lastUpdate(repository)).toMatchObject({ status: 'ISSUED', transactionId: 'TX8' });
  });

  it('keeps a duplicate draft only when its content matches', async () => {
    const duplicate = { success: true, errorCode: 'DuplicateRefID', description: null, errors: ['DuplicateRefID'], raw: {} };
    const same = setup({ issueMode: 'DRAFT' });
    same.client.insertDrafts.mockResolvedValue(duplicate);
    same.client.webList.mockImplementation(async () => [
      { refId: ORDER_ID, transactionId: null, invNo: null, publishStatus: 0, raw: same.client.insertDrafts.mock.calls[0][1][0] },
    ]);
    expect((await same.issuer.runTick()).drafted).toBe(1);

    const other = setup({ issueMode: 'DRAFT' });
    other.client.insertDrafts.mockResolvedValue(duplicate);
    other.client.webList.mockResolvedValue([
      { refId: ORDER_ID, transactionId: null, invNo: null, publishStatus: 0, raw: { TotalAmount: 1 } },
    ]);
    expect((await other.issuer.runTick()).review).toBe(1);
    expect(lastUpdate(other.repository)).toMatchObject({ status: 'NEEDS_REVIEW', lastErrorCode: 'DRAFT_CONFLICT' });
  });

  it('holds a draft whose receiver email exceeds the MISA draft limit', async () => {
    const { issuer, repository, client } = setup({ issueMode: 'DRAFT' });
    repository.findOrderForInvoice.mockResolvedValue(
      orderRow({
        invoiceRequired: true,
        invoiceMetadata: {
          companyName: 'ACME',
          taxCode: '0101243150',
          address: 'Hà Nội',
          invoiceEmail: `${'a'.repeat(45)}@example.com`,
        },
      }),
    );
    await issuer.runTick();
    expect(client.insertDrafts).not.toHaveBeenCalled();
    expect(lastUpdate(repository)).toMatchObject({ status: 'NEEDS_REVIEW', lastErrorCode: 'EMAIL_TOO_LONG' });
  });

  it('warns once a day when a sold group has invoicing switched off', async () => {
    const { issuer, repository, alerts } = setup({ lines: { PHONE_CARD: { enabled: false } } });
    repository.claimPending.mockReset().mockResolvedValue([]);
    repository.findEligibleOrders.mockResolvedValue([orderRow(), orderRow({ id: 'o2' })]);
    await issuer.runTick();
    expect(alerts.alert).toHaveBeenCalledTimes(1);
    expect(alerts.alert.mock.calls[0][0]).toMatch(/^LINE_DISABLED:/);
  });

  it('resuming wakes the invoices held by the pause', async () => {
    const { issuer, repository } = setup();
    await issuer.resume();
    expect(repository.wakePending).toHaveBeenCalled();
  });

  it('holds queued invoices created before a later start date', async () => {
    const { issuer, repository } = setup();
    await issuer.updateSettings('admin', { startFrom: '2026-12-20T00:00:00Z' });
    expect(repository.holdBeforeStart).toHaveBeenCalledWith(new Date('2026-12-20T00:00:00Z'));
  });

  it('reallocates the paid amount when an admin approves it', async () => {
    const { issuer, repository } = setup();
    repository.findById.mockResolvedValue(doc({ status: 'NEEDS_REVIEW', lastErrorCode: 'AMOUNT_MISMATCH' }));
    repository.findOrderForInvoice.mockResolvedValue(orderRow({ sellAmount: new Prisma.Decimal(120000) }));
    await issuer.correct('doc-1', { reallocate: true }, 'admin');
    expect(Number(repository.updateIfStatus.mock.calls[0][2].totalAmount)).toBe(120000);
  });

  it('signs every invoice with the remote certificate', async () => {
    const { issuer, client } = setup({ signType: 5 });
    client.publish.mockResolvedValue({
      success: true,
      errorCode: null,
      description: null,
      items: [{ refId: ORDER_ID, transactionId: 'TX1', invNo: '0000002', invSeries: null, invDate: '2026-12-08', errorCode: null, description: null }],
      raw: {},
    });
    const result = await issuer.runTick();
    expect(result.issued).toBe(1);
    expect(client.getCertificates).toHaveBeenCalled();
    expect(client.publish.mock.calls[0][2]).toBe(2);
  });

  it('does not publish an invoice without a remote signing certificate', async () => {
    const { issuer, repository, client } = setup({ signType: 5 });
    client.getCertificates.mockResolvedValue([]);
    const result = await issuer.runTick();
    expect(result.review).toBe(1);
    expect(client.publish).not.toHaveBeenCalled();
    expect(lastUpdate(repository)).toMatchObject({
      status: EInvoiceDocumentStatus.NEEDS_REVIEW,
      lastErrorCode: 'MISSING_CERTIFICATE',
    });
  });

  it('isolates a rejected invoice inside a batch', async () => {
    const { issuer, repository, client } = setup();
    const second = '22222222-2222-4222-8222-222222222222';
    repository.claimPending
      .mockReset()
      .mockResolvedValueOnce([doc(), doc({ id: 'doc-2', orderId: second, refId: second })])
      .mockResolvedValue([]);
    repository.findOrderForInvoice.mockImplementation(async (id: string) => orderRow({ id }));
    client.publish
      .mockResolvedValueOnce({ success: false, errorCode: 'InvalidInvoiceDate', description: 'x', items: [], raw: {} })
      .mockResolvedValueOnce({ success: false, errorCode: 'InvalidInvoiceDate', description: 'x', items: [], raw: {} })
      .mockResolvedValueOnce({
        success: true,
        errorCode: null,
        description: null,
        items: [{ refId: second, transactionId: 'TX', invNo: '1', invSeries: null, invDate: null, errorCode: null, description: null }],
        raw: {},
      });
    const result = await issuer.runTick();
    expect(result).toMatchObject({ issued: 1, review: 1 });
  });
});