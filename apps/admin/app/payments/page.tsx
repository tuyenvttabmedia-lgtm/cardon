'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { RequirePermission } from '@/components/layout/AdminShell';
import { Badge, Card, ErrorMessage, StatCard, statusTone } from '@/components/ui/Display';
import { Button, Input, Label, Select } from '@/components/ui/Form';
import { PageHeader } from '@/components/ui/PageHeader';
import { TabStrip } from '@/components/ui/Navigation';
import { Table, TableEmpty, TableSkeleton, TBody, TD, TH, THead, TR } from '@/components/ui/Table';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/hooks/useAuth';
import { vi } from '@/lib/i18n/vi';
import { shiftVietnamDate, vietnamCalendarDate } from '@/lib/vietnam-date';
import { formatDateTime, formatVnd } from '@/lib/utils';
import { adminApi, ApiClientError } from '@/services/api-client';
import type { AdminPayment, ManualReviewPayment, WebhookLog } from '@/types/api';

const GATEWAYS = ['MEGAPAY', 'SEPAY', 'PAYPAL'] as const;
const PAYMENT_STATUSES = ['PENDING', 'SUCCESS', 'FAILED', 'EXPIRED'] as const;
const PAGE_SIZE = 20;

type PaymentsTab = 'list' | 'review' | 'webhooks';

function defaultDateRange() {
  const to = vietnamCalendarDate();
  return { dateFrom: shiftVietnamDate(to, -6), dateTo: to };
}

function normalizeAmountInput(raw: string): string {
  const trimmed = raw.trim().replace(/\s/g, '');
  if (!trimmed) return '';
  // Accept "100000", "100.000", "100,000" → digits only for exact VND match.
  const digits = trimmed.replace(/[.,]/g, '');
  return /^\d+$/.test(digits) ? digits : trimmed;
}

function reconTone(
  status: AdminPayment['reconciliationStatus'],
): 'success' | 'warning' | 'danger' | 'default' {
  if (status === 'MATCHED') return 'success';
  if (status === 'MANUAL_REVIEW' || status === 'DIFFERENCE') return 'warning';
  if (status === 'PENDING') return 'default';
  return 'default';
}

function PaymentsPageInner() {
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const canReview = can('payments.review');

  const tabParam = searchParams.get('tab');
  const tab: PaymentsTab =
    canReview && tabParam === 'review'
      ? 'review'
      : canReview && tabParam === 'webhooks'
        ? 'webhooks'
        : 'list';

  const [reviewPayments, setReviewPayments] = useState<ManualReviewPayment[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookLog[]>([]);
  const [items, setItems] = useState<AdminPayment[]>([]);
  const [total, setTotal] = useState(0);
  const [skip, setSkip] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const initialDates = useMemo(() => defaultDateRange(), []);
  const [draft, setDraft] = useState({
    gateway: '',
    status: '',
    dateFrom: initialDates.dateFrom,
    dateTo: initialDates.dateTo,
    amount: '',
  });
  const [applied, setApplied] = useState(draft);

  const selectTab = useCallback(
    (next: PaymentsTab) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next === 'list') params.delete('tab');
      else params.set('tab', next);
      const qs = params.toString();
      router.replace(qs ? `/payments?${qs}` : '/payments', { scroll: false });
    },
    [router, searchParams],
  );

  const loadReview = useCallback(async () => {
    const data = await adminApi.getManualReviewPayments();
    setReviewPayments(data.payments);
    setWebhooks(data.unknownWebhooks);
  }, []);

  const loadList = useCallback(async () => {
    const data = await adminApi.listPayments({
      skip,
      take: PAGE_SIZE,
      gateway: applied.gateway || undefined,
      status: applied.status || undefined,
      dateFrom: applied.dateFrom || undefined,
      dateTo: applied.dateTo || undefined,
      amount: normalizeAmountInput(applied.amount) || undefined,
    });
    setItems(data.items);
    setTotal(data.total);
  }, [skip, applied]);

  const load = useCallback(
    async (showToast = false) => {
      setLoading(true);
      setError(null);
      try {
        if (canReview) {
          await Promise.all([loadReview(), loadList()]);
        } else {
          await loadList();
        }
        if (showToast) toast.success(vi.payments.refreshed);
      } catch (err) {
        const message = err instanceof ApiClientError ? err.message : vi.payments.loadError;
        setError(message);
        if (showToast) toast.error(vi.payments.refreshFailed);
      } finally {
        setLoading(false);
      }
    },
    [canReview, loadList, loadReview, toast],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function resolve(id: string, action: 'approve' | 'reject') {
    const label = action === 'approve' ? vi.payments.approve : vi.payments.reject;
    if (!window.confirm(`${label}? ${vi.payments.confirmAction}`)) return;
    setActingId(id);
    setError(null);
    try {
      await adminApi.resolvePayment(id, action);
      toast.success(action === 'approve' ? vi.payments.approved : vi.payments.rejected);
      await load();
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : vi.payments.actionFailed;
      setError(message);
      toast.error(message);
    } finally {
      setActingId(null);
    }
  }

  function applyFilters() {
    setSkip(0);
    setApplied({ ...draft, amount: normalizeAmountInput(draft.amount) });
  }

  function resetFilters() {
    const range = defaultDateRange();
    const next = {
      gateway: '',
      status: '',
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
      amount: '',
    };
    setDraft(next);
    setSkip(0);
    setApplied(next);
  }

  const page = Math.floor(skip / PAGE_SIZE) + 1;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const webhookMissingRef = webhooks.filter((w) => !w.paymentReference).length;

  const tabItems = useMemo(() => {
    const base: Array<{ id: PaymentsTab; label: string }> = [
      { id: 'list', label: vi.payments.tabList },
    ];
    if (canReview) {
      base.push({
        id: 'review',
        label:
          reviewPayments.length > 0
            ? `${vi.payments.tabReview} (${reviewPayments.length})`
            : vi.payments.tabReview,
      });
      base.push({
        id: 'webhooks',
        label:
          webhooks.length > 0
            ? `${vi.payments.tabWebhooks} (${webhooks.length})`
            : vi.payments.tabWebhooks,
      });
    }
    return base;
  }, [canReview, reviewPayments.length, webhooks.length]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={vi.payments.title}
        subtitle={vi.payments.subtitle}
        actions={
          <Button size="sm" variant="secondary" disabled={loading} onClick={() => void load(true)}>
            {loading ? vi.app.loading : vi.app.refresh}
          </Button>
        }
      />

      {error && <ErrorMessage message={error} />}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={vi.payments.kpiTotal} value={total.toLocaleString('vi-VN')} tone="accent" />
        <StatCard
          label={vi.payments.kpiReview}
          value={canReview ? reviewPayments.length.toLocaleString('vi-VN') : '—'}
          tone={reviewPayments.length > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label={vi.payments.kpiWebhooks}
          value={canReview ? webhooks.length.toLocaleString('vi-VN') : '—'}
          tone={webhooks.length > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label={vi.payments.kpiRange}
          value={
            applied.dateFrom && applied.dateTo
              ? applied.dateFrom === applied.dateTo
                ? applied.dateFrom
                : `${applied.dateFrom} → ${applied.dateTo}`
              : vi.app.all
          }
        />
      </div>

      {canReview && (
        <TabStrip ariaLabel={vi.payments.title} active={tab} onSelect={selectTab} items={tabItems} />
      )}

      {tab === 'list' && (
        <Card>
          <h2 className="font-semibold text-slate-900">{vi.payments.listTitle}</h2>
          <p className="mt-1 text-sm text-slate-500">{vi.payments.listHint}</p>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <Label className="text-xs">{vi.payments.gateway}</Label>
              <Select
                className="mt-1"
                value={draft.gateway}
                onChange={(e) => setDraft({ ...draft, gateway: e.target.value })}
              >
                <option value="">{vi.app.all}</option>
                {GATEWAYS.map((g) => (
                  <option key={g} value={g}>
                    {vi.status[g as keyof typeof vi.status] ?? g}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label className="text-xs">{vi.payments.status}</Label>
              <Select
                className="mt-1"
                value={draft.status}
                onChange={(e) => setDraft({ ...draft, status: e.target.value })}
              >
                <option value="">{vi.app.all}</option>
                {PAYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {vi.status[s]}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label className="text-xs">{vi.payments.dateFrom}</Label>
              <Input
                type="date"
                className="mt-1"
                value={draft.dateFrom}
                onChange={(e) => setDraft({ ...draft, dateFrom: e.target.value })}
              />
            </div>
            <div>
              <Label className="text-xs">{vi.payments.dateTo}</Label>
              <Input
                type="date"
                className="mt-1"
                value={draft.dateTo}
                onChange={(e) => setDraft({ ...draft, dateTo: e.target.value })}
              />
            </div>
            <div>
              <Label className="text-xs">{vi.payments.amountExact}</Label>
              <Input
                className="mt-1"
                inputMode="numeric"
                placeholder="vd. 100000"
                value={draft.amount}
                onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyFilters();
                }}
              />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={loading} onClick={applyFilters}>
              {vi.app.filter}
            </Button>
            <Button size="sm" variant="secondary" disabled={loading} onClick={resetFilters}>
              {vi.payments.resetFilters}
            </Button>
          </div>

          <div className="mt-4">
            <Table>
              <THead>
                <TR className="border-b text-left text-slate-500">
                  <TH className="py-2">{vi.payments.reference}</TH>
                  <TH>{vi.payments.gateway}</TH>
                  <TH align="right">{vi.payments.amount}</TH>
                  <TH>{vi.payments.gatewayRef}</TH>
                  <TH>{vi.payments.bankRef}</TH>
                  <TH>{vi.payments.reconciliation}</TH>
                  <TH>{vi.payments.status}</TH>
                  <TH>{vi.payments.paidAt}</TH>
                  <TH>{vi.common.created}</TH>
                  <TH>{vi.app.actions}</TH>
                </TR>
              </THead>
              <TBody>
                {loading && items.length === 0 ? (
                  <TableSkeleton colSpan={10} rows={6} />
                ) : items.length === 0 ? (
                  <TableEmpty colSpan={10} message={vi.payments.noPayments} />
                ) : (
                  items.map((p) => (
                    <TR key={p.id} className="border-b border-slate-50">
                      <TD className="py-2 font-mono text-xs">{p.paymentReference}</TD>
                      <TD>
                        <Badge status={p.gateway} />
                      </TD>
                      <TD align="right" className="font-medium">
                        {formatVnd(p.amount)}
                      </TD>
                      <TD className="font-mono text-xs text-slate-600">
                        {p.gatewayTransactionId ?? '—'}
                      </TD>
                      <TD className="font-mono text-xs text-slate-600">
                        {p.bankReference ?? p.bankTransactionId ?? '—'}
                      </TD>
                      <TD>
                        <Badge tone={reconTone(p.reconciliationStatus)} status={p.reconciliationStatus} />
                      </TD>
                      <TD>
                        <Badge tone={statusTone(p.status)} status={p.status} />
                      </TD>
                      <TD className="whitespace-nowrap text-xs text-slate-600">
                        {p.paidAt ? formatDateTime(p.paidAt) : '—'}
                      </TD>
                      <TD className="whitespace-nowrap text-xs text-slate-600">
                        {formatDateTime(p.createdAt)}
                      </TD>
                      <TD>
                        <Link
                          href={`/orders/${p.orderId}`}
                          className="text-sm font-medium text-admin-700 hover:underline"
                        >
                          {vi.payments.openOrder}
                        </Link>
                      </TD>
                    </TR>
                  ))
                )}
              </TBody>
            </Table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <span>
              {total.toLocaleString('vi-VN')} {vi.common.results} · {vi.common.page} {page}/
              {pageCount}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={skip === 0 || loading}
                onClick={() => setSkip(Math.max(0, skip - PAGE_SIZE))}
              >
                {vi.common.prev}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={skip + PAGE_SIZE >= total || loading}
                onClick={() => setSkip(skip + PAGE_SIZE)}
              >
                {vi.common.next}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {tab === 'review' && canReview && (
        <Card>
          <h2 className="font-semibold text-slate-900">{vi.payments.manualReview}</h2>
          <p className="mt-1 text-sm text-slate-500">{vi.payments.reviewHint}</p>

          {loading && reviewPayments.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">{vi.app.loading}</p>
          ) : reviewPayments.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">{vi.payments.noReview}</p>
          ) : (
            <div className="mt-4 space-y-3">
              {reviewPayments.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-amber-200 bg-amber-50/40 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <p className="font-mono text-sm font-semibold text-slate-900">
                        {p.paymentReference}
                      </p>
                      <p className="text-sm text-slate-600">
                        {vi.status[p.gateway as keyof typeof vi.status] ?? p.gateway} ·{' '}
                        {formatVnd(p.amount)} ·{' '}
                        <Link
                          href={`/orders/${p.order.id}`}
                          className="font-medium text-admin-700 hover:underline"
                        >
                          {p.order.orderCode}
                        </Link>
                      </p>
                      {p.order.guestEmail && (
                        <p className="text-xs text-slate-500">{p.order.guestEmail}</p>
                      )}
                      <p className="text-xs text-slate-400">{formatDateTime(p.updatedAt)}</p>
                    </div>
                    <Badge tone={statusTone(p.status)} status={p.status} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={actingId === p.id}
                      onClick={() => void resolve(p.id, 'approve')}
                    >
                      {vi.payments.approve}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={actingId === p.id}
                      onClick={() => void resolve(p.id, 'reject')}
                    >
                      {vi.payments.reject}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'webhooks' && canReview && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-900">{vi.payments.unknownWebhooks}</h2>
              <p className="mt-1 text-sm text-slate-500">{vi.payments.webhookHint}</p>
            </div>
            <Link
              href="/monitoring/webhooks"
              className="text-sm font-medium text-admin-700 hover:underline"
            >
              {vi.payments.openWebhookMonitor}
            </Link>
          </div>

          {webhookMissingRef > 0 && (
            <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              {vi.payments.webhookMissingRefHint.replace(
                '{count}',
                String(webhookMissingRef),
              )}
            </p>
          )}

          {loading && webhooks.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">{vi.app.loading}</p>
          ) : webhooks.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">{vi.payments.noWebhooks}</p>
          ) : (
            <div className="mt-4">
              <Table>
                <THead>
                  <TR className="border-b text-left text-slate-500">
                    <TH className="py-2">{vi.payments.webhookSource}</TH>
                    <TH>{vi.payments.reference}</TH>
                    <TH>{vi.common.created}</TH>
                  </TR>
                </THead>
                <TBody>
                  {webhooks.map((w) => (
                    <TR key={w.id} className="border-b border-slate-50">
                      <TD className="py-2">
                        <Badge status={w.source} />
                      </TD>
                      <TD className="font-mono text-xs">
                        {w.paymentReference ?? (
                          <span className="text-slate-400">{vi.payments.noReference}</span>
                        )}
                      </TD>
                      <TD className="whitespace-nowrap text-xs text-slate-600">
                        {formatDateTime(w.createdAt)}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
              <p className="mt-3 text-xs text-slate-500">{vi.payments.webhookCapHint}</p>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

export default function PaymentsPage() {
  return (
    <RequirePermission permission="payments.view">
      <Suspense fallback={<div className="text-sm text-slate-500">{vi.app.loading}</div>}>
        <PaymentsPageInner />
      </Suspense>
    </RequirePermission>
  );
}
