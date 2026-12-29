'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RequireRole } from '@/components/layout/AdminShell';
import { Card, ErrorMessage } from '@/components/ui/Display';
import { Button, Input, Label, Select } from '@/components/ui/Form';
import { vi } from '@/lib/i18n/vi';
import { ApiClientError, einvoiceAdminApi } from '@/services/api-client';
import {
  EINVOICE_LINES,
  EINVOICE_LINE_LABELS,
  type DraftFlowResult,
  type EInvoiceLine,
  type EInvoiceLineConfig,
  type EInvoiceSettings,
} from '@/types/einvoice';

const VAT_OPTIONS = [0, 5, 8, 10];

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** datetime-local value in Vietnam time. */
function toVnInput(iso: string | null): string {
  return iso ? new Date(Date.parse(iso) + VN_OFFSET_MS).toISOString().slice(0, 16) : '';
}

function fromVnInput(value: string): string {
  return value ? new Date(`${value}:00+07:00`).toISOString() : '';
}

function errorText(err: unknown) {
  return err instanceof ApiClientError ? err.message : vi.app.requestFailed;
}

export default function EInvoiceSettingsPage() {
  const [form, setForm] = useState<EInvoiceSettings | null>(null);
  const [clientSecret, setClientSecret] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState<Record<string, unknown> | null>(null);
  const [flowResult, setFlowResult] = useState<DraftFlowResult | null>(null);
  const [startInput, setStartInput] = useState('');
  const [wasLive, setWasLive] = useState(false);

  useEffect(() => {
    einvoiceAdminApi
      .getSettings()
      .then((settings) => {
        setForm(settings);
        setWasLive(settings.enabled && !settings.dryRun);
        setStartInput(toVnInput(settings.startFrom));
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  function patch<K extends keyof EInvoiceSettings>(key: K, value: EInvoiceSettings[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function patchLine(line: EInvoiceLine, value: Partial<EInvoiceLineConfig>) {
    setForm((prev) =>
      prev ? { ...prev, lines: { ...prev.lines, [line]: { ...prev.lines[line], ...value } } } : prev,
    );
  }

  async function save() {
    if (!form) return;
    if (form.issueMode === 'PUBLISH' && !form.invTemplateNo.trim()) {
      setError('Phát hành thật cần mẫu số InvTemplateNo (thường là 1). Giữ chế độ chỉ tạo nháp.');
      return;
    }
    if (form.issueMode === 'PUBLISH' && !window.confirm('Chế độ PHÁT HÀNH LUÔN: hóa đơn gửi sang MISA sẽ được ký và phát hành (có giá trị pháp lý). Tiếp tục lưu?')) {
      return;
    }
    const startChanged = startInput !== toVnInput(form.startFrom);
    const nextStart = fromVnInput(startInput);
    if (
      startChanged &&
      nextStart &&
      Date.parse(nextStart) < Date.now() - 60 * 60 * 1000 &&
      !window.confirm('Mốc bắt đầu nằm trong quá khứ: các đơn tạo từ mốc đó sẽ được xuất hóa đơn bù. Tiếp tục?')
    ) {
      return;
    }
    const goingLive = form.enabled && !form.dryRun && !wasLive;
    if (
      goingLive &&
      !startChanged &&
      form.startFrom &&
      Date.parse(form.startFrom) < Date.now() - 60 * 60 * 1000 &&
      !window.confirm(
        `Mốc bắt đầu đang là ${new Date(form.startFrom).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}. ` +
          'Các đơn tạo từ mốc đó, kể cả hóa đơn Chạy thử, sẽ được gửi sang MISA. ' +
          'Bấm Hủy để đổi mốc bắt đầu, hoặc OK để giữ mốc này.',
      )
    ) {
      return;
    }
    if (form.enabled && !form.dryRun && form.issueMode === 'PUBLISH' && !window.confirm('Bật phát hành THẬT: MISA sẽ xuất hóa đơn có giá trị pháp lý cho các đơn từ mốc bắt đầu, gồm cả hóa đơn đang ở trạng thái Chạy thử. Tiếp tục?')) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await einvoiceAdminApi.updateSettings({
        enabled: form.enabled,
        dryRun: form.dryRun,
        issueMode: form.issueMode,
        baseUrl: form.baseUrl,
        clientId: form.clientId,
        taxCode: form.taxCode,
        username: form.username,
        signType: form.signType,
        invSeries: form.invSeries,
        invTemplateNo: form.invTemplateNo,
        sendEmail: form.sendEmail,
        showOrderCode: form.showOrderCode !== false,
        ...(startChanged ? { startFrom: nextStart } : {}),
        buyerFullName: form.buyerFullName,
        paymentMethodName: form.paymentMethodName,
        lines: form.lines,
        ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
        ...(password ? { password } : {}),
      });
      setForm(next);
      setWasLive(next.enabled && !next.dryRun);
      setStartInput(toVnInput(next.startFrom));
      setClientSecret('');
      setPassword('');
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function runDraftFlow() {
    setBusy(true);
    setError(null);
    setFlowResult(null);
    try {
      setFlowResult(await einvoiceAdminApi.testDraftFlow());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function testConnection() {
    setBusy(true);
    setError(null);
    setTestResult(null);
    try {
      setTestResult(await einvoiceAdminApi.testConnection());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!form) {
    return error ? <ErrorMessage message={error} /> : <p className="text-slate-500">{vi.app.loading}</p>;
  }

  const disabledLines = EINVOICE_LINES.filter((line) => !form.lines[line].enabled);

  const mode = !form.enabled
    ? 'Tắt'
    : form.dryRun
      ? 'Chạy thử (không gửi MISA)'
      : form.issueMode === 'PUBLISH'
        ? 'Phát hành thật'
        : 'Chỉ tạo nháp trên MISA (chưa phát hành)';

  return (
    <RequireRole role="SUPER_ADMIN">
      <div className="space-y-6">
        {error && <ErrorMessage message={error} />}
        {saved && <p className="text-sm text-emerald-600">{vi.app.saved}</p>}

        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Trạng thái</h2>
            <Link href="/finance/einvoice" className="text-sm font-semibold text-admin-700 hover:underline">
              Xem danh sách hóa đơn →
            </Link>
          </div>
          <p
            className={
              form.enabled && !form.dryRun && form.issueMode === 'PUBLISH'
                ? 'rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900'
                : 'rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900'
            }
          >
            Chế độ hiện tại: <b>{mode}</b>
            {form.startFrom && (
              <> · Chỉ xuất cho đơn tạo từ {new Date(form.startFrom).toLocaleString('vi-VN')} (không xuất bù đơn cũ)</>
            )}
          </p>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.enabled}
              onChange={(e) => patch('enabled', e.target.checked)}
            />
            <span>
              Bật tự động xuất hóa đơn sau khi giao hàng thành công
              <span className="mt-0.5 block text-xs text-slate-500">
                Đồng thời hiện/ẩn ô «Xuất hóa đơn điện tử cho doanh nghiệp» trên trang thanh toán.
              </span>
            </span>
          </label>
          <div>
            <Label>Mốc bắt đầu xuất hóa đơn (giờ Việt Nam)</Label>
            <Input
              type="datetime-local"
              className="mt-1 max-w-xs"
              aria-label="Mốc bắt đầu xuất hóa đơn"
              value={startInput}
              onChange={(e) => setStartInput(e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-500">
              Chỉ xuất cho đơn tạo từ thời điểm này. Có thể hẹn trước (vd 01/01/2027 00:00): hệ thống chờ đến giờ đó mới
              chạy và mới hiện ô lấy hóa đơn. Để trống thì lấy lúc bật.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.dryRun} onChange={(e) => patch('dryRun', e.target.checked)} />
            <span>
              Chạy thử nội bộ (dry run): chỉ lưu dữ liệu hóa đơn trong hệ thống, <b>không</b> gửi gì sang MISA — kể cả
              bản nháp. <b>Bỏ tích</b> ô này để hệ thống tự tạo nháp trên MISA (muốn thử nhanh: dùng nút «Chạy thử luồng»
              bên dưới). Khi bỏ tích, các hóa đơn Chạy thử từ mốc bắt đầu sẽ được gửi sang MISA.
            </span>
          </label>
          <div>
            <Label>Cách xuất hóa đơn khi gửi sang MISA</Label>
            <Select
              className="mt-1"
              value={form.issueMode}
              onChange={(e) => patch('issueMode', e.target.value === 'PUBLISH' ? 'PUBLISH' : 'DRAFT')}
            >
              <option value="DRAFT">Chỉ tạo hóa đơn NHÁP (kế toán kiểm tra và phát hành trên MISA) — an toàn</option>
              <option value="PUBLISH">Phát hành luôn (ký + phát hành tự động, có giá trị pháp lý)</option>
            </Select>
            <p className="mt-1 text-xs text-slate-500">
              Chế độ nháp không bao giờ gọi API phát hành. Ở chế độ này nút «Phát hành ngay» bị khóa. Hóa đơn nháp xem
              tại MISA → Hóa đơn máy tính tiền. Giữ chế độ nháp cho đến khi kế toán xác nhận 1 hóa đơn thật.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.sendEmail} onChange={(e) => patch('sendEmail', e.target.checked)} />
            MISA gửi email hóa đơn khi khách tích lấy hóa đơn (hóa đơn người tiêu dùng không gửi email)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.showOrderCode !== false}
              onChange={(e) => patch('showOrderCode', e.target.checked)}
            />
            In mã đơn hàng thành dòng ghi chú trên hóa đơn
          </label>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Kết nối MISA</h2>
          {form.missing.length > 0 && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Còn thiếu: {form.missing.join(', ')}
            </p>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label>Base URL</Label>
              <Input className="mt-1 font-mono text-sm" value={form.baseUrl} onChange={(e) => patch('baseUrl', e.target.value)} />
            </div>
            <div>
              <Label>ClientID</Label>
              <Input className="mt-1 font-mono text-sm" value={form.clientId} onChange={(e) => patch('clientId', e.target.value)} />
            </div>
            <div>
              <Label>ClientSecret</Label>
              <Input
                className="mt-1 font-mono text-sm"
                type="password"
                autoComplete="new-password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={form.clientSecretConfigured ? 'Đã lưu (ẩn) — nhập mới để thay' : 'Nhập ClientSecret'}
              />
            </div>
            <div>
              <Label>Mã số thuế người bán</Label>
              <Input className="mt-1 font-mono text-sm" value={form.taxCode} onChange={(e) => patch('taxCode', e.target.value)} />
            </div>
            <div>
              <Label>Tài khoản meInvoice (email/SĐT, không bật 2FA)</Label>
              <Input className="mt-1 text-sm" value={form.username} onChange={(e) => patch('username', e.target.value)} />
            </div>
            <div>
              <Label>Mật khẩu</Label>
              <Input
                className="mt-1 text-sm"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={form.passwordConfigured ? 'Đã lưu (ẩn) — nhập mới để thay' : 'Nhập mật khẩu'}
              />
            </div>
            <div>
              <Label>Ký hiệu hóa đơn (InvSeries)</Label>
              <Input
                className="mt-1 font-mono text-sm"
                value={form.invSeries}
                onChange={(e) => patch('invSeries', e.target.value.toUpperCase())}
                placeholder="VD: 1C26TAA"
              />
              <p className="mt-1 text-xs text-slate-500">Lấy từ “Kiểm tra kết nối” bên dưới. Hệ thống tự đổi năm của ký hiệu theo ngày hóa đơn.</p>
            </div>
            <div>
              <Label>Mẫu số (InvTemplateNo)</Label>
              <Input
                className="mt-1 font-mono text-sm"
                value={form.invTemplateNo}
                onChange={(e) => patch('invTemplateNo', e.target.value)}
                placeholder="1"
              />
              {!form.invTemplateNo.trim() && (
                <p className="mt-1 text-xs text-amber-700">
                  Ký hiệu máy tính tiền thường dùng mẫu số 1. Cần điền trước khi chuyển sang phát hành thật.
                </p>
              )}
            </div>
            <div>
              <Label>Kiểu ký số</Label>
              <Select
                className="mt-1"
                value={form.signType}
                onChange={(e) => patch('signType', Number(e.target.value) === 5 ? 5 : 2)}
              >
                <option value={2}>2 — HSM / eSign (hóa đơn thường)</option>
                <option value={5}>5 — Hóa đơn máy tính tiền (ký hiệu có chữ M ở vị trí 5, vd 1C26MKY)</option>
              </Select>
              {form.invSeries.trim().toUpperCase().charAt(4) === 'M' && form.signType !== 5 && (
                <p className="mt-1 text-xs text-amber-700">
                  Ký hiệu {form.invSeries} là hóa đơn máy tính tiền → nên chọn kiểu ký 5.
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void testConnection()}>
              Kiểm tra kết nối (token · mẫu · chứng thư số)
            </Button>
          </div>
          {testResult && (
            <pre
              className={`max-h-80 overflow-auto rounded-lg p-3 text-xs ${
                testResult.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900'
              }`}
            >
              {JSON.stringify(testResult, null, 2)}
            </pre>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Chạy thử luồng: khách thanh toán → hóa đơn NHÁP trên MISA</h2>
          <p className="text-sm text-slate-600">
            Giả lập đơn đã thanh toán + giao xong, dựng hóa đơn đúng như khi chạy thật, đăng nhập MISA rồi chỉ{' '}
            <b>tạo bản nháp</b> (chưa ký, chưa phát hành). Chỉ dùng <b>đơn mẫu</b>, không lấy dữ liệu đơn thật — tránh
            tạo hóa đơn trùng khi sau này xuất đơn đó. Không lưu gì vào hệ thống, không phụ thuộc các ô Bật/Chạy thử ở
            trên. Hãy bấm <b>Lưu</b> trước để dùng cấu hình mới nhất. Bản nháp có mã <code>TEST-…</code> — xem tại MISA
            → Hóa đơn máy tính tiền và xóa tay sau khi kiểm tra. Muốn xem dữ liệu đơn thật thì dùng «Xem trước» ở trang
            hóa đơn.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <Button type="button" disabled={busy} onClick={() => void runDraftFlow()}>
              Chạy thử luồng tạo hóa đơn nháp
            </Button>
          </div>
          {flowResult && (
            <div className="space-y-2">
              <ul className="space-y-1 text-sm">
                {flowResult.steps.map((s, i) => (
                  <li key={i} className={s.ok ? 'text-emerald-800' : 'font-semibold text-red-700'}>
                    {s.ok ? '✓' : '✗'} <span className="font-mono text-xs">{s.step}</span> — {s.detail}
                  </li>
                ))}
              </ul>
              <p className={flowResult.ok ? 'text-sm font-semibold text-emerald-700' : 'text-sm font-semibold text-red-700'}>
                {flowResult.ok ? 'Thành công: đã có hóa đơn nháp trên MISA.' : 'Chưa thành công — gửi nội dung bên dưới để xử lý.'}
              </p>
              <pre className="max-h-80 overflow-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-800">
                {JSON.stringify({ misaResponse: flowResult.misaResponse, probe: flowResult.probe, payload: flowResult.payload }, null, 2)}
              </pre>
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Nội dung hóa đơn</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label>Họ tên người mua hàng</Label>
              <Input className="mt-1 text-sm" value={form.buyerFullName} onChange={(e) => patch('buyerFullName', e.target.value)} />
            </div>
            <div>
              <Label>Hình thức thanh toán</Label>
              <Input
                className="mt-1 text-sm"
                value={form.paymentMethodName}
                onChange={(e) => patch('paymentMethodName', e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Tên hàng hóa để trống: thẻ giống bảng kê “HĐ đầu ra bán lẻ”; nạp cước luôn giống hóa đơn đầu vào NCC (mã VTET_CNH,
            tên “Nạp tiền điện thoại trả trước Viettel_CNHN”, ĐVT VND, số lượng = mệnh giá). Có thể đặt mẫu tên riêng với{' '}
            {'{product}'}, {'{variant}'}, {'{face}'}. Thuế suất theo ngày hóa đơn: hết “Áp dụng đến” sẽ chuyển sang “Sau đó”.
          </p>
          {disabledLines.length > 0 && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Đang tắt xuất hóa đơn cho: {disabledLines.map((line) => EINVOICE_LINE_LABELS[line]).join(', ')}. Hãy bật
              lại trước khi mở bán các nhóm này.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Nhóm</th>
                  <th className="py-2 pr-3">Xuất HĐ</th>
                  <th className="py-2 pr-3">Thuế suất</th>
                  <th className="py-2 pr-3">Áp dụng đến</th>
                  <th className="py-2 pr-3">Sau đó</th>
                  <th className="py-2 pr-3">ĐVT</th>
                  <th className="py-2 pr-3">Mẫu tên hàng hóa</th>
                </tr>
              </thead>
              <tbody>
                {EINVOICE_LINES.map((line) => {
                  const cfg = form.lines[line];
                  return (
                    <tr key={line} className="border-t border-slate-100 align-top">
                      <td className="py-2 pr-3 font-semibold text-slate-800">{EINVOICE_LINE_LABELS[line]}</td>
                      <td className="py-2 pr-3">
                        <input
                          type="checkbox"
                          checked={cfg.enabled}
                          onChange={(e) => patchLine(line, { enabled: e.target.checked })}
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <Select
                          className="w-24"
                          value={cfg.vatRatePct}
                          onChange={(e) => patchLine(line, { vatRatePct: Number(e.target.value) })}
                        >
                          {VAT_OPTIONS.map((r) => (
                            <option key={r} value={r}>
                              {r}%
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="py-2 pr-3">
                        <Input
                          type="date"
                          className="w-40"
                          value={cfg.vatRateUntil}
                          onChange={(e) => patchLine(line, { vatRateUntil: e.target.value })}
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <Select
                          className="w-24"
                          value={cfg.vatRateAfterPct}
                          onChange={(e) => patchLine(line, { vatRateAfterPct: Number(e.target.value) })}
                        >
                          {VAT_OPTIONS.map((r) => (
                            <option key={r} value={r}>
                              {r}%
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="py-2 pr-3">
                        <Input className="w-24" value={cfg.unitName} onChange={(e) => patchLine(line, { unitName: e.target.value })} />
                      </td>
                      <td className="py-2 pr-3">
                        <Input
                          className="min-w-64"
                          value={cfg.goodsNameTemplate}
                          placeholder="Giống bảng kê bán lẻ"
                          onChange={(e) => patchLine(line, { goodsNameTemplate: e.target.value })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy} onClick={() => void save()}>
            {vi.app.save}
          </Button>
        </div>
      </div>
    </RequireRole>
  );
}
