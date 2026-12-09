# Tra soát (Investigation) — MegaPay-first

Additive case desk for gateway / bank transaction queries. **Does not** mutate payments, fulfillment, refunds, or provider buy/topup.

## Scope

| Phase | Content |
|-------|---------|
| A | Schema + desk: create/list/open/transition, CardOn↔MegaPay reconcile seed |
| B | PDF versions (pdfkit + Noto Sans), download ≠ sent, send records; GATEWAY_REPORT includes processing journal + delivery callout (no PIN); reconcile table only FULL_PACK / BANK |
| C | Bank evidence upload + `BANK_TRANSFER` channel (UI optional; schema ready) |

## Permissions

- `investigation.read` / `write` / `export` / `send`
- Roles: ACCOUNTANT, ADMIN, SUPER_ADMIN (not SUPPORT)

Sync: `node scripts/deploy/sync-rbac-production.mjs`

## Deploy notes

1. Apply migration `20261209230000_investigation_cases`
2. Deploy API (fonts under `assets/fonts`)
3. Sync RBAC
4. Smoke: create DRAFT → open → PDF → record send — verify payment/fulfillment unchanged

## Rollback

- Revert PR / disable nav via RBAC revoke
- Tables are additive; leaving empty tables is safe
