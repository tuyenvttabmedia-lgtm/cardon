-- Additive: draft-only mode pushes invoices to MISA web app without publishing.
ALTER TYPE "EInvoiceDocumentStatus" ADD VALUE IF NOT EXISTS 'DRAFTED';
