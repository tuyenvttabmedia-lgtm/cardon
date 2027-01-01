'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Badge, Card, ErrorMessage, StatCard } from '@/components/ui/Display';
import { Button, Input, Label, Select } from '@/components/ui/Form';
import { useAuth } from '@/hooks/useAuth';
import { vi } from '@/lib/i18n/vi';
import { formatVnd } from '@/lib/utils';
import { useFinanceDates } from './FinanceDateContext';
import { ApiClientError, einvoiceAdminApi } from '@/services/api-client';
import {
  EINVOICE_RESOLVED_CODES,
  EINVOICE_STATUS_LABELS,
  TAX_STATUS_LABELS,
  type EInvoiceCorrectionForm,
  type EInvoiceDocument,
  type EInvoiceResolution,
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

function isResolved(doc: EInvoiceDocument) {
  return Boolean(doc.lastErrorCode && EINVOICE_RESOLVED_CODES.includes(doc.lastErrorCode));
}

function isEditable(doc: EInvoiceDocument) {
  return ['NEEDS_REVIEW', 'SKIPPED', 'DRY_RUN'].includes(doc.status) && !isResolved(doc);
}

function isDeletable(doc: EInvoiceDocument) {
  return (
    ['NEEDS_REVIEW', 'SKIPPED', 'DRY_RUN'].includes(doc.status) &&
    doc.lastErrorCode !== 'MANUAL_HANDLED' &&
    !doc.invNo &&
    !doc.transactionId
  );
}

function deleteHint(doc: EInvoiceDocument, summary: EInvoiceSummary | null) {
  const inScope =
    summary?.enabled && summary.startFrom && Date.parse(doc.order.createdAt) >= Date.parse(summary.startFrom);
  return inScope
    ? 'Đơn này nằm trong phạm vi tự xuất, nên sau khi xóa hệ thống sẽ tự tạo lại hóa đơn. Nếu không muốn xuất, hãy để hóa đơn ở trạng thái đã hủy.'
    : 'Đơn trở về trạng thái chưa có hóa đơn. Nếu sau này đơn nằm trong phạm vi tự xuất, hệ thống sẽ tự tạo lại.';
}

function taxStatusLabel(doc: EInvoiceDocument): string | null {
  if (doc.status !== 'ISSUED' || !doc.lastResponse || typeof doc.lastResponse !== 'object') return null;
  const raw = doc.lastResponse as Record<string, unknown>;
  const value = raw.SendTaxStatus ?? raw.sendTaxStatus;
  return value == null ? null : (TAX_STATUS_LABELS[Number(value)] ?? null);
}

function CorrectionEditor({
  doc,
  initial,
  onClose,
  onSaved,
}: {
  doc: EInvoiceDocument;
  initial: EInvoiceCorrectionForm;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<EInvoiceCorrectionForm>) => setForm((prev) => ({ ...prev, ...patch }));

  async function save(requeue: boolean) {
    setBusy(true);
    setError(null);
    try {
      await einvoiceAdminApi.correct(doc.id, {
        buyerKind: form.buyerKind,
        invDate: form.invDate,
        ...(form.canReallocate ? { reallocate: form.reallocate === true } : {}),
        ...(form.buyerKind === 'company'
          ? {
              companyName: form.companyName.trim(),
              taxCode: form.taxCode.trim(),
              address: form.address.trim(),
              invoiceEmail: form.invoiceEmail.trim(),
            }
          : {}),
      });
      if (requeue) await einvoiceAdminApi.requeue(doc.id);
      await onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const field = (key: 'companyName' | 'taxCode' | 'address' | 'invoiceEmail', label: string) => (
    <div>
      <Label>{label}</Label>
      <Input className="mt-1" aria-label={label} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </div>
  );

  return (
    <Card className="space-y-3">
      <div className="text-sm font-semibold">Sửa hóa đơn — {doc.order.orderCode}</div>
      {error && <ErrorMessage message={error} />}
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <Label>Người mua</Label>
          <Select
            className="mt-1"
            aria-label="Người mua"
            value={form.buyerKind}
            onChange={(e) => set({ buyerKind: e.target.value === 'company' ? 'company' : 'consumer' })}
          >
            <option value="consumer">Người tiêu dùng</option>
            <option value="company">Doanh nghiệp / hộ kinh doanh</option>
          </Select>
        </div>
        <div>
          <Label>Ngày hóa đơn</Label>
          <div className="mt-1 flex flex-wrap gap-2">
            <Input
              type="date"
              className="max-w-[11rem]"
              aria-label="Ngày hóa đơn"
              min={form.minInvDate}
              max={form.maxInvDate}
              value={form.invDate}
              onChange={(e) => set({ invDate: e.target.value })}
            />
            <Button size="sm" variant="secondary" onClick={() => set({ invDate: form.maxInvDate })}>
              Hôm nay
            </Button>
            <Button size="sm" variant="ghost" onClick={() => set({ invDate: '' })}>
              Theo ngày giao
            </Button>
          </div>
          <p className="mt-1 text-xs text-slate-500">Đang dùng: {initial.effectiveInvDate}. Để trống = ngày giao hàng.</p>
        </div>
        {form.buyerKind === 'company' && (
          <>
            {field('companyName', 'Tên công ty')}
            {field('taxCode', 'Mã số thuế')}
            {field('address', 'Địa chỉ')}
            {field('invoiceEmail', 'Email nhận hóa đơn')}
          </>
        )}
      </div>
      {form.canReallocate && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.reallocate === true}
            onChange={(e) => set({ reallocate: e.target.checked })}
          />
          Phân bổ lại số tiền khách đã trả vào các dòng hàng để khớp tổng hóa đơn
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => void save(true)}>
          Lưu và đưa vào chờ
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void save(false)}>
          Chỉ lưu
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          Đóng
        </Button>
      </div>
    </Card>
  );
}

function ResolveEditor({
  doc,
  onClose,
  onSaved,
}: {
  doc: EInvoiceDocument;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [resolution, setResolution] = useState<EInvoiceResolution['resolution']>('MANUAL_HANDLED');
  const [invNo, setInvNo] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await einvoiceAdminApi.resolve(doc.id, {
        resolution,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(resolution === 'MANUAL_HANDLED' && invNo.trim() ? { invNo: invNo.trim() } : {}),
      });
      await onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div className="text-sm font-semibold">Đóng hóa đơn — {doc.order.orderCode}</div>
      <p className="text-xs text-slate-500">
        Sau khi đóng, hệ thống không gửi hóa đơn này sang MISA nữa và không tính vào đối soát. Thao tác này không sửa
        hay xóa gì trên MISA.
      </p>
      {error && <ErrorMessage message={error} />}
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <Label>Cách xử lý</Label>
          <Select
            className="mt-1"
            aria-label="Cách xử lý"
            value={resolution}
            onChange={(e) => setResolution(e.target.value === 'CANCELLED' ? 'CANCELLED' : 'MANUAL_HANDLED')}
          >
            <option value="MANUAL_HANDLED">Đã xử lý thủ công trên MISA</option>
            <option value="CANCELLED">Hủy, không xuất hóa đơn</option>
          </Select>
        </div>
        {resolution === 'MANUAL_HANDLED' && (
          <div>
            <Label>Số hóa đơn đã xuất (nếu có)</Label>
            <Input className="mt-1" aria-label="Số hóa đơn đã xuất" value={invNo} onChange={(e) => setInvNo(e.target.value)} />
          </div>
        )}
        <div className="md:col-span-2">
          <Label>Ghi chú</Label>
          <Input className="mt-1" aria-label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => void save()}>
          Xác nhận đóng
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          Quay lại
        </Button>
      </div>
    </Card>
  );
}

function WithdrawEditor({
  doc,
  hint,
  onClose,
  onSaved,
}: {
  doc: EInvoiceDocument;
  hint: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [action, setAction] = useState<'DELETE' | 'CANCELLED'>('DELETE');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (action === 'DELETE') await einvoiceAdminApi.remove(doc.id);
      else
        await einvoiceAdminApi.resolve(doc.id, {
          resolution: 'CANCELLED',
          ...(note.trim() ? { note: note.trim() } : {}),
        });
      await onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div className="text-sm font-semibold">Rút khỏi hàng chờ — {doc.order.orderCode}</div>
      {error && <ErrorMessage message={error} />}
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <Label>Cách xử lý</Label>
          <Select
            className="mt-1"
            aria-label="Cách rút khỏi hàng chờ"
            value={action}
            onChange={(e) => setAction(e.target.value === 'CANCELLED' ? 'CANCELLED' : 'DELETE')}
          >
            <option value="DELETE">Xóa hẳn (tạo nhầm hoặc tạo thử)</option>
            <option value="CANCELLED">Hủy, không xuất hóa đơn</option>
          </Select>
        </div>
        {action === 'CANCELLED' && (
          <div>
            <Label>Ghi chú</Label>
            <Input className="mt-1" aria-label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">
        {action === 'DELETE' ? hint : 'Giữ lại bản ghi đã hủy để hệ thống không tự xuất hóa đơn cho đơn này.'}
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="danger" disabled={busy} onClick={() => void save()}>
          Xác nhận
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          Quay lại
        </Button>
      </div>
    </Card>
  );
}

export function FinanceEInvoicePanel() {
  const { user, can } = useAuth();
  const canManage = can('finance.manage');
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const { dateFrom, dateTo } = useFinanceDates();
  const [summary, setSummary] = useState<EInvoiceSummary | null>(null);
  const [items, setItems] = useState<EInvoiceDocument[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [taxStatus, setTaxStatus] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<EInvoiceDocument | null>(null);
  const [orderCode, setOrderCode] = useState('');
  const [preview, setPreview] = useState<EInvoicePreview | null>(null);
  const [gaps, setGaps] = useState<EInvoiceGapList | null>(null);
  const [editor, setEditor] = useState<
    | { kind: 'correct'; doc: EInvoiceDocument; form: EInvoiceCorrectionForm }
    | { kind: 'resolve'; doc: EInvoiceDocument }
    | { kind: 'withdraw'; doc: EInvoiceDocument }
    | null
  >(null);
  const pageSize = 20;

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, list, gapList] = await Promise.all([
        einvoiceAdminApi.summary({ dateFrom, dateTo }),
        einvoiceAdminApi.list({
          status: status || undefined,
          q: query.trim() || undefined,
          taxStatus: taxStatus || undefined,
          dateFrom,
          dateTo,
          page,
          pageSize,
        }),
        einvoiceAdminApi.gaps(),
      ]);
      setSummary(s);
      setItems(list.items);
      setTotal(list.total);
      setGaps(gapList);
    } catch (err) {
      setError(errorText(err));
    }
  }, [status, taxStatus, query, page, dateFrom, dateTo]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [dateFrom, dateTo, taxStatus]);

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

  async function openCorrection(doc: EInvoiceDocument) {
    setBusyId(doc.id);
    setError(null);
    try {
      setEditor({ kind: 'correct', doc, form: await einvoiceAdminApi.correctionForm(doc.id) });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  async function editorSaved() {
    if (editor && selected?.id === editor.doc.id) setSelected(null);
    setEditor(null);
    await load();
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
        {summary?.totals && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Hóa đơn đã phát hành"
              value={String(summary.totals.issuedCount)}
              hint={`CQT chấp nhận: ${summary.totals.taxAcceptedCount}`}
            />
            <StatCard label="Tổng trước VAT" value={formatVnd(summary.totals.amountWithoutVat)} />
            <StatCard label="Thuế VAT" value={formatVnd(summary.totals.vatAmount)} />
            <StatCard
              label="Tổng tiền hóa đơn"
              value={formatVnd(summary.totals.amount)}
              tone="accent"
              hint={`${dateFrom} → ${dateTo}`}
            />
          </div>
        )}
        <p className="text-xs text-slate-500">
          Tổng tiền chỉ gồm hóa đơn đã phát hành, theo ngày tạo đơn {dateFrom} → {dateTo}. Nháp, hàng chờ và hóa đơn đã
          đóng không tính vào các ô này.
        </p>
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
            hóa đơn nháp hoặc đã phát hành, hoặc nháp đã bị xóa trên MISA. Chỉ liệt kê, không tự xuất.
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
                          {row.invoiceStatus === 'DRAFTED' && row.lastErrorCode === 'DRAFT_MISSING'
                            ? 'Mất nháp trên MISA'
                            : row.invoiceStatus
                              ? EINVOICE_STATUS_LABELS[row.invoiceStatus]
                              : 'Chưa có'}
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

      {editor?.kind === 'correct' && (
        <CorrectionEditor
          key={editor.doc.id}
          doc={editor.doc}
          initial={editor.form}
          onClose={() => setEditor(null)}
          onSaved={editorSaved}
        />
      )}
      {editor?.kind === 'resolve' && (
        <ResolveEditor key={editor.doc.id} doc={editor.doc} onClose={() => setEditor(null)} onSaved={editorSaved} />
      )}
      {editor?.kind === 'withdraw' && (
        <WithdrawEditor
          key={editor.doc.id}
          doc={editor.doc}
          hint={deleteHint(editor.doc, summary)}
          onClose={() => setEditor(null)}
          onSaved={editorSaved}
        />
      )}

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
          <Select
            className="max-w-xs"
            aria-label="Trạng thái CQT"
            value={taxStatus}
            onChange={(e) => {
              setPage(1);
              setTaxStatus(e.target.value);
            }}
          >
            <option value="">Tất cả trạng thái CQT</option>
            {Object.entries(TAX_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            Làm mới
          </Button>
        </div>
        <p className="text-xs text-slate-500">
          Danh sách theo ngày tạo đơn {dateFrom} → {dateTo}. Hóa đơn chờ phát hành, đang gửi và cần xem vẫn hiện ngoài
          khoảng ngày này.
        </p>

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
                    {doc.status === 'DRAFTED' && doc.lastErrorCode === 'DRAFT_MISSING' ? (
                      <Badge tone="danger">Mất nháp trên MISA</Badge>
                    ) : (
                      <Badge tone={STATUS_TONE[doc.status]}>{EINVOICE_STATUS_LABELS[doc.status]}</Badge>
                    )}
                    {doc.attempts > 0 && <div className="mt-1 text-xs text-slate-500">Lần thử: {doc.attempts}</div>}
                    {taxStatusLabel(doc) && <div className="mt-1 text-xs text-slate-600">{taxStatusLabel(doc)}</div>}
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs">
                    {doc.invNo ? `${doc.invSeries ?? ''} · ${doc.invNo}` : (doc.invSeries ?? '—')}
                    {(doc.invDate || typeof doc.payload?.InvDate === 'string') && (
                      <div className="text-slate-500">{doc.invDate ?? String(doc.payload.InvDate)}</div>
                    )}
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
                      {canManage && isEditable(doc) && (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void act(doc.id, () => einvoiceAdminApi.requeue(doc.id))}
                          >
                            Đưa vào chờ
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void openCorrection(doc)}
                          >
                            Sửa
                          </Button>
                        </>
                      )}
                      {doc.status === 'DRAFTED' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyId === doc.id}
                          onClick={() => void act(doc.id, () => einvoiceAdminApi.refreshStatus(doc.id))}
                        >
                          Đồng bộ MISA
                        </Button>
                      )}
                      {canManage && doc.status === 'DRAFTED' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === doc.id}
                          onClick={() => {
                            if (window.confirm(`Mở lại hóa đơn nháp của ${doc.order.orderCode}? Chỉ làm khi nháp cũ đã bị xóa trên MISA.`)) {
                              void act(doc.id, () => einvoiceAdminApi.reopenDraft(doc.id));
                            }
                          }}
                        >
                          Mở lại
                        </Button>
                      )}
                      {canManage && (isEditable(doc) || doc.status === 'DRAFTED') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === doc.id}
                          onClick={() => setEditor({ kind: 'resolve', doc })}
                        >
                          Đóng HĐ
                        </Button>
                      )}
                      {canManage && doc.status === 'PENDING' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === doc.id}
                          onClick={() => setEditor({ kind: 'withdraw', doc })}
                        >
                          Rút khỏi hàng chờ
                        </Button>
                      )}
                      {canManage && isDeletable(doc) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === doc.id}
                          onClick={() => {
                            if (window.confirm(`Xóa hẳn hóa đơn của ${doc.order.orderCode}? ${deleteHint(doc, summary)}`)) {
                              if (selected?.id === doc.id) setSelected(null);
                              void act(doc.id, () => einvoiceAdminApi.remove(doc.id));
                            }
                          }}
                        >
                          Xóa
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
