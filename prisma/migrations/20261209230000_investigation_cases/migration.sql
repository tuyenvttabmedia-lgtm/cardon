-- Tra soát (investigation cases). Additive only: new enums + tables. No change to orders/payments money-flow.

CREATE TYPE "InvestigationStatus" AS ENUM ('DRAFT', 'OPEN', 'WAITING_DOCUMENTS', 'READY_FOR_SEND', 'SENT', 'WAITING_RESPONSE', 'COMPLETED', 'CANCELLED');
CREATE TYPE "InvestigationOutcome" AS ENUM ('ACCEPTED', 'REJECTED', 'WITHDRAWN', 'OTHER');
CREATE TYPE "InvestigationChannel" AS ENUM ('MEGAPAY', 'BANK_TRANSFER');
CREATE TYPE "InvestigationRequestType" AS ENUM ('CHARGEBACK', 'TRANSACTION_QUERY', 'FRAUD_CHECK', 'OTHER');
CREATE TYPE "InvestigationReportKind" AS ENUM ('GATEWAY_REPORT', 'BANK_REPORT', 'FULL_PACK');
CREATE TYPE "InvestigationReconcileFieldStatus" AS ENUM ('MATCHED', 'MISMATCHED', 'MISSING', 'NEEDS_REVIEW', 'NOT_APPLICABLE');
CREATE TYPE "InvestigationBankEvidenceKind" AS ENUM ('GATEWAY_CAPTURE', 'BANK_STATEMENT');

CREATE TABLE "investigation_cases" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "status" "InvestigationStatus" NOT NULL DEFAULT 'DRAFT',
    "outcome" "InvestigationOutcome",
    "channel" "InvestigationChannel" NOT NULL DEFAULT 'MEGAPAY',
    "request_type" "InvestigationRequestType" NOT NULL DEFAULT 'TRANSACTION_QUERY',
    "counterparty_name" VARCHAR(128) NOT NULL DEFAULT '',
    "counterparty_request_code" VARCHAR(128) NOT NULL DEFAULT '',
    "counterparty_request_body" TEXT NOT NULL DEFAULT '',
    "reason" VARCHAR(512) NOT NULL DEFAULT '',
    "received_at" TIMESTAMPTZ(6),
    "due_at" TIMESTAMPTZ(6),
    "bank_name" VARCHAR(128) NOT NULL DEFAULT '',
    "bank_ft_ref" VARCHAR(128),
    "assignee_user_id" UUID,
    "created_by_user_id" UUID NOT NULL,
    "case_snapshot" JSONB,
    "opened_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investigation_cases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "investigation_cases_code_key" ON "investigation_cases"("code");
CREATE INDEX "investigation_cases_status_due_at_idx" ON "investigation_cases"("status", "due_at");
CREATE INDEX "investigation_cases_channel_status_idx" ON "investigation_cases"("channel", "status");
CREATE INDEX "investigation_cases_assignee_user_id_status_idx" ON "investigation_cases"("assignee_user_id", "status");
CREATE INDEX "investigation_cases_counterparty_request_code_idx" ON "investigation_cases"("counterparty_request_code");
CREATE INDEX "investigation_cases_created_at_idx" ON "investigation_cases"("created_at");

CREATE TABLE "investigation_case_orders" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT true,
    "note" VARCHAR(512),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investigation_case_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "investigation_case_orders_case_id_order_id_key" ON "investigation_case_orders"("case_id", "order_id");
CREATE INDEX "investigation_case_orders_order_id_idx" ON "investigation_case_orders"("order_id");
CREATE INDEX "investigation_case_orders_payment_id_idx" ON "investigation_case_orders"("payment_id");

CREATE TABLE "investigation_reconcile_fields" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "case_order_id" UUID NOT NULL,
    "field_key" VARCHAR(64) NOT NULL,
    "cardon_value" VARCHAR(512),
    "gateway_value" VARCHAR(512),
    "bank_value" VARCHAR(512),
    "status" "InvestigationReconcileFieldStatus" NOT NULL DEFAULT 'NEEDS_REVIEW',
    "cardon_source" VARCHAR(128),
    "gateway_source" VARCHAR(128),
    "bank_source" VARCHAR(128),
    "staff_note" VARCHAR(1000),
    "computed_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investigation_reconcile_fields_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "investigation_reconcile_fields_case_order_id_field_key_key" ON "investigation_reconcile_fields"("case_order_id", "field_key");
CREATE INDEX "investigation_reconcile_fields_case_id_status_idx" ON "investigation_reconcile_fields"("case_id", "status");

CREATE TABLE "investigation_bank_evidence" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "case_order_id" UUID NOT NULL,
    "kind" "InvestigationBankEvidenceKind" NOT NULL,
    "raw_payload" JSONB NOT NULL,
    "raw_storage_key" VARCHAR(512),
    "raw_checksum" VARCHAR(128),
    "normalized" JSONB NOT NULL DEFAULT '{}',
    "source_label" VARCHAR(255) NOT NULL,
    "collected_at" TIMESTAMPTZ(6) NOT NULL,
    "collected_by_user_id" UUID,
    "verified_by_user_id" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investigation_bank_evidence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "investigation_bank_evidence_case_id_case_order_id_idx" ON "investigation_bank_evidence"("case_id", "case_order_id");

CREATE TABLE "investigation_report_versions" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "kind" "InvestigationReportKind" NOT NULL DEFAULT 'GATEWAY_REPORT',
    "report_snapshot" JSONB NOT NULL,
    "pdf_storage_key" VARCHAR(512) NOT NULL,
    "sha256" VARCHAR(128) NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "note" VARCHAR(512),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investigation_report_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "investigation_report_versions_case_id_version_no_key" ON "investigation_report_versions"("case_id", "version_no");

CREATE TABLE "investigation_send_records" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL,
    "sent_by_user_id" UUID NOT NULL,
    "recipient" VARCHAR(255) NOT NULL,
    "channel" VARCHAR(64),
    "counterparty_request_code" VARCHAR(128),
    "note" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investigation_send_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "investigation_send_records_case_id_sent_at_idx" ON "investigation_send_records"("case_id", "sent_at");

CREATE TABLE "investigation_status_events" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "from_status" "InvestigationStatus",
    "to_status" "InvestigationStatus" NOT NULL,
    "note" VARCHAR(1000),
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investigation_status_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "investigation_status_events_case_id_created_at_idx" ON "investigation_status_events"("case_id", "created_at");

CREATE TABLE "investigation_code_counters" (
    "year" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "investigation_code_counters_pkey" PRIMARY KEY ("year")
);

ALTER TABLE "investigation_cases" ADD CONSTRAINT "investigation_cases_assignee_user_id_fkey" FOREIGN KEY ("assignee_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "investigation_cases" ADD CONSTRAINT "investigation_cases_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "investigation_case_orders" ADD CONSTRAINT "investigation_case_orders_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "investigation_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "investigation_case_orders" ADD CONSTRAINT "investigation_case_orders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "investigation_case_orders" ADD CONSTRAINT "investigation_case_orders_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "investigation_reconcile_fields" ADD CONSTRAINT "investigation_reconcile_fields_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "investigation_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "investigation_reconcile_fields" ADD CONSTRAINT "investigation_reconcile_fields_case_order_id_fkey" FOREIGN KEY ("case_order_id") REFERENCES "investigation_case_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "investigation_bank_evidence" ADD CONSTRAINT "investigation_bank_evidence_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "investigation_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "investigation_bank_evidence" ADD CONSTRAINT "investigation_bank_evidence_case_order_id_fkey" FOREIGN KEY ("case_order_id") REFERENCES "investigation_case_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "investigation_report_versions" ADD CONSTRAINT "investigation_report_versions_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "investigation_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "investigation_send_records" ADD CONSTRAINT "investigation_send_records_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "investigation_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "investigation_send_records" ADD CONSTRAINT "investigation_send_records_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "investigation_report_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "investigation_status_events" ADD CONSTRAINT "investigation_status_events_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "investigation_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
