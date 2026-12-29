import type { OrderInvoiceView } from '@/types/api';

export function OrderInvoiceInfo({ invoice }: { invoice?: OrderInvoiceView | null }) {
  if (!invoice) return null;
  return (
    <div className="rounded-lg border border-amber-100 bg-amber-50/60 p-4 text-sm">
      <h3 className="font-semibold text-amber-950">Thông tin xuất hóa đơn</h3>
      <dl className="mt-3 grid gap-2 md:grid-cols-2">
        <div>
          <dt className="text-slate-500">Tên công ty</dt>
          <dd>{invoice.companyName || '—'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Mã số thuế</dt>
          <dd className="font-mono">{invoice.taxCode || '—'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Địa chỉ</dt>
          <dd>{invoice.address || '—'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Email nhận hóa đơn</dt>
          <dd className="break-all">{invoice.invoiceEmail || '—'}</dd>
        </div>
      </dl>
    </div>
  );
}
