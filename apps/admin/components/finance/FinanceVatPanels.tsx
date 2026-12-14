'use client';

import { useEffect, useState } from 'react';
import { Card, StatCard } from '@/components/ui/Display';
import { Button } from '@/components/ui/Form';
import { TabStrip } from '@/components/ui/Navigation';
import { useFinanceDates } from '@/components/finance/FinanceDateContext';
import { formatVnd } from '@/lib/utils';
import { financeApi } from '@/services/api-client';
import type {
  VatAiraloSupplierPack,
  VatEsimRetailOutputPack,
  VatGatewayFeePack,
  VatMonthlySummary,
  VatRetailOutputPack,
  VatSupplierPack,
} from '@/types/api';

function Money({ value }: { value: number }) {
  return <>{formatVnd(value)}</>;
}

function formatUsd(value: number, digits = 2): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function vatRateTabLabel(pct: number, rates: number[]): string {
  if (rates.length <= 1) return `VAT ${pct}% · Tất cả nhóm`;
  // Multi-rate period (e.g. game preferential 8% + phone/topup 10%).
  if (pct === 8) return `VAT ${pct}% · Thẻ game`;
  return `VAT ${pct}%`;
}

export function FinanceSupplierPanel() {
  const { dateFrom, dateTo } = useFinanceDates();
  const [rates, setRates] = useState<number[]>([]);
  const [vatTab, setVatTab] = useState<string>('');
  const [data, setData] = useState<VatSupplierPack | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await financeApi.getVatRates(dateFrom, dateTo);
        if (cancelled) return;
        setRates(res.rates);
        setVatTab((prev) => {
          if (res.rates.length === 0) return '';
          if (prev && res.rates.includes(Number(prev))) return prev;
          return String(res.rates[0]);
        });
      } catch (e) {
        if (!cancelled) {
          setRates([]);
          setVatTab('');
          setError(e instanceof Error ? e.message : 'Không tải được thuế suất kỳ');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dateFrom, dateTo]);

  async function load(pct: number) {
    setLoading(true);
    setError(null);
    try {
      setData(await financeApi.getVatSupplier(dateFrom, dateTo, { vatRatePct: pct }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được đối soát eSale');
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!vatTab) {
      setData(null);
      return;
    }
    void load(Number(vatTab));
  }, [dateFrom, dateTo, vatTab]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Hóa đơn đầu vào <strong>eSale</strong> (thẻ / nạp). Tab theo % GTGT thực tế trong kỳ (cấu hình
        e-invoice + ngày đơn). Không gồm eSIM — xem <strong>Đối soát Airalo</strong>.
      </p>
      {rates.length > 0 && (
        <TabStrip
          ariaLabel="Thuế suất HĐ đầu vào eSale"
          active={vatTab}
          onSelect={setVatTab}
          items={rates.map((pct) => ({
            id: String(pct),
            label: vatRateTabLabel(pct, rates),
          }))}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => vatTab && void load(Number(vatTab))}
          disabled={loading || !vatTab}
        >
          {loading ? 'Đang tải…' : 'Tải lại'}
        </Button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {!loading && rates.length === 0 && !error && (
        <p className="text-sm text-slate-500">Không có đơn eSale B2C hoàn tất trong kỳ.</p>
      )}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Cộng tiền hàng" value={<Money value={data.totals.afterDiscountTotal} />} />
            <StatCard label="Tiền thuế GTGT" value={<Money value={data.totals.vatTotal} />} />
            <StatCard label="Tổng cộng thanh toán eSale" value={<Money value={data.totals.payableTotal} />} />
          </div>

          <Card className="overflow-x-auto p-0">
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
              Hóa đơn đầu vào eSale · số lượng = số thẻ · CK từ SKU
            </div>
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">STT</th>
                  <th className="px-3 py-2">Mã VT</th>
                  <th className="px-3 py-2">Tên hàng hóa, dịch vụ</th>
                  <th className="px-3 py-2">Đơn vị tính</th>
                  <th className="px-3 py-2 text-right">SL</th>
                  <th className="px-3 py-2 text-right">Đơn giá</th>
                  <th className="px-3 py-2 text-right">Tổng tiền</th>
                  <th className="px-3 py-2 text-right">% CK</th>
                  <th className="px-3 py-2 text-right">Tiền CK</th>
                  <th className="px-3 py-2 text-right">Thành tiền</th>
                  <th className="px-3 py-2 text-right">VAT</th>
                  <th className="px-3 py-2 text-right">Phải trả</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={`${row.sku}-${row.stt}`} className="border-t border-slate-100">
                    <td className="px-3 py-2">{row.stt}</td>
                    <td className="px-3 py-2 font-mono text-xs">{row.sku}</td>
                    <td className="px-3 py-2">{row.name}</td>
                    <td className="px-3 py-2">{row.unit}</td>
                    <td className="px-3 py-2 text-right">{row.quantity}</td>
                    <td className="px-3 py-2 text-right">{row.unitPriceFactor.toFixed(5)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(row.preVatTotal)}</td>
                    <td className="px-3 py-2 text-right">{row.supplierDiscountRatePct}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(row.discountTotal)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(row.afterDiscountTotal)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(row.vatTotal)}</td>
                    <td className="px-3 py-2 text-right font-medium">{formatVnd(row.payableTotal)}</td>
                  </tr>
                ))}
                {data.rows.length === 0 && (
                  <tr>
                    <td colSpan={12} className="px-3 py-8 text-center text-slate-500">
                      Không có đơn eSale B2C hoàn tất trong kỳ
                    </td>
                  </tr>
                )}
              </tbody>
              {data.rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold text-slate-900">
                    <td className="px-3 py-2" colSpan={4}>
                      Tổng
                    </td>
                    <td className="px-3 py-2 text-right">{data.totals.quantity}</td>
                    <td className="px-3 py-2 text-right">—</td>
                    <td className="px-3 py-2 text-right">{formatVnd(data.totals.preVatTotal)}</td>
                    <td className="px-3 py-2 text-right">—</td>
                    <td className="px-3 py-2 text-right">{formatVnd(data.totals.discountTotal)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(data.totals.afterDiscountTotal)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(data.totals.vatTotal)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(data.totals.payableTotal)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </Card>
        </>
      )}
    </div>
  );
}

function formatInvoiceDay(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatInvoicePeriod(dateFrom: string, dateTo: string): string {
  const from = formatInvoiceDay(dateFrom);
  const to = formatInvoiceDay(dateTo);
  return from === to ? from : `${from} → ${to}`;
}

function formatInvoiceAmount(value: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Math.round(value));
}

function formatInvoiceUnitPrice(value: number): string {
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

export function FinanceAiraloSupplierPanel() {
  const { dateFrom, dateTo } = useFinanceDates();
  const [data, setData] = useState<VatAiraloSupplierPack | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setData(await financeApi.getVatAiraloSupplier(dateFrom, dateTo));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được đối soát Airalo');
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [dateFrom, dateTo]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Đầu vào NCC <strong>Airalo</strong> — giá vốn snapshot trên đơn eSIM B2C hoàn tất (bỏ MOCK).
        USD và VND tách cột; không quy đổi FX trên báo cáo này. Xuất HĐ đầu ra eSIM xem tab{' '}
        <strong>HĐ bán lẻ → eSIM</strong>.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Đang tải…' : 'Tải lại'}
        </Button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Số gói" value={String(data.totals.quantity)} />
            <StatCard label="Số đơn" value={String(data.totals.orderCount)} />
            <StatCard label="Giá vốn USD" value={formatUsd(data.totals.costUsd, 4)} />
            <StatCard label="Giá vốn VND" value={<Money value={data.totals.costVnd} />} />
          </div>
          <Card className="overflow-x-auto p-0">
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
              Đối soát Airalo · {data.supplierName} · kỳ {formatInvoicePeriod(data.dateFrom, data.dateTo)}
            </div>
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">STT</th>
                  <th className="px-3 py-2">Mã gói NCC</th>
                  <th className="px-3 py-2">Tên</th>
                  <th className="px-3 py-2">ĐVT</th>
                  <th className="px-3 py-2 text-right">SL</th>
                  <th className="px-3 py-2 text-right">Đơn</th>
                  <th className="px-3 py-2 text-right">Giá vốn USD</th>
                  <th className="px-3 py-2 text-right">Giá vốn VND</th>
                  <th className="px-3 py-2 text-right">Thu khách VND</th>
                  <th className="px-3 py-2 text-right">Thu khách USD</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={`${row.providerProductCode}-${row.stt}`} className="border-t border-slate-100">
                    <td className="px-3 py-2">{row.stt}</td>
                    <td className="px-3 py-2 font-mono text-xs">{row.providerProductCode}</td>
                    <td className="px-3 py-2">{row.name}</td>
                    <td className="px-3 py-2">{row.unit}</td>
                    <td className="px-3 py-2 text-right">{row.quantity}</td>
                    <td className="px-3 py-2 text-right">{row.orderCount}</td>
                    <td className="px-3 py-2 text-right">{formatUsd(row.costUsd, 4)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(row.costVnd)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(row.chargeVnd)}</td>
                    <td className="px-3 py-2 text-right">{formatUsd(row.chargeUsd)}</td>
                  </tr>
                ))}
                {data.rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-3 py-8 text-center text-slate-500">
                      Không có đơn eSIM B2C hoàn tất trong kỳ
                    </td>
                  </tr>
                )}
              </tbody>
              {data.rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold text-slate-900">
                    <td className="px-3 py-2" colSpan={4}>
                      Tổng
                    </td>
                    <td className="px-3 py-2 text-right">{data.totals.quantity}</td>
                    <td className="px-3 py-2 text-right">{data.totals.orderCount}</td>
                    <td className="px-3 py-2 text-right">{formatUsd(data.totals.costUsd, 4)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(data.totals.costVnd)}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(data.totals.chargeVnd)}</td>
                    <td className="px-3 py-2 text-right">{formatUsd(data.totals.chargeUsd)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </Card>
        </>
      )}
    </div>
  );
}

/** HĐ đầu ra thẻ/nạp (eSale lane) — tab % GTGT động. */
export function FinanceRetailCardsPanel() {
  const { dateFrom, dateTo } = useFinanceDates();
  const [rates, setRates] = useState<number[]>([]);
  const [vatTab, setVatTab] = useState<string>('');
  const [data, setData] = useState<VatRetailOutputPack | null>(null);
  const [periodTotals, setPeriodTotals] = useState<{
    amountExclVat: number;
    vatAmount: number;
    amountInclVat: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await financeApi.getVatRates(dateFrom, dateTo);
        if (cancelled) return;
        setRates(res.rates);
        setVatTab((prev) => {
          if (res.rates.length === 0) return '';
          if (prev && res.rates.includes(Number(prev))) return prev;
          return String(res.rates[0]);
        });
        if (res.rates.length === 0) {
          setPeriodTotals(null);
          return;
        }
        const packs = await Promise.all(
          res.rates.map((pct) => financeApi.getVatRetailOutput(dateFrom, dateTo, pct)),
        );
        if (cancelled) return;
        setPeriodTotals(
          packs.reduce(
            (acc, pack) => {
              acc.amountExclVat += pack.totals.amountExclVat;
              acc.vatAmount += pack.totals.vatAmount;
              acc.amountInclVat += pack.totals.amountInclVat;
              return acc;
            },
            { amountExclVat: 0, vatAmount: 0, amountInclVat: 0 },
          ),
        );
      } catch (e) {
        if (!cancelled) {
          setRates([]);
          setVatTab('');
          setPeriodTotals(null);
          setError(e instanceof Error ? e.message : 'Không tải được thuế suất kỳ');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dateFrom, dateTo]);

  async function load(pct: number) {
    setLoading(true);
    setError(null);
    try {
      setData(await financeApi.getVatRetailOutput(dateFrom, dateTo, pct));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được HĐ đầu ra');
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!vatTab) {
      setData(null);
      return;
    }
    void load(Number(vatTab));
  }, [dateFrom, dateTo, vatTab]);

  return (
    <div className="space-y-4">
      {rates.length > 0 && (
        <TabStrip
          ariaLabel="Thuế suất HĐ đầu ra thẻ"
          active={vatTab}
          onSelect={setVatTab}
          items={rates.map((pct) => ({
            id: String(pct),
            label: vatRateTabLabel(pct, rates),
          }))}
        />
      )}

      <p className="text-sm text-slate-600">
        Người mua: <strong>Khách lẻ</strong>. Tab theo % GTGT thực tế trong kỳ (cấu hình e-invoice + ngày
        đơn). Chỉ thẻ / nạp / data — eSIM xem tab eSIM. Chiết khấu:{' '}
        <strong>Không có chiết khấu</strong>.
      </p>

      {periodTotals && (
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Tổng kỳ · trước thuế" value={<Money value={periodTotals.amountExclVat} />} />
          <StatCard label="Tổng kỳ · thuế GTGT" value={<Money value={periodTotals.vatAmount} />} />
          <StatCard label="Tổng kỳ · doanh thu (có VAT)" value={<Money value={periodTotals.amountInclVat} />} />
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
      {loading && <p className="text-sm text-slate-500">Đang tải…</p>}
      {!loading && rates.length === 0 && !error && (
        <p className="text-sm text-slate-500">Không có đơn bán lẻ thẻ hoàn tất trong kỳ.</p>
      )}

      {data && (
        <Card className="overflow-x-auto p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div className="text-sm font-semibold">
              HÓA ĐƠN GTGT · VAT {data.vatRatePct}% · Buyer: {data.buyerName}
            </div>
            <div className="text-sm text-slate-600">
              Kỳ lọc: <strong>{formatInvoicePeriod(data.dateFrom, data.dateTo)}</strong>
            </div>
          </div>
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">STT</th>
                <th className="px-3 py-2">Tên hàng hóa, dịch vụ</th>
                <th className="px-3 py-2">ĐVT</th>
                <th className="px-3 py-2 text-right">Số lượng</th>
                <th className="px-3 py-2 text-right">Đơn giá</th>
                <th className="px-3 py-2 text-right">Thành tiền</th>
                <th className="px-3 py-2 text-right">Thuế suất GTGT</th>
                <th className="px-3 py-2 text-right">Thuế GTGT</th>
                <th className="px-3 py-2 text-right">Cộng</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={`${row.sku}-${row.stt}`} className="border-t border-slate-100">
                  <td className="px-3 py-2">{row.stt}</td>
                  <td className="px-3 py-2">{row.name}</td>
                  <td className="px-3 py-2">{row.unit}</td>
                  <td className="px-3 py-2 text-right">{row.quantity}</td>
                  <td className="px-3 py-2 text-right">{formatInvoiceUnitPrice(row.unitPriceExclVat)}</td>
                  <td className="px-3 py-2 text-right">{formatInvoiceAmount(row.amountExclVat)}</td>
                  <td className="px-3 py-2 text-right">{row.vatRatePct}%</td>
                  <td className="px-3 py-2 text-right">{formatInvoiceAmount(row.vatAmount)}</td>
                  <td className="px-3 py-2 text-right font-medium">{formatInvoiceAmount(row.amountInclVat)}</td>
                </tr>
              ))}
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-slate-500">
                    Không có dòng hàng VAT {data.vatRatePct}% trong kỳ{' '}
                    {formatInvoicePeriod(data.dateFrom, data.dateTo)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="flex justify-end border-t border-slate-200 px-4 py-4">
            <div className="w-full max-w-md space-y-2 text-sm">
              <div className="flex justify-between gap-6">
                <span>Tổng tiền trước thuế</span>
                <span>{formatInvoiceAmount(data.totals.amountExclVat)}</span>
              </div>
              <div className="flex justify-between gap-6">
                <span>Tổng tiền thuế GTGT</span>
                <span>{formatInvoiceAmount(data.totals.vatAmount)}</span>
              </div>
              <div className="flex justify-between gap-6 border-t border-slate-200 pt-2 font-semibold">
                <span>Tổng cộng tiền thanh toán</span>
                <span>{formatInvoiceAmount(data.totals.amountInclVat)}</span>
              </div>
              <p className="text-xs text-slate-500">
                Theo kỳ lọc {formatInvoicePeriod(data.dateFrom, data.dateTo)}
              </p>
              <p className="text-slate-700">
                Số tiền viết bằng chữ: <strong>{data.amountInWords}</strong>
              </p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

/** @deprecated Use FinanceRetailCardsPanel — kept for existing imports. */
export function FinanceRetailOutputPanel() {
  return <FinanceRetailCardsPanel />;
}

export function FinanceEsimRetailOutputPanel() {
  const { dateFrom, dateTo } = useFinanceDates();
  const [data, setData] = useState<VatEsimRetailOutputPack | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setData(await financeApi.getVatEsimRetailOutput(dateFrom, dateTo));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được HĐ đầu ra eSIM');
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [dateFrom, dateTo]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Người mua: <strong>Khách lẻ</strong>. HĐ GTGT đầu ra eSIM theo thuế suất dòng ESIM (e-invoice +
        ngày đơn). Không gồm đại lý / MOCK. Giá vốn NCC xem <strong>Đối soát Airalo</strong>.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Đang tải…' : 'Tải lại'}
        </Button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {loading && !data && <p className="text-sm text-slate-500">Đang tải…</p>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Trước thuế" value={<Money value={data.totals.amountExclVat} />} />
            <StatCard label="Thuế GTGT" value={<Money value={data.totals.vatAmount} />} />
            <StatCard label="Doanh thu (có VAT)" value={<Money value={data.totals.amountInclVat} />} />
          </div>
          <Card className="overflow-x-auto p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div className="text-sm font-semibold">
                HÓA ĐƠN GTGT · eSIM · Buyer: {data.buyerName}
              </div>
              <div className="text-sm text-slate-600">
                Kỳ lọc: <strong>{formatInvoicePeriod(data.dateFrom, data.dateTo)}</strong>
              </div>
            </div>
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">STT</th>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Tên hàng hóa, dịch vụ</th>
                  <th className="px-3 py-2">ĐVT</th>
                  <th className="px-3 py-2 text-right">Số lượng</th>
                  <th className="px-3 py-2 text-right">Đơn giá</th>
                  <th className="px-3 py-2 text-right">Thành tiền</th>
                  <th className="px-3 py-2 text-right">Thuế suất GTGT</th>
                  <th className="px-3 py-2 text-right">Thuế GTGT</th>
                  <th className="px-3 py-2 text-right">Cộng</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={`${row.sku}-${row.stt}`} className="border-t border-slate-100">
                    <td className="px-3 py-2">{row.stt}</td>
                    <td className="px-3 py-2 font-mono text-xs">{row.sku}</td>
                    <td className="px-3 py-2">{row.name}</td>
                    <td className="px-3 py-2">{row.unit}</td>
                    <td className="px-3 py-2 text-right">{row.quantity}</td>
                    <td className="px-3 py-2 text-right">{formatInvoiceUnitPrice(row.unitPriceExclVat)}</td>
                    <td className="px-3 py-2 text-right">{formatInvoiceAmount(row.amountExclVat)}</td>
                    <td className="px-3 py-2 text-right">{row.vatRatePct}%</td>
                    <td className="px-3 py-2 text-right">{formatInvoiceAmount(row.vatAmount)}</td>
                    <td className="px-3 py-2 text-right font-medium">
                      {formatInvoiceAmount(row.amountInclVat)}
                    </td>
                  </tr>
                ))}
                {data.rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-3 py-8 text-center text-slate-500">
                      Không có đơn eSIM bán lẻ hoàn tất trong kỳ{' '}
                      {formatInvoicePeriod(data.dateFrom, data.dateTo)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <div className="flex justify-end border-t border-slate-200 px-4 py-4">
              <div className="w-full max-w-md space-y-2 text-sm">
                <div className="flex justify-between gap-6">
                  <span>Tổng tiền trước thuế</span>
                  <span>{formatInvoiceAmount(data.totals.amountExclVat)}</span>
                </div>
                <div className="flex justify-between gap-6">
                  <span>Tổng tiền thuế GTGT</span>
                  <span>{formatInvoiceAmount(data.totals.vatAmount)}</span>
                </div>
                <div className="flex justify-between gap-6 border-t border-slate-200 pt-2 font-semibold">
                  <span>Tổng cộng tiền thanh toán</span>
                  <span>{formatInvoiceAmount(data.totals.amountInclVat)}</span>
                </div>
                <p className="text-slate-700">
                  Số tiền viết bằng chữ: <strong>{data.amountInWords}</strong>
                </p>
              </div>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

export function FinanceGatewayFeePanel() {
  const { dateFrom, dateTo } = useFinanceDates();
  const [data, setData] = useState<VatGatewayFeePack | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void financeApi
      .getVatGatewayFee(dateFrom, dateTo)
      .then(setData)
      .catch((e) => {
        setError(e instanceof Error ? e.message : 'Lỗi');
        setData(null);
      });
  }, [dateFrom, dateTo]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Layout HĐ phí cổng (MegaPay / SePay): đơn giá = phí trước VAT. CardOn chịu phí — khách trả giá
        bán; phí 0,77% snapshot trên giá bán (charged amount) khớp settlement thu hộ. PayPal fee CSV
        xem tab <strong>PayPal fee</strong>.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Cộng tiền hàng" value={<Money value={data.amountExclVat} />} />
            <StatCard label="Tiền thuế GTGT 10%" value={<Money value={data.vatAmount} />} />
            <StatCard label="Tổng cộng thanh toán" value={<Money value={data.amountInclVat} />} />
          </div>
          <Card className="overflow-x-auto p-0">
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">
              HĐ phí cổng · Buyer: {data.buyerName}
            </div>
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">STT</th>
                  <th className="px-3 py-2">Tên hàng hóa, dịch vụ</th>
                  <th className="px-3 py-2">Đơn vị tính</th>
                  <th className="px-3 py-2 text-right">SL</th>
                  <th className="px-3 py-2 text-right">Đơn giá (trước VAT)</th>
                  <th className="px-3 py-2 text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-slate-100">
                  <td className="px-3 py-2">1</td>
                  <td className="px-3 py-2">{data.description}</td>
                  <td className="px-3 py-2">Lần</td>
                  <td className="px-3 py-2 text-right">{data.quantity}</td>
                  <td className="px-3 py-2 text-right">{formatVnd(data.unitPriceExclVat)}</td>
                  <td className="px-3 py-2 text-right font-medium">{formatVnd(data.amountExclVat)}</td>
                </tr>
              </tbody>
            </table>
          </Card>
          <p className="text-xs text-slate-500">
            Doanh thu HĐ hàng (đã VAT): {formatVnd(data.retailAmountInclVat)} → phí dự kiến{' '}
            {formatVnd(data.amountInclVat)}.
          </p>
        </>
      )}
    </div>
  );
}

export function FinanceVatSummaryPanel() {
  const { dateFrom, dateTo } = useFinanceDates();
  const [data, setData] = useState<VatMonthlySummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void financeApi
      .getVatSummary(dateFrom, dateTo)
      .then(setData)
      .catch((e) => {
        setError(e instanceof Error ? e.message : 'Lỗi');
        setData(null);
      });
  }, [dateFrom, dateTo]);

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data && (
        <Card className="overflow-x-auto p-0">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">
            Tổng hợp theo nhóm VAT · {data.dateFrom} → {data.dateTo}
          </div>
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Nhóm</th>
                <th className="px-3 py-2">Đơn vị tính</th>
                <th className="px-3 py-2 text-right">VAT</th>
                <th className="px-3 py-2 text-right">SL thẻ</th>
                <th className="px-3 py-2 text-right">Doanh thu (khách trả)</th>
                <th className="px-3 py-2 text-right">Thành tiền NCC</th>
                <th className="px-3 py-2 text-right">Phí cổng (CardOn chịu)</th>
                <th className="px-3 py-2 text-right">Biên tạm (sau phí)</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.productLine} className="border-t border-slate-100">
                  <td className="px-3 py-2">{row.productLineLabel}</td>
                  <td className="px-3 py-2">Thẻ</td>
                  <td className="px-3 py-2 text-right">{row.vatRatePct}%</td>
                  <td className="px-3 py-2 text-right">{row.quantity}</td>
                  <td className="px-3 py-2 text-right">{formatVnd(row.amountInclVat)}</td>
                  <td className="px-3 py-2 text-right">{formatVnd(row.supplierPayable)}</td>
                  <td className="px-3 py-2 text-right">{formatVnd(row.paymentFeeIncl)}</td>
                  <td className="px-3 py-2 text-right font-medium">{formatVnd(row.marginApprox)}</td>
                </tr>
              ))}
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-slate-500">
                    Chưa có dữ liệu
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
