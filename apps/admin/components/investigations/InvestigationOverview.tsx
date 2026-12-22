'use client';

import { useEffect, useState } from 'react';
import { Card, ErrorMessage, StatCard } from '@/components/ui/Display';
import { Select } from '@/components/ui/Form';
import { formatVnd } from '@/lib/utils';
import { adminApi, ApiClientError } from '@/services/api-client';
import type { InvestigationCount, InvestigationStats } from '@/types/investigation';

const RANGES = [
  { days: 7, label: '7 ngày' },
  { days: 30, label: '30 ngày' },
  { days: 90, label: '90 ngày' },
  { days: 365, label: '12 tháng' },
  { days: 0, label: 'Toàn bộ' },
];

const STATUS_LABEL: Record<string, string> = {
  OPEN: 'Đang xử lý',
  WAITING_DOCUMENTS: 'Chờ tài liệu',
  READY_FOR_SEND: 'Sẵn sàng gửi',
  SENT: 'Đã gửi',
  WAITING_RESPONSE: 'Chờ phản hồi',
};
const CHANNEL_LABEL: Record<string, string> = { MEGAPAY: 'MegaPay', BANK_TRANSFER: 'CK ngân hàng' };
const TYPE_LABEL: Record<string, string> = {
  CHARGEBACK: 'Chargeback',
  TRANSACTION_QUERY: 'Tra soát giao dịch',
  FRAUD_CHECK: 'Khiếu nại gian lận',
  OTHER: 'Khác',
};
const OUTCOME_LABEL: Record<string, string> = {
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  WITHDRAWN: 'Rút yêu cầu',
  OTHER: 'Khác',
  NONE: 'Chưa ghi',
};

function pctText(v: number | null) {
  return v == null ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`;
}

function Breakdown({
  title,
  rows,
  labels,
}: {
  title: string;
  rows: InvestigationCount[];
  labels: Record<string, string>;
}) {
  return (
    <div className="min-w-[160px] flex-1">
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">{title}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-400">—</p>
      ) : (
        <ul className="space-y-0.5 text-sm text-slate-700">
          {rows.map((r) => (
            <li key={r.key} className="flex justify-between gap-3">
              <span>{labels[r.key] ?? r.key}</span>
              <span className="font-medium tabular-nums">{r.count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function InvestigationOverview({ refreshKey }: { refreshKey?: number }) {
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<InvestigationStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    adminApi
      .getInvestigationStats(days)
      .then((s) => {
        if (!cancelled) setStats(s);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiClientError ? e.message : 'Không tải được tổng quan');
      });
    return () => {
      cancelled = true;
    };
  }, [days, refreshKey]);

  const rate = stats?.complaints.orderRatePercent ?? null;
  const rateTone = rate == null ? 'default' : rate >= 1 ? 'danger' : rate >= 0.3 ? 'warning' : 'accent';

  return (
    <Card className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-slate-800">Tổng quan khiếu nại / tra soát</p>
          <p className="text-xs text-slate-500">
            Tỉ lệ = số đơn bị khiếu nại (hồ sơ tạo trong kỳ, không tính nháp/đã hủy) ÷ số đơn thanh
            toán thành công trong kỳ.
          </p>
        </div>
        <Select value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
          {RANGES.map((r) => (
            <option key={r.days} value={r.days}>
              {r.label}
            </option>
          ))}
        </Select>
      </div>

      {error ? <ErrorMessage message={error} /> : null}

      {!stats && !error ? <p className="text-sm text-slate-500">Đang tải…</p> : null}

      {stats ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Tỉ lệ khiếu nại (theo đơn)"
              value={pctText(rate)}
              tone={rateTone}
              hint={`Theo giá trị: ${pctText(stats.complaints.amountRatePercent)}`}
            />
            <StatCard
              label="Đơn thanh toán thành công"
              value={stats.paid.orders.toLocaleString('vi-VN')}
              hint={formatVnd(stats.paid.amount)}
            />
            <StatCard
              label="Đơn bị khiếu nại"
              value={stats.complaints.orders.toLocaleString('vi-VN')}
              tone={stats.complaints.orders > 0 ? 'warning' : 'default'}
              hint={`${stats.complaints.cases} hồ sơ · ${formatVnd(stats.complaints.amount)}`}
            />
            <StatCard
              label="Hồ sơ đang xử lý"
              value={stats.workload.active}
              tone={stats.workload.overdue > 0 ? 'danger' : 'default'}
              hint={`Quá hạn: ${stats.workload.overdue} · Sắp đến hạn (3 ngày): ${stats.workload.dueWithin3Days}`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Đã hoàn tất (trong kỳ)"
              value={stats.resolution.completedCases}
              hint={
                stats.resolution.avgResolutionDays != null
                  ? `TB xử lý: ${stats.resolution.avgResolutionDays} ngày`
                  : 'Chưa có dữ liệu thời gian xử lý'
              }
            />
            <StatCard label="Hồ sơ nháp" value={stats.complaints.draftCases} hint="Chưa mở, không tính vào tỉ lệ" />
            <StatCard label="Hồ sơ đã hủy" value={stats.complaints.cancelledCases} hint="Không tính vào tỉ lệ" />
            {stats.complaints.byGateway.map((g) => (
              <StatCard
                key={g.key}
                label={`Cổng ${g.key}`}
                value={pctText(g.ratePercent)}
                hint={`${g.complaintOrders} khiếu nại / ${g.paidOrders.toLocaleString('vi-VN')} đơn`}
              />
            ))}
          </div>

          <div className="flex flex-wrap gap-6 border-t border-slate-100 pt-3">
            <Breakdown title="Đang xử lý theo trạng thái" rows={stats.workload.byStatus} labels={STATUS_LABEL} />
            <Breakdown title="Theo kênh" rows={stats.complaints.byChannel} labels={CHANNEL_LABEL} />
            <Breakdown title="Theo loại yêu cầu" rows={stats.complaints.byRequestType} labels={TYPE_LABEL} />
            <Breakdown title="Kết quả hồ sơ đã hoàn tất" rows={stats.complaints.byOutcome} labels={OUTCOME_LABEL} />
          </div>
        </>
      ) : null}
    </Card>
  );
}
