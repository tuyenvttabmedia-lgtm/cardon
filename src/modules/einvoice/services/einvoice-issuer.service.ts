import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  EInvoiceDocument,
  EInvoiceDocumentStatus,
  FulfillmentStatus,
  OrderChannel,
  OrderPaymentStatus,
  Prisma,
} from '@prisma/client';
import {
  ResolvedEInvoiceSettings,
  missingCredentialFields,
  missingPublishFields,
} from '../entities/einvoice-settings';
import {
  expectedInvoiceAmount,
  invoiceAmountDiffers,
  mapOrderToInvoiceInput,
  resolveInvoiceDate,
} from '../entities/einvoice-order.mapper';
import {
  EINVOICE_MAX_ATTEMPTS,
  blockingHint,
  classifyMisaError,
  einvoiceBackoffMs,
} from '../entities/misa-error.classifier';
import {
  BuiltMisaInvoice,
  EInvoiceOrderInput,
  EInvoiceSkipError,
  MisaInvoiceData,
  buildMisaInvoice,
  vietnamInvoiceDate,
} from '../entities/misa-invoice.builder';
import { toMisaDraftInvoice } from '../entities/misa-draft.builder';
import { MisaApiError, MisaMeinvoiceClient, MisaPublishItemResult } from '../providers/misa-meinvoice.client';
import { EInvoiceOrderRow, EInvoiceRepository } from '../repositories/einvoice.repository';
import { EInvoiceAlertService } from './einvoice-alert.service';
import { EInvoiceSettingsService } from './einvoice-settings.service';

const SCAN_LIMIT = 200;
const MISA_BATCH_SIZE = 30;
const MAX_BATCHES_PER_TICK = 10;
/** MISA: requests on one series must be sequential; leave a gap between batches. */
const BATCH_GAP_MS = 3_000;
const STALE_PUBLISHING_MS = 5 * 60 * 1000;
const BLOCKING_PAUSE_MS = 30 * 60 * 1000;
const GAP_LIST_LIMIT = 100;
const GAP_DIGEST_HOUR_VN = 20;
const GAP_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

export interface EInvoiceTickResult {
  state: 'disabled' | 'no_start' | 'paused' | 'missing_credentials' | 'dry_run' | 'ran';
  created: number;
  issued: number;
  /** Invoices pushed to MISA as drafts (draft mode only). */
  drafted: number;
  retried: number;
  review: number;
}

interface DocCounts {
  issued: number;
  drafted: number;
  retried: number;
  review: number;
}

function newCounts(): DocCounts {
  return { issued: 0, drafted: 0, retried: 0, review: 0 };
}

const LOCKED_STATUSES = new Set<EInvoiceDocumentStatus>([
  EInvoiceDocumentStatus.ISSUED,
  EInvoiceDocumentStatus.DRAFTED,
]);

function alreadyIssuedMessage(orderCode: string, doc: { status: string; invNo: string | null }): string {
  const number = doc.invNo ? `, số ${doc.invNo}` : '';
  if (LOCKED_STATUSES.has(doc.status as EInvoiceDocumentStatus)) {
    return `Đơn ${orderCode} đã có hóa đơn (${doc.status}${number}). Không xuất lại.`;
  }
  if (doc.status === EInvoiceDocumentStatus.PENDING || doc.status === EInvoiceDocumentStatus.PUBLISHING) {
    return `Đơn ${orderCode} đang có hóa đơn (${doc.status}). Không tạo thêm.`;
  }
  return `Đơn ${orderCode} đã có bản ghi hóa đơn (${doc.status}${number}). Không xuất lại — dùng Thử lại nếu cần.`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1000);
}

@Injectable()
export class EInvoiceIssuerService {
  private readonly logger = new Logger(EInvoiceIssuerService.name);
  /** Serializes cron ticks and manual actions inside one process (MISA wants sequential calls per series). */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repository: EInvoiceRepository,
    private readonly settingsService: EInvoiceSettingsService,
    private readonly client: MisaMeinvoiceClient,
    private readonly alerts: EInvoiceAlertService,
  ) {}

  getPauseState() {
    return this.settingsService.getPause();
  }

  async resume() {
    await this.settingsService.clearPause();
    return this.settingsService.getPause();
  }

  private async isPaused(): Promise<boolean> {
    return (await this.settingsService.getPause()).paused;
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  runTick(): Promise<EInvoiceTickResult> {
    return this.exclusive(() => this.tick());
  }

  private async tick(): Promise<EInvoiceTickResult> {
    const result: EInvoiceTickResult = { state: 'ran', created: 0, issued: 0, drafted: 0, retried: 0, review: 0 };
    const settings = await this.settingsService.resolve();
    if (!settings.enabled) return { ...result, state: 'disabled' };
    if (!settings.startFrom) return { ...result, state: 'no_start' };

    result.created = await this.scan(settings);
    if (settings.dryRun) return { ...result, state: 'dry_run' };
    if (await this.isPaused()) return { ...result, state: 'paused' };
    const missing = settings.issueMode === 'PUBLISH' ? missingPublishFields(settings) : missingCredentialFields(settings);
    if (missing.length > 0) {
      await this.alerts.alert(
        'MISSING_CREDENTIALS',
        `Đã bật xuất hóa đơn nhưng thiếu cấu hình: ${missing.join(', ')}.`,
      );
      return { ...result, state: 'missing_credentials' };
    }

    await this.repository.releaseStalePublishing(new Date(Date.now() - STALE_PUBLISHING_MS));
    for (let i = 0; i < MAX_BATCHES_PER_TICK; i++) {
      if (await this.isPaused()) break;
      const docs = await this.repository.claimPending(new Date(), MISA_BATCH_SIZE);
      if (docs.length === 0) break;
      // Draft mode must never reach /invoice/publishing.
      const batch =
        settings.issueMode === 'PUBLISH'
          ? await this.publishDocuments(settings, docs)
          : await this.draftDocuments(settings, docs);
      result.issued += batch.issued;
      result.drafted += batch.drafted;
      result.retried += batch.retried;
      result.review += batch.review;
      await sleep(BATCH_GAP_MS);
    }
    return result;
  }

  /** Creates one document per newly eligible order. Dry run stores the payload that would be sent. */
  private async scan(settings: ResolvedEInvoiceSettings): Promise<number> {
    const orders = await this.repository.findEligibleOrders(new Date(settings.startFrom!), SCAN_LIMIT);
    let created = 0;
    for (const order of orders) {
      const doc = await this.createDocumentForOrder(order, settings, settings.dryRun);
      if (doc) created++;
    }
    return created;
  }

  private async createDocumentForOrder(
    order: EInvoiceOrderRow,
    settings: ResolvedEInvoiceSettings,
    dryRun: boolean,
  ) {
    try {
      const invDate = resolveInvoiceDate(order);
      const built = buildMisaInvoice(mapOrderToInvoiceInput(order, settings), settings, invDate);
      const mismatch = this.amountMismatchMessage(order, built.totals.amount);
      if (mismatch) {
        const doc = await this.repository.createDocument({
          orderId: order.id,
          refId: order.id,
          status: EInvoiceDocumentStatus.NEEDS_REVIEW,
          invSeries: settings.invSeries || null,
          invTemplateNo: settings.invTemplateNo || null,
          payload: built.invoice as unknown as Prisma.InputJsonValue,
          lastErrorCode: 'AMOUNT_MISMATCH',
          lastErrorMessage: mismatch,
          ...this.totalsData(built),
        });
        if (doc) await this.alertReview(order.orderCode, 'AMOUNT_MISMATCH', mismatch);
        return doc;
      }
      return await this.repository.createDocument({
        orderId: order.id,
        refId: order.id,
        status: dryRun ? EInvoiceDocumentStatus.DRY_RUN : EInvoiceDocumentStatus.PENDING,
        invSeries: settings.invSeries || null,
        invTemplateNo: settings.invTemplateNo || null,
        payload: built.invoice as unknown as Prisma.InputJsonValue,
        ...this.totalsData(built),
      });
    } catch (error) {
      if (error instanceof EInvoiceSkipError) {
        return this.repository.createDocument({
          orderId: order.id,
          refId: order.id,
          status: EInvoiceDocumentStatus.SKIPPED,
          lastErrorCode: error.code,
          lastErrorMessage: error.message,
        });
      }
      throw error;
    }
  }

  private totalsData(built: BuiltMisaInvoice) {
    return {
      totalAmountWithoutVat: new Prisma.Decimal(built.totals.amountWithoutVat),
      totalVatAmount: new Prisma.Decimal(built.totals.vatAmount),
      totalAmount: new Prisma.Decimal(built.totals.amount),
    };
  }

  /** Rebuilds each payload with delivery InvDate and current tax rates, then publishes one MISA request. */
  private async publishDocuments(settings: ResolvedEInvoiceSettings, docs: EInvoiceDocument[]) {
    const counts = newCounts();
    const ready = await this.buildReady(settings, docs, counts);
    if (ready.length === 0) return counts;
    return this.sendPublish(settings, ready, counts);
  }

  private async buildReady(settings: ResolvedEInvoiceSettings, docs: EInvoiceDocument[], counts: DocCounts) {
    const ready: Array<{ doc: EInvoiceDocument; invoice: MisaInvoiceData }> = [];

    for (const doc of docs) {
      const order = await this.repository.findOrderForInvoice(doc.orderId);
      if (!order) {
        await this.markReview(doc, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng');
        counts.review++;
        continue;
      }
      try {
        const invDate = resolveInvoiceDate(order);
        const built = buildMisaInvoice(mapOrderToInvoiceInput(order, settings), settings, invDate);
        const mismatch = this.amountMismatchMessage(order, built.totals.amount);
        if (mismatch) {
          await this.markReview(doc, 'AMOUNT_MISMATCH', mismatch);
          counts.review++;
          continue;
        }
        await this.repository.update(doc.id, {
          payload: built.invoice as unknown as Prisma.InputJsonValue,
          invSeries: settings.invSeries,
          invTemplateNo: settings.invTemplateNo || null,
          ...this.totalsData(built),
        });
        ready.push({ doc, invoice: built.invoice });
      } catch (error) {
        const code = error instanceof EInvoiceSkipError ? error.code : 'BUILD_FAILED';
        await this.markReview(doc, code, errorMessage(error));
        counts.review++;
      }
    }
    return ready;
  }

  private async sendPublish(
    settings: ResolvedEInvoiceSettings,
    ready: Array<{ doc: EInvoiceDocument; invoice: MisaInvoiceData }>,
    counts: DocCounts,
  ) {
    let response;
    try {
      response = await this.client.publish(
        settings,
        ready.map((r) => r.invoice),
      );
    } catch (error) {
      const code = error instanceof MisaApiError ? error.code : 'NETWORK_ERROR';
      await this.handleBatchError(ready.map((r) => r.doc), code, errorMessage(error), counts);
      return counts;
    }

    if (response.items.length === 0) {
      const code = response.errorCode ?? (response.success ? 'EMPTY_RESULT' : 'UNKNOWN');
      await this.handleBatchError(
        ready.map((r) => r.doc),
        code,
        response.description ?? code,
        counts,
        response.raw,
      );
      return counts;
    }

    const byRef = new Map(response.items.map((item) => [item.refId.toLowerCase(), item]));
    for (const { doc } of ready) {
      const item = byRef.get(doc.refId.toLowerCase());
      if (!item) {
        await this.scheduleRetry(doc, 'MISSING_IN_RESULT', 'MISA không trả kết quả cho hóa đơn này');
        counts.retried++;
        continue;
      }
      await this.applyItemResult(settings, doc, item, counts);
    }
    return counts;
  }

  /**
   * Draft mode: rebuild each payload and create it as a DRAFT on the meInvoice web app.
   * One request per invoice so a rejected invoice never hides the result of the others.
   * Never calls /invoice/publishing — nothing is signed, numbered or sent to the tax authority.
   */
  private async draftDocuments(settings: ResolvedEInvoiceSettings, docs: EInvoiceDocument[]) {
    const counts = newCounts();
    const ready = await this.buildReady(settings, docs, counts);
    if (ready.length === 0) return counts;

    let templateId: string;
    try {
      templateId = await this.client.resolveDraftTemplateId(settings);
    } catch (error) {
      const code = error instanceof MisaApiError ? error.code : 'NETWORK_ERROR';
      await this.handleBatchError(ready.map((r) => r.doc), code, errorMessage(error), counts);
      return counts;
    }

    for (let i = 0; i < ready.length; i++) {
      const { doc, invoice } = ready[i];
      let response;
      try {
        response = await this.client.insertDrafts(settings, [toMisaDraftInvoice(invoice, templateId)]);
      } catch (error) {
        const code = error instanceof MisaApiError ? error.code : 'NETWORK_ERROR';
        const message = errorMessage(error);
        if (classifyMisaError(code) === 'BLOCKING') {
          await this.pause(code, message);
          for (const rest of ready.slice(i)) await this.releaseToPending(rest.doc, code, message);
          counts.retried += ready.length - i;
          return counts;
        }
        await this.handleBatchError([doc], code, message, counts);
        continue;
      }

      if (response.success && response.errors.length === 0) {
        await this.markDrafted(doc, response.raw);
        counts.drafted++;
        continue;
      }
      const code = response.errorCode ?? 'DRAFT_REJECTED';
      const message = response.description ?? (response.errors.join('; ') || code);
      if (classifyMisaError(code) === 'DUPLICATE') {
        // Same RefID is already on MISA (e.g. earlier request timed out after MISA stored it).
        await this.markDrafted(doc, response.raw);
        counts.drafted++;
        continue;
      }
      await this.handleBatchError([doc], code, message, counts, response.raw);
      if (classifyMisaError(code) === 'BLOCKING') {
        for (const rest of ready.slice(i + 1)) await this.releaseToPending(rest.doc, code, message);
        counts.retried += ready.length - i - 1;
        return counts;
      }
    }
    return counts;
  }

  private async markDrafted(doc: EInvoiceDocument, raw: unknown) {
    await this.repository.update(doc.id, {
      status: EInvoiceDocumentStatus.DRAFTED,
      lastErrorCode: null,
      lastErrorMessage: null,
      nextAttemptAt: null,
      lastResponse: (raw ?? null) as Prisma.InputJsonValue,
    });
  }
  private async applyItemResult(
    settings: ResolvedEInvoiceSettings,
    doc: EInvoiceDocument,
    item: MisaPublishItemResult,
    counts: DocCounts,
  ) {
    if (!item.errorCode) {
      await this.markIssued(doc, item, item);
      counts.issued++;
      return;
    }
    const message = item.description ?? item.errorCode;
    switch (classifyMisaError(item.errorCode)) {
      case 'DUPLICATE': {
        const synced = await this.syncFromMisa(settings, doc);
        if (synced) counts.issued++;
        else counts.review++;
        return;
      }
      case 'BLOCKING':
        await this.pause(item.errorCode, message);
        await this.releaseToPending(doc, item.errorCode, message);
        counts.retried++;
        return;
      case 'RETRY':
      case 'AUTH':
        await this.scheduleRetry(doc, item.errorCode, message);
        counts.retried++;
        return;
      default:
        await this.markReview(doc, item.errorCode, message, item);
        counts.review++;
    }
  }

  private async handleBatchError(
    docs: EInvoiceDocument[],
    code: string,
    message: string,
    counts: DocCounts,
    raw?: unknown,
  ) {
    const action = classifyMisaError(code);
    if (action === 'BLOCKING') {
      await this.pause(code, message);
      for (const doc of docs) await this.releaseToPending(doc, code, message);
      counts.retried += docs.length;
      return;
    }
    if (action === 'REVIEW') {
      for (const doc of docs) await this.markReview(doc, code, message, raw);
      counts.review += docs.length;
      return;
    }
    // Transport errors and timeouts are ambiguous: retry later, MISA rejects a second RefID as duplicate.
    for (const doc of docs) await this.scheduleRetry(doc, code, message);
    counts.retried += docs.length;
  }

  /** Reads the invoice from MISA by RefID and stores it as issued. */
  private async syncFromMisa(settings: ResolvedEInvoiceSettings, doc: EInvoiceDocument): Promise<boolean> {
    try {
      const rows = await this.client.status(settings, [doc.refId], 2);
      const row = rows[0];
      if (row && (row.transactionId || row.invNo)) {
        await this.markIssued(doc, { transactionId: row.transactionId, invNo: row.invNo, invDate: row.invDate }, row.raw);
        return true;
      }
      await this.markReview(doc, 'DuplicateInvoiceRefID', 'RefID đã tồn tại trên MISA nhưng không tra được trạng thái');
      return false;
    } catch (error) {
      await this.markReview(doc, 'DuplicateInvoiceRefID', `Tra trạng thái MISA lỗi: ${errorMessage(error)}`);
      return false;
    }
  }

  private async markIssued(
    doc: EInvoiceDocument,
    info: { transactionId: string | null; invNo: string | null; invDate?: string | null; invSeries?: string | null },
    raw: unknown,
  ) {
    await this.repository.update(doc.id, {
      status: EInvoiceDocumentStatus.ISSUED,
      transactionId: info.transactionId,
      invNo: info.invNo,
      invDate: info.invDate ?? (doc.payload as { InvDate?: string } | null)?.InvDate ?? null,
      ...(info.invSeries ? { invSeries: info.invSeries } : {}),
      issuedAt: new Date(),
      lastErrorCode: null,
      lastErrorMessage: null,
      nextAttemptAt: null,
      lastResponse: (raw ?? null) as Prisma.InputJsonValue,
    });
  }

  private async scheduleRetry(doc: EInvoiceDocument, code: string, message: string) {
    if (doc.attempts >= EINVOICE_MAX_ATTEMPTS) {
      await this.markReview(doc, code, `Hết ${EINVOICE_MAX_ATTEMPTS} lần thử: ${message}`);
      return;
    }
    await this.repository.update(doc.id, {
      status: EInvoiceDocumentStatus.PENDING,
      nextAttemptAt: new Date(Date.now() + einvoiceBackoffMs(doc.attempts)),
      lastErrorCode: code,
      lastErrorMessage: message.slice(0, 1000),
    });
  }

  /** Blocking errors are not the invoice's fault: put it back without burning an attempt. */
  private async releaseToPending(doc: EInvoiceDocument, code: string, message: string) {
    await this.repository.update(doc.id, {
      status: EInvoiceDocumentStatus.PENDING,
      attempts: Math.max(0, doc.attempts - 1),
      nextAttemptAt: new Date(Date.now() + BLOCKING_PAUSE_MS),
      lastErrorCode: code,
      lastErrorMessage: message.slice(0, 1000),
    });
  }

  private amountMismatchMessage(order: EInvoiceOrderRow, invoiceAmount: number): string | null {
    const expected = expectedInvoiceAmount(order);
    if (!invoiceAmountDiffers(invoiceAmount, expected)) return null;
    return `Tổng hóa đơn ${Math.round(invoiceAmount).toLocaleString('vi-VN')}đ lệch số tiền đơn ${expected.toLocaleString('vi-VN')}đ`;
  }

  private async alertReview(orderCode: string, code: string, message: string) {
    await this.alerts.alert(
      `NEEDS_REVIEW:${orderCode}`,
      `Hóa đơn ${orderCode} cần xem: ${code} — ${message}`,
    );
  }

  private async markReview(doc: EInvoiceDocument, code: string, message: string, raw?: unknown) {
    await this.repository.update(doc.id, {
      status: EInvoiceDocumentStatus.NEEDS_REVIEW,
      nextAttemptAt: null,
      lastErrorCode: code.slice(0, 128),
      lastErrorMessage: message.slice(0, 1000),
      ...(raw !== undefined ? { lastResponse: raw as Prisma.InputJsonValue } : {}),
    });
    const order = await this.repository.findOrderCode(doc.orderId);
    await this.alertReview(order?.orderCode ?? doc.orderId, code, message);
  }

  private async pause(code: string, message: string) {
    await this.settingsService.setPause(new Date(Date.now() + BLOCKING_PAUSE_MS), `${code}: ${message}`);
    await this.alerts.alert(
      code,
      `Tạm dừng phát hành 30 phút. ${blockingHint(code)}\nMã lỗi: ${code} — ${message}`,
    );
  }

  // ---- Admin actions ----

  gapSince(settings: ResolvedEInvoiceSettings, now: Date = new Date()): Date {
    if (settings.startFrom) return new Date(settings.startFrom);
    return new Date(now.getTime() - GAP_LOOKBACK_MS);
  }

  async listGaps() {
    const settings = await this.settingsService.resolve();
    const since = this.gapSince(settings);
    const [total, items] = await Promise.all([
      this.repository.countGapOrders(since),
      this.repository.findGapOrders(since, GAP_LIST_LIMIT),
    ]);
    return {
      since: since.toISOString(),
      total,
      items: items.map((row) => ({
        orderId: row.id,
        orderCode: row.orderCode,
        createdAt: row.createdAt.toISOString(),
        sellAmount: row.sellAmount.toString(),
        customerPaid: row.customerPaid.toString(),
        invoiceStatus: row.einvoiceDocument?.status ?? null,
        lastErrorCode: row.einvoiceDocument?.lastErrorCode ?? null,
      })),
    };
  }

  /** After 20:00 Vietnam time, alert once per day when auto-issue is on and gaps remain. */
  async maybeAlertGaps(now: Date = new Date()): Promise<void> {
    const settings = await this.settingsService.resolve();
    if (!settings.enabled) return;
    const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    if (vn.getUTCHours() < GAP_DIGEST_HOUR_VN) return;
    const date = vn.toISOString().slice(0, 10);
    if ((await this.settingsService.getReconcileStamp()) === date) return;
    const gaps = await this.listGaps();
    await this.settingsService.setReconcileStamp(date);
    if (gaps.total === 0) return;
    const sample = gaps.items
      .slice(0, 8)
      .map((row) => row.orderCode)
      .join(', ');
    await this.alerts.alert(
      `GAP_DIGEST:${date}`,
      `Đối soát cuối ngày ${date}: ${gaps.total} đơn đã thanh toán + đã giao chưa có hóa đơn nháp/phát hành.\n${sample}`,
    );
  }

  async previewForOrderCode(orderCode: string) {
    const settings = await this.settingsService.resolve();
    const found = await this.repository.findOrderIdByCode(orderCode.trim());
    if (!found) throw new NotFoundException('Không tìm thấy đơn hàng');
    const order = await this.repository.findOrderForInvoice(found.id);
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
    try {
      const built = buildMisaInvoice(
        mapOrderToInvoiceInput(order, settings),
        settings,
        resolveInvoiceDate(order),
      );
      const mismatch = this.amountMismatchMessage(order, built.totals.amount);
      if (mismatch) return { ok: false as const, code: 'AMOUNT_MISMATCH', message: mismatch };
      return { ok: true as const, invoice: built.invoice, totals: built.totals };
    } catch (error) {
      if (error instanceof EInvoiceSkipError) {
        return { ok: false as const, code: error.code, message: error.message };
      }
      throw error;
    }
  }

  /** Manual enqueue for one order (e.g. delivered before the cut-over). Same retail scope as the scanner. */
  async enqueueOrder(orderCode: string) {
    const found = await this.repository.findOrderIdByCode(orderCode.trim());
    if (!found) throw new NotFoundException('Không tìm thấy đơn hàng');
    const existing = await this.repository.findByOrderId(found.id);
    if (existing) {
      throw new BadRequestException(alreadyIssuedMessage(orderCode.trim(), existing));
    }
    const order = await this.repository.findOrderForInvoice(found.id);
    const meta = await this.repository.findOrderScope(found.id);
    if (!order || !meta) throw new NotFoundException('Không tìm thấy đơn hàng');
    if (
      meta.channel !== OrderChannel.B2C ||
      meta.agentId ||
      meta.paymentStatus !== OrderPaymentStatus.PAID ||
      meta.fulfillmentStatus !== FulfillmentStatus.COMPLETED ||
      meta.deletedAt
    ) {
      throw new BadRequestException('Chỉ xuất cho đơn bán lẻ đã thanh toán và đã giao xong');
    }
    const settings = await this.settingsService.resolve();
    const doc = await this.createDocumentForOrder(order, settings, false);
    if (doc) return doc;
    const raced = await this.repository.findByOrderId(found.id);
    if (raced) throw new BadRequestException(alreadyIssuedMessage(order.orderCode, raced));
    throw new BadRequestException('Không tạo được hóa đơn cho đơn này');
  }

  async requeue(id: string) {
    const current = await this.repository.findById(id);
    if (!current) throw new NotFoundException('Không tìm thấy hóa đơn');
    if (
      LOCKED_STATUSES.has(current.status) ||
      current.status === EInvoiceDocumentStatus.PENDING ||
      current.status === EInvoiceDocumentStatus.PUBLISHING
    ) {
      throw new BadRequestException(alreadyIssuedMessage(current.order.orderCode, current));
    }
    const result = await this.repository.requeue(id);
    if (result.count === 0) {
      throw new BadRequestException('Chỉ thử lại được hóa đơn đang Cần xem / Bỏ qua / Chạy thử');
    }
    return this.repository.findById(id);
  }

  /**
   * One-click rehearsal of the whole chain: «customer paid» → build invoice → MISA login → template → DRAFT.
   * Nothing is stored (no order, no einvoice_documents row) and nothing is published. The draft carries a
   * random RefID and BuyerOrderCode `TEST-…`, so the accountant can delete it in MISA.
   * Always uses a sample paid order. A real order code is refused so a TEST draft cannot later
   * collide with the real invoice of that sale (different RefID).
   */
  runDraftTestFlow(orderCode?: string) {
    return this.exclusive(async () => {
      const steps: Array<{ step: string; ok: boolean; detail: string }> = [];
      const fail = (step: string, detail: string, extra: Record<string, unknown> = {}) => {
        steps.push({ step, ok: false, detail });
        return { ok: false, steps, ...extra };
      };
      const settings = await this.settingsService.resolve();
      const missing = missingCredentialFields(settings);
      if (missing.length > 0) return fail('config', `Thiếu cấu hình MISA: ${missing.join(', ')}`);
      if (orderCode?.trim()) {
        return fail('order', 'Luồng chạy thử chỉ dùng đơn mẫu. Bỏ trống mã đơn để không tạo hóa đơn trùng với đơn thật.');
      }

      // 1. Sample paid + delivered order. Real orders stay on preview only.
      const refId = randomUUID();
      const testCode = `TEST-MAU-${refId.slice(0, 4).toUpperCase()}`;
      const input: EInvoiceOrderInput = {
        orderId: refId,
        orderCode: testCode,
        receiverEmail: null,
        items: [
          { line: 'PHONE_CARD', sku: 'TEST-VT100', productSlug: 'viettel-card', productName: 'Thẻ Viettel', variantName: 'Viettel 100.000đ', faceValue: 100_000, unitPriceInclVat: 100_000, quantity: 1 },
          { line: 'GAME_CARD', sku: 'TEST-GAR50', productSlug: 'garena-card', productName: 'Thẻ Garena', variantName: 'Garena 50.000đ', faceValue: 50_000, unitPriceInclVat: 50_000, quantity: 2 },
        ],
      };
      const invDate = vietnamInvoiceDate();
      steps.push({ step: 'order', ok: true, detail: 'Giả lập khách thanh toán thành công: 1 thẻ Viettel 100K + 2 thẻ Garena 50K (không tạo đơn thật)' });

      // 2. Build the invoice exactly like production would.
      let built: BuiltMisaInvoice;
      try {
        built = buildMisaInvoice({ ...input, orderId: refId, orderCode: testCode }, settings, invDate);
      } catch (error) {
        return fail('build', errorMessage(error));
      }
      steps.push({ step: 'build', ok: true, detail: `Dựng hóa đơn: ${built.invoice.OriginalInvoiceDetail.length} dòng, tổng ${built.totals.amount.toLocaleString('vi-VN')}đ (VAT ${built.totals.vatAmount.toLocaleString('vi-VN')}đ), ký hiệu ${settings.invSeries}, ngày ${invDate}` });

      // 3. MISA login + template.
      let templateId: string;
      try {
        await this.client.getToken(settings);
        steps.push({ step: 'token', ok: true, detail: 'Đăng nhập MISA thành công' });
        templateId = await this.client.resolveDraftTemplateId(settings);
        steps.push({ step: 'template', ok: true, detail: `Mẫu ${settings.invSeries} → ${templateId}` });
        await this.client.getWebToken(settings, true);
        steps.push({
          step: 'draft_token',
          ok: true,
          detail: `Đăng nhập API hóa đơn nháp (invoiceweb) thành công — Data: ${this.client.webTokenShape ?? '?'}`,
        });
      } catch (error) {
        const last = steps[steps.length - 1]?.step;
        return fail(last === 'template' ? 'draft_token' : last === 'token' ? 'template' : 'token', errorMessage(error));
      }

      // 4. Draft only.
      const payload = toMisaDraftInvoice(built.invoice, templateId);
      try {
        const response = await this.client.insertDrafts(settings, [payload]);
        if (!response.success || response.errors.length > 0) {
          return fail(
            'draft',
            `MISA từ chối: ${response.errorCode ?? 'không rõ mã'} — ${response.description ?? (response.errors.join('; ') || 'không có mô tả')}`,
            { payload, misaResponse: response.raw },
          );
        }
        steps.push({ step: 'draft', ok: true, detail: `Đã tạo HÓA ĐƠN NHÁP trên MISA (RefID ${refId}, mã ${testCode}). Chưa ký, chưa phát hành.` });
        return { ok: true, steps, refId, buyerOrderCode: testCode, payload, misaResponse: response.raw };
      } catch (error) {
        if (error instanceof MisaApiError && error.code === 'HTTP_401') {
          // Authorization problem: report which header combination (if any) MISA accepts.
          const probe = await this.client.probeDraftInsert(settings, payload).catch((e) => ({ probeError: errorMessage(e) }));
          return fail('draft', errorMessage(error), { payload, probe });
        }
        return fail('draft', errorMessage(error), { payload });
      }
    });
  }
  /** Creates one PENDING document as a DRAFT on MISA now, regardless of the auto-issue switch. Never publishes. */
  draftNow(id: string) {
    return this.exclusive(async () => {
      const settings = await this.settingsService.resolve();
      const missing = missingCredentialFields(settings);
      if (missing.length > 0) {
        throw new BadRequestException(`Thiếu cấu hình MISA: ${missing.join(', ')}`);
      }
      const doc = await this.repository.findById(id);
      if (!doc) throw new NotFoundException('Không tìm thấy hóa đơn');
      if (LOCKED_STATUSES.has(doc.status)) {
        throw new BadRequestException(alreadyIssuedMessage(doc.order.orderCode, doc));
      }
      if (doc.status !== EInvoiceDocumentStatus.PENDING) {
        throw new BadRequestException('Chỉ tạo nháp cho hóa đơn đang Chờ phát hành');
      }
      const claimed = await this.repository.claimOne(id, new Date());
      if (!claimed) throw new BadRequestException('Hóa đơn đang được xử lý');
      await this.draftDocuments(settings, [claimed]);
      return this.repository.findById(id);
    });
  }
  /** Publishes one PENDING document now, regardless of the auto-issue switch. */
  publishNow(id: string) {
    return this.exclusive(async () => {
      const settings = await this.settingsService.resolve();
      if (settings.issueMode !== 'PUBLISH') {
        throw new BadRequestException('Đang ở chế độ chỉ tạo nháp — chuyển sang «Phát hành luôn» trong cấu hình MISA trước khi phát hành');
      }
      const missing = missingPublishFields(settings);
      if (missing.length > 0) {
        throw new BadRequestException(`Thiếu cấu hình MISA: ${missing.join(', ')}`);
      }
      const doc = await this.repository.findById(id);
      if (!doc) throw new NotFoundException('Không tìm thấy hóa đơn');
      if (LOCKED_STATUSES.has(doc.status)) {
        throw new BadRequestException(alreadyIssuedMessage(doc.order.orderCode, doc));
      }
      if (doc.status !== EInvoiceDocumentStatus.PENDING) {
        throw new BadRequestException('Chỉ phát hành ngay hóa đơn đang Chờ phát hành');
      }
      const claimed = await this.repository.claimOne(id, new Date());
      if (!claimed) throw new BadRequestException('Hóa đơn đang được xử lý');
      await this.publishDocuments(settings, [claimed]);
      return this.repository.findById(id);
    });
  }

  refreshStatus(id: string) {
    return this.exclusive(async () => {
      const settings = await this.settingsService.resolve();
      const doc = await this.repository.findById(id);
      if (!doc) throw new NotFoundException('Không tìm thấy hóa đơn');
      if (!doc.transactionId) throw new BadRequestException('Hóa đơn chưa có mã tra cứu MISA');
      const rows = await this.client.status(settings, [doc.transactionId], 1);
      const row = rows[0];
      if (row) {
        await this.repository.update(doc.id, {
          ...(row.invNo ? { invNo: row.invNo } : {}),
          ...(row.invDate ? { invDate: row.invDate } : {}),
          lastResponse: row.raw as Prisma.InputJsonValue,
        });
      }
      return { document: await this.repository.findById(id), misa: row?.raw ?? null };
    });
  }

  async downloadPdf(id: string): Promise<{ fileName: string; data: Buffer }> {
    const settings = await this.settingsService.resolve();
    const doc = await this.repository.findById(id);
    if (!doc) throw new NotFoundException('Không tìm thấy hóa đơn');
    if (doc.status !== EInvoiceDocumentStatus.ISSUED || !doc.transactionId) {
      throw new BadRequestException('Chỉ tải được hóa đơn đã phát hành');
    }
    const data = await this.client.downloadPdf(settings, doc.transactionId);
    return { fileName: `hoa-don-${doc.invNo ?? doc.order.orderCode}.pdf`, data };
  }

  async testConnection() {
    const settings = await this.settingsService.resolve();
    const missing = missingCredentialFields(settings).filter((f) => f !== 'invSeries');
    if (missing.length > 0) {
      return { ok: false, step: 'config', message: `Thiếu cấu hình: ${missing.join(', ')}` };
    }
    try {
      this.client.clearToken();
      this.client.resetLoginCooldown();
      await this.client.getToken(settings, true);
      await this.client.getWebToken(settings, true);
    } catch (error) {
      return { ok: false, step: 'token', message: errorMessage(error) };
    }
    const report: Record<string, unknown> = { ok: true, step: 'done', token: true };
    try {
      const templates = await this.client.getTemplates(settings);
      report.templates = templates;
      report.seriesFound = settings.invSeries
        ? templates.some((t) => String((t as Record<string, unknown>).InvSeries ?? '').toUpperCase() === settings.invSeries)
        : null;
    } catch (error) {
      report.ok = false;
      report.templatesError = errorMessage(error);
    }
    if (settings.invSeries) {
      // Draft API uses its own token + template id; this is what draft mode needs.
      try {
        report.draftTemplateId = await this.client.resolveDraftTemplateId(settings);
      } catch (error) {
        report.ok = false;
        report.draftError = errorMessage(error);
      }
    }
    if (settings.signType === 2) {
      try {
        const certificates = await this.client.getCertificates(settings);
        report.certificateCount = certificates.length;
        if (certificates.length === 0) {
          report.ok = false;
          report.certificatesError = 'Chưa có chứng thư số HSM/eSign — chưa phát hành được với SignType 2';
        }
      } catch (error) {
        report.ok = false;
        report.certificatesError = errorMessage(error);
      }
    }
    return report;
  }
}
