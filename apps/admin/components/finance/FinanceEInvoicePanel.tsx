'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Badge, Card, ErrorMessage } from '@/components/ui/Display';
import { Button, Input, Select } from '@/components/ui/Form';
import { useAuth } from '@/hooks/useAuth';
import { vi } from '@/lib/i18n/vi';
import { ApiClientError, einvoiceAdminApi } from '@/services/api-client';
import {
  EINVOICE_STATUS_LABELS,
  type EInvoiceDocument,
  type EInvoiceGapList,
  type EInvoicePreview,
  type EInvoiceStatus,
  type EInvoiceSummary,
} from '@/types/einvoice';

const STATUS_TONE: Record<EInvoiceStatus, 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'violet'> = {
  ISSUED: 'success',
  PENDING: 'warning',
  PUBLISHING: 'info',
  NEEDS_REVIEW: 'danger',
  SKIPPED: 'neutral',
  DRY_RUN: 'violet',
  DRAFTED: 'info',
};

const STATUSES = Object.keys(EINVOICE_STATUS_LABELS) as EInvoiceStatus[];

function vnd(value: string | number) {
  return Number(value).toLocaleString('vi-VN');
}

function errorText(err: unknown) {
  return err instanceof ApiClientError ? err.message : vi.app.requestFailed;
}

export function FinanceEInvoicePanel() {
  const { user, can } = useAuth();
  const canManage = can('finance.manage');
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [summary, setSummary] = useState<EInvoiceSummary | null>(null);
  const [items, setItems] = useState<EInvoiceDocument[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<EInvoiceDocument | null>(null);
  const [orderCode, setOrderCode] = useState('');
  const [preview, setPreview] = useState<EInvoicePreview | null>(null);
  const [gaps, setGaps] = useState<EInvoiceGapList | null>(null);
  const pageSize = 20;

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, list, gapList] = await Promise.all([
        einvoiceAdminApi.summary(),
        einvoiceAdminApi.list({ status: status || undefined, q: query.trim() || undefined, page, pageSize }),
        einvoiceAdminApi.gaps(),
      ]);
      setSummary(s);
      setItems(list.items);
      setTotal(list.total);
      setGaps(gapList);
    } catch (err) {
      setError(errorText(err));
    }
  }, [status, query, page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusyId(id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  async function runPreview() {
    if (!orderCode.trim()) return;
    setError(null);
    setPreview(null);
    try {
      setPreview(await einvoiceAdminApi.preview(orderCode.trim()));
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function enqueue() {
    if (!orderCode.trim()) return;
    if (!window.confirm(`Đưa đơn ${orderCode.trim()} vào hàng chờ phát hành hóa đơn?`)) return;
    await act('enqueue', () => einvoiceAdminApi.enqueue(orderCode.trim()));
  }

  const mode = !summary
    ? ''
    : !summary.enabled
      ? 'Đang tắt'
      : summary.dryRun
        ? 'Chạy thử (không gửi MISA)'
        : summary.issueMode === 'PUBLISH'
          ? 'Phát hành thật'
          : 'Chỉ tạo nháp trên MISA (chưa phát hành)';

  return (
    <div className="space-y-4">
      {error && <ErrorMessage message={error} />}

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-slate-700">
            Tự xuất hóa đơn MISA: <b>{mode}</b>
            {summary?.startFrom && <> · từ {new Date(summary.startFrom).toLocaleString('vi-VN')}</>}
          </div>
          {isSuperAdmin && (
            <Link href="/configuration/einvoice" className="text-sm font-semibold text-admin-700 hover:underline">
              Cấu hình MISA →
            </Link>
          )}
        </div>
        {summary?.pause.paused && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900">
            <span>
              Đang tạm dừng đến {new Date(summary.pause.until!).toLocaleTimeString('vi-VN')}: {summary.pause.reason}
            </span>
            {isSuperAdmin && (
              <Button size="sm" variant="secondary" onClick={() => void act('resume', () => einvoiceAdminApi.resume())}>
                Tiếp tục ngay
              </Button>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setPage(1);
                setStatus(status === s ? '' : s);
              }}
              className={status === s ? 'rounded-full ring-2 ring-admin-500' : 'rounded-full'}
            >
              <Badge tone={STATUS_TONE[s]}>
                {EINVOICE_STATUS_LABELS[s]}: {summary?.counts[s] ?? 0}
              </Badge>
            </button>
          ))}
        </div>
      </Card>

      {summary?.enabled && gaps?.since && (
        <Card className="space-y-3">
          <div className="text-sm font-semibold text-slate-800">Đối soát đơn chưa có hóa đơn</div>
          <p className="text-xs text-slate-500">
            Đơn bán lẻ đã thanh toán và đã giao từ {new Date(gaps.since).toLocaleString('vi-VN')}, chưa có
            hóa đơn nháp hoặc đã phát hành. Chỉ liệt kê, không tự xuất.
          </p>
          {gaps.total === 0 ? (
            <p className="text-sm text-emerald-800">Không có đơn lệch.</p>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-amber-900">{gaps.total} đơn cần xem.</p>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Đơn hàng</th>
                      <th className="py-2 pr-3">Ngày tạo</th>
                      <th className="py-2 pr-3 text-right">Khách trả</th>
                      <th className="py-2 pr-3">Hóa đơn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gaps.items.map((row) => (
                      <tr key={row.orderId} className="border-t border-slate-100">
                        <td className="py-2 pr-3 font-mono text-xs">{row.orderCode}</td>
                        <td className="py-2 pr-3">{new Date(row.createdAt).toLocaleString('vi-VN')}</td>
                        <td className="py-2 pr-3 text-right">{vnd(row.customerPaid ?? row.sellAmount)}</td>
                        <td className="py-2 pr-3">
                          {row.invoiceStatus ? EINVOICE_STATUS_LABELS[row.invoiceStatus] : 'Chưa có'}
                          {row.lastErrorCode && <div className="text-xs text-red-700">{row.lastErrorCode}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      )}

      <Card className="space-y-3">
        <div className="text-sm font-semibold text-slate-800">Xem trước / xuất thủ công theo mã đơn</div>
        <div className="flex flex-wrap gap-2">
          <Input
            className="max-w-xs font-mono"
            placeholder="Mã đơn, vd ORD-…"
            value={orderCode}
            onChange={(e) => setOrderCode(e.target.value)}
          />
          <Button variant="secondary" onClick={() => void runPreview()}>
            Xem trước dữ liệu hóa đơn
          </Button>
          <Button variant="secondary" disabled={busyId === 'enqueue'} onClick={() => void enqueue()}>
            Đưa vào hàng chờ
          </Button>
        </div>
        {preview && (
          <pre
            className={`max-h-96 overflow-auto rounded-lg p-3 text-xs ${
              preview.ok ? 'bg-slate-50 text-slate-800' : 'bg-amber-50 text-amber-900'
            }`}
          >
            {preview.ok ? JSON.stringify(preview.invoice, null, 2) : `${preview.code}: ${preview.message}`}
          </pre>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="max-w-xs"
            placeholder="Tìm mã đơn / số HĐ / mã tra cứu"
            value={query}
            onChange={(e) => {
              setPage(1);
              setQuery(e.target.value);
            }}
          />
          <Select
            className="max-w-xs"
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {EINVOICE_STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            Làm mới
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3">Đơn hàng</th>
                <th className="py-2 pr-3">Trạng thái</th>
                <th className="py-2 pr-3">Số HĐ</th>
                <th className="py-2 pr-3 text-right">Trước thuế</th>
                <th className="py-2 pr-3 text-right">Thuế</th>
                <th className="py-2 pr-3 text-right">Tổng</th>
                <th className="py-2 pr-3">Lỗi gần nhất</th>
                <th className="py-2 pr-3">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    Chưa có hóa đơn
                  </td>
                </tr>
              )}
              {items.map((doc) => (
                <tr key={doc.id} className="border-t border-slate-100 align-top">
                  <td className="py-2 pr-3">
                    <div className="font-mono text-xs font-semibold">{doc.order.orderCode}</div>
                    <div className="text-xs text-slate-500">{new Date(doc.order.createdAt).toLocaleString('vi-VN')}</div>
                  </td>
                  <td className="py-2 pr-3">
                    <Badge tone={STATUS_TONE[doc.status]}>{EINVOICE_STATUS_LABELS[doc.status]}</Badge>
                    {doc.attempts > 0 && <div className="mt-1 text-xs text-slate-500">Lần thử: {doc.attempts}</div>}
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs">
                    {doc.invNo ? `${doc.invSeries ?? ''} · ${doc.invNo}` : '—'}
                    {doc.invDate && <div className="text-slate-500">{doc.invDate}</div>}
                  </td>
                  <td className="py-2 pr-3 text-right">{vnd(doc.totalAmountWithoutVat)}</td>
                  <td className="py-2 pr-3 text-right">{vnd(doc.totalVatAmount)}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{vnd(doc.totalAmount)}</td>
                  <td className="max-w-xs py-2 pr-3 text-xs text-red-700">
                    {doc.lastErrorCode && (
                      <>
                        <b>{doc.lastErrorCode}</b>
                        {doc.lastErrorMessage && <div className="text-slate-600">{doc.lastErrorMessage}</div>}
                      </>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setSelected(selected?.id === doc.id ? null : doc)}>
                        Dữ liệu
                      </Button>
                      {canManage && ['NEEDS_REVIEW', 'SKIPPED', 'DRY_RUN'].includes(doc.status) && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyId === doc.id}
                          onClick={() => void act(doc.id, () => einvoiceAdminApi.requeue(doc.id))}
                        >
                          Đưa vào chờ
                        </Button>
                      )}
                      {canManage && doc.status === 'PENDING' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyId === doc.id}
                          onClick={() => {
                            if (window.confirm(`Tạo hóa đơn NHÁP trên MISA cho đơn ${doc.order.orderCode}? (chưa phát hành)`)) {
                              void act(doc.id, () => einvoiceAdminApi.draft(doc.id));
                            }
                          }}
                        >
                          Tạo nháp MISA
                        </Button>
                      )}
                      {canManage && doc.status === 'PENDING' && summary?.issueMode === 'PUBLISH' && (
                        <Button
                          size="sm"
                          disabled={busyId === doc.id}
                          onClick={() => {
                            if (window.confirm(`Phát hành hóa đơn THẬT cho đơn ${doc.order.orderCode}?`)) {
                              void act(doc.id, () => einvoiceAdminApi.publish(doc.id));
                            }
                          }}
                        >
                          Phát hành ngay
                        </Button>
                      )}
                      {doc.status === 'ISSUED' && (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() =>
                              void act(doc.id, () =>
                                einvoiceAdminApi.downloadPdf(doc.id, `hoa-don-${doc.invNo ?? doc.order.orderCode}.pdf`),
                              )
                            }
                          >
                            PDF
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === doc.id}
                            onClick={() => void act(doc.id, () => einvoiceAdminApi.refreshStatus(doc.id))}
                          >
                            Trạng thái CQT
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>
            {total} hóa đơn · trang {page}/{Math.max(1, Math.ceil(total / pageSize))}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Trước
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={page * pageSize >= total}
              onClick={() => setPage(page + 1)}
            >
              Sau
            </Button>
          </div>
        </div>
      </Card>

      {selected && (
        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold">Dữ liệu gửi MISA — {selected.order.orderCode}</div>
            <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
              Đóng
            </Button>
          </div>
          <pre className="max-h-[32rem] overflow-auto rounded-lg bg-slate-50 p-3 text-xs">
            {JSON.stringify({ payload: selected.payload, lastResponse: selected.lastResponse }, null, 2)}
          </pre>
        </Card>
      )}
    </div>
  );
}
