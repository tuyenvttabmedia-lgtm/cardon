import { Injectable } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { vietnamCalendarDate } from '../../../common/utils/vietnam-time.util';
import {
  EINVOICE_SETTINGS_KEY,
  resolveEInvoiceSettings,
  type EInvoiceLine,
  type EInvoiceLineConfig,
  type StoredEInvoiceSettings,
} from '../../einvoice/entities/einvoice-settings';
import { SettingsStoreService } from '../../settings/services/settings-store.service';
import { VatDailyQueryDto } from '../dto/finance.dto';
import {
  VAT_PRODUCT_LINE_LABELS,
  VatProductLine,
  calcGatewayFeeInvoice,
  calcRetailInvoiceLine,
  calcRetailOutputLine,
  calcSupplierInputLine,
  esaleInvoiceGoodsName,
  mapHomeServiceToVatLine,
  resolveVatRatePctForLine,
  roundVnd,
  vndInWords,
} from '../entities/vat-invoice.engine';
import { vietnamCalendarRange } from '../utils/finance-date-range.util';
import { FinanceRepository } from '../repositories/finance.repository';

type ItemRow = Awaited<
  ReturnType<FinanceRepository['findB2cCompletedOrderItemsForVat']>
>[number];

function dec(n: Decimal | number | string | null | undefined): number {
  if (n == null) return 0;
  return Number(n);
}

function invoiceUnit(line: VatProductLine): string {
  return line === 'GAME_CARD' || line === 'PHONE_CARD' ? 'Thẻ' : 'Lần';
}

@Injectable()
export class VatDailyService {
  constructor(
    private readonly repository: FinanceRepository,
    private readonly settingsStore: SettingsStoreService,
  ) {}

  /** Distinct VAT % present in the date range (settings + order day). */
  async getAvailableRates(query: VatDailyQueryDto) {
    const items = await this.loadItems(query);
    const lines = await this.loadLineConfigs();
    const rates = new Set<number>();
    for (const item of items) {
      const productLine = mapHomeServiceToVatLine(item.variant.product.homeService);
      if (query.productLine && productLine !== query.productLine) continue;
      rates.add(
        resolveVatRatePctForLine(
          productLine,
          vietnamCalendarDate(item.order.createdAt),
          lines,
        ),
      );
    }
    const sorted = Array.from(rates).sort((a, b) => a - b);
    return {
      kind: 'VAT_RATES' as const,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      rates: sorted,
    };
  }

  async getSupplierPack(query: VatDailyQueryDto & { vatRatePct?: number }) {
    const items = await this.loadItems(query);
    const lineConfigs = await this.loadLineConfigs();
    const filtered = this.filterByLine(items, query.productLine).filter((item) => {
      if (query.vatRatePct == null) return true;
      const productLine = mapHomeServiceToVatLine(item.variant.product.homeService);
      const pct = resolveVatRatePctForLine(
        productLine,
        vietnamCalendarDate(item.order.createdAt),
        lineConfigs,
      );
      return pct === query.vatRatePct;
    });

    const groups = new Map<
      string,
      {
        sku: string;
        name: string;
        productLine: VatProductLine;
        vatRate: number;
        faceValue: number;
        quantity: number;
        providerCostPayable: number;
      }
    >();

    for (const item of filtered) {
      const line = mapHomeServiceToVatLine(item.variant.product.homeService);
      const vatRatePct = resolveVatRatePctForLine(
        line,
        vietnamCalendarDate(item.order.createdAt),
        lineConfigs,
      );
      const vatRate = vatRatePct / 100;
      const face = dec(item.variant.faceValue);
      const qty = item.quantity;
      const mappingCost = item.variant.providerMappings[0]?.providerCost;
      const unitCost =
        mappingCost != null
          ? dec(mappingCost)
          : this.allocateUnitProviderCost(item, face, qty);
      const key = `${item.variant.sku}|${face}|${line}|${vatRatePct}`;
      const existing = groups.get(key);
      if (existing) {
        existing.quantity += qty;
        existing.providerCostPayable += unitCost * qty;
      } else {
        groups.set(key, {
          sku: item.variant.sku,
          name: esaleInvoiceGoodsName({
            productSlug: item.variant.product.slug,
            faceValue: face,
            fallbackName: item.variant.name,
          }),
          productLine: line,
          vatRate,
          faceValue: face,
          quantity: qty,
          providerCostPayable: unitCost * qty,
        });
      }
    }

    const rows = Array.from(groups.values()).map((g, index) => {
      const calc = calcSupplierInputLine({
        faceValue: g.faceValue,
        quantity: g.quantity,
        providerCostPayable: roundVnd(g.providerCostPayable),
        vatRate: g.vatRate,
      });
      return {
        stt: index + 1,
        sku: g.sku,
        name: g.name,
        productLine: g.productLine,
        productLineLabel: VAT_PRODUCT_LINE_LABELS[g.productLine],
        unit: 'Thẻ',
        quantity: calc.quantity,
        faceValue: g.faceValue,
        unitPriceFactor: Number(calc.unitPriceFactor.toFixed(5)),
        preVatTotal: calc.preVatTotal,
        supplierDiscountRatePct: Number((calc.supplierDiscountRate * 100).toFixed(4)),
        discountTotal: calc.discountTotal,
        afterDiscountTotal: calc.afterDiscountTotal,
        vatRatePct: calc.vatRate * 100,
        vatTotal: calc.vatTotal,
        payableTotal: calc.payableTotal,
      };
    });

    const totals = rows.reduce(
      (acc, row) => {
        acc.preVatTotal += row.preVatTotal;
        acc.discountTotal += row.discountTotal;
        acc.afterDiscountTotal += row.afterDiscountTotal;
        acc.vatTotal += row.vatTotal;
        acc.payableTotal += row.payableTotal;
        acc.quantity += row.quantity;
        return acc;
      },
      {
        preVatTotal: 0,
        discountTotal: 0,
        afterDiscountTotal: 0,
        vatTotal: 0,
        payableTotal: 0,
        quantity: 0,
      },
    );

    return {
      kind: 'SUPPLIER_INPUT' as const,
      buyerName: null,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      productLine: query.productLine ?? null,
      vatRatePct: query.vatRatePct ?? null,
      rows,
      totals,
    };
  }

  async getRetailOutputPack(query: VatDailyQueryDto & { vatRatePct: number }) {
    const items = await this.loadItems(query);
    const lineConfigs = await this.loadLineConfigs();
    const vatRate = query.vatRatePct / 100;

    const filtered = items.filter((item) => {
      const line = mapHomeServiceToVatLine(item.variant.product.homeService);
      if (query.productLine && line !== query.productLine) return false;
      const pct = resolveVatRatePctForLine(
        line,
        vietnamCalendarDate(item.order.createdAt),
        lineConfigs,
      );
      return pct === query.vatRatePct;
    });

    const groups = new Map<
      string,
      {
        sku: string;
        name: string;
        productLine: VatProductLine;
        sellInclVatUnit: number;
        quantity: number;
        customerPaidAmount: number;
        paymentFeeAmount: number;
      }
    >();

    const details = filtered.map((item) => {
      const line = mapHomeServiceToVatLine(item.variant.product.homeService);
      const sellUnit = dec(item.unitPrice);
      const lineSell = sellUnit * item.quantity;
      const orderSell = dec(item.order.sellAmount) || 1;
      const ratio = lineSell / orderSell;
      const orderCustomerPaid = dec(item.order.customerPaid);
      const customerPaidAmount =
        orderCustomerPaid > 0
          ? roundVnd(orderCustomerPaid * ratio)
          : roundVnd(lineSell);
      const paymentFeeAmount = roundVnd(dec(item.order.paymentFeeAmount) * ratio);
      const netReceivedAmount = roundVnd(customerPaidAmount - paymentFeeAmount);
      // HĐ bán lẻ / thống kê khớp số khách trả trên đơn (customerPaid).
      const invoiceUnitIncl =
        item.quantity > 0 ? roundVnd(customerPaidAmount / item.quantity) : sellUnit;
      const calc = calcRetailInvoiceLine({
        sellInclVatUnit: invoiceUnitIncl,
        quantity: item.quantity,
        vatRate,
        lineInclVat: customerPaidAmount,
      });

      const key = `${item.variant.sku}|${invoiceUnitIncl}|${line}`;
      const existing = groups.get(key);
      if (existing) {
        existing.quantity += item.quantity;
        existing.customerPaidAmount += customerPaidAmount;
        existing.paymentFeeAmount += paymentFeeAmount;
      } else {
        groups.set(key, {
          sku: item.variant.sku,
          name: esaleInvoiceGoodsName({
            productSlug: item.variant.product.slug,
            faceValue: dec(item.variant.faceValue),
            fallbackName: item.variant.name,
          }),
          productLine: line,
          sellInclVatUnit: invoiceUnitIncl,
          quantity: item.quantity,
          customerPaidAmount,
          paymentFeeAmount,
        });
      }

      return {
        orderId: item.order.id,
        orderCode: item.order.orderCode,
        createdAt: item.order.createdAt.toISOString(),
        sku: item.variant.sku,
        productLine: line,
        productLineLabel: VAT_PRODUCT_LINE_LABELS[line],
        unit: invoiceUnit(line),
        quantity: item.quantity,
        sellInclVatUnit: invoiceUnitIncl,
        unitPriceExclVat: calc.unitPriceExclVat,
        vatAmount: calc.vatAmount,
        amountInclVat: calc.amountInclVat,
        customerPaidAmount,
        paymentFeeAmount,
        netReceivedAmount,
      };
    });

    const rows = Array.from(groups.values()).map((g, index) => {
      const customerPaidAmount = roundVnd(g.customerPaidAmount);
      const paymentFeeAmount = roundVnd(g.paymentFeeAmount);
      const invoiceUnitIncl =
        g.quantity > 0 ? roundVnd(customerPaidAmount / g.quantity) : g.sellInclVatUnit;
      const calc = calcRetailInvoiceLine({
        sellInclVatUnit: invoiceUnitIncl,
        quantity: g.quantity,
        vatRate,
        lineInclVat: customerPaidAmount,
      });
      return {
        stt: index + 1,
        sku: g.sku,
        name: g.name,
        productLine: g.productLine,
        productLineLabel: VAT_PRODUCT_LINE_LABELS[g.productLine],
        unit: invoiceUnit(g.productLine),
        quantity: calc.quantity,
        unitPriceExclVat: calc.unitPriceExclVat,
        amountExclVat: calc.amountExclVat,
        vatRatePct: query.vatRatePct,
        vatAmount: calc.vatAmount,
        amountInclVat: calc.amountInclVat,
        sellInclVatUnit: invoiceUnitIncl,
        customerPaidAmount,
        paymentFeeAmount,
        netReceivedAmount: roundVnd(customerPaidAmount - paymentFeeAmount),
      };
    });

    const totals = rows.reduce(
      (acc, row) => {
        acc.amountExclVat += row.amountExclVat;
        acc.vatAmount += row.vatAmount;
        acc.amountInclVat += row.amountInclVat;
        acc.customerPaidAmount += row.customerPaidAmount;
        acc.paymentFeeAmount += row.paymentFeeAmount;
        acc.netReceivedAmount += row.netReceivedAmount;
        acc.quantity += row.quantity;
        return acc;
      },
      {
        amountExclVat: 0,
        vatAmount: 0,
        amountInclVat: 0,
        customerPaidAmount: 0,
        paymentFeeAmount: 0,
        netReceivedAmount: 0,
        quantity: 0,
      },
    );

    const paymentFeeIncl = roundVnd(totals.paymentFeeAmount);

    return {
      kind: 'RETAIL_OUTPUT' as const,
      buyerName: 'Khách lẻ',
      vatRatePct: query.vatRatePct,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      rows,
      details,
      totals: {
        amountExclVat: roundVnd(totals.amountExclVat),
        vatAmount: roundVnd(totals.vatAmount),
        amountInclVat: roundVnd(totals.amountInclVat),
        customerPaidAmount: roundVnd(totals.customerPaidAmount),
        paymentFeeAmount: paymentFeeIncl,
        netReceivedAmount: roundVnd(totals.netReceivedAmount),
        quantity: totals.quantity,
      },
      paymentFeeIncl,
      amountInWords: vndInWords(roundVnd(totals.amountInclVat)),
      paymentFeeInvoice: calcGatewayFeeInvoice(paymentFeeIncl, 0.1),
    };
  }

  async getGatewayFeePack(query: VatDailyQueryDto) {
    const { rates } = await this.getAvailableRates(query);
    const packs = await Promise.all(
      rates.map((vatRatePct) => this.getRetailOutputPack({ ...query, vatRatePct })),
    );
    const feeIncl = roundVnd(packs.reduce((sum, pack) => sum + pack.paymentFeeIncl, 0));
    const retailAmountInclVat = packs.reduce((sum, pack) => sum + pack.totals.amountInclVat, 0);
    const invoice = calcGatewayFeeInvoice(feeIncl, 0.1);
    return {
      kind: 'GATEWAY_FEE' as const,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      sellerName: 'Cổng thanh toán (MegaPay / SePay)',
      buyerName: 'CÔNG TY TNHH GIẢI PHÁP KEYON',
      description: `Phí hỗ trợ thanh toán trực tuyến tháng theo doanh thu bán lẻ ${query.dateFrom} → ${query.dateTo}`,
      quantity: 1,
      unitPriceExclVat: invoice.amountExclVat,
      amountExclVat: invoice.amountExclVat,
      vatRatePct: 10,
      vatAmount: invoice.vatAmount,
      amountInclVat: invoice.amountInclVat,
      retailAmountInclVat,
    };
  }

  async getMonthlySummary(query: VatDailyQueryDto) {
    const items = await this.loadItems(query);
    const lineConfigs = await this.loadLineConfigs();
    const byKey = new Map<
      string,
      {
        productLine: VatProductLine;
        vatRatePct: number;
        quantity: number;
        sellIncl: number;
        providerCost: number;
        paymentFee: number;
      }
    >();

    for (const item of items) {
      const productLine = mapHomeServiceToVatLine(item.variant.product.homeService);
      const vatRatePct = resolveVatRatePctForLine(
        productLine,
        vietnamCalendarDate(item.order.createdAt),
        lineConfigs,
      );
      const sell = dec(item.unitPrice) * item.quantity;
      const face = dec(item.variant.faceValue);
      const mappingCost = item.variant.providerMappings[0]?.providerCost;
      const unitCost =
        mappingCost != null
          ? dec(mappingCost)
          : this.allocateUnitProviderCost(item, face, item.quantity);
      const orderSell = dec(item.order.sellAmount) || 1;
      const orderPaid = dec(item.order.customerPaid);
      const paid =
        orderPaid > 0 ? roundVnd(orderPaid * (sell / orderSell)) : roundVnd(sell);
      const fee = roundVnd(dec(item.order.paymentFeeAmount) * (sell / orderSell));
      const key = `${productLine}|${vatRatePct}`;
      const cur = byKey.get(key) ?? {
        productLine,
        vatRatePct,
        quantity: 0,
        sellIncl: 0,
        providerCost: 0,
        paymentFee: 0,
      };
      cur.quantity += item.quantity;
      cur.sellIncl += paid;
      cur.providerCost += unitCost * item.quantity;
      cur.paymentFee += fee;
      byKey.set(key, cur);
    }

    const rows = Array.from(byKey.values()).map((v) => {
      const vatRate = v.vatRatePct / 100;
      const retail = calcRetailOutputLine({
        sellInclVatUnit: v.quantity > 0 ? v.sellIncl / v.quantity : 0,
        quantity: Math.max(1, v.quantity),
        vatRate,
      });
      const excl = roundVnd(v.sellIncl / (1 + vatRate));
      const vat = v.sellIncl - excl;
      return {
        productLine: v.productLine,
        productLineLabel: VAT_PRODUCT_LINE_LABELS[v.productLine],
        vatRatePct: v.vatRatePct,
        quantity: v.quantity,
        amountExclVat: excl,
        vatAmount: vat,
        amountInclVat: v.sellIncl,
        supplierPayable: roundVnd(v.providerCost),
        paymentFeeIncl: roundVnd(v.paymentFee),
        marginApprox: roundVnd(v.sellIncl - v.providerCost - v.paymentFee),
        retailCheckIncl: retail.amountInclVat,
      };
    });

    rows.sort((a, b) => a.vatRatePct - b.vatRatePct || a.productLine.localeCompare(b.productLine));

    return {
      kind: 'MONTHLY_SUMMARY' as const,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      rows,
    };
  }

  private async loadLineConfigs(): Promise<Record<EInvoiceLine, EInvoiceLineConfig>> {
    const stored = await this.settingsStore.getRawStored<StoredEInvoiceSettings>(
      EINVOICE_SETTINGS_KEY,
    );
    return resolveEInvoiceSettings(stored, () => undefined).lines;
  }

  private async loadItems(query: VatDailyQueryDto) {
    const range = vietnamCalendarRange(query.dateFrom, query.dateTo);
    return this.repository.findB2cCompletedOrderItemsForVat(range.from, range.toExclusive);
  }

  private filterByLine(items: ItemRow[], productLine?: string) {
    if (!productLine) return items;
    return items.filter(
      (item) => mapHomeServiceToVatLine(item.variant.product.homeService) === productLine,
    );
  }

  private allocateUnitProviderCost(item: ItemRow, faceUnit: number, qty: number): number {
    const orderFace = dec(item.order.faceValue);
    const orderCost = dec(item.order.providerCost);
    if (orderFace > 0 && orderCost > 0) {
      return (orderCost * (faceUnit * qty)) / orderFace / qty;
    }
    if (qty > 0 && orderCost > 0) return orderCost / qty;
    return faceUnit;
  }
}
