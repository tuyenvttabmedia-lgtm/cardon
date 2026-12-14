import { Injectable } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { vietnamCalendarDate } from '../../../common/utils/vietnam-time.util';
import {
  EINVOICE_SETTINGS_KEY,
  resolveEInvoiceSettings,
  type StoredEInvoiceSettings,
  vatRatePctFor,
} from '../../einvoice/entities/einvoice-settings';
import { SettingsStoreService } from '../../settings/services/settings-store.service';
import { VatDailyQueryDto } from '../dto/finance.dto';
import {
  calcRetailInvoiceLine,
  roundVnd,
  vndInWords,
} from '../entities/vat-invoice.engine';
import { vietnamCalendarRange } from '../utils/finance-date-range.util';
import { FinanceRepository } from '../repositories/finance.repository';

function dec(n: Decimal | number | string | null | undefined): number {
  if (n == null) return 0;
  return Number(n);
}

@Injectable()
export class EsimFinanceVatService {
  constructor(
    private readonly repository: FinanceRepository,
    private readonly settingsStore: SettingsStoreService,
  ) {}

  /**
   * Airalo NCC input pack — cost snapshot on completed B2C eSIM orders.
   * USD/VND kept separate (no FX on this report).
   */
  async getAiraloSupplierPack(query: VatDailyQueryDto) {
    const items = await this.loadItems(query);
    const groups = new Map<
      string,
      {
        providerProductCode: string;
        name: string;
        quantity: number;
        costUsd: number;
        costVnd: number;
        chargeVnd: number;
        chargeUsd: number;
        orderCount: number;
      }
    >();

    for (const item of items) {
      if (item.esimQuote?.providerMode === 'MOCK') continue;
      const code = item.esimQuote?.providerProductCode || item.variant.sku;
      const name = item.variant.name || code;
      const costCurrency = (
        item.order.costCurrency ||
        item.esimQuote?.costCurrency ||
        ''
      ).toUpperCase();
      const costAmount = dec(item.order.costAmount ?? item.esimQuote?.costAmount);
      const providerCostVnd = dec(item.order.providerCost);
      const chargeCurrency = (item.order.chargeCurrency || '').toUpperCase();
      const chargeAmount = dec(item.order.chargeAmount ?? item.order.customerPaid);

      const existing = groups.get(code) ?? {
        providerProductCode: code,
        name,
        quantity: 0,
        costUsd: 0,
        costVnd: 0,
        chargeVnd: 0,
        chargeUsd: 0,
        orderCount: 0,
      };
      existing.quantity += Math.max(1, item.quantity);
      existing.orderCount += 1;
      if (costCurrency === 'USD') {
        existing.costUsd += costAmount;
        existing.costVnd += providerCostVnd;
      } else if (costCurrency === 'VND') {
        existing.costVnd += costAmount > 0 ? costAmount : providerCostVnd;
      } else {
        existing.costVnd += providerCostVnd;
      }
      if (chargeCurrency === 'USD') existing.chargeUsd += chargeAmount;
      else existing.chargeVnd += chargeAmount;
      groups.set(code, existing);
    }

    const rows = Array.from(groups.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((row, index) => ({
        stt: index + 1,
        providerProductCode: row.providerProductCode,
        name: row.name,
        unit: 'Gói',
        quantity: row.quantity,
        orderCount: row.orderCount,
        costUsd: roundVnd(row.costUsd * 10000) / 10000,
        costVnd: roundVnd(row.costVnd),
        chargeVnd: roundVnd(row.chargeVnd),
        chargeUsd: roundVnd(row.chargeUsd * 100) / 100,
      }));

    const totals = rows.reduce(
      (acc, row) => {
        acc.quantity += row.quantity;
        acc.orderCount += row.orderCount;
        acc.costUsd += row.costUsd;
        acc.costVnd += row.costVnd;
        acc.chargeVnd += row.chargeVnd;
        acc.chargeUsd += row.chargeUsd;
        return acc;
      },
      { quantity: 0, orderCount: 0, costUsd: 0, costVnd: 0, chargeVnd: 0, chargeUsd: 0 },
    );

    return {
      kind: 'AIRALO_SUPPLIER' as const,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      supplierName: 'Airalo',
      rows,
      totals: {
        quantity: totals.quantity,
        orderCount: totals.orderCount,
        costUsd: Math.round(totals.costUsd * 10000) / 10000,
        costVnd: roundVnd(totals.costVnd),
        chargeVnd: roundVnd(totals.chargeVnd),
        chargeUsd: Math.round(totals.chargeUsd * 100) / 100,
      },
    };
  }

  /**
   * eSIM retail output VAT pack (customer side). Uses e-invoice ESIM rate by order date.
   */
  async getEsimRetailOutputPack(query: VatDailyQueryDto) {
    const items = await this.loadItems(query);
    const settings = resolveEInvoiceSettings(
      await this.settingsStore.getRawStored<StoredEInvoiceSettings>(EINVOICE_SETTINGS_KEY),
      () => undefined,
    );
    const esimLine = settings.lines.ESIM;

    const groups = new Map<
      string,
      {
        sku: string;
        name: string;
        vatRatePct: number;
        sellInclVatUnit: number;
        quantity: number;
        amountInclVat: number;
      }
    >();

    for (const item of items) {
      if (item.esimQuote?.providerMode === 'MOCK') continue;
      const invDate = vietnamCalendarDate(item.order.createdAt);
      const vatRatePct = vatRatePctFor(esimLine, invDate);
      const sellIncl =
        dec(item.unitPrice) > 0
          ? dec(item.unitPrice)
          : dec(item.order.chargeAmount ?? item.order.customerPaid) / Math.max(1, item.quantity);
      const qty = Math.max(1, item.quantity);
      const key = `${item.variant.sku}|${sellIncl}|${vatRatePct}`;
      const existing = groups.get(key);
      if (existing) {
        existing.quantity += qty;
        existing.amountInclVat += sellIncl * qty;
      } else {
        groups.set(key, {
          sku: item.variant.sku,
          name: item.variant.name,
          vatRatePct,
          sellInclVatUnit: sellIncl,
          quantity: qty,
          amountInclVat: sellIncl * qty,
        });
      }
    }

    const rows = Array.from(groups.values()).map((g, index) => {
      const calc = calcRetailInvoiceLine({
        sellInclVatUnit: g.sellInclVatUnit,
        quantity: g.quantity,
        vatRate: g.vatRatePct / 100,
      });
      return {
        stt: index + 1,
        sku: g.sku,
        name: g.name,
        productLine: 'ESIM' as const,
        productLineLabel: 'eSIM',
        unit: esimLine.unitName || 'Gói',
        quantity: calc.quantity,
        unitPriceExclVat: calc.unitPriceExclVat,
        amountExclVat: calc.amountExclVat,
        vatRatePct: g.vatRatePct,
        vatAmount: calc.vatAmount,
        amountInclVat: calc.amountInclVat,
      };
    });

    const totals = rows.reduce(
      (acc, row) => {
        acc.amountExclVat += row.amountExclVat;
        acc.vatAmount += row.vatAmount;
        acc.amountInclVat += row.amountInclVat;
        acc.quantity += row.quantity;
        return acc;
      },
      { amountExclVat: 0, vatAmount: 0, amountInclVat: 0, quantity: 0 },
    );

    return {
      kind: 'ESIM_RETAIL_OUTPUT' as const,
      buyerName: 'Khách lẻ',
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      rows,
      totals: {
        amountExclVat: roundVnd(totals.amountExclVat),
        vatAmount: roundVnd(totals.vatAmount),
        amountInclVat: roundVnd(totals.amountInclVat),
        quantity: totals.quantity,
      },
      amountInWords: vndInWords(roundVnd(totals.amountInclVat)),
    };
  }

  private async loadItems(query: VatDailyQueryDto) {
    const range = vietnamCalendarRange(query.dateFrom, query.dateTo);
    return this.repository.findB2cCompletedEsimOrderItemsForFinance(
      range.from,
      range.toExclusive,
    );
  }
}
