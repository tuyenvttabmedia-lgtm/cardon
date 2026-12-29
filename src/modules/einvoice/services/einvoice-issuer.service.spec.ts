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
  };
  const client = {
    publish: jest.fn(),
    status: jest.fn(),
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
      expect(sent.InvoiceDetails).toHaveLength(2);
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
});