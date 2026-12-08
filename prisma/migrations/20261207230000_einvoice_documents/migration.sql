-- MISA meInvoice retail e-invoices. Additive only: new enum + new table, no change to orders/payments.
CREATE TYPE "EInvoiceDocumentStatus" AS ENUM ('PENDING', 'PUBLISHING', 'ISSUED', 'NEEDS_REVIEW', 'SKIPPED', 'DRY_RUN');

CREATE TABLE "einvoice_documents" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "ref_id" VARCHAR(64) NOT NULL,
    "provider" VARCHAR(32) NOT NULL DEFAULT 'MISA',
    "status" "EInvoiceDocumentStatus" NOT NULL DEFAULT 'PENDING',
    "inv_series" VARCHAR(32),
    "inv_template_no" VARCHAR(32),
    "inv_no" VARCHAR(32),
    "inv_date" VARCHAR(10),
    "transaction_id" VARCHAR(128),
    "total_amount_without_vat" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "last_response" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error_code" VARCHAR(128),
    "last_error_message" VARCHAR(1000),
    "next_attempt_at" TIMESTAMPTZ(6),
    "publishing_at" TIMESTAMPTZ(6),
    "issued_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "einvoice_documents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "einvoice_documents_order_id_key" ON "einvoice_documents"("order_id");
CREATE UNIQUE INDEX "einvoice_documents_ref_id_key" ON "einvoice_documents"("ref_id");
CREATE INDEX "einvoice_documents_status_next_attempt_at_idx" ON "einvoice_documents"("status", "next_attempt_at");
CREATE INDEX "einvoice_documents_created_at_idx" ON "einvoice_documents"("created_at");

ALTER TABLE "einvoice_documents" ADD CONSTRAINT "einvoice_documents_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
