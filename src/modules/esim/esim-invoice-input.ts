import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isValidVnTaxCode, normalizeTaxCode } from '../einvoice/entities/tax-code.util';

export interface EsimInvoiceInput {
  invoiceRequired?: boolean;
  companyName?: string;
  taxCode?: string;
  address?: string;
  invoiceEmail?: string;
}

const INVOICE_KEYS = ['companyName', 'taxCode', 'address', 'invoiceEmail'] as const;

export interface EsimInvoiceFields {
  invoiceRequired: boolean;
  invoiceMetadata: Record<string, string>;
}

/** Validates and normalizes the company e-invoice details of an eSIM checkout. */
export function resolveEsimInvoice(input: EsimInvoiceInput | undefined): EsimInvoiceFields {
  if (!input?.invoiceRequired) return { invoiceRequired: false, invoiceMetadata: {} };
  const invoiceMetadata = {
    companyName: input.companyName?.trim() ?? '',
    taxCode: normalizeTaxCode(input.taxCode ?? ''),
    address: input.address?.trim() ?? '',
    invoiceEmail: input.invoiceEmail?.trim().toLowerCase() ?? '',
  };
  if (INVOICE_KEYS.some((key) => !invoiceMetadata[key])) {
    throw new BadRequestException(
      'companyName, taxCode, address, and invoiceEmail are required when invoiceRequired is true',
    );
  }
  if (!isValidVnTaxCode(invoiceMetadata.taxCode)) {
    throw new BadRequestException('taxCode must be a valid Vietnam MST (10 or 12 digits, or 10-3 branch)');
  }
  return { invoiceRequired: true, invoiceMetadata };
}

/** Returns the updated metadata for a reused order, or null when nothing changed. */
export function mergeReusedEsimInvoice(
  current: { invoiceRequired: boolean; invoiceMetadata: Prisma.JsonValue | null },
  next: EsimInvoiceFields,
): Prisma.InputJsonObject | null {
  const meta =
    current.invoiceMetadata && typeof current.invoiceMetadata === 'object' && !Array.isArray(current.invoiceMetadata)
      ? (current.invoiceMetadata as Record<string, unknown>)
      : {};
  const unchanged =
    Boolean(current.invoiceRequired) === next.invoiceRequired &&
    (!next.invoiceRequired || INVOICE_KEYS.every((key) => meta[key] === next.invoiceMetadata[key]));
  if (unchanged) return null;
  const merged: Record<string, unknown> = { ...meta };
  for (const key of INVOICE_KEYS) delete merged[key];
  return { ...merged, ...next.invoiceMetadata } as Prisma.InputJsonObject;
}
