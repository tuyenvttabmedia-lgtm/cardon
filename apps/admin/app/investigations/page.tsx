'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { InvestigationOverview } from '@/components/investigations/InvestigationOverview';
import { RequireAnyPermission } from '@/components/layout/AdminShell';
import { Badge, Card, ErrorMessage, statusTone } from '@/components/ui/Display';
import { Button, Input, Select } from '@/components/ui/Form';
import { PageHeader } from '@/components/ui/PageHeader';
import { Table, TableEmpty, TableSkeleton, TBody, TD, TH, THead, TR } from '@/components/ui/Table';
import { useAuth } from '@/hooks/useAuth';
import {
  buildMegapayEpayRequestBody,
  MEGAPAY_EPAY_DEFAULT_REASON,
} from '@/lib/investigation-templates';
import { vi } from '@/lib/i18n/vi';
import { formatDateTime, formatVnd } from '@/lib/utils';
import { adminApi, ApiClientError } from '@/services/api-client';
import type {
  InvestigationListItem,
  InvestigationLookupPayment,
} from '@/types/investigation';

const STATUSES = [
  '',
  'DRAFT',
  'OPEN',
  'WAITING_DOCUMENTS',
  'READY_FOR_SEND',
  'SENT',
  'WAITING_RESPONSE',
  'COMPLETED',
  'CANCELLED',
];

const READ_PERMS = [
  'investigation.read',
  'investigation.write',
  'investigation.export',
  'investigation.send',
] as const;

export default function InvestigationsPage() {
  return (
    <RequireAnyPermission permissions={[...READ_PERMS]}>
      <InvestigationsClient />
    </RequireAnyPermission>
  );
}

function InvestigationsClient() {
  const { can } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<InvestigationListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  const [skip, setSkip] = useState(0);
  const [lookupQ, setLookupQ] = useState('');
  const [lookup, setLookup] = useState<InvestigationLookupPayment[]>([]);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [createBusy, setCreateBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listInvestigations({
        q: q.trim() || undefined,
        status: status || undefined,
        channel: channel || undefined,
        skip,
        take: 20,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : vi.app.requestFailed);
    } finally {
      setLoading(false);
    }
  }, [q, status, channel, skip]);

  useEffect(() => {
    void load();
  }, [load]);

  async function runLookup() {
    if (!lookupQ.trim()) return;
    setLookupBusy(true);
    setError(null);
    try {
      setLookup(await adminApi.lookupInvestigationPayments(lookupQ.trim()));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : vi.app.requestFailed);
    } finally {
      setLookupBusy(false);
    }
  }

  async function createFromPayment(p: InvestigationLookupPayment) {
    if (!can('investigation.write')) return;
    setCreateBusy(p.id);
    setError(null);
    try {
      const created = await adminApi.createInvestigation({
        orderId: p.orderId,
        paymentId: p.id,
        channel: 'MEGAPAY',
        counterpartyName: p.gateway === 'MEGAPAY' ? 'MegaPay / EPAY' : p.gateway,
        requestType: 'FRAUD_CHECK',
        reason: MEGAPAY_EPAY_DEFAULT_REASON,
        counterpartyRequestBody: buildMegapayEpayRequestBody({
          merchantTrxId: p.merchantTrxId ?? p.paymentReference,
          transactionId: p.megapayTransactionId ?? p.gatewayTransactionId,
          orderCode: p.order.orderCode,
          amount: p.amount,
          currency: p.currency ?? 'VND',
        }),
      });
      router.push(`/investigations/${created.code}`);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : vi.app.requestFailed);
    } finally {
      setCreateBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={vi.nav.investigations}
        subtitle="Hồ sơ tra soát với cổng MegaPay (và CK ngân hàng khi cần). Không đổi trạng thái thanh toán/giao hàng."
      />

      {error ? <ErrorMessage message={error} /> : null}

      <InvestigationOverview refreshKey={total} />

      <Card className="space-y-3 p-4">
        <p className="text-sm font-medium text-slate-800">Tìm giao dịch để tạo hồ sơ</p>
        <p className="text-xs text-slate-500">
          Tạo hồ sơ MegaPay sẽ tự điền mẫu cố định: lý do khiếu nại gian lận + nội dung yêu cầu
          EPAY (kèm Merchant trx Id / Transaction ID / mã đơn / số tiền). Không cần gõ tay.
        </p>
        <div className="flex flex-wrap gap-2">
          <Input
            className="min-w-[240px] flex-1"
            placeholder="Merchant trx Id (PAY-…) / Transaction ID (trxId) / mã đơn…"
            value={lookupQ}
            onChange={(e) => setLookupQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void runLookup()}
          />
          <Button variant="secondary" disabled={lookupBusy} onClick={() => void runLookup()}>
            {lookupBusy ? 'Đang tìm…' : 'Tra cứu'}
          </Button>
        </div>
        {lookup.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Đơn</TH>
                  <TH>Merchant trx Id</TH>
                  <TH>Transaction ID</TH>
                  <TH>Cổng</TH>
                  <TH>Số tiền</TH>
                  <TH>TT</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {lookup.map((p) => (
                  <TR key={p.id}>
                    <TD>{p.order.orderCode}</TD>
                    <TD className="font-mono text-xs">
                      {p.merchantTrxId ?? p.paymentReference}
                    </TD>
                    <TD className="font-mono text-xs">
                      {p.megapayTransactionId ?? p.gatewayTransactionId ?? '—'}
                    </TD>
                    <TD>{p.gateway}</TD>
                    <TD>{formatVnd(p.amount)}</TD>
                    <TD>
                      <Badge tone={statusTone(p.status)} status={p.status} />
                    </TD>
                    <TD>
                      {can('investigation.write') ? (
                        <Button
                          size="sm"
                          disabled={createBusy === p.id}
                          onClick={() => void createFromPayment(p)}
                        >
                          {createBusy === p.id ? '…' : 'Tạo hồ sơ'}
                        </Button>
                      ) : null}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
      </Card>

      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap gap-2">
          <Input
            className="min-w-[200px] flex-1"
            placeholder="Lọc theo mã INV / đơn / ref…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setSkip(0);
            }}
          >
            {STATUSES.map((s) => (
              <option key={s || 'all'} value={s}>
                {s || 'Tất cả trạng thái'}
              </option>
            ))}
          </Select>
          <Select
            value={channel}
            onChange={(e) => {
              setChannel(e.target.value);
              setSkip(0);
            }}
          >
            <option value="">Tất cả kênh</option>
            <option value="MEGAPAY">MegaPay</option>
            <option value="BANK_TRANSFER">CK ngân hàng</option>
          </Select>
          <Button
            variant="secondary"
            onClick={() => {
              setSkip(0);
              void load();
            }}
          >
            Lọc
          </Button>
        </div>

        {loading ? (
          <Table>
            <TBody>
              <TableSkeleton colSpan={6} rows={6} />
            </TBody>
          </Table>
        ) : items.length === 0 ? (
          <Table>
            <TBody>
              <TableEmpty colSpan={6} message="Chưa có hồ sơ tra soát" />
            </TBody>
          </Table>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Mã</TH>
                <TH>Đơn</TH>
                <TH>Kênh</TH>
                <TH>Đối tác / mã YC</TH>
                <TH>Trạng thái</TH>
                <TH>Tạo lúc</TH>
              </TR>
            </THead>
            <TBody>
              {items.map((item) => {
                const primary = item.caseOrders[0];
                return (
                  <TR key={item.id}>
                    <TD>
                      <Link
                        className="font-medium text-sky-700 hover:underline"
                        href={`/investigations/${item.code}`}
                      >
                        {item.code}
                      </Link>
                    </TD>
                    <TD>
                      {primary ? (
                        <Link
                          className="text-sky-700 hover:underline"
                          href={`/orders/${primary.order.id}`}
                        >
                          {primary.order.orderCode}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </TD>
                    <TD>{item.channel === 'BANK_TRANSFER' ? 'NH' : 'MegaPay'}</TD>
                    <TD className="max-w-[220px] truncate text-sm">
                      {item.counterpartyName || '—'}
                      {item.counterpartyRequestCode ? ` · ${item.counterpartyRequestCode}` : ''}
                    </TD>
                    <TD>
                      <Badge tone={statusTone(item.status)} status={item.status} />
                    </TD>
                    <TD className="whitespace-nowrap text-xs text-slate-500">
                      {formatDateTime(item.createdAt)}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}

        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>
            {total} hồ sơ · trang {Math.floor(skip / 20) + 1}
          </span>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              disabled={skip <= 0}
              onClick={() => setSkip((s) => Math.max(0, s - 20))}
            >
              Trước
            </Button>
            <Button
              variant="ghost"
              disabled={skip + 20 >= total}
              onClick={() => setSkip((s) => s + 20)}
            >
              Sau
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
