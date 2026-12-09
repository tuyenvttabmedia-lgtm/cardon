import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvestigationChannel, InvestigationReportKind } from '@prisma/client';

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
  accent: '#0ea5e9',
  accentSoft: '#e0f2fe',
  brand: '#0369a1',
};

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
  if (kind === InvestigationReportKind.FULL_PACK) return 'Bản đầy đủ';
  if (kind === InvestigationReportKind.BANK_REPORT || channel === InvestigationChannel.BANK_TRANSFER) {
    return 'Báo cáo gửi ngân hàng';
  }
  return 'Báo cáo gửi cổng MegaPay';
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
    };
  }): Promise<{ pdfStorageKey: string; sha256: string; absolutePath: string }> {
    const fileName = `v${input.versionNo}-${input.kind.toLowerCase()}.pdf`;
    const absolutePath = join(this.storageDir(input.caseCode), fileName);
    const pdfStorageKey = join('investigations', input.caseCode, fileName).replace(/\\/g, '/');

    await new Promise<void>((resolve, reject) => {
      const doc = createPdfDocument({
        size: 'A4',
        margins: { top: 48, bottom: 56, left: 48, right: 48 },
        info: {
          Title: `CardOn Tra soát ${input.caseCode}`,
          Author: 'CardOn.vn',
          Subject: kindLabel(input.kind, input.channel),
        },
      });
      const stream = createWriteStream(absolutePath);
      const hash = createHash('sha256');
      doc.pipe(stream);
      doc.on('data', (chunk: Buffer) => hash.update(chunk));
      stream.on('finish', () => resolve());
      stream.on('error', reject);
      doc.on('error', reject);

      applyFonts(doc);
      this.draw(doc, input);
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
      };
    },
  ) {
    const order = (input.snapshot.order ?? {}) as Record<string, unknown>;
    const payment = (input.snapshot.payment ?? {}) as Record<string, unknown>;
    const generatedAt = String(input.snapshot.generatedAt ?? new Date().toISOString());
    const pageWidth = doc.page.width;
    const left = doc.page.margins.left;
    const width = pageWidth - doc.page.margins.left - doc.page.margins.right;

    // Header
    doc.save();
    doc.rect(0, 0, pageWidth, 72).fill(THEME.ink);
    doc.rect(0, 72, pageWidth, 3).fill(THEME.accent);
    font(doc, 'bold');
    doc.fillColor('#ffffff').fontSize(18).text('CardOn', left, 16, { width: width * 0.55, lineBreak: false });
    font(doc, 'regular');
    doc.fillColor('#cbd5e1').fontSize(9).text('BÁO CÁO TRA SOÁT GIAO DỊCH', left, 40, {
      width: width * 0.55,
      lineBreak: false,
    });
    font(doc, 'bold');
    doc.fillColor('#ffffff').fontSize(11).text(input.caseCode, left, 16, { width, align: 'right', lineBreak: false });
    font(doc, 'regular');
    doc
      .fillColor('#94a3b8')
      .fontSize(8)
      .text(`V${input.versionNo} · ${kindLabel(input.kind, input.channel)}`, left, 34, {
        width,
        align: 'right',
        lineBreak: false,
      });
    doc
      .fillColor('#64748b')
      .fontSize(8)
      .text(generatedAt.replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC'), left, 48, {
        width,
        align: 'right',
        lineBreak: false,
      });
    doc.restore();
    doc.y = 92;

    this.section(doc, 'Thông tin yêu cầu');
    this.kv(doc, [
      ['Kênh', input.channel === 'BANK_TRANSFER' ? 'Chuyển khoản NH' : 'MegaPay'],
      ['Đối tác', input.meta.counterpartyName || '—'],
      ['Mã yêu cầu', input.meta.counterpartyRequestCode || '—'],
      ['Loại', input.meta.requestType],
      ['Lý do', input.meta.reason || '—'],
    ]);

    this.section(doc, 'Đơn hàng CardOn');
    this.kv(doc, [
      ['Mã đơn', String(order.orderCode ?? '—')],
      ['TT thanh toán', String(order.paymentStatus ?? '—')],
      ['TT giao hàng', String(order.fulfillmentStatus ?? '—')],
      ['Số tiền đơn', moneyVn(order.totalAmount as string)],
      ['Khách trả', moneyVn(order.customerPaid as string)],
      ['Email', String(order.guestEmail ?? '—')],
      ['Kênh bán', String(order.channel ?? '—')],
    ]);

    const items = Array.isArray(order.items) ? (order.items as Array<Record<string, unknown>>) : [];
    if (items.length) {
      font(doc, 'bold');
      doc.fillColor(THEME.ink).fontSize(9).text('Sản phẩm (không gồm PIN / eSIM secret)', { continued: false });
      font(doc, 'regular');
      doc.moveDown(0.3);
      for (const it of items.slice(0, 8)) {
        doc
          .fillColor(THEME.muted)
          .fontSize(9)
          .text(
            `• ${it.name ?? it.sku ?? 'item'} × ${it.quantity ?? 1} · ${it.productType ?? ''} · ${moneyVn(it.unitPrice as string)}`,
          );
      }
      doc.moveDown(0.4);
    }

    this.section(doc, 'Thanh toán');
    this.kv(doc, [
      ['Merchant trx Id', String(payment.merchantTrxId ?? payment.paymentReference ?? '—')],
      ['Transaction ID', String(payment.megapayTransactionId ?? payment.gatewayTransactionId ?? '—')],
      ['Cổng', String(payment.gateway ?? '—')],
      ['Bank ref', String(payment.bankReference ?? payment.bankTransactionId ?? '—')],
      ['Số tiền', `${moneyVn(payment.amount as string)} ${payment.currency ?? 'VND'}`],
      ['Trạng thái payment', String(payment.status ?? '—')],
      ['Paid at', String(payment.paidAt ?? '—')],
      ['Method', String(payment.methodCode ?? '—')],
    ]);

    this.section(
      doc,
      input.channel === InvestigationChannel.BANK_TRANSFER
        ? 'Đối chiếu CardOn · Cổng · Sao kê NH'
        : 'Đối chiếu CardOn · MegaPay',
    );

    const colW =
      input.channel === InvestigationChannel.BANK_TRANSFER
        ? [width * 0.22, width * 0.22, width * 0.22, width * 0.18, width * 0.16]
        : [width * 0.28, width * 0.28, width * 0.28, width * 0.16];
    const headers =
      input.channel === InvestigationChannel.BANK_TRANSFER
        ? ['Trường', 'CardOn', 'Cổng', 'NH', 'TT']
        : ['Trường', 'CardOn', 'MegaPay', 'TT'];

    this.tableHeader(doc, headers, colW);
    for (const row of input.reconcileFields) {
      this.ensureSpace(doc, 28);
      const cells =
        input.channel === InvestigationChannel.BANK_TRANSFER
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

    this.ensureSpace(doc, 60);
    doc.moveDown(0.6);
    font(doc, 'regular');
    doc
      .fillColor(THEME.muted)
      .fontSize(8)
      .text(
        'Lưu ý: Thành công thanh toán không đồng nghĩa đã giao hàng. Báo cáo này không chứa PIN thẻ, QR eSIM hay secret cổng. Tải PDF ≠ đã gửi đối tác — chỉ bản ghi “đã gửi” mới xác nhận.',
        { width },
      );

    // Footer on current page
    const bottom = doc.page.height - 36;
    doc
      .moveTo(left, bottom - 8)
      .lineTo(left + width, bottom - 8)
      .strokeColor(THEME.line)
      .stroke();
    font(doc, 'regular');
    doc
      .fillColor(THEME.muted)
      .fontSize(8)
      .text('CardOn.vn · Hồ sơ tra soát nội bộ', left, bottom, { width: width * 0.6, lineBreak: false });
    doc
      .fillColor(THEME.muted)
      .fontSize(8)
      .text(input.caseCode, left, bottom, { width, align: 'right', lineBreak: false });
  }

  private section(doc: PDFKit.PDFDocument, title: string) {
    this.ensureSpace(doc, 36);
    const left = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const y = doc.y;
    doc.save();
    doc.roundedRect(left, y, width, 22, 4).fill(THEME.accentSoft);
    doc.restore();
    font(doc, 'bold');
    doc.fillColor(THEME.brand).fontSize(10).text(title, left + 8, y + 5, { width: width - 16 });
    doc.y = y + 28;
  }

  private kv(doc: PDFKit.PDFDocument, rows: Array<[string, string]>) {
    const left = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    for (const [k, v] of rows) {
      this.ensureSpace(doc, 16);
      font(doc, 'regular');
      doc.fillColor(THEME.muted).fontSize(9).text(k, left, doc.y, { width: width * 0.32, continued: false });
      const y = doc.y - 12;
      font(doc, 'bold');
      doc.fillColor(THEME.ink).fontSize(9).text(v || '—', left + width * 0.34, y, { width: width * 0.66 });
      doc.moveDown(0.15);
    }
    doc.moveDown(0.3);
  }

  private tableHeader(doc: PDFKit.PDFDocument, headers: string[], colW: number[]) {
    this.ensureSpace(doc, 20);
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
    const bottom = doc.page.height - 56;
    if (doc.y + needed <= bottom) return;
    doc.addPage();
    doc.y = 48;
  }
}
