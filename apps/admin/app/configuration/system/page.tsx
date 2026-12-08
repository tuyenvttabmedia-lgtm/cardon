'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ConfigurationAuditBar } from '@/components/configuration/ConfigurationAuditBar';
import { InfoTooltip } from '@/components/configuration/InfoTooltip';
import { SettingsField } from '@/components/configuration/SettingsField';
import { VndInput } from '@/components/configuration/VndInput';
import { SettingsRuntimeBadges } from '@/components/configuration/SettingsRuntimeBadges';
import { RequireRole } from '@/components/layout/AdminShell';
import { Card, ErrorMessage } from '@/components/ui/Display';
import { Button, Input } from '@/components/ui/Form';
import { vi } from '@/lib/i18n/vi';
import { isSettingsDeveloperMode } from '@/lib/settings-developer-mode';
import { validateVndAmount } from '@/lib/vnd-input';
import { settingsAdminApi, ApiClientError } from '@/services/api-client';
import type { SystemSettings } from '@/types/api';

export default function SettingsSystemPage() {
  const [form, setForm] = useState<SystemSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    settingsAdminApi
      .getSystem()
      .then(setForm)
      .catch((err) => setError(err instanceof ApiClientError ? err.message : vi.app.requestFailed));
  }, []);

  const providerThresholdError = form
    ? validateVndAmount(form.providerLowBalanceThreshold ?? 0, false)
    : null;
  const agentThresholdError = form
    ? validateVndAmount(form.agentLowBalanceThreshold ?? 0, false)
    : null;
  const retentionDays = form?.auditLogRetentionDays ?? 360;
  const retentionError =
    retentionDays < 30 || retentionDays > 3650
      ? 'Số ngày giữ log phải từ 30 đến 3650'
      : null;
  const depositMin = form?.agentDepositMinAmount ?? 5_000_000;
  const depositMax = form?.agentDepositMaxAmount ?? 300_000_000;
  const depositMinError = validateVndAmount(depositMin, false);
  const depositMaxError = validateVndAmount(depositMax, false);
  const depositRangeError =
    depositMax < depositMin ? 'Tối đa phải ≥ tối thiểu' : null;
  const esimMaxVnd = form?.esimMaxChargeAmountVnd ?? 2_000_000;
  const esimMaxUsd = form?.esimMaxChargeAmountUsd ?? 80;
  const esimVndError =
    !Number.isFinite(esimMaxVnd) || esimMaxVnd < 0 || !Number.isInteger(esimMaxVnd)
      ? vi.settings.esimMaxChargeInvalid
      : esimMaxVnd > 500_000_000
        ? 'Tối đa 500.000.000 VND'
        : null;
  const esimUsdRounded = Math.round(esimMaxUsd * 100) / 100;
  const esimUsdError =
    !Number.isFinite(esimMaxUsd) || esimMaxUsd < 0
      ? vi.settings.esimMaxChargeInvalid
      : esimMaxUsd > 80
        ? 'Tối đa 80 USD (hard cap PayPal eSIM)'
        : Math.abs(esimUsdRounded - esimMaxUsd) > 1e-9
          ? 'USD tối đa 2 chữ số thập phân'
          : null;
  const hasValidationError = Boolean(
    providerThresholdError ||
      agentThresholdError ||
      retentionError ||
      depositMinError ||
      depositMaxError ||
      depositRangeError ||
      esimVndError ||
      esimUsdError,
  );

  async function save() {
    if (!form || hasValidationError) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await settingsAdminApi.updateSystem({
        siteName: form.siteName,
        publicUrl: form.publicUrl,
        providerLowBalanceThreshold: form.providerLowBalanceThreshold,
        agentLowBalanceThreshold: form.agentLowBalanceThreshold,
        agentRegistrationMode: form.agentRegistrationMode ?? 'INVITE_ONLY',
        customerTopupEnabled: form.customerTopupEnabled,
        customerDataEnabled: form.customerDataEnabled,
        customerEsimEnabled: form.customerEsimEnabled,
        esimMaxChargeAmountVnd: form.esimMaxChargeAmountVnd ?? 2_000_000,
        esimMaxChargeAmountUsd: form.esimMaxChargeAmountUsd ?? 80,
        auditLogRetentionDays: form.auditLogRetentionDays ?? 360,
        agentDepositMinAmount: form.agentDepositMinAmount ?? 5_000_000,
        agentDepositMaxAmount: form.agentDepositMaxAmount ?? 300_000_000,
      });
      setForm(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : vi.app.requestFailed);
    } finally {
      setSaving(false);
    }
  }

  if (!form) {
    return <p className="text-slate-500">{vi.app.loading}</p>;
  }

  return (
    <RequireRole role="SUPER_ADMIN">
      <div className="space-y-6">
        <ConfigurationAuditBar module="system" />

        {error && <ErrorMessage message={error} />}
        {saved && <p className="text-sm text-emerald-600">{vi.app.saved}</p>}

        <Card className="max-w-xl space-y-4">
          <SettingsRuntimeBadges source={form.source} secretsProtected={false} />
          <SettingsField label={vi.settings.siteName} hint={vi.settings.siteNameHint}>
            <Input
              value={form.siteName ?? ''}
              onChange={(e) => setForm({ ...form, siteName: e.target.value })}
            />
          </SettingsField>
          <SettingsField label={vi.settings.publicUrl} hint={vi.settings.publicUrlHint}>
            <Input
              value={form.publicUrl ?? ''}
              onChange={(e) => setForm({ ...form, publicUrl: e.target.value })}
              placeholder="https://cardon.vn"
            />
          </SettingsField>
          <SettingsField
            label={vi.settings.providerLowBalanceLabel}
            tooltip={vi.settings.providerLowBalanceTooltip}
            hint={vi.settings.providerLowBalanceHint}
          >
            <VndInput
              value={form.providerLowBalanceThreshold ?? 0}
              allowZero={false}
              onChange={(providerLowBalanceThreshold) =>
                setForm({ ...form, providerLowBalanceThreshold })
              }
            />
          </SettingsField>
          <SettingsField
            label={vi.settings.agentLowBalanceLabel}
            tooltip={vi.settings.agentLowBalanceTooltip}
            hint={vi.settings.agentLowBalanceHint}
          >
            <VndInput
              value={form.agentLowBalanceThreshold ?? 0}
              allowZero={false}
              onChange={(agentLowBalanceThreshold) =>
                setForm({ ...form, agentLowBalanceThreshold })
              }
            />
          </SettingsField>
          <div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.customerTopupEnabled === true}
                onChange={(e) => setForm({ ...form, customerTopupEnabled: e.target.checked })}
              />
              <span>
                <span className="flex items-center font-medium text-slate-700">
                  {vi.settings.customerTopupLabel}
                  <InfoTooltip text={vi.settings.customerTopupTooltip} />
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                  {vi.settings.customerTopupHint}
                </span>
              </span>
            </label>
          </div>
          <div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.customerDataEnabled === true}
                onChange={(e) => setForm({ ...form, customerDataEnabled: e.target.checked })}
              />
              <span>
                <span className="flex items-center font-medium text-slate-700">
                  {vi.settings.customerDataLabel}
                  <InfoTooltip text={vi.settings.customerDataTooltip} />
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                  {vi.settings.customerDataHint}
                </span>
              </span>
            </label>
          </div>
          <div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.customerEsimEnabled === true}
                onChange={(e) => setForm({ ...form, customerEsimEnabled: e.target.checked })}
              />
              <span>
                <span className="flex items-center font-medium text-slate-700">
                  {vi.settings.customerEsimLabel}
                  <InfoTooltip text={vi.settings.customerEsimTooltip} />
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                  {vi.settings.customerEsimHint}
                </span>
              </span>
            </label>
            <div className="mt-3 space-y-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <p>
                {vi.settings.esimEnvGateLabel}:{' '}
                <span className={form.envEsimEnabled ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                  {form.envEsimEnabled ? 'ON' : 'OFF'}
                </span>
              </p>
              <p>
                {vi.settings.esimSalesOpenLabel}:{' '}
                <span className={form.salesOpen ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                  {form.salesOpen ? 'OPEN' : 'CLOSED'}
                </span>
              </p>
              <p className="text-slate-500">{vi.settings.esimSalesGateHint}</p>
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-200 pt-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{vi.settings.esimOrderLimitTitle}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                {vi.settings.esimOrderLimitDesc}
              </p>
            </div>
            <SettingsField
              label={vi.settings.esimMaxChargeVndLabel}
              tooltip={vi.settings.esimMaxChargeVndTooltip}
              hint={vi.settings.esimMaxChargeVndHint}
            >
              <VndInput
                value={form.esimMaxChargeAmountVnd ?? 2_000_000}
                allowZero
                onChange={(esimMaxChargeAmountVnd) =>
                  setForm({ ...form, esimMaxChargeAmountVnd })
                }
              />
              {esimVndError ? (
                <p className="mt-1 text-xs text-red-600">{esimVndError}</p>
              ) : null}
            </SettingsField>
            <SettingsField
              label={vi.settings.esimMaxChargeUsdLabel}
              tooltip={vi.settings.esimMaxChargeUsdTooltip}
              hint={vi.settings.esimMaxChargeUsdHint}
            >
              <Input
                type="number"
                min={0}
                max={80}
                step={0.01}
                value={form.esimMaxChargeAmountUsd ?? 80}
                onChange={(e) =>
                  setForm({
                    ...form,
                    esimMaxChargeAmountUsd: Number(e.target.value),
                  })
                }
              />
              {esimUsdError ? (
                <p className="mt-1 text-xs text-red-600">{esimUsdError}</p>
              ) : null}
            </SettingsField>
          </div>

          <SettingsField
            label={vi.settings.auditLogRetentionLabel}
            tooltip={vi.settings.auditLogRetentionTooltip}
            hint={vi.settings.auditLogRetentionHint}
          >
            <Input
              type="number"
              min={30}
              max={3650}
              value={form.auditLogRetentionDays ?? 360}
              onChange={(e) =>
                setForm({
                  ...form,
                  auditLogRetentionDays: Number(e.target.value) || 360,
                })
              }
            />
            {retentionError ? (
              <p className="mt-1 text-xs text-red-600">{retentionError}</p>
            ) : null}
          </SettingsField>
          <SettingsField
            label={vi.settings.agentRegistrationModeLabel}
            tooltip={vi.settings.agentRegistrationModeTooltip}
            hint={vi.settings.agentRegistrationModeHint}
          >
            <select
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              value={form.agentRegistrationMode ?? 'INVITE_ONLY'}
              onChange={(e) =>
                setForm({
                  ...form,
                  agentRegistrationMode: e.target.value as
                    | 'INVITE_ONLY'
                    | 'PUBLIC_APPROVAL'
                    | 'DISABLED',
                })
              }
            >
              <option value="INVITE_ONLY">INVITE_ONLY — bắt mã mời</option>
              <option value="PUBLIC_APPROVAL">PUBLIC_APPROVAL — mở công khai</option>
              <option value="DISABLED">DISABLED — đóng đăng ký</option>
            </select>
          </SettingsField>
          <SettingsField
            label={vi.settings.agentDepositMinLabel}
            tooltip={vi.settings.agentDepositMinTooltip}
            hint={vi.settings.agentDepositMinHint}
          >
            <VndInput
              value={form.agentDepositMinAmount ?? 5_000_000}
              allowZero={false}
              onChange={(agentDepositMinAmount) =>
                setForm({ ...form, agentDepositMinAmount })
              }
            />
            {depositMinError ? (
              <p className="mt-1 text-xs text-red-600">{depositMinError}</p>
            ) : null}
          </SettingsField>
          <SettingsField
            label={vi.settings.agentDepositMaxLabel}
            tooltip={vi.settings.agentDepositMaxTooltip}
            hint={vi.settings.agentDepositMaxHint}
          >
            <VndInput
              value={form.agentDepositMaxAmount ?? 300_000_000}
              allowZero={false}
              onChange={(agentDepositMaxAmount) =>
                setForm({ ...form, agentDepositMaxAmount })
              }
            />
            {depositMaxError || depositRangeError ? (
              <p className="mt-1 text-xs text-red-600">
                {depositMaxError || depositRangeError}
              </p>
            ) : null}
          </SettingsField>
          <Button onClick={() => void save()} disabled={saving || hasValidationError}>
            {saving ? vi.app.loading : vi.app.save}
          </Button>
        </Card>

        <Card className="max-w-xl space-y-3 text-sm text-slate-700">
          <h2 className="text-lg font-semibold text-slate-900">{vi.configuration.securityTitle}</h2>
          <p>{vi.configuration.secretsProtectedDesc}</p>
          <ul className="list-inside list-disc space-y-1">
            <li>SMTP Password</li>
            <li>Telegram Token</li>
            <li>MegaPay Secret / Webhook Secret</li>
            <li>SePay API Key / Webhook Secret</li>
            <li>Provider Private Key</li>
          </ul>
          <p className="text-slate-500">
            {vi.configuration.developerOverride}:{' '}
            {isSettingsDeveloperMode() ? vi.configuration.yes : vi.configuration.no}
          </p>
        </Card>

        <Card className="max-w-xl space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">{vi.configuration.advancedTitle}</h2>
          <p className="text-sm text-slate-600">{vi.configuration.advancedHint}</p>
          <Button type="button" onClick={() => void settingsAdminApi.reloadAll()}>
            {vi.configuration.reloadSettings}
          </Button>
          <Link href="/configuration/health" className="block text-sm text-admin-600 hover:underline">
            {vi.configuration.openHealthCheck}
          </Link>
        </Card>
      </div>
    </RequireRole>
  );
}
