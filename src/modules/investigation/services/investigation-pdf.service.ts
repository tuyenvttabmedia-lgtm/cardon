import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvestigationChannel, InvestigationReportKind } from '@prisma/client';
import type { CardDeliveryRow } from '../entities/investigation-card-delivery';

export type CardDeliveryPdfInput = { rows: CardDeliveryRow[]; omitted: number };

/** Lazy require — top-level `import 'pdfkit'` pulls ESM fontkit and breaks Jest AppModule graph scans. */
function createPdfDocument(options?: PDFKit.PDFDocumentOptions): PDFKit.PDFDocument {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const PDFDocument = require('pdfkit') as typeof import('pdfkit');
  return new PDFDocument(options);
}

const THEME = {
  ink: '#0f172a',
  muted: '#64748b',
  line: '#e2e8f0',
  panel: '#f8fafc',
  panelSoft: '#f1f5f9',
  accent: '#0ea5e9',
  accentSoft: '#e0f2fe',
  brand: '#0369a1',
  ok: '#166534',
  okSoft: '#f0fdf4',
  warn: '#9a3412',
  warnSoft: '#fff7ed',
};

const FOOTER_RESERVE = 52;
const CONTENT_TOP = 48;
const MAX_JOURNAL_EVENTS = 28;

function resolveFont(weight: 'regular' | 'bold'): string | null {
  const file = weight === 'bold' ? 'NotoSans-Bold.ttf' : 'NotoSans-Regular.ttf';
  const candidates = [
    join(process.cwd(), 'assets', 'fonts', file),
    join(process.cwd(), 'dist', 'assets', 'fonts', file),
    join(__dirname, '..', '..', '..', '..', 'assets', 'fonts', file),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

function applyFonts(doc: PDFKit.PDFDocument) {
  const regular = resolveFont('regular');
  const bold = resolveFont('bold');
  if (regular) doc.registerFont('CardOnSans', regular);
  if (bold) doc.registerFont('CardOnSans-Bold', bold);
  doc.font(regular ? 'CardOnSans' : 'Helvetica');
}

function font(doc: PDFKit.PDFDocument, weight: 'regular' | 'bold' = 'regular') {
  if (weight === 'bold' && resolveFont('bold')) {
    doc.font('CardOnSans-Bold');
    return;
  }
  if (resolveFont('regular')) {
    doc.font('CardOnSans');
    return;
  }
  doc.font(weight === 'bold' ? 'Helvetica-Bold' : 'Helvetica');
}

function moneyVn(value: string | number | null | undefined) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return String(value ?? '—');
  return `${n.toLocaleString('vi-VN')} đ`;
}

function kindLabel(kind: InvestigationReportKind, channel: InvestigationChannel) {
  if (kind === InvestigationReportKind.FULL_PACK) return 'Bản đầy đủ (nội bộ)';
  if (kind === InvestigationReportKind.BANK_REPORT || channel === InvestigationChannel.BANK_TRANSFER) {
    return 'Báo cáo gửi ngân hàng';
  }
  return 'Báo cáo gửi MegaPay / EPAY';
}

function requestTypeLabel(value: string) {
  const map: Record<string, string> = {
    FRAUD_CHECK: 'Khiếu nại gian lận',
    TRANSACTION_QUERY: 'Tra soát giao dịch',
    CHARGEBACK: 'Chargeback',
    OTHER: 'Khác',
  };
  return map[value] ?? value;
}

function statusLabel(value: string) {
  const map: Record<string, string> = {
    SUCCESS: 'Thành công',
    PENDING: 'Đang chờ',
    FAILED: 'Thất bại',
    EXPIRED: 'Hết hạn',
    PAID: 'Đã thanh toán',
    WAITING_PAYMENT: 'Chờ thanh toán',
    COMPLETED: 'Hoàn tất',
    PROCESSING: 'Đang xử lý',
    REFUNDED: 'Đã hoàn tiền',
  };
  return map[value] ?? value;
}

function formatReportInstant(value: string) {
  if (!value || value === '—') return '—';
  return value.replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function contentWidth(doc: PDFKit.PDFDocument) {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function pageBottom(doc: PDFKit.PDFDocument) {
  return doc.page.height - FOOTER_RESERVE;
}

function ensurePageSpace(doc: PDFKit.PDFDocument, needed: number) {
  if (doc.y + needed <= pageBottom(doc)) return;
  doc.addPage();
  doc.x = doc.page.margins.left;
  doc.y = CONTENT_TOP;
}

function textBox(
  doc: PDFKit.PDFDocument,
  value: string,
  x: number,
  y: number,
  width: number,
  height: number,
  options: PDFKit.Mixins.TextOptions = {},
) {
  doc.text(value, x, y, {
    width,
    height: Math.max(8, height),
    ellipsis: true,
    ...options,
  });
}

function formatJournalAt(value: string) {
  return value.replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

@Injectable()
export class InvestigationPdfService {
  constructor(private readonly config: ConfigService) {}

  private uploadRoot() {
    return this.config.get<string>('media.uploadRoot') ?? 'uploads';
  }

  storageDir(caseCode: string) {
    const dir = join(this.uploadRoot(), 'investigations', caseCode);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  async renderAndStore(input: {
    caseCode: string;
    versionNo: number;
    kind: InvestigationReportKind;
    channel: InvestigationChannel;
    snapshot: Record<string, unknown>;
    /** Serial / face / type only — never PIN. Rendered into PDF, not stored in DB snapshot. */
    cardDelivery?: CardDeliveryPdfInput;
    reconcileFields: Array<{
      fieldKey: string;
      cardonValue: string | null;
      gatewayValue: string | null;
      bankValue: string | null;
      status: string;
      staffNote: string | null;
    }>;
    meta: {
      counterpartyName: string;
      counterpartyRequestCode: string;
      reason: string;
      requestType: string;
      counterpartyRequestBody?: string;
    };
    caseJournal?: Array<{ at: string; text: string }>;
  }): Promise<{ pdfStorageKey: string; sha256: string; absolutePath: string }> {
    const fileName = `v${input.versionNo}-${input.kind.toLowerCase()}.pdf`;
    const absolutePath = join(this.storageDir(input.caseCode), fileName);
    const pdfStorageKey = join('investigations', input.caseCode, fileName).replace(/\\/g, '/');

    await new Promise<void>((resolve, reject) => {
      const doc = createPdfDocument({
        size: 'A4',
        margins: { top: 48, bottom: 56, left: 48, right: 48 },
        bufferPages: true,
        info: {
          Title: `CardOn Tra soát ${input.caseCode}`,
          Author: 'CardOn.vn',
          Subject: kindLabel(input.kind, input.channel),
        },
      });
      const stream = createWriteStream(absolutePath);
      doc.pipe(stream);
      stream.on('finish', () => resolve());
      stream.on('error', reject);
      doc.on('error', reject);

      applyFonts(doc);
      this.draw(doc, input);
      this.drawFooter(doc, input.caseCode);
      doc.end();
    });

    const { createReadStream } = await import('node:fs');
    const sha256 = await new Promise<string>((resolve, reject) => {
      const hash = createHash('sha256');
      const rs = createReadStream(absolutePath);
      rs.on('data', (c) => hash.update(c));
      rs.on('end', () => resolve(hash.digest('hex')));
      rs.on('error', reject);
    });

    return { pdfStorageKey, sha256, absolutePath };
  }

  resolveAbsolutePath(pdfStorageKey: string) {
    return join(this.uploadRoot(), pdfStorageKey);
  }

  private draw(
    doc: PDFKit.PDFDocument,
    input: {
      caseCode: string;
      versionNo: number;
      kind: InvestigationReportKind;
      channel: InvestigationChannel;
      snapshot: Record<string, unknown>;
      cardDelivery?: CardDeliveryPdfInput;
      reconcileFields: Array<{
        fieldKey: string;
        cardonValue: string | null;
        gatewayValue: string | null;
        bankValue: string | null;
        status: string;
        staffNote: string | null;
      }>;
      meta: {
        counterpartyName: string;
        counterpartyRequestCode: string;
        reason: string;
        requestType: string;
        counterpartyRequestBody?: string;
      };
      caseJournal?: Array<{ at: string; text: string }>;
    },
  ) {
    const order = (input.snapshot.order ?? {}) as Record<string, unknown>;
    const payment = (input.snapshot.payment ?? {}) as Record<string, unknown>;
    const generatedAt = String(input.snapshot.generatedAt ?? new Date().toISOString());
    const purpose = String(
      input.snapshot.purpose ??
        'CardOn xác nhận đơn hàng đã thanh toán thành công và đã giao sản phẩm số. Sản phẩm đã phát hành không thể thu hồi.',
    );
    const fullPack = input.kind === InvestigationReportKind.FULL_PACK;
    const includeReconcile =
      fullPack || input.channel === InvestigationChannel.BANK_TRANSFER;

    this.drawHeader(doc, {
      caseCode: input.caseCode,
      versionNo: input.versionNo,
      kindLabel: kindLabel(input.kind, input.channel),
      generatedAt,
    });

    this.drawCallout(doc, purpose, 'accent');

    const delivered = Boolean(order.delivered) || String(order.fulfillmentStatus) === 'COMPLETED';
    const cardsIssued = Number(order.cardsIssued ?? 0);
    const productSummary = String(order.productSummary ?? 'Thẻ điện tử');
    if (delivered) {
      this.drawCallout(
        doc,
        `CardOn xác nhận đã giao ${cardsIssued || 'đủ'} mã thẻ. Loại sản phẩm: ${productSummary}. Sản phẩm số đã phát hành không thể thu hồi.`,
        'ok',
      );
    } else {
      this.drawCallout(
        doc,
        `Trạng thái giao hàng: ${statusLabel(String(order.fulfillmentStatus ?? '—'))}. Cần hoàn tất xác minh trước khi gửi đối tác.`,
        'warn',
      );
    }

    this.section(doc, '01', 'Nội dung yêu cầu');
    this.kv(doc, [
      ['Kênh', input.channel === 'BANK_TRANSFER' ? 'Chuyển khoản ngân hàng' : 'MegaPay / EPAY'],
      ['Đối tác', input.meta.counterpartyName || '—'],
      ['Mã yêu cầu', input.meta.counterpartyRequestCode || '—'],
      ['Loại yêu cầu', requestTypeLabel(input.meta.requestType)],
      ['Lý do', input.meta.reason || '—'],
    ]);
    const body = (input.meta.counterpartyRequestBody || '').trim();
    if (body) {
      this.ensureSpace(doc, 40);
      font(doc, 'regular');
      doc.fillColor(THEME.ink).fontSize(9.5).text(body, { width: contentWidth(doc), lineGap: 2 });
      doc.moveDown(0.5);
    }

    const customer = (input.snapshot.customer ?? {}) as Record<string, unknown>;
    const customerEmail =
      (typeof customer.email === 'string' && customer.email) ||
      (typeof order.guestEmail === 'string' && order.guestEmail) ||
      '—';
    const customerPhone =
      (typeof customer.phone === 'string' && customer.phone) ||
      (typeof order.guestPhone === 'string' && order.guestPhone) ||
      '—';
    const accountType =
      customer.accountType === 'REGISTERED' ? 'Tài khoản đăng ký' : 'Khách vãng lai';
    const userAgentRaw = typeof customer.userAgent === 'string' ? customer.userAgent : '';
    const userAgent =
      userAgentRaw.length > 120 ? `${userAgentRaw.slice(0, 117)}…` : userAgentRaw || '—';
    const localeRaw = typeof customer.locale === 'string' ? customer.locale : '';
    const localeLabel =
      localeRaw === 'vi' ? 'Tiếng Việt' : localeRaw === 'en' ? 'English' : localeRaw || '—';

    this.section(doc, '02', 'Thông tin tài khoản khách hàng');
    this.kv(doc, [
      ['Email', String(customerEmail)],
      ['Họ và tên', String(customer.fullName ?? '—')],
      ['Số điện thoại', String(customerPhone)],
      ['Địa chỉ IP', String(customer.ipAddress ?? '—')],
      ['Trình duyệt / thiết bị', userAgent],
      ['Loại tài khoản', accountType],
      ['Ngôn ngữ', localeLabel],
    ]);

    this.section(doc, '03', `Xác nhận đơn hàng ${String(order.orderCode ?? '')}`);
    this.kv(doc, [
      ['Mã đơn CardOn', String(order.orderCode ?? '—')],
      [
        'Trạng thái',
        `Thanh toán: ${statusLabel(String(order.paymentStatus ?? '—'))} / Giao hàng: ${statusLabel(String(order.fulfillmentStatus ?? '—'))}`,
      ],
      ['Tổng tiền đơn', moneyVn(order.totalAmount as string)],
      ['Khách đã thanh toán', moneyVn(order.customerPaid as string)],
      ['Kênh bán', String(order.channel ?? '—')],
      ['Loại sản phẩm', productSummary],
    ]);

    const items = Array.isArray(order.items) ? (order.items as Array<Record<string, unknown>>) : [];
    if (items.length) {
      this.ensureSpace(doc, 28);
      font(doc, 'bold');
      doc.fillColor(THEME.ink).fontSize(9).text('Chi tiết sản phẩm', { continued: false });
      font(doc, 'regular');
      doc.moveDown(0.25);
      for (const it of items.slice(0, 12)) {
        const category = String(it.categoryLabel ?? it.productType ?? 'Thẻ điện tử');
        const name = String(it.name ?? it.sku ?? 'Sản phẩm');
        const qty = it.quantity ?? 1;
        const issued = it.cardsIssued != null ? ` · đã cấp ${it.cardsIssued} mã` : '';
        doc
          .fillColor(THEME.ink)
          .fontSize(9)
          .text(
            `• [${category}] ${name} × ${qty} · ${moneyVn(it.unitPrice as string)}${issued}`,
          );
      }
      doc.moveDown(0.4);
    }

    if (input.cardDelivery?.rows.length) {
      this.drawCardDelivery(doc, input.cardDelivery);
    }

    this.section(doc, '04', 'Thông tin thanh toán');
    this.kv(doc, [
      ['Cổng thanh toán', String(payment.gateway ?? order.paymentGateway ?? '—')],
      ['Merchant trx Id', String(payment.merchantTrxId ?? payment.paymentReference ?? '—')],
      [
        'Transaction ID',
        String(payment.megapayTransactionId ?? payment.gatewayTransactionId ?? '—'),
      ],
      ['Số tiền', `${moneyVn(payment.amount as string)} ${payment.currency ?? 'VND'}`],
      ['Trạng thái thanh toán', statusLabel(String(payment.status ?? '—'))],
      ['Thời điểm thanh toán', formatReportInstant(String(payment.paidAt ?? '—'))],
      ['Phương thức', String(payment.methodCode ?? order.paymentMethodCode ?? '—')],
      ['Mã tham chiếu ngân hàng', String(payment.bankReference ?? payment.bankTransactionId ?? '—')],
    ]);

    this.section(doc, '05', 'Nhật ký xử lý và giao hàng');
    this.drawCallout(
      doc,
      'Nhật ký hệ thống theo trình tự: thanh toán → cấp mã / nạp → giao hàng → thông báo khách hàng. Đây là bằng chứng xác nhận đã giao sản phẩm số.',
      'ok',
    );
    const orderJournal = Array.isArray(order.processingJournal)
      ? (order.processingJournal as Array<{ at: string; text: string }>)
      : [];
    this.drawJournal(doc, orderJournal);

    if (input.caseJournal?.length) {
      this.section(doc, '06', 'Nhật ký hồ sơ tra soát');
      this.drawJournal(doc, input.caseJournal);
    }

    // Reconcile bảng kỹ thuật: chỉ FULL_PACK hoặc BANK_TRANSFER (không nhét vào PDF gửi MegaPay)
    if (includeReconcile) {
      this.section(
        doc,
        input.caseJournal?.length ? '07' : '06',
        input.channel === InvestigationChannel.BANK_TRANSFER
          ? 'Bảng đối chiếu kỹ thuật CardOn · Cổng · Sao kê ngân hàng'
          : 'Bảng đối chiếu kỹ thuật CardOn · MegaPay (nội bộ)',
      );
      this.drawReconcile(doc, input);
    }
  }

  /** Per-card table: loại thẻ, mệnh giá, seri, hạn dùng, thời điểm cấp. Never prints PIN / mã thẻ. */
  private drawCardDelivery(doc: PDFKit.PDFDocument, delivery: CardDeliveryPdfInput) {
    const width = contentWidth(doc);
    const colW = [
      width * 0.06,
      width * 0.22,
      width * 0.12,
      width * 0.24,
      width * 0.16,
      width * 0.2,
    ];
    const headers = ['STT', 'Loại thẻ', 'Mệnh giá', 'Số seri', 'Hạn dùng', 'Thời điểm cấp'];

    ensurePageSpace(doc, 70);
    font(doc, 'bold');
    doc
      .fillColor(THEME.ink)
      .fontSize(9)
      .text('Chi tiết thẻ đã giao (seri · mệnh giá · loại thẻ)', { continued: false });
    font(doc, 'regular');
    doc.moveDown(0.25);
    this.drawCallout(
      doc,
      'Báo cáo chỉ cung cấp số seri, mệnh giá và loại thẻ. Mã thẻ (PIN) không được đưa vào báo cáo vì lý do bảo mật.',
      'warn',
    );

    this.tableHeader(doc, headers, colW);
    for (const row of delivery.rows) {
      if (doc.y + 34 > pageBottom(doc)) {
        doc.addPage();
        doc.x = doc.page.margins.left;
        doc.y = CONTENT_TOP;
        this.tableHeader(doc, headers, colW);
      }
      const variantHasBrand =
        !!row.variantName && row.variantName.toLowerCase().includes(row.brandName.toLowerCase());
      const typeLabel = variantHasBrand
        ? `${row.category} · ${row.variantName}`
        : row.variantName && row.variantName !== row.brandName
          ? `${row.category} · ${row.brandName} ${row.variantName}`
          : `${row.category} · ${row.brandName}`;
      this.tableRow(
        doc,
        [
          String(row.index),
          typeLabel,
          moneyVn(row.faceValue),
          row.serial,
          row.expiredAt ? formatReportInstant(row.expiredAt) : '—',
          formatReportInstant(row.issuedAt),
        ],
        colW,
      );
    }
    if (delivery.omitted > 0) {
      ensurePageSpace(doc, 20);
      font(doc, 'regular');
      doc
        .fillColor(THEME.muted)
        .fontSize(8.5)
        .text(`… và ${delivery.omitted} thẻ khác (đã rút gọn trong báo cáo này).`, doc.page.margins.left);
      doc.moveDown(0.3);
    }
    doc.y += 6;
  }

  private drawHeader(
    doc: PDFKit.PDFDocument,
    meta: { caseCode: string; versionNo: number; kindLabel: string; generatedAt: string },
  ) {
    const pageWidth = doc.page.width;
    const left = doc.page.margins.left;
    const width = contentWidth(doc);
    doc.save();
    doc.rect(0, 0, pageWidth, 78).fill(THEME.ink);
    doc.rect(0, 78, pageWidth, 4).fill(THEME.accent);
    font(doc, 'bold');
    doc.fillColor('#ffffff').fontSize(18);
    textBox(doc, 'CardOn', left, 18, width * 0.55, 22, { lineBreak: false });
    font(doc, 'regular');
    doc.fillColor('#cbd5e1').fontSize(9);
    textBox(doc, 'BÁO CÁO TRA SOÁT GIAO DỊCH', left, 42, width * 0.55, 14, {
      lineBreak: false,
    });
    font(doc, 'bold');
    doc.fillColor('#ffffff').fontSize(11);
    textBox(doc, meta.caseCode, left, 18, width, 14, { align: 'right', lineBreak: false });
    font(doc, 'regular');
    doc.fillColor('#94a3b8').fontSize(8);
    textBox(doc, `V${meta.versionNo} · ${meta.kindLabel}`, left, 34, width, 12, {
      align: 'right',
      lineBreak: false,
    });
    doc.fillColor('#64748b').fontSize(8);
    textBox(
      doc,
      meta.generatedAt.replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC'),
      left,
      48,
      width,
      12,
      { align: 'right', lineBreak: false },
    );
    doc.restore();
    doc.x = left;
    doc.y = 98;
  }

  private drawFooter(doc: PDFKit.PDFDocument, caseCode: string) {
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      const bottom = doc.page.height - 36;
      const left = doc.page.margins.left;
      const width = contentWidth(doc);
      doc.save();
      doc
        .moveTo(left, bottom - 10)
        .lineTo(doc.page.width - doc.page.margins.right, bottom - 10)
        .strokeColor(THEME.line)
        .lineWidth(0.8)
        .stroke();
      font(doc, 'regular');
      doc.fillColor(THEME.muted).fontSize(8);
      textBox(
        doc,
        'CardOn.vn · Báo cáo tra soát giao dịch',
        left,
        bottom - 4,
        width * 0.62,
        12,
        { lineBreak: false },
      );
      textBox(doc, `${caseCode} · Trang ${i + 1}/${range.count}`, left, bottom - 4, width, 12, {
        align: 'right',
        lineBreak: false,
      });
      doc.restore();
    }
  }

  private drawCallout(
    doc: PDFKit.PDFDocument,
    text: string,
    tone: 'accent' | 'ok' | 'warn' = 'accent',
  ) {
    const left = doc.page.margins.left;
    const width = contentWidth(doc);
    font(doc, 'regular');
    doc.fontSize(9.5);
    const textHeight = doc.heightOfString(text, { width: width - 28 });
    const boxHeight = Math.min(Math.max(36, textHeight + 16), 120);
    ensurePageSpace(doc, boxHeight + 12);
    const top = doc.y;
    const bg = tone === 'ok' ? THEME.okSoft : tone === 'warn' ? THEME.warnSoft : THEME.accentSoft;
    const bar = tone === 'ok' ? THEME.ok : tone === 'warn' ? THEME.warn : THEME.accent;
    const textColor = tone === 'ok' ? THEME.ok : tone === 'warn' ? THEME.warn : THEME.brand;
    doc.save();
    doc.roundedRect(left, top, width, boxHeight, 6).fill(bg);
    doc.rect(left, top, 4, boxHeight).fill(bar);
    doc.fillColor(textColor).fontSize(9.5);
    textBox(doc, text, left + 14, top + 8, width - 28, boxHeight - 12);
    doc.restore();
    doc.x = left;
    doc.y = top + boxHeight + 10;
  }

  private section(doc: PDFKit.PDFDocument, index: string, title: string) {
    ensurePageSpace(doc, 36);
    const left = doc.page.margins.left;
    const width = contentWidth(doc);
    const top = doc.y;
    doc.save();
    doc.roundedRect(left, top, width, 26, 4).fill(THEME.panelSoft);
    font(doc, 'bold');
    doc.fillColor(THEME.brand).fontSize(9);
    textBox(doc, index, left + 10, top + 8, 28, 14, { lineBreak: false });
    doc.fillColor(THEME.ink).fontSize(11);
    textBox(doc, title, left + 36, top + 7, width - 46, 14, { lineBreak: false });
    doc.restore();
    doc.x = left;
    doc.y = top + 34;
  }

  private kv(doc: PDFKit.PDFDocument, rows: Array<[string, string]>) {
    const left = doc.page.margins.left;
    const width = contentWidth(doc);
    const labelWidth = 168;
    const valueWidth = width - labelWidth - 20;
    for (const [label, value] of rows) {
      const valueText = value || '—';
      font(doc, 'bold');
      doc.fontSize(9.5);
      const measured = doc.heightOfString(valueText, { width: valueWidth }) + 10;
      const h = Math.min(Math.max(20, measured), 160);
      ensurePageSpace(doc, h + 2);
      const top = doc.y;
      doc.save();
      doc.rect(left, top, width, h).fill(THEME.panel);
      doc
        .moveTo(left, top + h)
        .lineTo(left + width, top + h)
        .strokeColor(THEME.line)
        .lineWidth(0.6)
        .stroke();
      font(doc, 'regular');
      doc.fillColor(THEME.muted).fontSize(9);
      textBox(doc, label, left + 10, top + 5, labelWidth - 12, h - 8);
      font(doc, 'bold');
      doc.fillColor(THEME.ink).fontSize(9.5);
      textBox(doc, valueText, left + labelWidth + 4, top + 5, valueWidth, h - 8);
      doc.restore();
      doc.x = left;
      doc.y = top + h;
    }
    doc.y += 8;
  }

  private drawJournal(doc: PDFKit.PDFDocument, events: Array<{ at: string; text: string }>) {
    if (!events.length) {
      ensurePageSpace(doc, 24);
      font(doc, 'regular');
      doc.fillColor(THEME.muted).fontSize(9.5);
      textBox(
        doc,
        'Chưa ghi nhận nhật ký xử lý trên hệ thống.',
        doc.page.margins.left,
        doc.y,
        contentWidth(doc),
        16,
      );
      doc.y += 22;
      return;
    }

    const shown = events.slice(0, MAX_JOURNAL_EVENTS);
    const omitted = events.length - shown.length;
    const left = doc.page.margins.left;
    const width = contentWidth(doc);
    const timeWidth = 148;
    const textWidth = width - timeWidth - 16;

    for (const event of shown) {
      font(doc, 'regular');
      doc.fontSize(9);
      const measured = doc.heightOfString(event.text, { width: textWidth }) + 8;
      const h = Math.min(Math.max(18, measured), 56);
      ensurePageSpace(doc, h + 2);
      const top = doc.y;
      doc.save();
      doc.rect(left, top, width, h).fill(THEME.panel);
      doc
        .moveTo(left, top + h)
        .lineTo(left + width, top + h)
        .strokeColor(THEME.line)
        .lineWidth(0.5)
        .stroke();
      doc.fillColor(THEME.muted).fontSize(8);
      textBox(doc, formatJournalAt(event.at), left + 8, top + 5, timeWidth - 10, h - 8);
      font(doc, 'regular');
      doc.fillColor(THEME.ink).fontSize(9);
      textBox(doc, event.text, left + timeWidth, top + 4, textWidth, h - 6);
      doc.restore();
      doc.x = left;
      doc.y = top + h;
    }

    if (omitted > 0) {
      ensurePageSpace(doc, 22);
      font(doc, 'regular');
      doc.fillColor(THEME.muted).fontSize(8.5);
      textBox(
        doc,
        `… và ${omitted} sự kiện khác (đã rút gọn trong báo cáo này).`,
        left,
        doc.y + 4,
        width,
        14,
      );
      doc.y += 22;
    } else {
      doc.y += 8;
    }
  }

  private drawReconcile(
    doc: PDFKit.PDFDocument,
    input: {
      channel: InvestigationChannel;
      reconcileFields: Array<{
        fieldKey: string;
        cardonValue: string | null;
        gatewayValue: string | null;
        bankValue: string | null;
        status: string;
        staffNote: string | null;
      }>;
    },
  ) {
    const width = contentWidth(doc);
    const bank = input.channel === InvestigationChannel.BANK_TRANSFER;
    const colW = bank
      ? [width * 0.22, width * 0.22, width * 0.22, width * 0.18, width * 0.16]
      : [width * 0.28, width * 0.28, width * 0.28, width * 0.16];
    const headers = bank
      ? ['Trường', 'CardOn', 'Cổng', 'NH', 'TT']
      : ['Trường', 'CardOn', 'MegaPay', 'TT'];

    this.tableHeader(doc, headers, colW);
    for (const row of input.reconcileFields) {
      ensurePageSpace(doc, 28);
      const cells = bank
        ? [
            row.fieldKey,
            row.cardonValue ?? '—',
            row.gatewayValue ?? 'N/A',
            row.bankValue ?? '—',
            row.status,
          ]
        : [row.fieldKey, row.cardonValue ?? '—', row.gatewayValue ?? 'N/A', row.status];
      this.tableRow(doc, cells, colW);
      if (row.staffNote) {
        font(doc, 'regular');
        doc.fillColor(THEME.muted).fontSize(8).text(`Ghi chú: ${row.staffNote}`, { indent: 8 });
        doc.moveDown(0.2);
      }
    }
    doc.y += 6;
  }

  private tableHeader(doc: PDFKit.PDFDocument, headers: string[], colW: number[]) {
    ensurePageSpace(doc, 20);
    const left = doc.page.margins.left;
    let x = left;
    const y = doc.y;
    doc.save();
    doc.rect(left, y, colW.reduce((a, b) => a + b, 0), 18).fill(THEME.panel);
    doc.restore();
    font(doc, 'bold');
    doc.fillColor(THEME.ink).fontSize(8);
    for (let i = 0; i < headers.length; i++) {
      doc.text(headers[i], x + 3, y + 4, { width: colW[i] - 6, lineBreak: false });
      x += colW[i];
    }
    doc.y = y + 22;
  }

  private tableRow(doc: PDFKit.PDFDocument, cells: string[], colW: number[]) {
    const left = doc.page.margins.left;
    let x = left;
    const y = doc.y;
    font(doc, 'regular');
    doc.fillColor(THEME.ink).fontSize(8);
    let maxH = 14;
    for (let i = 0; i < cells.length; i++) {
      const h = doc.heightOfString(cells[i] || '—', { width: colW[i] - 6 });
      maxH = Math.max(maxH, h);
    }
    for (let i = 0; i < cells.length; i++) {
      doc.text(cells[i] || '—', x + 3, y, { width: colW[i] - 6 });
      x += colW[i];
      doc.x = left;
      doc.y = y;
    }
    doc.y = y + maxH + 4;
    doc
      .moveTo(left, doc.y)
      .lineTo(left + colW.reduce((a, b) => a + b, 0), doc.y)
      .strokeColor(THEME.line)
      .lineWidth(0.5)
      .stroke();
    doc.y += 2;
  }

  private ensureSpace(doc: PDFKit.PDFDocument, needed: number) {
    ensurePageSpace(doc, needed);
  }
}
