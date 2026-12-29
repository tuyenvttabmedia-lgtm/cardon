'use client';



import { useParams, useRouter } from 'next/navigation';

import { useEffect, useState } from 'react';

import { RequirePermission } from '@/components/layout/AdminShell';

import { OrderInvoiceInfo } from '@/components/orders/OrderInvoiceInfo';
import { Badge, Card, ErrorMessage, statusTone } from '@/components/ui/Display';

import { Dialog } from '@/components/ui/Dialog';

import { Button, Input } from '@/components/ui/Form';

import { useAuth } from '@/hooks/useAuth';

import { translateStatus } from '@/lib/i18n';
import { vi } from '@/lib/i18n/vi';
import {
  buildOrderActionConfirmCopy,
  type OrderActionConfirmCopy,
  type OrderActionConfirmKind,
} from '@/lib/order-action-confirm';

import { formatDateTime, formatVnd } from '@/lib/utils';
import {
  buildDigitalDeliveryEvidence,
  formatFulfillmentEventMeta,
} from '@/lib/order-delivery-evidence';
import { explainProviderAttempt } from '@/lib/provider-error-explain';

import { adminApi, ApiClientError } from '@/services/api-client';
import { CopyValueRow, formatExpire } from '@/components/orders/DeliveryField';
import { CardPinField } from '@/components/orders/CardPinField';
import { CardDeliveryTools } from '@/components/orders/CardDeliveryTools';

import type { AdminOrderDetail } from '@/types/api';

function isEsimOrder(detail: AdminOrderDetail): boolean {
  return detail.esimDelivery?.present === true || detail.overview.products.some((product) => product.type === 'ESIM');
}

const TABS = [
  { id: 'overview' as const, label: vi.orders.tabOverview },
  { id: 'payment' as const, label: vi.orders.tabPayment },
  { id: 'delivery' as const, label: 'Giao hàng' },
  { id: 'provider' as const, label: vi.orders.tabProvider },
  { id: 'journal' as const, label: 'Nhật ký xử lý' },
];



export default function OrderDetailPage() {

  const params = useParams<{ id: string }>();
  const router = useRouter();

  const { can } = useAuth();

  const [redirectingEsim, setRedirectingEsim] = useState(false);
  const [detail, setDetail] = useState<AdminOrderDetail | null>(null);

  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('overview');

  const [gatewayFilter, setGatewayFilter] = useState('');

  const [error, setError] = useState<string | null>(null);

  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    copy: OrderActionConfirmCopy;
    actionLabel: string;
    execute: () => Promise<{ fulfillmentStatus?: string } | unknown>;
  } | null>(null);

  async function load(filter?: string) {
    setError(null);
    try {
      const data = await adminApi.getOrderDetail(params.id, filter || undefined);
      if (isEsimOrder(data)) {
        setRedirectingEsim(true);
        router.replace(`/esim-ops/${params.id}`);
        return;
      }
      setDetail(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : vi.orders.loadError);
    }
  }

  async function runAction(label: string, action: () => Promise<{ fulfillmentStatus?: string } | unknown>) {
    if (actionBusy) return;
    setActionBusy(true);
    setError(null);
    setActionMessage(null);
    try {
      const result = await action();
      const status =
        result && typeof result === 'object' && 'fulfillmentStatus' in result
          ? String((result as { fulfillmentStatus?: string }).fulfillmentStatus ?? '')
          : '';
      setActionMessage(
        status && status !== 'COMPLETED'
          ? `${label} — xong (${status}). Đơn chưa hoàn tất — NCC có thể vẫn đang xử lý.`
          : `${label} — thành công`,
      );
      setPendingConfirm(null);
      await load(gatewayFilter || undefined);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `${label} — thất bại`);
    } finally {
      setActionBusy(false);
    }
  }

  function openActionConfirm(
    kind: OrderActionConfirmKind,
    actionLabel: string,
    execute: () => Promise<{ fulfillmentStatus?: string } | unknown>,
  ) {
    if (!detail || actionBusy) return;
    const customerEmail =
      detail.overview.customer.email ?? detail.overview.customer.guestEmail ?? null;
    const copy = buildOrderActionConfirmCopy({
      kind,
      orderCode: detail.overview.orderCode,
      paymentStatus: detail.overview.paymentStatus,
      fulfillmentStatus: detail.overview.fulfillmentStatus,
      customerEmail,
      orderTotalLabel: detail.overview.totalAmount
        ? formatVnd(detail.overview.totalAmount)
        : null,
      retryLabel: isEsimOrder(detail) ? 'Đọc lại đơn nhà cung cấp' : vi.orders.retryFulfillment,
    });
    setPendingConfirm({ copy, actionLabel, execute });
  }

  async function confirmPendingAction() {
    if (!pendingConfirm || actionBusy) return;
    await runAction(pendingConfirm.actionLabel, pendingConfirm.execute);
  }



  useEffect(() => {

    void load();

  }, [params.id]);



  return (

    <RequirePermission permission="orders.read">
      {redirectingEsim ? (
        <p className="text-sm text-slate-600">Đang mở trang vận hành eSIM…</p>
      ) : (
      <div className="space-y-5">

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && window.history.length > 1) {
                  router.back();
                  return;
                }
                router.push('/orders');
              }}
              className="text-sm text-admin-600 hover:underline"
            >
              ← Quay lại danh sách
            </button>
            <h1 className="admin-page-title break-all">
              {detail?.overview.orderCode ?? vi.orders.detail}
            </h1>
            {detail ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Badge tone={statusTone(detail.overview.paymentStatus)} status={detail.overview.paymentStatus} />
                <Badge
                  tone={statusTone(detail.overview.fulfillmentStatus)}
                  status={detail.overview.fulfillmentStatus}
                />
                <span className="text-xs text-slate-500">
                  {formatDateTime(detail.overview.createdAt)} · {formatVnd(detail.overview.totalAmount)}
                </span>
              </div>
            ) : null}
          </div>

          {can('orders.retry') && detail && (
            <div className="flex flex-wrap items-center gap-2">
              {(detail.order.fulfillmentStatus === 'COMPLETED' ||
                (detail.cardDelivery?.cardCount ?? 0) > 0 ||
                detail.esimDelivery?.profilePresent) && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={actionBusy}
                  onClick={() =>
                    openActionConfirm('resend_email', 'Gửi lại email', () =>
                      adminApi.resendOrderEmail(params.id),
                    )
                  }
                >
                  Gửi lại email
                </Button>
              )}
              {detail.order.paymentStatus === 'PAID' &&
                (detail.order.fulfillmentStatus === 'WAITING_ADMIN_RETRY' ||
                  detail.order.fulfillmentStatus === 'NEED_MANUAL_REVIEW' ||
                  (detail.order.fulfillmentStatus === 'PENDING' &&
                    (detail.cardDelivery?.cardCount ?? 0) === 0)) && (
                <>
                  <Button
                    disabled={actionBusy}
                    title={
                      isEsimOrder(detail)
                        ? 'Lấy lại mã cài từ đơn nhà cung cấp đã tạo. Không tạo đơn NCC mới và không đi luồng thẻ.'
                        : 'Đối chiếu MMS MegaPay (Merchant trx Id ≈ PAY-…) nếu nghi tiền chưa về cổng, rồi mới bấm Giao lại'
                    }
                    onClick={() =>
                      openActionConfirm(
                        'retry',
                        isEsimOrder(detail) ? 'Đọc lại đơn nhà cung cấp' : vi.orders.retryFulfillment,
                        () => adminApi.retryOrder(params.id),
                      )
                    }
                  >
                    {actionBusy
                      ? 'Đang xử lý…'
                      : isEsimOrder(detail)
                        ? 'Đọc lại đơn nhà cung cấp'
                        : vi.orders.retryFulfillment}
                  </Button>
                  {/* One-off Ops: ORD-20261212-7707AC half-batch Funcard delivery */}
                  {!isEsimOrder(detail) &&
                    detail.overview.orderCode === 'ORD-20261212-7707AC' &&
                    (detail.order.fulfillmentStatus === 'WAITING_ADMIN_RETRY' ||
                      detail.order.fulfillmentStatus === 'NEED_MANUAL_REVIEW') && (
                    <>
                      <Button
                        variant="secondary"
                        disabled={actionBusy}
                        title="Lần 1: tách đôi ~57 thẻ / ~2,85tr — chỉ mua batch đầu, dừng lại"
                        onClick={() =>
                          openActionConfirm('fulfill_half_batch_1', 'Giao lần 1', () =>
                            adminApi.orderManualRecovery(params.id, 'fulfill_half_batch_1', {
                              note: 'Giao lần 1 — 57x50k',
                            }),
                          )
                        }
                      >
                        Giao lần 1
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={actionBusy}
                        title="Lần 2: mua nốt 57×50k + 1×20k — chỉ sau 0h khi quota 100 thẻ/ngày reset"
                        onClick={() =>
                          openActionConfirm('fulfill_half_batch_2', 'Giao lần 2', () =>
                            adminApi.orderManualRecovery(params.id, 'fulfill_half_batch_2', {
                              note: 'Giao lần 2 — 57x50k + 1x20k',
                            }),
                          )
                        }
                      >
                        Giao lần 2
                      </Button>
                    </>
                  )}
                  {detail.order.fulfillmentStatus === 'NEED_MANUAL_REVIEW' && !isEsimOrder(detail) && (
                    <>
                      <Button
                        variant="secondary"
                        disabled={actionBusy}
                        onClick={() =>
                          openActionConfirm('switch_provider', 'Đổi NCC', () =>
                            adminApi.orderManualRecovery(params.id, 'switch_provider'),
                          )
                        }
                      >
                        Đổi NCC
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={actionBusy}
                        onClick={() =>
                          openActionConfirm('mark_fulfilled', 'Đánh dấu hoàn tất', () =>
                            adminApi.orderManualRecovery(params.id, 'mark_fulfilled'),
                          )
                        }
                      >
                        Đánh dấu hoàn tất
                      </Button>
                    </>
                  )}
                  {detail.order.fulfillmentStatus === 'NEED_MANUAL_REVIEW' && (
                    <Button
                      variant="ghost"
                      disabled={actionBusy}
                      onClick={() =>
                        openActionConfirm('refund', 'Hoàn tiền', () =>
                          adminApi.orderManualRecovery(params.id, 'refund'),
                        )
                      }
                    >
                      Hoàn tiền
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
          {can('investigation.write') && detail ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={actionBusy}
              onClick={() => {
                setActionBusy(true);
                setError(null);
                void adminApi
                  .createInvestigationFromOrder(params.id, {
                    channel: 'MEGAPAY',
                    counterpartyName: 'MegaPay / EPAY',
                    requestType: 'FRAUD_CHECK',
                    // reason + nội dung: API điền mẫu EPAY cố định nếu bỏ trống
                  })
                  .then((created) => router.push(`/investigations/${created.code}`))
                  .catch((e) => {
                    setError(e instanceof ApiClientError ? e.message : vi.app.requestFailed);
                  })
                  .finally(() => setActionBusy(false));
              }}
            >
              Tạo hồ sơ tra soát
            </Button>
          ) : null}
        </div>

        {detail ? (
          <Card className="grid gap-2 p-3 text-sm sm:grid-cols-3 sm:p-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Khách hàng</p>
              <p className="mt-0.5 truncate font-medium text-slate-900">
                {detail.overview.customer.fullName ??
                  detail.overview.customer.email ??
                  detail.overview.customer.guestEmail ??
                  '—'}
              </p>
              <p className="truncate text-xs text-slate-500">
                {detail.overview.customer.email ?? detail.overview.customer.guestEmail ?? '—'}
                {(detail.overview.customer.phone ?? detail.overview.customer.guestPhone)
                  ? ` · ${detail.overview.customer.phone ?? detail.overview.customer.guestPhone}`
                  : ''}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Thanh toán</p>
              <p className="mt-0.5 font-medium text-slate-900">
                {detail.overview.pricing?.methodDisplayName ??
                  detail.overview.pricing?.methodCode ??
                  '—'}
              </p>
              <p className="text-xs text-slate-500">
                {detail.overview.pricing?.gatewayCode ??
                  detail.overview.pricing?.paymentGateway ??
                  '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Chỉ xem / thao tác</p>
              <p className="mt-0.5 text-xs text-slate-600">
                Tab bên dưới là dữ liệu đọc. Nút retry/recovery chỉ hiện khi đủ quyền và trạng thái cho phép —
                không đổi state machine.
              </p>
            </div>
          </Card>
        ) : null}

        {error && <ErrorMessage message={error} />}
        {actionMessage && (
          <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{actionMessage}</p>
        )}

        <div className="overflow-x-auto">
          <div className="flex min-w-max gap-1 rounded-xl border border-slate-200 bg-white p-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  tab === t.id ? 'bg-admin-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>



        {detail && tab === 'overview' && (

          <Card className="space-y-4 p-4">

            <div className="grid gap-3 md:grid-cols-2">

              <p>

                <strong>{vi.orders.customer}:</strong>{' '}

                {detail.overview.customer.fullName ?? detail.overview.customer.email ?? detail.overview.customer.guestEmail}

              </p>

              <p>

                <strong>{vi.orders.email}:</strong>{' '}

                {detail.overview.customer.email ?? detail.overview.customer.guestEmail ?? '—'}

              </p>

              <p>

                <strong>{vi.orders.phone}:</strong>{' '}

                {detail.overview.customer.phone ?? detail.overview.customer.guestPhone ?? '—'}

              </p>

              <p>

                <strong>{vi.orders.createdAt}:</strong> {formatDateTime(detail.overview.createdAt)}

              </p>

              <p>

                <strong>{vi.orders.total}:</strong> {formatVnd(detail.overview.totalAmount)}

              </p>

              <p>

                <strong>{vi.orders.status}:</strong>{' '}

                <Badge tone={statusTone(detail.overview.paymentStatus)} status={detail.overview.paymentStatus} /> /{' '}

                <Badge tone={statusTone(detail.overview.fulfillmentStatus)} status={detail.overview.fulfillmentStatus} />

              </p>

            </div>

            <OrderInvoiceInfo invoice={detail.overview.invoice} />

            {detail.paymentTrace?.length > 0 && !isEsimOrder(detail) && (
              <div className="rounded-lg border border-sky-100 bg-sky-50/60 p-4 text-sm">
                <h3 className="font-semibold text-sky-950">Đối soát thanh toán (MMS)</h3>
                <dl className="mt-3 grid gap-2 md:grid-cols-2">
                  <div>
                    <dt className="text-slate-500">Order ID (CardOn)</dt>
                    <dd className="font-mono text-xs">{detail.overview.orderCode}</dd>
                  </div>
                  {detail.paymentTrace.slice(0, 2).map((p) => (
                    <div key={String(p.id)} className="contents">
                      <div>
                        <dt className="text-slate-500">Merchant trx Id ≈ paymentReference</dt>
                        <dd className="font-mono text-xs break-all">{String(p.paymentReference ?? '—')}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Transaction ID ≈ gateway</dt>
                        <dd className="font-mono text-xs break-all">
                          {String(p.gatewayTransactionId ?? '—')}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Số tiền / TT payment</dt>
                        <dd>
                          {formatVnd(String(p.amount))} · {String(p.status)}
                          {p.paidAt ? ` · ${formatDateTime(String(p.paidAt))}` : ''}
                        </dd>
                      </div>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {detail.overview.pricing && (
              <div className="grid gap-6 md:grid-cols-2">
                <div className="rounded-lg bg-slate-50 p-4 text-sm">
                  <h3 className="font-semibold">Khách hàng</h3>
                  <dl className="mt-3 space-y-2">
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">{isEsimOrder(detail) ? 'Giá gói' : 'Mệnh giá'}</dt>
                      <dd>{formatVnd(detail.overview.pricing.faceValue)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Giảm</dt>
                      <dd>{formatVnd(detail.overview.pricing.discountAmount)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Phương thức</dt>
                      <dd>{detail.overview.pricing.methodDisplayName ?? detail.overview.pricing.methodCode ?? '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Phí thanh toán</dt>
                      <dd>{formatVnd(detail.overview.pricing.paymentFeeAmount)}</dd>
                    </div>
                    <div className="flex justify-between gap-4 border-t border-slate-200 pt-2 font-semibold">
                      <dt>Đã trả</dt>
                      <dd>{formatVnd(detail.overview.pricing.customerPaid)}</dd>
                    </div>
                  </dl>
                </div>
                <div className="rounded-lg bg-slate-50 p-4 text-sm">
                  <h3 className="font-semibold">Nội bộ</h3>
                  <dl className="mt-3 space-y-2">
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Sell amount</dt>
                      <dd>{formatVnd(detail.overview.pricing.sellAmount)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Cổng thanh toán</dt>
                      <dd>{detail.overview.pricing.gatewayCode ?? detail.overview.pricing.paymentGateway ?? '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Method code</dt>
                      <dd className="font-mono text-xs">
                        {detail.overview.pricing.methodCode ?? detail.overview.pricing.paymentMethodCode ?? '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Đối soát nhận tiền</dt>
                      <dd className="font-mono text-xs">
                        {detail.overview.pricing.settlementType ?? '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Gateway fee</dt>
                      <dd>{formatVnd(detail.overview.pricing.paymentFeeAmount)}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            )}

            {isEsimOrder(detail) && detail.esimDelivery && (
              <EsimOpsSummary ops={detail.esimDelivery} />
            )}

            <table className="w-full text-sm">

              <thead>

                <tr className="border-b">

                  <th className="py-2 text-left">{vi.orders.product}</th>

                  <th className="py-2 text-left">Loại</th>

                  <th>{vi.orders.quantity}</th>

                  <th className="py-2 text-right">{isEsimOrder(detail) ? 'Giá gói' : 'Mệnh giá'}</th>

                  <th className="py-2 text-right">Giá bán</th>

                  <th className="py-2 text-left">Trạng thái giao</th>

                </tr>

              </thead>

              <tbody>

                {detail.overview.products.map((p, i) => (

                  <tr key={i} className="border-b">

                    <td className="py-2">{p.name}</td>

                    <td className="py-2">{p.type}</td>

                    <td className="py-2 text-center">{p.quantity}</td>

                    <td className="py-2 text-right">{formatVnd(p.faceValue)}</td>

                    <td className="py-2 text-right">{formatVnd(p.sellPrice)}</td>

                    <td className="py-2">{translateStatus(p.deliveryStatus)}</td>

                  </tr>

                ))}

              </tbody>

            </table>

          </Card>

        )}



        {detail && tab === 'payment' && (

          <Card className="space-y-4 p-4">

            <div className="flex gap-2">

              <Input

                placeholder={vi.orders.filterGateway}

                value={gatewayFilter}

                onChange={(e) => setGatewayFilter(e.target.value)}

              />

              <Button type="button" onClick={() => void load(gatewayFilter)}>

                {vi.orders.filter}

              </Button>

            </div>

            {detail.paymentTrace.map((p) => (

              <div key={String(p.id)} className="rounded border p-3 text-sm">

                <p>

                  <strong>{vi.orders.ref}:</strong> {String(p.paymentReference)} | <strong>{vi.orders.gateway}:</strong>{' '}

                  {String(p.gateway)}

                </p>

                <p>

                  <strong>{vi.orders.gatewayTx}:</strong> {String(p.gatewayTransactionId ?? '—')} |{' '}

                  <strong>{vi.orders.bankTx}:</strong> {String(p.bankTransactionId ?? '—')}

                </p>

                <p>

                  <strong>{vi.orders.amount}:</strong> {formatVnd(String(p.amount))} | <strong>{vi.orders.paidAt}:</strong>{' '}

                  {p.paidAt ? formatDateTime(String(p.paidAt)) : '—'}

                </p>

                <pre className="mt-2 max-h-40 overflow-auto rounded bg-slate-50 p-2 text-xs">

                  {JSON.stringify(p.gatewayRawResponse, null, 2)}

                </pre>

              </div>

            ))}

          </Card>

        )}



        {detail && tab === 'provider' && (

          <Card className="space-y-4 p-4">

            {isEsimOrder(detail) && detail.esimDelivery ? (
              <EsimAttemptsPanel ops={detail.esimDelivery} />
            ) : detail.providerTrace.length === 0 ? (
              <p className="text-sm text-slate-500">
                Chưa có giao dịch nhà cung cấp. Thường do đơn chưa thanh toán thành công hoặc chưa bắt đầu giao hàng.
              </p>
            ) : (
            detail.providerTrace.map((tx) => {
              const explain = explainProviderAttempt(tx);
              const toneClass =
                explain.tone === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : explain.tone === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-950'
                    : explain.tone === 'danger'
                      ? 'border-red-200 bg-red-50 text-red-950'
                      : 'border-slate-200 bg-slate-50 text-slate-800';

              return (
              <div key={String(tx.id)} className="rounded border p-3 text-sm">

                <p>

                  <strong>{vi.orders.provider}:</strong> {String(tx.providerCode)} | <strong>{vi.orders.requestId}:</strong>{' '}

                  {String(tx.requestId)}

                </p>

                <p>

                  <strong>{vi.orders.attempt}:</strong> {String(tx.attempt)} | <strong>{vi.orders.status}:</strong>{' '}

                  {translateStatus(String(tx.status))} | <strong>{vi.orders.cost}:</strong> {String(tx.cost ?? '—')}

                </p>

                <div className={`mt-3 space-y-1 rounded-lg border px-3 py-2 ${toneClass}`}>
                  <p className="font-semibold">{explain.title}</p>
                  <p>{explain.meaning}</p>
                  <p>
                    <strong>Việc cần làm:</strong> {explain.nextStep}
                  </p>
                  {explain.codes.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-xs">
                      {explain.codes.map((item) => (
                        <li key={`${item.label}:${item.value}`}>
                          <span className="font-medium">{item.label}:</span> {item.value}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {Array.isArray(tx.retryHistory) && tx.retryHistory.length > 0 && (
                  <div className="mt-2 text-xs text-slate-600">
                    <p className="font-medium">Nhật ký gọi NCC</p>
                    {(tx.retryHistory as Array<{ id?: string; createdAt?: string; status?: string; errorMessage?: string | null }>).map((log, index) => (
                      <p key={String(log.id ?? index)}>
                        {log.createdAt ? formatDateTime(String(log.createdAt)) : '—'} · {translateStatus(String(log.status ?? '—'))}
                        {log.errorMessage ? ` · ${log.errorMessage}` : ''}
                      </p>
                    ))}
                  </div>
                )}

                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-slate-500">Dữ liệu gốc NCC</summary>
                  <pre className="mt-2 max-h-48 overflow-auto rounded bg-slate-50 p-2 text-xs">
                    {JSON.stringify(tx.responsePayload, null, 2)}
                  </pre>
                </details>

              </div>
              );
            })
            )}

          </Card>

        )}



        {detail && tab === 'delivery' && detail.delivery && (
          <Card className="space-y-6 p-4">
            {detail.delivery.type === 'ESIM' || isEsimOrder(detail) ? (
              <EsimDeliveryPanel ops={detail.esimDelivery} orderId={params.id} />
            ) : detail.delivery.type === 'CARD' ? (
              <>
                <section className="grid gap-3 md:grid-cols-3 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Product</p>
                    <p className="font-medium">{detail.delivery.productName ?? '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Face value</p>
                    <p className="font-medium">
                      {detail.delivery.faceValue ? formatVnd(detail.delivery.faceValue) : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Quantity</p>
                    <p className="font-medium">{detail.delivery.quantity ?? '—'}</p>
                  </div>
                </section>
                <section className="space-y-4 border-t border-slate-100 pt-6">
                  <h3 className="font-semibold">Cards</h3>
                  <CardDeliveryTools orderId={params.id} items={detail.delivery.items} />
                  {detail.delivery.items.length === 0 ? (
                    <p className="text-sm text-slate-500">Chưa có thẻ được giao</p>
                  ) : (
                    detail.delivery.items.map((card, index) => (
                      <div key={card.id} className="space-y-3 rounded border p-4 text-sm">
                        <p className="font-semibold">Card #{index + 1}</p>
                        <CopyValueRow label="Serial" value={card.serial ?? '—'} />
                        <CardPinField
                          orderId={params.id}
                          cardId={card.cardId ?? card.id}
                          pin={card.pin}
                          pinMasked={card.pinMasked}
                        />
                        <div>
                          <p className="text-xs text-slate-500">Expire</p>
                          <p>{formatExpire(card.expiredAt)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-slate-500">Provider</p>
                          <p>{card.providerName ?? '—'}</p>
                        </div>
                        <div>
                          <p className="text-xs text-slate-500">Delivered at</p>
                          <p>{card.deliveredAt ? formatDateTime(card.deliveredAt) : '—'}</p>
                        </div>
                      </div>
                    ))
                  )}
                </section>
              </>
            ) : (
              <section className="space-y-4">
                <h3 className="font-semibold">
                  {detail.delivery.type === 'DATA' ? 'Nạp data' : 'Nạp cước'}
                </h3>
                {detail.delivery.items.length === 0 ? (
                  <p className="text-sm text-slate-500">Chưa có giao dịch nạp</p>
                ) : (
                  detail.delivery.items.map((item) => (
                    <div key={item.id} className="space-y-2 rounded border p-4 text-sm">
                      <div>
                        <p className="text-xs text-slate-500">Phone number</p>
                        <p className="font-mono">{item.phoneNumber ?? '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Carrier</p>
                        <p>{item.telco ?? '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Package</p>
                        <p>{item.packageName ?? item.productName ?? '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Provider transaction id</p>
                        <p className="font-mono">{item.providerTransactionId ?? '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Completed time</p>
                        <p>{item.deliveredAt ? formatDateTime(item.deliveredAt) : '—'}</p>
                      </div>
                    </div>
                  ))
                )}
              </section>
            )}
            {detail.delivery.type !== 'ESIM' && !isEsimOrder(detail) && (
              <p className="border-t border-slate-100 pt-4 text-xs text-slate-500">
                {vi.orders.emailDelivery}: {detail.cardDelivery.emailDeliveryStatus}
              </p>
            )}
          </Card>
        )}

        {detail && tab === 'journal' && (
          <Card className="space-y-6 p-4">
            <DigitalDeliveryEvidencePanel detail={detail} />
            <section>
              <h3 className="font-semibold">Nhật ký xử lý (chuỗi chứng từ)</h3>
              <p className="mt-1 text-xs text-slate-500">
                Chụp kèm tab Tổng quan (mã PAY / Gateway Tx) khi gửi cổng thanh toán. Dòng dưới chứng minh đã giao
                hàng điện tử theo thời gian thực.
              </p>
              {(detail.fulfillmentTimeline ?? []).length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">Chưa có sự kiện giao hàng</p>
              ) : (
                <ol className="mt-4 space-y-4">
                  {detail.fulfillmentTimeline!.map((event, index) => (
                    <li key={event.id} className="flex gap-3 border-l-2 border-admin-200 pl-4">
                      <span className="mt-0.5 w-5 shrink-0 text-xs font-semibold text-slate-400">
                        {index + 1}.
                      </span>
                      <div>
                        <p className="text-sm font-semibold">{event.message}</p>
                        <p className="font-mono text-xs text-slate-500">
                          {formatFulfillmentEventMeta(event.eventType, event.createdAt)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            {detail.auditTimeline.length > 0 && (
              <section className="border-t border-slate-100 pt-6">
                <h3 className="font-semibold text-slate-700">Nhật ký quản trị</h3>
                <div className="mt-4 space-y-2">
                  {detail.auditTimeline.map((a) => (
                    <div key={String(a.id)} className="border-b py-2 text-sm">
                      <strong>{String(a.action)}</strong> — {formatDateTime(String(a.createdAt))} —{' '}
                      {String(a.actorEmail ?? 'Hệ thống')}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </Card>
        )}

      </div>
      )}

      <Dialog
        open={Boolean(pendingConfirm)}
        onClose={() => {
          if (!actionBusy) setPendingConfirm(null);
        }}
        title={pendingConfirm?.copy.title ?? 'Xác nhận thao tác'}
        description={
          pendingConfirm
            ? `${pendingConfirm.copy.danger ? 'Thao tác nhạy cảm · ' : ''}Đơn ${detail?.overview.orderCode ?? ''}`
            : undefined
        }
        closeOnOverlayClick={!actionBusy}
        footer={(
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={actionBusy}
              onClick={() => setPendingConfirm(null)}
            >
              Hủy
            </Button>
            <Button
              size="sm"
              variant={pendingConfirm?.copy.danger ? 'danger' : undefined}
              disabled={actionBusy || !pendingConfirm}
              onClick={() => void confirmPendingAction()}
            >
              {actionBusy ? 'Đang xử lý…' : (pendingConfirm?.copy.confirmLabel ?? 'Xác nhận')}
            </Button>
          </>
        )}
      >
        {pendingConfirm ? (
          <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
            {pendingConfirm.copy.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
      </Dialog>
    </RequirePermission>
  );
}

function DigitalDeliveryEvidencePanel({ detail }: { detail: AdminOrderDetail }) {
  const evidence = buildDigitalDeliveryEvidence(detail);
  const delivered =
    evidence.fulfillmentStatus === 'COMPLETED' || Boolean(evidence.deliveredAtLabel);

  return (
    <section className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
      <h3 className="font-semibold text-emerald-950">Chứng từ giao hàng điện tử</h3>
      <p className="mt-1 text-sm text-emerald-950/90">{evidence.nonRefundableNote}</p>
      <dl className="mt-3 grid gap-2 text-sm md:grid-cols-2">
        <div>
          <dt className="text-xs text-slate-500">Mã đơn</dt>
          <dd className="font-mono text-xs">{evidence.orderCode}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Loại hàng</dt>
          <dd className="text-xs">{evidence.goodsKindLabel}</dd>
        </div>
        <div className="md:col-span-2">
          <dt className="text-xs text-slate-500">Sản phẩm đã giao</dt>
          <dd className="text-xs">{evidence.productSummary}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Trạng thái</dt>
          <dd className="text-xs">
            {translateStatus(evidence.paymentStatus)} / {translateStatus(evidence.fulfillmentStatus)}
            {delivered ? ' · Đã giao' : ''}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Email giao thẻ</dt>
          <dd className="font-mono text-xs">{evidence.emailDeliveryStatus ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Thời điểm hoàn tất giao</dt>
          <dd className="text-xs">{evidence.deliveredAtLabel ?? '—'}</dd>
        </div>
      </dl>
    </section>
  );
}

type EsimOps = NonNullable<AdminOrderDetail['esimDelivery']>;

function EsimOpsSummary({ ops }: { ops: EsimOps }) {
  return (
    <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-4 text-sm">
      <h3 className="font-semibold text-indigo-950">Đơn hàng eSIM</h3>
      <p className="mt-1 text-xs text-indigo-800">
        Đơn này không đi luồng thẻ. Không đổi NCC, không PIN, không MegaPay MMS.
      </p>
      <dl className="mt-3 grid gap-2 md:grid-cols-2">
        <div>
          <dt className="text-slate-500">Mã gói NCC</dt>
          <dd className="font-mono text-xs break-all">{ops.providerProductCode ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Mã đơn NCC</dt>
          <dd className="font-mono text-xs">{ops.airaloOrderId ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Nhà cung cấp / chế độ</dt>
          <dd>
            {ops.providerName ?? '—'} · {ops.providerMode ?? '—'}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Mã cài eSIM</dt>
          <dd>{ops.profilePresent ? ops.installSecretMasked : 'Chưa có — cần đọc lại đơn NCC'}</dd>
        </div>
      </dl>
    </div>
  );
}

function EsimDeliveryPanel({ ops, orderId }: { ops?: EsimOps; orderId: string }) {
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  if (!ops?.present) {
    return (
      <p className="text-sm text-slate-500">
        Chưa có hồ sơ eSIM. Nếu đơn đã thanh toán, bấm «Đọc lại đơn nhà cung cấp» để lấy mã cài từ đơn đã tạo.
      </p>
    );
  }
  return (
    <section className="space-y-4 text-sm">
      <h3 className="font-semibold">Giao eSIM</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-xs text-slate-500">Tên gói</p>
          <p className="font-medium">{ops.packageTitle ?? '—'}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Mã gói NCC</p>
          <p className="font-mono text-xs break-all">{ops.providerProductCode ?? '—'}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Mã đơn NCC</p>
          <p className="font-mono">{ops.airaloOrderId ?? '—'}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Trạng thái hồ sơ</p>
          <p>{ops.profilePresent ? 'Đã lưu mã cài' : 'Chưa có mã cài'}</p>
        </div>
      </div>
      <div className="rounded border p-4">
        <CopyValueRow label="Mã cài (đã che)" value={revealed ?? ops.installSecretMasked ?? '—'} />
        {ops.canRevealInstallSecret ? (
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            disabled={revealing}
            onClick={() => {
              if (revealed) {
                setRevealed(null);
                setRevealError(null);
                return;
              }
              setRevealing(true);
              setRevealError(null);
              void adminApi
                .revealEsimInstallSecret(orderId)
                .then((payload) => setRevealed(payload.installSecret))
                .catch((err) => {
                  setRevealError(err instanceof ApiClientError ? err.message : 'Không mở được mã cài');
                })
                .finally(() => setRevealing(false));
            }}
          >
            {revealing ? 'Đang mở…' : revealed ? 'Ẩn mã' : 'Hiện mã cài'}
          </Button>
        ) : null}
        {revealError ? <p className="mt-2 text-xs text-red-600">{revealError}</p> : null}
        {!ops.profilePresent && (
          <p className="mt-2 text-xs text-amber-800">
            Nhà cung cấp đã nhận đơn nhưng chưa đọc được mã cài. Dùng «Đọc lại đơn nhà cung cấp».
          </p>
        )}
      </div>
    </section>
  );
}

function EsimAttemptsPanel({ ops }: { ops: EsimOps }) {
  const attempts = ops.attempts;
  if (attempts.length === 0) {
    return <p className="text-sm text-slate-500">Chưa có lần gọi nhà cung cấp.</p>;
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Nhật ký tạo đơn / đọc lại NCC. Đọc lại chỉ lấy mã cài từ đơn đã tạo, không tạo eSIM mới.
      </p>
      {attempts.map((attempt) => (
        <div key={attempt.id} className="rounded border p-3 text-sm">
          <p>
            <strong>{attempt.operation}</strong> · {attempt.outcome}
            {attempt.providerStatus ? ` · ${attempt.providerStatus}` : ''}
          </p>
          <p className="font-mono text-xs">
            ref {attempt.providerReference ?? '—'} · {formatDateTime(attempt.createdAt)}
          </p>
          {attempt.errorMessage && <p className="mt-1 text-xs text-amber-800">{attempt.errorMessage}</p>}
        </div>
      ))}
    </div>
  );
}
