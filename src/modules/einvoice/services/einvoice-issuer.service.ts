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
  sameSeriesTemplate,
} from '../entities/einvoice-settings';
import {
  expectedInvoiceAmount,
  invoiceAmountDiffers,
  mapOrderToInvoiceInput,
  readInvoiceMetadata,
  resolveInvoiceDate,
} from '../entities/einvoice-order.mapper';
import { isValidVnTaxCode, normalizeTaxCode } from '../entities/tax-code.util';
import { CorrectEInvoiceDto, ResolveEInvoiceDto, UpdateEInvoiceSettingsDto } from '../dto/einvoice.dto';
import {
  EINVOICE_MAX_ATTEMPTS,
  INVOICE_DATE_ERRORS,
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
import {
  MISA_DRAFT_EMAIL_MAX,
  MisaDraftInvoice,
  sameDraftContent,
  toMisaDraftInvoice,
} from '../entities/misa-draft.builder';
import {
  asWebPublished,
  MisaApiError,
  MisaMeinvoiceClient,
  MisaPublishItemResult,
  MisaStatusItem,
  pickField,
} from '../providers/misa-meinvoice.client';
import {
  DRAFT_MISSING,
  EInvoiceOrderRow,
  EInvoiceRepository,
  RESOLVED_CANCELLED,
  RESOLVED_CODES,
  RESOLVED_MANUAL,
} from '../repositories/einvoice.repository';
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
const LEASE_TTL_MS = 10 * 60 * 1000;
const MONITOR_INTERVAL_MS = 10 * 60 * 1000;
const MONITOR_BATCH = 30;
const TAX_CHECK_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
/** Consecutive failed monitor runs before alerting, so one MISA blip stays quiet. */
const MONITOR_FAILURES_BEFORE_ALERT = 3;
const TAX_ACCEPTED = 2;
const TAX_REJECTED = new Set([3, 4]);
/** Skips that are expected by configuration and need no alert. */
const QUIET_SKIP_CODES = new Set(['LINE_DISABLED', 'SANDBOX_ORDER']);
const EDITABLE_STATUSES: EInvoiceDocumentStatus[] = [
  EInvoiceDocumentStatus.NEEDS_REVIEW,
  EInvoiceDocumentStatus.SKIPPED,
  EInvoiceDocumentStatus.DRY_RUN,
];

export interface EInvoiceTickResult {
  state: 'disabled' | 'no_start' | 'scheduled' | 'busy' | 'paused' | 'missing_credentials' | 'dry_run' | 'ran';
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

interface DraftLookup {
  published: Map<string, MisaStatusItem>;
  present: Set<string>;
  /** False when MISA returned a row that could not be matched to a RefID. */
  reliable: boolean;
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
  private lastMonitorAt = 0;
  private monitorFailures = 0;
  private readonly disabledLineAlerts = new Set<string>();

  constructor(
    private readonly repository: EInvoiceRepository,
    private readonly settingsService: EInvoiceSettingsService,
    private readonly client: MisaMeinvoiceClient,
    private readonly alerts: EInvoiceAlertService,
  ) {}

  async updateSettings(adminId: string, dto: UpdateEInvoiceSettingsDto) {
    const before = (await this.settingsService.resolve()).startFrom;
    const view = await this.settingsService.update(adminId, dto);
    if (view.startFrom && (!before || Date.parse(view.startFrom) > Date.parse(before))) {
      await this.repository.holdBeforeStart(new Date(view.startFrom));
    }
    return view;
  }

  getPauseState() {
    return this.settingsService.getPause();
  }

  async resume() {
    await this.settingsService.clearPause();
    await this.repository.wakePending();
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

  private async withLease<T>(fn: () => Promise<T>, onBusy: () => T): Promise<T> {
    const owner = randomUUID();
    if (!(await this.repository.acquireLease(owner, LEASE_TTL_MS))) return onBusy();
    const heartbeat = setInterval(() => {
      void this.repository.acquireLease(owner, LEASE_TTL_MS).catch(() => undefined);
    }, LEASE_TTL_MS / 3);
    heartbeat.unref?.();
    try {
      return await fn();
    } finally {
      clearInterval(heartbeat);
      await this.repository.releaseLease(owner).catch(() => undefined);
    }
  }

  private manualLease<T>(fn: () => Promise<T>): Promise<T> {
    return this.exclusive(() =>
      this.withLease(fn, () => {
        throw new BadRequestException('Hệ thống đang gửi hóa đơn sang MISA, vui lòng thử lại sau ít phút');
      }),
    );
  }

  runTick(): Promise<EInvoiceTickResult> {
    return this.exclusive(async () => {
      const settings = await this.settingsService.resolve();
      if (!settings.enabled) return { state: 'disabled' as const, created: 0, ...newCounts() };
      return this.withLease(
        () => this.tick(),
        () => ({ state: 'busy' as const, created: 0, ...newCounts() }),
      );
    });
  }

  async alertTickFailure(error: unknown): Promise<void> {
    await this.alerts.alert('TICK_FAILED', `Tiến trình tự xuất hóa đơn gặp lỗi: ${errorMessage(error)}`);
  }

  private async tick(): Promise<EInvoiceTickResult> {
    const result: EInvoiceTickResult = { state: 'ran', created: 0, issued: 0, drafted: 0, retried: 0, review: 0 };
    const settings = await this.settingsService.resolve();
    if (!settings.enabled) return { ...result, state: 'disabled' };
    if (!settings.startFrom) return { ...result, state: 'no_start' };
    const startFrom = new Date(settings.startFrom);
    if (startFrom.getTime() > Date.now()) return { ...result, state: 'scheduled' };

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

    await this.repository.promoteDryRuns(startFrom);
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
      try {
        const doc = await this.createDocumentForOrder(order, settings, settings.dryRun);
        if (doc) created++;
      } catch (error) {
        // One broken order must not stall every later invoice.
        const message = errorMessage(error);
        const doc = await this.repository.createDocument({
          orderId: order.id,
          refId: order.id,
          status: EInvoiceDocumentStatus.NEEDS_REVIEW,
          lastErrorCode: 'BUILD_FAILED',
          lastErrorMessage: message,
        });
        if (doc) {
          created++;
          await this.alertReview(order.orderCode, 'BUILD_FAILED', message);
        }
      }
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
          invSeries: built.invoice.InvSeries || null,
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
        invSeries: built.invoice.InvSeries || null,
        invTemplateNo: settings.invTemplateNo || null,
        payload: built.invoice as unknown as Prisma.InputJsonValue,
        ...this.totalsData(built),
      });
    } catch (error) {
      if (error instanceof EInvoiceSkipError) {
        const doc = await this.repository.createDocument({
          orderId: order.id,
          refId: order.id,
          status: EInvoiceDocumentStatus.SKIPPED,
          lastErrorCode: error.code,
          lastErrorMessage: error.message,
        });
        if (doc && error.code === 'LINE_DISABLED' && !dryRun) {
          await this.alertDisabledLine(error.message, order.orderCode);
        }
        if (doc && !QUIET_SKIP_CODES.has(error.code)) {
          await this.alerts.alert(
            `SKIPPED:${order.orderCode}`,
            `Đơn ${order.orderCode} bị bỏ qua khi xuất hóa đơn: ${error.code} — ${error.message}`,
          );
        }
        return doc;
      }
      throw error;
    }
  }

  /** Once a day per group: a sold product group has automatic invoicing switched off. */
  private async alertDisabledLine(message: string, orderCode: string) {
    const today = vietnamInvoiceDate();
    const key = `${today}:${message}`;
    if (this.disabledLineAlerts.has(key)) return;
    for (const seen of this.disabledLineAlerts) if (!seen.startsWith(today)) this.disabledLineAlerts.delete(seen);
    this.disabledLineAlerts.add(key);
    await this.alerts.alert(
      `LINE_DISABLED:${key}`,
      `Có đơn bán (${orderCode}) nhưng ${message}. Bật nhóm này trong cấu hình hóa đơn nếu cần xuất.`,
    );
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
      const ineligible = this.ineligibleReason(order);
      if (ineligible) {
        await this.markReview(doc, 'ORDER_NOT_ELIGIBLE', ineligible);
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
          invSeries: built.invoice.InvSeries,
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
    // MISA rejects an invoice dated before the last one published on the series.
    return ready.sort((a, b) => a.invoice.InvDate.localeCompare(b.invoice.InvDate));
  }

  private ineligibleReason(order: EInvoiceOrderRow): string | null {
    if (order.deletedAt) return 'Đơn hàng đã bị xóa';
    if (order.paymentStatus !== OrderPaymentStatus.PAID) {
      return `Đơn không còn ở trạng thái đã thanh toán (${order.paymentStatus})`;
    }
    if (order.fulfillmentStatus !== FulfillmentStatus.COMPLETED) {
      return `Đơn không còn ở trạng thái đã giao xong (${order.fulfillmentStatus})`;
    }
    if (order.channel !== OrderChannel.B2C || order.agentId) return 'Đơn không thuộc kênh bán lẻ';
    return null;
  }

  private async sendPublish(
    settings: ResolvedEInvoiceSettings,
    ready: Array<{ doc: EInvoiceDocument; invoice: MisaInvoiceData }>,
    counts: DocCounts,
  ): Promise<DocCounts> {
    const certError = await this.signingCertificateError(settings);
    if (certError) {
      for (const item of ready) {
        if (certError.retry) {
          await this.scheduleRetry(item.doc, certError.code, certError.message);
          counts.retried++;
        } else {
          await this.markReview(item.doc, certError.code, certError.message);
          counts.review++;
        }
      }
      return counts;
    }
    return this.sendSignedBatch(settings, ready, 2, counts);
  }

  /** Invoices are not published unsigned when the remote certificate cannot be confirmed. */
  private async signingCertificateError(
    settings: ResolvedEInvoiceSettings,
  ): Promise<{ code: string; message: string; retry: boolean } | null> {
    try {
      const certificates = await this.client.getCertificates(settings);
      if (certificates.length === 0) {
        return {
          code: 'MISSING_CERTIFICATE',
          message: 'Chưa có chứng thư số HSM/eSign — chưa phát hành được vì hóa đơn cần hiện chữ ký số',
          retry: false,
        };
      }
      return null;
    } catch (error) {
      const code = error instanceof MisaApiError ? error.code : 'NETWORK_ERROR';
      return { code, message: errorMessage(error), retry: true };
    }
  }

  private async sendSignedBatch(
    settings: ResolvedEInvoiceSettings,
    ready: Array<{ doc: EInvoiceDocument; invoice: MisaInvoiceData }>,
    signType: 2 | 5,
    counts: DocCounts,
  ): Promise<DocCounts> {
    let response;
    try {
      response = await this.client.publish(
        settings,
        ready.map((r) => r.invoice),
        signType,
      );
    } catch (error) {
      const code = error instanceof MisaApiError ? error.code : 'NETWORK_ERROR';
      if (ready.length > 1 && classifyMisaError(code) === 'REVIEW') return this.sendOneByOne(settings, ready, counts);
      await this.handleBatchError(ready.map((r) => r.doc), code, errorMessage(error), counts);
      return counts;
    }

    if (response.items.length === 0) {
      const code = response.errorCode ?? (response.success ? 'EMPTY_RESULT' : 'UNKNOWN');
      if (ready.length > 1 && classifyMisaError(code) === 'REVIEW') return this.sendOneByOne(settings, ready, counts);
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
    for (const { doc, invoice } of ready) {
      const item = byRef.get(doc.refId.toLowerCase());
      if (!item) {
        await this.scheduleRetry(doc, 'MISSING_IN_RESULT', 'MISA không trả kết quả cho hóa đơn này');
        counts.retried++;
        continue;
      }
      await this.applyItemResult(
        settings,
        doc,
        { ...item, invDate: item.invDate ?? invoice.InvDate, invSeries: item.invSeries ?? invoice.InvSeries },
        counts,
      );
    }
    return counts;
  }

  /** Isolates the rejected invoice so the rest of the batch still goes out. */
  private async sendOneByOne(
    settings: ResolvedEInvoiceSettings,
    ready: Array<{ doc: EInvoiceDocument; invoice: MisaInvoiceData }>,
    counts: DocCounts,
  ) {
    let rejectedInRow = 0;
    for (let i = 0; i < ready.length; i++) {
      // Repeated rejections look systemic; stop before MISA blocks the connection.
      if (rejectedInRow >= 3 || (await this.isPaused())) {
        for (const rest of ready.slice(i)) {
          await this.releaseToPending(rest.doc, 'PAUSED', 'Tạm hoãn do MISA đang từ chối hóa đơn');
        }
        counts.retried += ready.length - i;
        break;
      }
      await sleep(BATCH_GAP_MS);
      const before = counts.review;
      await this.sendPublish(settings, [ready[i]], counts);
      rejectedInRow = counts.review > before ? rejectedInRow + 1 : 0;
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
      if ((invoice.ReceiverEmail?.length ?? 0) > MISA_DRAFT_EMAIL_MAX) {
        await this.markReview(
          doc,
          'EMAIL_TOO_LONG',
          `Email nhận hóa đơn dài quá ${MISA_DRAFT_EMAIL_MAX} ký tự (giới hạn của hóa đơn nháp MISA). Bấm «Sửa» để đổi email.`,
        );
        counts.review++;
        continue;
      }
      const draft = toMisaDraftInvoice(invoice, templateId);
      let response;
      try {
        response = await this.client.insertDrafts(settings, [draft]);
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
        await this.adoptExistingDraft(settings, doc, draft, response.raw, counts);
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

  /** Keeps an existing MISA draft only when it matches what was about to be sent. */
  private async adoptExistingDraft(
    settings: ResolvedEInvoiceSettings,
    doc: EInvoiceDocument,
    draft: MisaDraftInvoice,
    raw: unknown,
    counts: DocCounts,
  ) {
    let existing: MisaStatusItem | undefined;
    try {
      existing = (await this.client.webList(settings, [doc.refId])).find(
        (row) => row.refId?.toLowerCase() === doc.refId.toLowerCase(),
      );
    } catch (error) {
      await this.scheduleRetry(doc, 'DUPLICATE_CHECK_FAILED', `Không đọc được hóa đơn nháp trên MISA: ${errorMessage(error)}`);
      counts.retried++;
      return;
    }
    const published = existing ? asWebPublished(existing) : null;
    if (published) {
      await this.markIssued(doc, published, published.raw);
      counts.issued++;
      return;
    }
    if (existing && sameDraftContent(existing.raw, draft)) {
      await this.markDrafted(doc, raw);
      counts.drafted++;
      return;
    }
    await this.markReview(
      doc,
      'DRAFT_CONFLICT',
      existing
        ? 'Trên MISA đang có hóa đơn nháp cũ khác nội dung. Xóa nháp cũ trên MISA rồi đưa vào chờ lại.'
        : 'MISA báo trùng mã tham chiếu nhưng không tìm thấy hóa đơn nháp. Kiểm tra trên MISA.',
      raw,
    );
    counts.review++;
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
      if (!item.transactionId && !item.invNo) {
        const synced = await this.syncFromMisa(settings, doc, 'EMPTY_ITEM_RESULT');
        if (synced) counts.issued++;
        else counts.review++;
        return;
      }
      await this.markIssued(doc, item, item);
      counts.issued++;
      return;
    }
    const message = item.description ?? item.errorCode;
    if (item.errorCode === 'InvoiceDuplicated') {
      const existing = await this.findPublished(settings, doc.refId);
      if (existing) {
        await this.markIssued(doc, existing, existing.raw);
        counts.issued++;
        return;
      }
    }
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
        await this.markReview(doc, item.errorCode, this.reviewMessage(item.errorCode, message), item);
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
      for (const doc of docs) await this.markReview(doc, code, this.reviewMessage(code, message), raw);
      counts.review += docs.length;
      return;
    }
    // Transport errors and timeouts are ambiguous: retry later, MISA rejects a second RefID as duplicate.
    for (const doc of docs) await this.scheduleRetry(doc, code, message);
    counts.retried += docs.length;
  }

  private reviewMessage(code: string, message: string): string {
    return INVOICE_DATE_ERRORS.has(code)
      ? `${message}. Bấm «Sửa» để đổi ngày hóa đơn sang hôm nay rồi gửi lại.`
      : message;
  }

  private isPublished(row: MisaStatusItem | undefined): row is MisaStatusItem {
    if (!row || !(row.transactionId || row.invNo)) return false;
    return row.publishStatus !== 0;
  }

  private async findPublished(settings: ResolvedEInvoiceSettings, refId: string): Promise<MisaStatusItem | null> {
    try {
      const rows = await this.client.status(settings, [refId], 2);
      const row = rows.find((r) => !r.refId || r.refId.toLowerCase() === refId.toLowerCase());
      return this.isPublished(row) ? row : null;
    } catch {
      return null;
    }
  }

  /** Reads the invoice from MISA by RefID and stores it as issued. */
  private async syncFromMisa(
    settings: ResolvedEInvoiceSettings,
    doc: EInvoiceDocument,
    code = 'DuplicateInvoiceRefID',
  ): Promise<boolean> {
    try {
      const rows = await this.client.status(settings, [doc.refId], 2);
      const row = rows[0];
      if (this.isPublished(row)) {
        await this.markIssued(doc, row, row.raw);
        return true;
      }
      await this.markReview(doc, code, 'Không tra được hóa đơn đã phát hành trên MISA theo RefID này');
      return false;
    } catch (error) {
      await this.markReview(doc, code, `Tra trạng thái MISA lỗi: ${errorMessage(error)}`);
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

  // ---- Background monitoring ----

  /** Syncs drafts published in MISA, watches tax-authority results and refunds after issue. */
  maybeMonitor(now: Date = new Date()): Promise<void> {
    if (now.getTime() - this.lastMonitorAt < MONITOR_INTERVAL_MS) return Promise.resolve();
    this.lastMonitorAt = now.getTime();
    return this.exclusive(async () => {
      const failure = await this.monitor(now).catch((error: unknown) => errorMessage(error));
      if (!failure) {
        this.monitorFailures = 0;
        return;
      }
      this.monitorFailures++;
      this.logger.warn(`E-invoice monitor failed (${this.monitorFailures}): ${failure}`);
      if (this.monitorFailures >= MONITOR_FAILURES_BEFORE_ALERT) {
        await this.alerts.alert(
          'MONITOR_FAILED',
          `Không theo dõi được trạng thái hóa đơn trên MISA (${this.monitorFailures} lần liên tiếp): ${failure}`,
        );
      }
    });
  }

  /** Returns the first lookup failure; each check runs even when another fails. */
  private async monitor(now: Date): Promise<string | null> {
    const settings = await this.settingsService.resolve();
    if (!settings.enabled || settings.dryRun || missingCredentialFields(settings).length > 0) return null;

    for (const doc of await this.repository.findIssuedRefunded(MONITOR_BATCH)) {
      const scope = doc.order.paymentStatus === OrderPaymentStatus.PAID ? 'hoàn tiền một phần' : 'hoàn tiền';
      const message = `Đơn đã ${scope} sau khi xuất hóa đơn — kế toán cần điều chỉnh/thay thế hóa đơn trên MISA`;
      await this.repository.update(doc.id, { lastErrorCode: 'ORDER_REFUNDED', lastErrorMessage: message });
      await this.alerts.alert(`ORDER_REFUNDED:${doc.order.orderCode}`, `${doc.order.orderCode}: ${message}`);
    }

    const failures: string[] = [];
    await this.syncDrafts(settings, now).catch((error: unknown) => failures.push(`Đồng bộ nháp: ${errorMessage(error)}`));
    await this.checkTaxStatuses(settings, now).catch((error: unknown) => failures.push(`Trạng thái CQT: ${errorMessage(error)}`));
    return failures[0] ?? null;
  }

  private async syncDrafts(settings: ResolvedEInvoiceSettings, now: Date): Promise<void> {
    const drafts = await this.repository.findDraftedToSync(MONITOR_BATCH);
    if (drafts.length === 0) return;
    const lookup = await this.lookupDrafts(settings, drafts.map((d) => d.refId));
    for (const doc of drafts) await this.applyDraftLookup(doc, lookup, now);
  }

  private async applyDraftLookup(
    doc: EInvoiceDocument,
    lookup: DraftLookup,
    now: Date,
    graceMs = MONITOR_INTERVAL_MS,
  ): Promise<MisaStatusItem | null> {
    const ref = doc.refId.toLowerCase();
    const published = lookup.published.get(ref);
    if (published) {
      await this.markIssued(doc, published, published.raw);
      return published;
    }
    const missing = lookup.reliable && !lookup.present.has(ref);
    const sentAt = (doc.publishingAt ?? doc.createdAt)?.getTime() ?? 0;
    if (missing && !doc.lastErrorCode && now.getTime() - sentAt >= graceMs) {
      const message = 'Không còn thấy hóa đơn nháp trên MISA. Bấm «Mở lại» để gửi lại hoặc «Đóng HĐ» nếu đã xử lý tay.';
      const result = await this.repository.updateIfStatus(doc.id, [EInvoiceDocumentStatus.DRAFTED], {
        lastErrorCode: DRAFT_MISSING,
        lastErrorMessage: message,
      });
      if (result.count > 0) {
        const order = await this.repository.findOrderCode(doc.orderId);
        const code = order?.orderCode ?? doc.orderId;
        await this.alerts.alert(`${DRAFT_MISSING}:${code}`, `${code}: ${message}`);
      }
    } else if (lookup.present.has(ref) && doc.lastErrorCode === DRAFT_MISSING) {
      await this.repository.updateIfStatus(doc.id, [EInvoiceDocumentStatus.DRAFTED], {
        lastErrorCode: null,
        lastErrorMessage: null,
      });
    } else {
      await this.repository.update(doc.id, { updatedAt: now });
    }
    return null;
  }

  private async checkTaxStatuses(settings: ResolvedEInvoiceSettings, now: Date): Promise<void> {
    const issued = await this.repository.findIssuedToCheck(new Date(now.getTime() - TAX_CHECK_WINDOW_MS), MONITOR_BATCH);
    const pending = issued.filter((d) => Number(pickField(d.lastResponse, 'SendTaxStatus')) !== TAX_ACCEPTED);
    if (pending.length > 0) {
      const rows = await this.client.status(settings, pending.map((d) => d.transactionId!), 1);
      const byTx = new Map(rows.filter((r) => r.transactionId).map((r) => [r.transactionId!, r]));
      for (const doc of pending) {
        const row = byTx.get(doc.transactionId!);
        if (row) await this.applyTaxStatus(doc, row);
        else await this.repository.update(doc.id, { updatedAt: now });
      }
    }
    // Rotate accepted invoices to the back so newer ones are checked.
    for (const doc of issued) {
      if (!pending.includes(doc)) await this.repository.update(doc.id, { updatedAt: now });
    }
  }

  /** Combines the publishing status API and the meInvoice web list for drafts. */
  private async lookupDrafts(settings: ResolvedEInvoiceSettings, refIds: string[]): Promise<DraftLookup> {
    const lookup: DraftLookup = { published: new Map(), present: new Set(), reliable: true };
    const refOf = (row: MisaStatusItem) => {
      const ref = row.refId ?? (refIds.length === 1 ? refIds[0] : null);
      if (!ref) lookup.reliable = false;
      return ref?.toLowerCase() ?? null;
    };
    for (const row of await this.client.status(settings, refIds, 2)) {
      const ref = refOf(row);
      if (!ref) continue;
      lookup.present.add(ref);
      if (this.isPublished(row)) lookup.published.set(ref, row);
    }
    const missing = refIds.filter((ref) => !lookup.published.has(ref.toLowerCase()));
    if (missing.length > 0) {
      for (const row of await this.client.webList(settings, missing)) {
        const ref = refOf(row);
        if (!ref) continue;
        lookup.present.add(ref);
        const published = asWebPublished(row);
        if (published) lookup.published.set(ref, published);
      }
    }
    return lookup;
  }

  private async applyTaxStatus(doc: EInvoiceDocument, row: MisaStatusItem): Promise<void> {
    const rejected = row.sendTaxStatus != null && TAX_REJECTED.has(row.sendTaxStatus);
    const message = 'Cơ quan thuế từ chối hóa đơn — kiểm tra trên MISA';
    await this.repository.update(doc.id, {
      ...(row.invNo ? { invNo: row.invNo } : {}),
      ...(row.invDate ? { invDate: row.invDate } : {}),
      ...(row.invSeries ? { invSeries: row.invSeries } : {}),
      lastResponse: row.raw as Prisma.InputJsonValue,
      ...(rejected && doc.lastErrorCode !== 'ORDER_REFUNDED'
        ? { lastErrorCode: 'TAX_REJECTED', lastErrorMessage: message }
        : !rejected && doc.lastErrorCode === 'TAX_REJECTED'
          ? { lastErrorCode: null, lastErrorMessage: null }
          : {}),
    });
    if (rejected && doc.lastErrorCode !== 'TAX_REJECTED') {
      const order = await this.repository.findOrderCode(doc.orderId);
      const code = order?.orderCode ?? doc.orderId;
      await this.alerts.alert(`TAX_REJECTED:${code}`, `${code} (số ${row.invNo ?? doc.invNo ?? '?'}): ${message}`);
    }
  }

  // ---- Admin actions ----

  /** Reconciliation only covers orders since auto-issue was switched on. */
  async listGaps() {
    const settings = await this.settingsService.resolve();
    if (!settings.enabled || !settings.startFrom || Date.parse(settings.startFrom) > Date.now()) {
      return { since: null, total: 0, items: [] };
    }
    const since = new Date(settings.startFrom);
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
    if (!settings.enabled || !settings.startFrom) return;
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
    this.assertNotResolved(current);
    const result = await this.repository.requeue(id);
    if (result.count === 0) {
      throw new BadRequestException('Chỉ thử lại được hóa đơn đang Cần xem / Bỏ qua / Chạy thử');
    }
    return this.repository.findById(id);
  }

  private assertNotResolved(doc: Pick<EInvoiceDocument, 'lastErrorCode'>) {
    if (doc.lastErrorCode && RESOLVED_CODES.includes(doc.lastErrorCode)) {
      throw new BadRequestException('Hóa đơn này đã được đánh dấu xử lý thủ công hoặc đã hủy');
    }
  }

  /** Current buyer details and date override, used to prefill the correction form. */
  async correctionForm(id: string) {
    const doc = await this.repository.findById(id);
    if (!doc) throw new NotFoundException('Không tìm thấy hóa đơn');
    const order = await this.repository.findOrderForInvoice(doc.orderId);
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
    const meta = readInvoiceMetadata(order);
    const text = (key: string) => String(meta[key] ?? '');
    return {
      buyerKind: order.invoiceRequired ? ('company' as const) : ('consumer' as const),
      companyName: text('companyName'),
      taxCode: text('taxCode'),
      address: text('address'),
      invoiceEmail: text('invoiceEmail') || order.guestEmail || order.user?.email || '',
      invDate: text('einvoiceDateOverride'),
      reallocate: meta.einvoiceReallocate === true,
      canReallocate: doc.lastErrorCode === 'AMOUNT_MISMATCH' || meta.einvoiceReallocate === true,
      effectiveInvDate: resolveInvoiceDate(order),
      minInvDate: vietnamInvoiceDate(order.createdAt),
      maxInvDate: vietnamInvoiceDate(),
    };
  }

  /** Corrects buyer details or the invoice date of a document that has not been sent. */
  async correct(id: string, dto: CorrectEInvoiceDto, adminId: string) {
    const doc = await this.repository.findById(id);
    if (!doc) throw new NotFoundException('Không tìm thấy hóa đơn');
    if (!EDITABLE_STATUSES.includes(doc.status)) {
      throw new BadRequestException('Chỉ sửa được hóa đơn đang Cần xem / Bỏ qua / Chạy thử');
    }
    this.assertNotResolved(doc);
    const order = await this.repository.findOrderForInvoice(doc.orderId);
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');

    const metadata: Record<string, unknown> = { ...readInvoiceMetadata(order) };
    let invoiceRequired = order.invoiceRequired;
    if (dto.buyerKind === 'company') {
      const taxCode = normalizeTaxCode(dto.taxCode ?? '');
      if (!isValidVnTaxCode(taxCode)) throw new BadRequestException('Mã số thuế không hợp lệ');
      const companyName = dto.companyName?.trim() ?? '';
      const address = dto.address?.trim() ?? '';
      const invoiceEmail = dto.invoiceEmail?.trim().toLowerCase() ?? '';
      if (!companyName || !address || !invoiceEmail) {
        throw new BadRequestException('Cần đủ tên công ty, mã số thuế, địa chỉ và email nhận hóa đơn');
      }
      Object.assign(metadata, { companyName, taxCode, address, invoiceEmail });
      invoiceRequired = true;
    } else if (dto.buyerKind === 'consumer') {
      invoiceRequired = false;
    }
    if (dto.reallocate === true) metadata.einvoiceReallocate = true;
    else if (dto.reallocate === false) delete metadata.einvoiceReallocate;
    if (dto.invDate === '') {
      delete metadata.einvoiceDateOverride;
    } else if (dto.invDate !== undefined) {
      const today = vietnamInvoiceDate();
      const earliest = vietnamInvoiceDate(order.createdAt);
      const parsed = new Date(`${dto.invDate}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dto.invDate) {
        throw new BadRequestException('Ngày hóa đơn không hợp lệ');
      }
      if (dto.invDate > today || dto.invDate < earliest) {
        throw new BadRequestException(`Ngày hóa đơn phải nằm trong khoảng ${earliest} đến ${today}`);
      }
      metadata.einvoiceDateOverride = dto.invDate;
    }

    const patched = { ...order, invoiceRequired, invoiceMetadata: metadata as Prisma.JsonValue };
    const invDate = resolveInvoiceDate(patched);
    // Without delivery events the date falls back to updatedAt, which this write would move.
    if (order.orderEvents.length === 0 && !metadata.einvoiceDateOverride) {
      metadata.einvoiceDateOverride = invDate;
    }
    const settings = await this.settingsService.resolve();
    let built: BuiltMisaInvoice;
    try {
      built = buildMisaInvoice(mapOrderToInvoiceInput(patched, settings), settings, invDate);
    } catch (error) {
      if (error instanceof EInvoiceSkipError) throw new BadRequestException(error.message);
      throw error;
    }
    const result = await this.repository.updateIfStatus(doc.id, [doc.status], {
      invSeries: built.invoice.InvSeries || null,
      payload: built.invoice as unknown as Prisma.InputJsonValue,
      ...this.totalsData(built),
    });
    if (result.count === 0) throw new BadRequestException('Hóa đơn vừa đổi trạng thái, vui lòng tải lại');
    await this.repository.updateOrderInvoice(order.id, invoiceRequired, metadata as Prisma.InputJsonValue);
    await this.settingsService.recordAction(adminId, order.id, 'CORRECT', {
      buyerKind: dto.buyerKind ?? null,
      invDate,
      reallocate: metadata.einvoiceReallocate === true,
    });
    return this.repository.findById(id);
  }

  /** Closes a document handled outside CardOn, or cancels it so it is never sent. */
  async resolveManually(id: string, dto: ResolveEInvoiceDto, adminId: string) {
    const doc = await this.repository.findById(id);
    if (!doc) throw new NotFoundException('Không tìm thấy hóa đơn');
    if (![...EDITABLE_STATUSES, EInvoiceDocumentStatus.PENDING, EInvoiceDocumentStatus.DRAFTED].includes(doc.status)) {
      throw new BadRequestException('Không thể đóng hóa đơn ở trạng thái hiện tại');
    }
    this.assertNotResolved(doc);
    if (doc.attempts > 0 || doc.publishingAt || doc.status === EInvoiceDocumentStatus.DRAFTED) {
      const settings = await this.settingsService.resolve();
      if (missingCredentialFields(settings).length === 0) {
        let row: MisaStatusItem | undefined;
        try {
          row = (await this.lookupDrafts(settings, [doc.refId])).published.get(doc.refId.toLowerCase());
        } catch (error) {
          throw new BadRequestException(`Không kiểm tra được trạng thái trên MISA: ${errorMessage(error)}`);
        }
        if (row) {
          await this.markIssued(doc, row, row.raw);
          throw new BadRequestException('Hóa đơn này đã được phát hành trên MISA');
        }
      }
    }
    const code = dto.resolution === 'MANUAL_HANDLED' ? RESOLVED_MANUAL : RESOLVED_CANCELLED;
    const label = code === RESOLVED_MANUAL ? 'Đã xử lý thủ công' : 'Admin đã hủy';
    const note = dto.note?.trim();
    const invNo = code === RESOLVED_MANUAL ? dto.invNo?.trim() : undefined;
    const result = await this.repository.updateIfStatus(doc.id, [doc.status], {
      status: EInvoiceDocumentStatus.SKIPPED,
      nextAttemptAt: null,
      lastErrorCode: code,
      lastErrorMessage: note ? `${label}: ${note}` : label,
      ...(invNo ? { invNo } : {}),
    });
    if (result.count === 0) throw new BadRequestException('Hóa đơn vừa đổi trạng thái, vui lòng tải lại');
    await this.settingsService.recordAction(adminId, doc.orderId, code, { note: note ?? null, invNo: invNo ?? null });
    return this.repository.findById(id);
  }

  /** Removes an unsent document so the order is treated as never invoiced. */
  remove(id: string, adminId: string) {
    return this.manualLease(async () => {
      const doc = await this.repository.findById(id);
      if (!doc) throw new NotFoundException('Không tìm thấy hóa đơn');
      if (![...EDITABLE_STATUSES, EInvoiceDocumentStatus.PENDING].includes(doc.status)) {
        throw new BadRequestException('Không thể xóa hóa đơn ở trạng thái hiện tại');
      }
      if (doc.lastErrorCode === RESOLVED_MANUAL) {
        throw new BadRequestException('Hóa đơn đã xử lý thủ công trên MISA nên không được xóa');
      }
      if (doc.transactionId || doc.invNo) {
        throw new BadRequestException('Hóa đơn đã có số hoặc mã tra cứu MISA nên không được xóa');
      }
      if (doc.attempts > 0 || doc.publishingAt || doc.lastResponse != null) {
        const settings = await this.settingsService.resolve();
        const missing = missingCredentialFields(settings);
        if (missing.length > 0) throw new BadRequestException(`Thiếu cấu hình MISA: ${missing.join(', ')}`);
        let lookup: DraftLookup;
        try {
          lookup = await this.lookupDrafts(settings, [doc.refId]);
        } catch (error) {
          throw new BadRequestException(`Không kiểm tra được trạng thái trên MISA: ${errorMessage(error)}`);
        }
        const ref = doc.refId.toLowerCase();
        const published = lookup.published.get(ref);
        if (published) {
          await this.markIssued(doc, published, published.raw);
          throw new BadRequestException('Hóa đơn này đã được phát hành trên MISA');
        }
        if (lookup.present.has(ref) || !lookup.reliable) {
          throw new BadRequestException('Hóa đơn vẫn còn trên MISA. Hãy xóa nháp đó trên MISA trước.');
        }
      }
      const result = await this.repository.deleteIfUnchanged(doc);
      if (result.count === 0) throw new BadRequestException('Hóa đơn vừa đổi trạng thái, vui lòng tải lại');
      await this.settingsService.recordAction(adminId, doc.orderId, 'DELETE', {
        status: doc.status,
        lastErrorCode: doc.lastErrorCode,
        attempts: doc.attempts,
        totalAmount: doc.totalAmount?.toString() ?? null,
      });
      return { id: doc.id, deleted: true };
    });
  }

  /** Moves a draft that was deleted in MISA back to review so it can be sent again. */
  reopenDraft(id: string, adminId: string) {
    return this.manualLease(async () => {
      const doc = await this.repository.findById(id);
      if (!doc) throw new NotFoundException('Không tìm thấy hóa đơn');
      if (doc.status !== EInvoiceDocumentStatus.DRAFTED) {
        throw new BadRequestException('Chỉ mở lại được hóa đơn nháp');
      }
      const settings = await this.settingsService.resolve();
      const missing = missingCredentialFields(settings);
      if (missing.length > 0) throw new BadRequestException(`Thiếu cấu hình MISA: ${missing.join(', ')}`);
      let lookup: DraftLookup;
      try {
        lookup = await this.lookupDrafts(settings, [doc.refId]);
      } catch (error) {
        throw new BadRequestException(`Không kiểm tra được trạng thái trên MISA: ${errorMessage(error)}`);
      }
      const ref = doc.refId.toLowerCase();
      const row = lookup.published.get(ref);
      if (row) {
        await this.markIssued(doc, row, row.raw);
        throw new BadRequestException('Hóa đơn này đã được phát hành trên MISA');
      }
      if (lookup.present.has(ref)) {
        throw new BadRequestException('Hóa đơn nháp vẫn còn trên MISA. Hãy xóa nháp đó trên MISA trước khi mở lại.');
      }
      const result = await this.repository.updateIfStatus(doc.id, [EInvoiceDocumentStatus.DRAFTED], {
        status: EInvoiceDocumentStatus.NEEDS_REVIEW,
        attempts: 0,
        nextAttemptAt: null,
        lastErrorCode: 'DRAFT_REOPENED',
        lastErrorMessage: 'Admin mở lại hóa đơn nháp. Kiểm tra nháp cũ đã bị xóa trên MISA trước khi gửi lại.',
      });
      if (result.count === 0) throw new BadRequestException('Hóa đơn vừa đổi trạng thái, vui lòng tải lại');
      await this.settingsService.recordAction(adminId, doc.orderId, 'REOPEN_DRAFT', {});
      return this.repository.findById(id);
    });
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
      const goodsLines = built.invoice.OriginalInvoiceDetail.filter((d) => d.ItemType === 1).length;
      steps.push({ step: 'build', ok: true, detail: `Dựng hóa đơn: ${goodsLines} dòng, tổng ${built.totals.amount.toLocaleString('vi-VN')}đ (VAT ${built.totals.vatAmount.toLocaleString('vi-VN')}đ), ký hiệu ${built.invoice.InvSeries}, ngày ${invDate}` });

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
    return this.manualLease(async () => {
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
    return this.manualLease(async () => {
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
      if (!doc.transactionId && doc.status === EInvoiceDocumentStatus.DRAFTED) {
        const lookup = await this.lookupDrafts(settings, [doc.refId]);
        const row = await this.applyDraftLookup(doc, lookup, new Date(), 0);
        return { document: await this.repository.findById(id), misa: row?.raw ?? null };
      }
      if (!doc.transactionId) throw new BadRequestException('Hóa đơn chưa có mã tra cứu MISA');
      const rows = await this.client.status(settings, [doc.transactionId], 1);
      const row = rows[0];
      if (row) await this.applyTaxStatus(doc, row);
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
        ? templates.some((t) => sameSeriesTemplate(String(pickField(t, 'InvSeries') ?? ''), settings.invSeries))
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
    try {
      const certificates = await this.client.getCertificates(settings);
      report.certificateCount = certificates.length;
      if (certificates.length === 0) {
        report.ok = false;
        report.certificatesError =
          'Chưa có chứng thư số HSM/eSign — chưa phát hành được vì hóa đơn cần hiện chữ ký số';
      }
    } catch (error) {
      report.ok = false;
      report.certificatesError = errorMessage(error);
    }
    return report;
  }
}
