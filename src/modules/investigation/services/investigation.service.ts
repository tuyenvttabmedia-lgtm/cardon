import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InvestigationBankEvidenceKind,
  InvestigationChannel,
  InvestigationOutcome,
  InvestigationReportKind,
  InvestigationRequestType,
  InvestigationStatus,
  PaymentGatewayCode,
  Prisma,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { INVESTIGATION_TRANSITIONS } from '../entities/investigation.constants';
import {
  buildCaseSnapshot,
  seedReconcileRows,
} from '../entities/investigation-snapshot';
import {
  readMegapayMerchantTrxId,
  readMegapayTransactionId,
} from '../entities/megapay-ids';
import {
  buildMegapayEpayRequestBody,
  MEGAPAY_EPAY_DEFAULT_REASON,
} from '../entities/investigation-templates';
import { buildCardDeliveryRows } from '../entities/investigation-card-delivery';
import { computeInvestigationStats } from '../entities/investigation-stats';
import { CardEncryptionService } from '../../provider/services/card-encryption.service';
import { InvestigationRepository } from '../repositories/investigation.repository';
import { InvestigationPdfService } from './investigation-pdf.service';
import type {
  AddBankEvidenceDto,
  CompleteInvestigationDto,
  CreateInvestigationDto,
  CreateInvestigationFromOrderDto,
  CreateReportVersionDto,
  ListInvestigationsQueryDto,
  PatchInvestigationDraftDto,
  PatchReconcileNoteDto,
  RecordSendDto,
  TransitionInvestigationDto,
} from '../dto/investigation.dto';

@Injectable()
export class InvestigationService {
  constructor(
    private readonly repo: InvestigationRepository,
    private readonly pdf: InvestigationPdfService,
    private readonly cardEncryption: CardEncryptionService,
  ) {}

  async lookup(q: string) {
    const rows = await this.repo.lookupPayments(q);
    return rows.map((p) => {
      const merchantTrxId = readMegapayMerchantTrxId(p);
      const megapayTransactionId = readMegapayTransactionId(p);
      return {
        id: p.id,
        paymentReference: p.paymentReference,
        gateway: p.gateway,
        gatewayTransactionId: p.gatewayTransactionId ?? megapayTransactionId,
        bankReference: p.bankReference,
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        paidAt: p.paidAt,
        orderId: p.orderId,
        order: p.order,
        /** MegaPay Merchant trx Id (merTrxId) */
        merchantTrxId,
        /** MegaPay Transaction ID (trxId) — may live only in gateway_response */
        megapayTransactionId,
      };
    });
  }

  list(query: ListInvestigationsQueryDto) {
    return this.repo.list({
      q: query.q,
      status: query.status,
      channel: query.channel,
      orderId: query.orderId,
      skip: query.skip ?? 0,
      take: query.take ?? 20,
    });
  }

  /** Overview cards on the tra soát page. days=0 → all time. */
  async stats(days = 30) {
    const now = new Date();
    const from = days > 0 ? new Date(now.getTime() - days * 86_400_000) : null;
    const src = await this.repo.statsSource(from);
    return computeInvestigationStats({
      now,
      days,
      from,
      paidByGateway: src.paid.map((g) => ({
        gateway: g.gateway,
        count: g._count._all,
        amount: Number(g._sum.amount ?? 0),
      })),
      cases: src.cases.map((c) => ({
        status: c.status,
        outcome: c.outcome,
        channel: c.channel,
        requestType: c.requestType,
        dueAt: c.dueAt,
        openedAt: c.openedAt,
        completedAt: c.completedAt,
        caseOrders: c.caseOrders.map((co) => ({
          orderId: co.orderId,
          gateway: co.payment.gateway,
          amount: Number(co.payment.amount),
        })),
      })),
      activeCases: src.active,
    });
  }

  async get(idOrCode: string) {
    const row = await this.findCase(idOrCode);
    return this.enrichCase(row);
  }

  async create(userId: string, dto: CreateInvestigationDto) {
    const order = await this.repo.findOrderWithPayments(dto.orderId);
    if (!order) throw new NotFoundException('Order not found');
    const payment = order.payments.find((p) => p.id === dto.paymentId);
    if (!payment) throw new BadRequestException('Payment does not belong to order');

    const channel = dto.channel ?? this.defaultChannel(payment.gateway);
    if (channel === InvestigationChannel.MEGAPAY && payment.gateway !== PaymentGatewayCode.MEGAPAY) {
      // Allow create but keep channel explicit — staff may still investigate MegaPay-adjacent refs later.
    }

    const merchantTrxId = readMegapayMerchantTrxId(payment);
    const transactionId = readMegapayTransactionId(payment);
    const defaultBody = buildMegapayEpayRequestBody({
      merchantTrxId,
      transactionId,
      orderCode: order.orderCode,
      amount: payment.amount?.toString?.() ?? String(payment.amount ?? ''),
      currency: payment.currency ?? 'VND',
    });
    const year = new Date().getFullYear();
    const code = await this.repo.nextCaseCode(year);
    const created = await this.repo.createCase({
      code,
      channel,
      requestType:
        dto.requestType ??
        (channel === InvestigationChannel.MEGAPAY
          ? InvestigationRequestType.FRAUD_CHECK
          : InvestigationRequestType.TRANSACTION_QUERY),
      counterpartyName:
        dto.counterpartyName ??
        (channel === InvestigationChannel.MEGAPAY ? 'MegaPay / EPAY' : dto.bankName ?? ''),
      counterpartyRequestCode: dto.counterpartyRequestCode ?? '',
      counterpartyRequestBody: dto.counterpartyRequestBody?.trim()
        ? dto.counterpartyRequestBody
        : defaultBody,
      reason: dto.reason?.trim() ? dto.reason : MEGAPAY_EPAY_DEFAULT_REASON,
      receivedAt: dto.receivedAt ? new Date(dto.receivedAt) : null,
      dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
      bankName: dto.bankName ?? '',
      bankFtRef: dto.bankFtRef ?? null,
      createdByUserId: userId,
      orderId: order.id,
      paymentId: payment.id,
      note: dto.note,
    });

    const primary = created!.caseOrders[0];
    const rows = seedReconcileRows({
      channel,
      order,
      payment,
      bankValues: dto.bankFtRef ? { bank_reference: dto.bankFtRef } : undefined,
    });
    await this.repo.replaceReconcileFields(created!.id, primary.id, rows);
    return this.enrichCase(await this.repo.findById(created!.id));
  }

  async createFromOrder(userId: string, orderId: string, dto: CreateInvestigationFromOrderDto) {
    const order = await this.repo.findOrderWithPayments(orderId);
    if (!order) throw new NotFoundException('Order not found');
    const paymentId = dto.paymentId ?? order.paymentId ?? order.payments[0]?.id;
    if (!paymentId) throw new BadRequestException('Order has no payment');
    return this.create(userId, {
      orderId,
      paymentId,
      channel: dto.channel,
      requestType: dto.requestType,
      counterpartyName: dto.counterpartyName,
      counterpartyRequestCode: dto.counterpartyRequestCode,
      counterpartyRequestBody: dto.counterpartyRequestBody,
      reason: dto.reason,
      receivedAt: dto.receivedAt,
      bankName: dto.bankName,
      bankFtRef: dto.bankFtRef,
    });
  }

  async patchDraft(idOrCode: string, dto: PatchInvestigationDraftDto) {
    const row = await this.findCase(idOrCode);
    if (row.status !== InvestigationStatus.DRAFT) {
      throw new BadRequestException('Only DRAFT cases can be edited');
    }
    const data: Prisma.InvestigationCaseUpdateInput = {};
    if (dto.channel !== undefined) data.channel = dto.channel;
    if (dto.requestType !== undefined) data.requestType = dto.requestType;
    if (dto.counterpartyName !== undefined) data.counterpartyName = dto.counterpartyName;
    if (dto.counterpartyRequestCode !== undefined) {
      data.counterpartyRequestCode = dto.counterpartyRequestCode;
    }
    if (dto.counterpartyRequestBody !== undefined) {
      data.counterpartyRequestBody = dto.counterpartyRequestBody;
    }
    if (dto.reason !== undefined) data.reason = dto.reason;
    if (dto.receivedAt !== undefined) {
      data.receivedAt = dto.receivedAt ? new Date(dto.receivedAt) : null;
    }
    if (dto.dueAt !== undefined) data.dueAt = dto.dueAt ? new Date(dto.dueAt) : null;
    if (dto.bankName !== undefined) data.bankName = dto.bankName;
    if (dto.bankFtRef !== undefined) data.bankFtRef = dto.bankFtRef;
    if (dto.assigneeUserId !== undefined) {
      data.assignee = dto.assigneeUserId
        ? { connect: { id: dto.assigneeUserId } }
        : { disconnect: true };
    }
    return this.repo.updateDraft(row.id, data);
  }

  async open(idOrCode: string, userId: string) {
    const row = await this.findCase(idOrCode);
    if (row.status !== InvestigationStatus.DRAFT) {
      throw new BadRequestException('Only DRAFT can be opened');
    }
    if (!row.counterpartyRequestCode?.trim() && !row.reason?.trim()) {
      throw new BadRequestException('Require counterparty request code or reason before open');
    }
    const primary = row.caseOrders[0];
    if (!primary) throw new BadRequestException('Case has no linked order');

    const snapshot = buildCaseSnapshot({
      caseCode: row.code,
      channel: row.channel,
      counterpartyName: row.counterpartyName,
      counterpartyRequestCode: row.counterpartyRequestCode,
      reason: row.reason,
      order: primary.order,
      payment: primary.payment,
    });

    const rows = seedReconcileRows({
      channel: row.channel,
      order: primary.order,
      payment: primary.payment,
      bankValues: row.bankFtRef ? { bank_reference: row.bankFtRef } : undefined,
    });
    await this.repo.replaceReconcileFields(row.id, primary.id, rows);

    return this.repo.transition({
      id: row.id,
      fromStatus: row.status,
      toStatus: InvestigationStatus.OPEN,
      note: 'Locked snapshot and opened case',
      openedAt: new Date(),
      caseSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      userId,
    });
  }

  async transition(idOrCode: string, userId: string, dto: TransitionInvestigationDto) {
    const row = await this.findCase(idOrCode);
    const allowed = INVESTIGATION_TRANSITIONS[row.status] ?? [];
    if (!allowed.includes(dto.toStatus)) {
      throw new BadRequestException(`Cannot transition ${row.status} → ${dto.toStatus}`);
    }
    if (dto.toStatus === InvestigationStatus.COMPLETED && !dto.outcome) {
      throw new BadRequestException('Outcome required when completing');
    }
    return this.repo.transition({
      id: row.id,
      fromStatus: row.status,
      toStatus: dto.toStatus,
      note: dto.note,
      outcome: dto.outcome ?? undefined,
      completedAt: dto.toStatus === InvestigationStatus.COMPLETED ? new Date() : undefined,
      userId,
    });
  }

  async complete(idOrCode: string, userId: string, dto: CompleteInvestigationDto) {
    return this.transition(idOrCode, userId, {
      toStatus: InvestigationStatus.COMPLETED,
      outcome: dto.outcome,
      note: dto.note,
    });
  }

  async cancel(idOrCode: string, userId: string, note?: string) {
    const row = await this.findCase(idOrCode);
    if (row.status === InvestigationStatus.CANCELLED) {
      return this.enrichCase(row);
    }
    if (row.status === InvestigationStatus.COMPLETED) {
      throw new BadRequestException('Completed case cannot be cancelled — use delete only if DRAFT/CANCELLED');
    }
    return this.enrichCase(
      await this.transition(idOrCode, userId, {
        toStatus: InvestigationStatus.CANCELLED,
        note: note ?? 'Cancelled by staff (hồ sơ hủy, vẫn giữ lịch sử)',
      }),
    );
  }

  /**
   * Hard delete only DRAFT or CANCELLED. Opened/sent cases must be cancelled first.
   * Cancel ≠ delete: cancel keeps audit trail; delete removes rows.
   */
  async deleteCase(idOrCode: string, _userId: string) {
    const row = await this.findCase(idOrCode);
    if (
      row.status !== InvestigationStatus.DRAFT &&
      row.status !== InvestigationStatus.CANCELLED
    ) {
      throw new BadRequestException(
        'Chỉ xóa được hồ sơ DRAFT hoặc CANCELLED. Hồ sơ đang xử lý hãy bấm Hủy trước.',
      );
    }
    await this.repo.deleteCase(row.id);
    return { deleted: true, code: row.code, id: row.id };
  }

  async recomputeReconcile(idOrCode: string) {
    const row = await this.findCase(idOrCode);
    if (row.status === InvestigationStatus.COMPLETED || row.status === InvestigationStatus.CANCELLED) {
      throw new BadRequestException('Terminal case');
    }
    const primary = row.caseOrders[0];
    if (!primary) throw new BadRequestException('No linked order');
    const existingBank: Record<string, string | null> = {};
    for (const f of primary.reconcileFields) {
      if (f.bankValue) existingBank[f.fieldKey] = f.bankValue;
    }
    const rows = seedReconcileRows({
      channel: row.channel,
      order: primary.order,
      payment: primary.payment,
      bankValues: existingBank,
    });
    await this.repo.replaceReconcileFields(row.id, primary.id, rows);
    return this.repo.findById(row.id);
  }

  async patchReconcileNote(idOrCode: string, dto: PatchReconcileNoteDto) {
    const row = await this.findCase(idOrCode);
    const primary = row.caseOrders[0];
    if (!primary) throw new BadRequestException('No linked order');
    await this.repo.patchReconcileField(primary.id, dto.fieldKey, {
      staffNote: dto.staffNote,
      bankValue: dto.bankValue,
    });
    return this.repo.findById(row.id);
  }

  async addBankEvidence(idOrCode: string, userId: string, dto: AddBankEvidenceDto) {
    const row = await this.findCase(idOrCode);
    if (row.status === InvestigationStatus.DRAFT) {
      throw new BadRequestException('Open the case before adding evidence');
    }
    const primary = row.caseOrders[0];
    if (!primary) throw new BadRequestException('No linked order');
    const rawChecksum = createHash('sha256')
      .update(JSON.stringify(dto.rawPayload))
      .digest('hex');
    await this.repo.createBankEvidence({
      caseId: row.id,
      caseOrderId: primary.id,
      kind: dto.kind as InvestigationBankEvidenceKind,
      rawPayload: dto.rawPayload as Prisma.InputJsonValue,
      rawStorageKey: dto.rawStorageKey ?? null,
      rawChecksum,
      normalized: (dto.normalized ?? {}) as Prisma.InputJsonValue,
      sourceLabel: dto.sourceLabel,
      collectedAt: new Date(),
      collectedByUserId: userId,
    });
    return this.repo.findById(row.id);
  }

  async createReportVersion(idOrCode: string, userId: string, dto: CreateReportVersionDto) {
    const row = await this.findCase(idOrCode);
    if (row.status === InvestigationStatus.DRAFT) {
      throw new BadRequestException('Open the case before creating PDF');
    }
    if (!row.caseSnapshot) {
      throw new BadRequestException('Missing case snapshot');
    }

    const kind =
      dto.kind ??
      (row.channel === InvestigationChannel.BANK_TRANSFER
        ? InvestigationReportKind.BANK_REPORT
        : InvestigationReportKind.GATEWAY_REPORT);

    const versionNo = await this.repo.nextVersionNo(row.id);
    const locked = row.caseSnapshot as Record<string, unknown>;
    const primary = row.caseOrders[0];

    // Refresh delivery journal from live order (PIN never loaded). Locked payment/order ids stay.
    let snapshot = locked;
    if (primary?.order && primary?.payment) {
      const fresh = buildCaseSnapshot({
        caseCode: row.code,
        channel: row.channel,
        counterpartyName: row.counterpartyName,
        counterpartyRequestCode: row.counterpartyRequestCode,
        reason: row.reason,
        order: primary.order,
        payment: primary.payment,
      });
      snapshot = {
        ...locked,
        purpose: fresh.purpose,
        generatedAt: fresh.generatedAt,
        customer: fresh.customer,
        order: {
          ...((locked.order as Record<string, unknown>) ?? {}),
          ...fresh.order,
        },
        policyNotes: fresh.policyNotes,
      };
    }

    const reconcileFields = row.reconcileFields.map((f) => ({
      fieldKey: f.fieldKey,
      cardonValue: f.cardonValue,
      gatewayValue: f.gatewayValue,
      bankValue: f.bankValue,
      status: f.status,
      staffNote: f.staffNote,
    }));

    const caseJournal = (row.statusEvents ?? []).map((ev) => ({
      at: ev.createdAt.toISOString(),
      text: [ev.fromStatus ? `${ev.fromStatus} → ${ev.toStatus}` : ev.toStatus, ev.note]
        .filter(Boolean)
        .join(' · '),
    }));

    // Serial / face / type for MegaPay desk. Decrypt serial only (never PIN). Not persisted in
    // report_snapshot JSON — only rendered into the PDF file.
    let cardDelivery: ReturnType<typeof buildCardDeliveryRows> | undefined;
    if (primary?.order?.id) {
      const cardItems = await this.repo.findCardDeliveryItems(primary.order.id);
      const built = buildCardDeliveryRows(cardItems, (payload) =>
        this.cardEncryption.decrypt(payload),
      );
      if (built.rows.length > 0) cardDelivery = built;
    }

    const stored = await this.pdf.renderAndStore({
      caseCode: row.code,
      versionNo,
      kind,
      channel: row.channel,
      snapshot,
      cardDelivery,
      reconcileFields,
      meta: {
        counterpartyName: row.counterpartyName,
        counterpartyRequestCode: row.counterpartyRequestCode,
        reason: row.reason,
        requestType: row.requestType,
        counterpartyRequestBody: row.counterpartyRequestBody,
      },
      caseJournal,
    });

    const version = await this.repo.createReportVersion({
      caseId: row.id,
      versionNo,
      kind,
      reportSnapshot: {
        ...snapshot,
        reconcileFields,
        caseJournal,
        versionNo,
        kind,
        note: dto.note ?? null,
      } as Prisma.InputJsonValue,
      pdfStorageKey: stored.pdfStorageKey,
      sha256: stored.sha256,
      createdByUserId: userId,
      note: dto.note,
    });

    return { version, case: await this.repo.findById(row.id) };
  }

  async openReportDownload(idOrCode: string, versionId: string) {
    const row = await this.findCase(idOrCode);
    const version = await this.repo.findReportVersion(row.id, versionId);
    if (!version) throw new NotFoundException('Report version not found');
    const absolutePath = this.pdf.resolveAbsolutePath(version.pdfStorageKey);
    if (!existsSync(absolutePath)) {
      throw new NotFoundException('PDF file missing on disk');
    }
    return {
      absolutePath,
      fileName: `${row.code}-v${version.versionNo}.pdf`,
      sha256: version.sha256,
      stream: createReadStream(absolutePath),
    };
  }

  async recordSend(idOrCode: string, userId: string, dto: RecordSendDto) {
    const row = await this.findCase(idOrCode);
    const version = await this.repo.findReportVersion(row.id, dto.versionId);
    if (!version) throw new NotFoundException('Report version not found');

    await this.repo.createSendRecord({
      caseId: row.id,
      versionId: version.id,
      sentAt: dto.sentAt ? new Date(dto.sentAt) : new Date(),
      sentByUserId: userId,
      recipient: dto.recipient,
      channel: dto.channel ?? (row.channel === InvestigationChannel.MEGAPAY ? 'megapay_ops' : 'bank_email'),
      counterpartyRequestCode: dto.counterpartyRequestCode ?? row.counterpartyRequestCode,
      note: dto.note,
    });

    // Download ≠ sent. Recording send advances lifecycle when currently READY_FOR_SEND or OPEN.
    let next = await this.repo.findById(row.id);
    if (
      next &&
      (next.status === InvestigationStatus.READY_FOR_SEND ||
        next.status === InvestigationStatus.OPEN)
    ) {
      next = await this.repo.transition({
        id: row.id,
        fromStatus: next.status,
        toStatus: InvestigationStatus.SENT,
        note: `Recorded send of V${version.versionNo} to ${dto.recipient}`,
        userId,
      });
      if (dto.autoWaitResponse !== false && next?.status === InvestigationStatus.SENT) {
        next = await this.repo.transition({
          id: row.id,
          fromStatus: InvestigationStatus.SENT,
          toStatus: InvestigationStatus.WAITING_RESPONSE,
          note: 'Waiting counterparty response',
          userId,
        });
      }
    }
    return next;
  }

  assertNotSupportForbidden(role: string) {
    if (role === 'SUPPORT' || role === 'MARKETING' || role === 'CUSTOMER' || role === 'AGENT') {
      throw new ForbiddenException('Investigation desk is not available for this role');
    }
  }

  private defaultChannel(gateway: PaymentGatewayCode): InvestigationChannel {
    if (gateway === PaymentGatewayCode.MEGAPAY) return InvestigationChannel.MEGAPAY;
    // SePay/PayPal later; company bank transfer is explicit.
    return InvestigationChannel.MEGAPAY;
  }

  private async findCase(idOrCode: string) {
    const byId =
      /^[0-9a-f-]{36}$/i.test(idOrCode) ? await this.repo.findById(idOrCode) : null;
    const row = byId ?? (await this.repo.findByCode(idOrCode));
    if (!row) throw new NotFoundException('Investigation case not found');
    return row;
  }

  /** Expose MegaPay Merchant trx Id / Transaction ID even when column gateway_transaction_id is empty. */
  private enrichCase<T>(row: T): T {
    if (!row || typeof row !== 'object') return row;
    const caseOrders = (row as { caseOrders?: Array<{ payment?: Record<string, unknown> }> }).caseOrders;
    if (!Array.isArray(caseOrders)) return row;
    for (const co of caseOrders) {
      if (!co?.payment) continue;
      const merchantTrxId = readMegapayMerchantTrxId(co.payment as never);
      const megapayTransactionId = readMegapayTransactionId(co.payment as never);
      co.payment.merchantTrxId = merchantTrxId;
      co.payment.megapayTransactionId = megapayTransactionId;
      if (!co.payment.gatewayTransactionId && megapayTransactionId) {
        co.payment.gatewayTransactionId = megapayTransactionId;
      }
    }
    return row;
  }
}
