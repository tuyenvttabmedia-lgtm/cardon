'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/Input';
import { useT } from '@/components/i18n/LocaleProvider';
import type { MessageKey } from '@/lib/i18n/messages';
import { isValidVnTaxCode, normalizeVnTaxCode } from '@/lib/vn-tax-code';
import { getAccessToken, hasAuthSession } from '@/lib/auth-storage';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { ApiClientError, taxCodeApi } from '@/services/api-client';

const INVOICE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type InvoiceField = 'taxCode' | 'companyName' | 'address' | 'invoiceEmail';

export interface CompanyInvoiceFormValue {
  enabled: boolean;
  companyName: string;
  taxCode: string;
  address: string;
  /** Where MISA should email the PDF (often different from account email). */
  invoiceEmail: string;
  /** Filled from CQT — reduces wrong manual typing. */
  verifiedFromCqt?: boolean;
}

export function emptyCompanyInvoiceForm(): CompanyInvoiceFormValue {
  return {
    enabled: false,
    companyName: '',
    taxCode: '',
    address: '',
    invoiceEmail: '',
    verifiedFromCqt: false,
  };
}

function taxCodeError(value: string): MessageKey | null {
  if (!value.trim()) return 'checkout.invoiceTaxRequired';
  if (!isValidVnTaxCode(value)) return 'checkout.invoiceTaxInvalid';
  return null;
}

function companyNameError(value: string): MessageKey | null {
  return value.trim() ? null : 'checkout.invoiceCompanyRequired';
}

function addressError(value: string): MessageKey | null {
  return value.trim() ? null : 'checkout.invoiceAddressRequired';
}

function invoiceEmailError(value: string): MessageKey | null {
  const email = value.trim();
  if (!email) return 'checkout.invoiceEmailRequired';
  if (email.length > 50) return 'checkout.invoiceEmailTooLong';
  if (!INVOICE_EMAIL_RE.test(email)) return 'checkout.invoiceEmailInvalid';
  return null;
}

export function validateCompanyInvoiceForm(value: CompanyInvoiceFormValue): string | null {
  if (!value.enabled) return null;
  return (
    taxCodeError(value.taxCode) ??
    companyNameError(value.companyName) ??
    addressError(value.address) ??
    invoiceEmailError(value.invoiceEmail)
  );
}

export function companyInvoicePayload(value: CompanyInvoiceFormValue) {
  if (!value.enabled) return {};
  return {
    invoiceRequired: true as const,
    companyName: value.companyName.trim(),
    taxCode: normalizeVnTaxCode(value.taxCode),
    address: value.address.trim(),
    invoiceEmail: value.invoiceEmail.trim().toLowerCase(),
  };
}

function lookupErrorMessage(err: unknown, t: (key: MessageKey) => string): string {
  if (err instanceof ApiClientError) {
    if (err.status === 401 || err.status === 403) return t('checkout.invoiceLookupLogin');
    const msg = err.message?.trim();
    if (msg && !/^unauthorized$/i.test(msg)) return msg;
  }
  return t('checkout.invoiceLookupFail');
}

/**
 * Placed under product steps and above payment — only expands when customer
 * wants a company e-invoice (MST). Default path stays consumer invoice.
 */
export function CompanyInvoiceFields({
  value,
  onChange,
  className,
  showErrors = false,
}: {
  value: CompanyInvoiceFormValue;
  onChange: (next: CompanyInvoiceFormValue) => void;
  className?: string;
  /** When true (e.g. after pay click), show field tips even before blur. */
  showErrors?: boolean;
}) {
  const t = useT();
  const { isAuthenticated } = useAuth();
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupHint, setLookupHint] = useState<string | null>(null);
  const [touched, setTouched] = useState<Partial<Record<InvoiceField, boolean>>>({});
  const loggedIn = Boolean(isAuthenticated && hasAuthSession() && getAccessToken());

  function markTouched(field: InvoiceField) {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  }

  function tip(field: InvoiceField, key: MessageKey | null) {
    if (!key || !(showErrors || touched[field])) return null;
    return <p className="mt-1 text-xs text-red-600">{t(key)}</p>;
  }

  async function lookupFromCqt() {
    markTouched('taxCode');
    const taxCode = normalizeVnTaxCode(value.taxCode);
    const taxErr = taxCodeError(taxCode);
    if (taxErr) {
      setLookupError(t(taxErr));
      setLookupHint(null);
      return;
    }
    if (!hasAuthSession() || !getAccessToken()) {
      setLookupError(t('checkout.invoiceLookupLogin'));
      setLookupHint(null);
      return;
    }
    setLookupBusy(true);
    setLookupError(null);
    setLookupHint(null);
    try {
      const row = await taxCodeApi.lookup(taxCode);
      onChange({
        ...value,
        taxCode: row.taxCode,
        companyName: row.companyName,
        address: row.address,
        verifiedFromCqt: true,
      });
      setTouched((prev) => ({ ...prev, taxCode: true, companyName: true, address: true }));
      setLookupHint(
        row.isActive
          ? t('checkout.invoiceLookupOk')
          : `${t('checkout.invoiceLookupInactive')}${row.activeStatus ? `: ${row.activeStatus}` : ''}`,
      );
    } catch (err) {
      onChange({ ...value, verifiedFromCqt: false });
      setLookupError(lookupErrorMessage(err, t));
    } finally {
      setLookupBusy(false);
    }
  }

  return (
    <section className={cn('rounded-2xl border border-gray-200 bg-white p-4', className)}>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 rounded border-gray-300 text-cardon-danger focus:ring-cardon-danger"
          checked={value.enabled}
          onChange={(e) => {
            const enabled = e.target.checked;
            onChange({
              ...value,
              enabled,
              verifiedFromCqt: enabled ? value.verifiedFromCqt : false,
            });
            if (!enabled) {
              setTouched({});
              setLookupError(null);
              setLookupHint(null);
            }
          }}
        />
        <span className="block text-sm font-semibold text-cardon-navy">{t('checkout.invoiceCompany')}</span>
      </label>

      {value.enabled ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {!loggedIn ? (
            <p className="sm:col-span-2 text-xs text-amber-700">{t('checkout.invoiceLookupLogin')}</p>
          ) : null}
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-cardon-gray">{t('checkout.invoiceTax')}</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                className="sm:flex-1"
                inputMode="numeric"
                autoComplete="off"
                placeholder="0101234567"
                value={value.taxCode}
                onChange={(e) =>
                  onChange({
                    ...value,
                    taxCode: e.target.value,
                    verifiedFromCqt: false,
                  })
                }
                onBlur={() => {
                  markTouched('taxCode');
                  onChange({ ...value, taxCode: normalizeVnTaxCode(value.taxCode) });
                }}
              />
              <button
                type="button"
                className="shrink-0 rounded-xl border border-cardon-border bg-slate-50 px-4 py-2.5 text-sm font-semibold text-cardon-navy hover:bg-slate-100 disabled:opacity-60"
                disabled={lookupBusy || !value.taxCode.trim()}
                onClick={() => void lookupFromCqt()}
              >
                {lookupBusy ? t('checkout.invoiceLookupBusy') : t('checkout.invoiceLookup')}
              </button>
            </div>
            {tip('taxCode', taxCodeError(value.taxCode))}
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-cardon-gray">{t('checkout.invoiceCompanyName')}</label>
            <Input
              autoComplete="organization"
              placeholder={t('checkout.invoiceCompanyNamePh')}
              value={value.companyName}
              readOnly={value.verifiedFromCqt}
              className={value.verifiedFromCqt ? 'bg-slate-50' : undefined}
              onChange={(e) => onChange({ ...value, companyName: e.target.value, verifiedFromCqt: false })}
              onBlur={() => markTouched('companyName')}
            />
            {tip('companyName', companyNameError(value.companyName))}
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-cardon-gray">{t('checkout.invoiceAddress')}</label>
            <Input
              autoComplete="street-address"
              placeholder={t('checkout.invoiceAddressPh')}
              value={value.address}
              readOnly={value.verifiedFromCqt}
              className={value.verifiedFromCqt ? 'bg-slate-50' : undefined}
              onChange={(e) => onChange({ ...value, address: e.target.value, verifiedFromCqt: false })}
              onBlur={() => markTouched('address')}
            />
            {tip('address', addressError(value.address))}
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-cardon-gray">{t('checkout.invoiceEmail')}</label>
            <Input
              type="email"
              autoComplete="email"
              placeholder={t('checkout.invoiceEmailPh')}
              value={value.invoiceEmail}
              onChange={(e) => onChange({ ...value, invoiceEmail: e.target.value })}
              onBlur={() => markTouched('invoiceEmail')}
            />
            {tip('invoiceEmail', invoiceEmailError(value.invoiceEmail))}
          </div>
          {lookupHint ? <p className="sm:col-span-2 text-xs text-emerald-700">{lookupHint}</p> : null}
          {lookupError ? <p className="sm:col-span-2 text-xs text-red-600">{lookupError}</p> : null}
          {!value.verifiedFromCqt && value.companyName && value.address ? (
            <p className="sm:col-span-2 text-xs text-amber-700">{t('checkout.invoiceManualWarn')}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
