'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { RequireAnyPermission } from '@/components/layout/AdminShell';
import { Badge, Card, ErrorMessage, statusTone } from '@/components/ui/Display';
import { Button, Input, Select, Textarea } from '@/components/ui/Form';
import { PageHeader } from '@/components/ui/PageHeader';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/Table';
import { useAuth } from '@/hooks/useAuth';
import {
  buildMegapayEpayRequestBody,
  MEGAPAY_EPAY_DEFAULT_REASON,
} from '@/lib/investigation-templates';
import { vi } from '@/lib/i18n/vi';
import { formatDateTime, formatVnd } from '@/lib/utils';
import { adminApi, ApiClientError } from '@/services/api-client';
import type { InvestigationCaseDetail } from '@/types/investigation';

const READ_PERMS = [
  'investigation.read',
  'investigation.write',
  'investigation.export',
  'investigation.send',
] as const;

export default function InvestigationDetailPage() {
  return (
    <RequireAnyPermission permissions={[...READ_PERMS]}>
      <DetailClient />
    </RequireAnyPermission>
  );
}

function DetailClient() {
  const params = useParams<{ code: string }>();
  const code = params.code;
  const router = useRouter();
  const { can } = useAuth();
  const [data, setData] = useState<InvestigationCaseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({
    counterpartyName: '',
    counterpartyRequestCode: '',
    counterpartyRequestBody: '',
    reason: '',
    channel: 'MEGAPAY' as 'MEGAPAY' | 'BANK_TRANSFER',
    bankName: '',
    bankFtRef: '',
  });
  const [sendForm, setSendForm] = useState({ recipient: 'MegaPay Ops', note: '', versionId: '' });
  const [bankEvidenceJson, setBankEvidenceJson] = useState('{\n  "ft": "",\n  "memo": "",\n  "amount": ""\n}');
  const [completeOutcome, setCompleteOutcome] = useState('ACCEPTED');

  const load = useCallback(async () => {
    setError(null);
    try {
      const row = await adminApi.getInvestigation(code);
      setData(row);
      setDraft({
        counterpartyName: row.counterpartyName,
        counterpartyRequestCode: row.counterpartyRequestCode,
        counterpartyRequestBody: row.counterpartyRequestBody,
        reason: row.reason,
        channel: row.channel,
        bankName: row.bankName,
        bankFtRef: row.bankFtRef ?? '',
      });
      const latest = row.reportVersions[0];
      if (latest) setSendForm((s) => ({ ...s, versionId: latest.id }));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : vi.app.requestFailed);
    }
  }, [code]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : vi.app.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) {
    return <p className="p-4 text-sm text-slate-500">{vi.app.loading}</p>;
  }

  const primary = data?.caseOrders[0];
  const fields = data?.reconcileFields?.length
    ? data.reconcileFields
    : primary?.reconcileFields ?? [];
  const showBank = data?.channel === 'BANK_TRANSFER';

  return (
    <div className="space-y-4">
      <PageHeader
        title={data?.code ?? code}
        subtitle="Tra soát MegaPay-first · snapshot bất biến sau khi mở · PDF ≠ đã gửi"
        actions={
          <Link href="/investigations" className="text-sm text-sky-700 hover:underline">
            ← Danh sách
          </Link>
        }
      />

      {error ? <ErrorMessage message={error} /> : null}

      {data ? (
        <>
          <Card className="flex flex-wrap items-center gap-3 p-4">
            <Badge tone={statusTone(data.status)} status={data.status} />
            <span className="text-sm text-slate-600">
              {data.channel === 'BANK_TRANSFER' ? 'CK ngân hàng' : 'MegaPay'}
            </span>
            {data.outcome ? <span className="text-sm">Outcome: {data.outcome}</span> : null}
            {primary ? (
              <Link className="text-sm text-sky-700 hover:underline" href={`/orders/${primary.order.id}`}>
                Đơn {primary.order.orderCode}
              </Link>
            ) : null}
          </Card>

          {data.status === 'DRAFT' && can('investigation.write') ? (
            <Card className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">Nháp — chỉnh trước khi khóa</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Lý do + nội dung yêu cầu dùng mẫu EPAY cố định (đã điền sẵn). Chỉ cần bổ sung
                    mã yêu cầu đối tác nếu có, rồi khóa hồ sơ.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    const pay = data.caseOrders[0]?.payment;
                    const ord = data.caseOrders[0]?.order;
                    setDraft((d) => ({
                      ...d,
                      channel: 'MEGAPAY',
                      counterpartyName: d.counterpartyName?.trim()
                        ? d.counterpartyName
                        : 'MegaPay / EPAY',
                      reason: MEGAPAY_EPAY_DEFAULT_REASON,
                      counterpartyRequestBody: buildMegapayEpayRequestBody({
                        merchantTrxId:
                          (pay as { merchantTrxId?: string | null } | undefined)?.merchantTrxId ??
                          pay?.paymentReference,
                        transactionId:
                          (pay as { megapayTransactionId?: string | null } | undefined)
                            ?.megapayTransactionId ?? pay?.gatewayTransactionId,
                        orderCode: ord?.orderCode,
                        amount: pay?.amount,
                        currency: pay?.currency ?? 'VND',
                      }),
                    }));
                  }}
                >
                  Điền mẫu EPAY
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">
                  Kênh
                  <Select
                    value={draft.channel}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        channel: e.target.value as 'MEGAPAY' | 'BANK_TRANSFER',
                      }))
                    }
                  >
                    <option value="MEGAPAY">MegaPay</option>
                    <option value="BANK_TRANSFER">CK ngân hàng</option>
                  </Select>
                </label>
                <label className="text-sm">
                  Đối tác
                  <Input
                    value={draft.counterpartyName}
                    onChange={(e) => setDraft((d) => ({ ...d, counterpartyName: e.target.value }))}
                  />
                </label>
                <label className="text-sm">
                  Mã yêu cầu (tuỳ chọn)
                  <Input
                    value={draft.counterpartyRequestCode}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, counterpartyRequestCode: e.target.value }))
                    }
                    placeholder="Mã ticket EPAY / NH nếu có"
                  />
                </label>
                <label className="text-sm">
                  Lý do (mẫu cố định)
                  <Input
                    value={draft.reason}
                    onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))}
                  />
                </label>
                {draft.channel === 'BANK_TRANSFER' ? (
                  <>
                    <label className="text-sm">
                      Ngân hàng
                      <Input
                        value={draft.bankName}
                        onChange={(e) => setDraft((d) => ({ ...d, bankName: e.target.value }))}
                      />
                    </label>
                    <label className="text-sm">
                      FT / số bút toán
                      <Input
                        value={draft.bankFtRef}
                        onChange={(e) => setDraft((d) => ({ ...d, bankFtRef: e.target.value }))}
                      />
                    </label>
                  </>
                ) : null}
              </div>
              <label className="block text-sm">
                Nội dung yêu cầu (mẫu EPAY + mã GD)
                <Textarea
                  rows={7}
                  value={draft.counterpartyRequestBody}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, counterpartyRequestBody: e.target.value }))
                  }
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      adminApi.patchInvestigationDraft(data.code, {
                        ...draft,
                        bankFtRef: draft.bankFtRef || null,
                      }),
                    )
                  }
                >
                  Lưu nháp
                </Button>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await adminApi.patchInvestigationDraft(data.code, {
                        ...draft,
                        bankFtRef: draft.bankFtRef || null,
                      });
                      await adminApi.openInvestigation(data.code);
                    })
                  }
                >
                  Khóa & mở hồ sơ
                </Button>
              </div>
            </Card>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="space-y-2 p-4 text-sm">
              <p className="font-medium">Đơn / thanh toán</p>
              {primary ? (
                <>
                  <p>
                    Đơn:{' '}
                    <Link className="text-sky-700 hover:underline" href={`/orders/${primary.order.id}`}>
                      {primary.order.orderCode}
                    </Link>
                  </p>
                  <p>
                    Payment: {primary.order.paymentStatus} · Fulfill:{' '}
                    {primary.order.fulfillmentStatus}
                  </p>
                  <p>
                    Merchant trx Id:{' '}
                    {(primary.payment as { merchantTrxId?: string | null }).merchantTrxId ??
                      primary.payment.paymentReference}
                  </p>
                  <p>
                    Transaction ID:{' '}
                    {(primary.payment as { megapayTransactionId?: string | null })
                      .megapayTransactionId ??
                      primary.payment.gatewayTransactionId ??
                      '—'}
                  </p>
                  <p>
                    Số tiền: {formatVnd(primary.payment.amount)} {primary.payment.currency ?? 'VND'}
                  </p>
                  <p>Payment status: {primary.payment.status}</p>
                </>
              ) : (
                <p>—</p>
              )}
            </Card>

            <Card className="space-y-2 p-4 text-sm">
              <p className="font-medium">Yêu cầu đối tác</p>
              <p>Đối tác: {data.counterpartyName || '—'}</p>
              <p>Mã YC: {data.counterpartyRequestCode || '—'}</p>
              <p>Lý do: {data.reason || '—'}</p>
              {data.bankName ? <p>NH: {data.bankName}</p> : null}
              {data.bankFtRef ? <p>FT: {data.bankFtRef}</p> : null}
              <pre className="max-h-40 overflow-auto rounded bg-slate-50 p-2 text-xs whitespace-pre-wrap">
                {data.counterpartyRequestBody || '—'}
              </pre>
            </Card>
          </div>

          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {showBank ? 'Đối chiếu CardOn · Cổng · Sao kê NH' : 'Đối chiếu CardOn · MegaPay'}
              </p>
              {can('investigation.write') && data.status !== 'DRAFT' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(() => adminApi.recomputeInvestigationReconcile(data.code))
                  }
                >
                  Làm mới đối chiếu
                </Button>
              ) : null}
            </div>
            <Table>
              <THead>
                <TR>
                  <TH>Trường</TH>
                  <TH>CardOn</TH>
                  <TH>{showBank ? 'Cổng' : 'MegaPay'}</TH>
                  {showBank ? <TH>NH</TH> : null}
                  <TH>TT</TH>
                </TR>
              </THead>
              <TBody>
                {fields.map((f) => (
                  <TR key={f.id || f.fieldKey}>
                    <TD className="font-mono text-xs">{f.fieldKey}</TD>
                    <TD className="text-xs">{f.cardonValue ?? '—'}</TD>
                    <TD className="text-xs">{f.gatewayValue ?? 'N/A'}</TD>
                    {showBank ? <TD className="text-xs">{f.bankValue ?? '—'}</TD> : null}
                    <TD>
                      <Badge tone={statusTone(f.status)} status={f.status} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>

          {can('investigation.write') && data.status !== 'DRAFT' ? (
            <Card className="space-y-3 p-4">
              <p className="font-medium">Bằng chứng sao kê / gateway (C)</p>
              <Textarea
                rows={5}
                value={bankEvidenceJson}
                onChange={(e) => setBankEvidenceJson(e.target.value)}
              />
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void run(() => {
                    let raw: Record<string, unknown>;
                    try {
                      raw = JSON.parse(bankEvidenceJson) as Record<string, unknown>;
                    } catch {
                      throw new ApiClientError('JSON bằng chứng không hợp lệ', 400);
                    }
                    return adminApi.addInvestigationBankEvidence(data.code, {
                      kind: showBank ? 'BANK_STATEMENT' : 'GATEWAY_CAPTURE',
                      rawPayload: raw,
                      sourceLabel: showBank ? 'Bank statement paste' : 'Gateway capture paste',
                      normalized: raw,
                    });
                  })
                }
              >
                Thêm bằng chứng
              </Button>
              {primary?.bankEvidence?.length ? (
                <ul className="text-xs text-slate-600">
                  {primary.bankEvidence.map((e) => (
                    <li key={e.id}>
                      {e.kind} · {e.sourceLabel} · {formatDateTime(e.collectedAt)} ·{' '}
                      {e.rawChecksum?.slice(0, 12)}…
                    </li>
                  ))}
                </ul>
              ) : null}
            </Card>
          ) : null}

          <Card className="space-y-3 p-4">
            <p className="font-medium">PDF & gửi đối tác</p>
            <div className="flex flex-wrap gap-2">
              {can('investigation.export') && data.status !== 'DRAFT' ? (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const res = await adminApi.createInvestigationReport(data.code, {
                        kind: showBank ? 'BANK_REPORT' : 'GATEWAY_REPORT',
                      });
                      await adminApi.downloadInvestigationReport(
                        data.code,
                        res.version.id,
                        `${data.code}-v${res.version.versionNo}.pdf`,
                      );
                    })
                  }
                >
                  Tạo PDF & tải
                </Button>
              ) : null}
              {data.status !== 'DRAFT' && can('investigation.write') ? (
                <>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        adminApi.transitionInvestigation(data.code, {
                          toStatus: 'READY_FOR_SEND',
                        }),
                      )
                    }
                  >
                    Sẵn sàng gửi
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        adminApi.transitionInvestigation(data.code, {
                          toStatus: 'WAITING_DOCUMENTS',
                          note: 'Need more documents',
                        }),
                      )
                    }
                  >
                    Chờ bổ sung HS
                  </Button>
                </>
              ) : null}
            </div>

            {data.reportVersions.length ? (
              <ul className="space-y-1 text-sm">
                {data.reportVersions.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-2">
                    <span>
                      V{v.versionNo} · {v.kind} · {formatDateTime(v.createdAt)}
                    </span>
                    {can('investigation.export') ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void adminApi.downloadInvestigationReport(
                            data.code,
                            v.id,
                            `${data.code}-v${v.versionNo}.pdf`,
                          )
                        }
                      >
                        Tải
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Chưa có bản PDF</p>
            )}

            {can('investigation.send') && data.reportVersions.length ? (
              <div className="grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-3">
                <Select
                  value={sendForm.versionId}
                  onChange={(e) => setSendForm((s) => ({ ...s, versionId: e.target.value }))}
                >
                  {data.reportVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      V{v.versionNo}
                    </option>
                  ))}
                </Select>
                <Input
                  placeholder="Người nhận"
                  value={sendForm.recipient}
                  onChange={(e) => setSendForm((s) => ({ ...s, recipient: e.target.value }))}
                />
                <Button
                  disabled={busy || !sendForm.versionId}
                  onClick={() =>
                    void run(() =>
                      adminApi.recordInvestigationSend(data.code, {
                        versionId: sendForm.versionId,
                        recipient: sendForm.recipient,
                        note: sendForm.note || undefined,
                      }),
                    )
                  }
                >
                  Ghi nhận đã gửi
                </Button>
              </div>
            ) : null}

            {data.sendRecords.length ? (
              <ul className="text-xs text-slate-600">
                {data.sendRecords.map((s) => (
                  <li key={s.id}>
                    Đã gửi {formatDateTime(s.sentAt)} → {s.recipient}
                    {s.note ? ` · ${s.note}` : ''}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          {can('investigation.write') ? (
            <Card className="space-y-3 p-4">
              <p className="text-sm text-slate-600">
                <strong>Hủy</strong> = đóng hồ sơ (giữ lịch sử, status CANCELLED).{' '}
                <strong>Xóa</strong> = xóa hẳn khỏi DB (chỉ DRAFT hoặc đã Hủy).
              </p>
              <div className="flex flex-wrap items-end gap-2">
                {data.status !== 'COMPLETED' && data.status !== 'CANCELLED' ? (
                  <>
                    <label className="text-sm">
                      Kết thúc
                      <Select
                        value={completeOutcome}
                        onChange={(e) => setCompleteOutcome(e.target.value)}
                      >
                        <option value="ACCEPTED">ACCEPTED</option>
                        <option value="REJECTED">REJECTED</option>
                        <option value="WITHDRAWN">WITHDRAWN</option>
                        <option value="OTHER">OTHER</option>
                      </Select>
                    </label>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          adminApi.completeInvestigation(data.code, {
                            outcome: completeOutcome,
                          }),
                        )
                      }
                    >
                      Đóng hồ sơ
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        if (
                          !window.confirm(
                            'Hủy hồ sơ này? Hồ sơ chuyển CANCELLED và vẫn giữ lịch sử/PDF.',
                          )
                        ) {
                          return;
                        }
                        void run(() =>
                          adminApi.cancelInvestigation(data.code, {
                            note: 'Cancelled from UI',
                          }),
                        );
                      }}
                    >
                      Hủy hồ sơ
                    </Button>
                  </>
                ) : null}
                {(data.status === 'DRAFT' || data.status === 'CANCELLED') && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Xóa hẳn ${data.code}? Thao tác không hoàn tác.`,
                        )
                      ) {
                        return;
                      }
                      setBusy(true);
                      setError(null);
                      void adminApi
                        .deleteInvestigation(data.code)
                        .then(() => router.push('/investigations'))
                        .catch((e) => {
                          setError(
                            e instanceof ApiClientError ? e.message : vi.app.requestFailed,
                          );
                        })
                        .finally(() => setBusy(false));
                    }}
                  >
                    Xóa hồ sơ
                  </Button>
                )}
              </div>
            </Card>
          ) : null}

          <Card className="space-y-2 p-4">
            <p className="font-medium">Timeline</p>
            <ul className="space-y-1 text-xs text-slate-600">
              {data.statusEvents.map((ev) => (
                <li key={ev.id}>
                  {formatDateTime(ev.createdAt)} · {ev.fromStatus ?? '∅'} → {ev.toStatus}
                  {ev.note ? ` · ${ev.note}` : ''}
                </li>
              ))}
            </ul>
          </Card>
        </>
      ) : null}
    </div>
  );
}
