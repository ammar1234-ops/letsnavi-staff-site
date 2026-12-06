# CFO Budgeter vitals (staff.letsnavi.com)

**As of:** 24 November 2026 (America/Chicago)  
**Audience:** Claude Code CEO on the PC (live wiring) · Ammar for merge only  
**Look:** app.letsnavi.com **build 30** HUD (Inter + Roboto Mono, glass panels, `#ff1238`)

## What this ships

- Staff nav **CFO Budgeter** for `owner` (Ammar) and `board_cfo` (Shivam / CFO&CLO) only.
- Read-only API `GET /api/staff/hq/engineering/billing/cfo-vitals`.
- Summaries: headline spend, **by vendor**, **by category**, **by seat line**, **cost per accepted change**.
- **Stub mode when the API is down** (503 / 404 / network): same layout with Waiting / empty panels + wiring contract. **No fake dollars.**

## Where Budgeter data lives

| Piece | Fact |
|---|---|
| Budgeter | Money-department **agent seat** (`budgeter`), not a third-party SaaS |
| Register | HQ tables `navi_billing_*` + agent run usage (`money_view`) |
| Existing Ammar UI | agents/data Money view → `/billing/money` (owner write/read) |
| CFO surface | staff site → Budgeter view (owner + `board_cfo` read) |

## Access (Ammar ACL matrix, 23 Nov 2026)

| Seat | Access |
|---|---|
| `owner` (Ammar) | Yes — company-wide earnings / budgets / cost / profit / payees |
| `board_cfo` (Shivam) | Yes, read-only company register (owner-scoped via `NAVI_OWNER_USER_ID`) |
| Everyone else | 403; nav hidden |

Marketers see personal + department income on Marketing — never this Budgeter register.  
Client gate also honors `dashboard_acl.flags.budgeter_full_financials` (company-wide money only).

## Claude PC must supply (live)

Until these are true on the serving API, staff shows **schema stubs** + the wiring contract — not placeholder dollars.

1. **HQ engineering billing enabled** with:
   - `NAVI_HQ_ENGINEERING_ENABLED=1`
   - `AMMAR_HQ_DATABASE_URL`
   - `NAVI_HQ_ENGINEERING_WORKER_TOKEN`
   - `NAVI_OWNER_USER_ID`
   - `NAVI_OWNER_EMAIL`
2. **Route the endpoint** from staff.letsnavi.com:
   - Today `staff_site/vercel.json` rewrites all `/api/staff/*` to the app Railway.
   - Cutover (or a path rewrite) must serve `/api/staff/hq/engineering/billing/cfo-vitals` from the HQ API that holds the Money register.
   - **Do not** re-point the Vercel Git project from this PR.
3. **CFO seat:** keep/assign the closed `board_cfo` seat to Shivam. No new grant UI in this PR.
4. **Vendor name seed (LA-104, Ammar yes 24 Nov):** names only, **null amounts**. Apply SQL after HQ DB + `navi_billing_accounts` exist (step below). Empty live data without seed is also valid (shows “None recorded”); invented dollars are not.
5. **Optional stub catalog** in `budgeter.js` `emptySchema`: **HOLD** — register seed is the designed path.

## Vendor name seed (apply on PC after HQ DB)

Script: `api/migrations/20261124_001_budgeter_vendor_name_seed.sql`

Seeds Waiting vendor cards (Vercel, GitHub, Neon×2, Nous, OpenCode, LiteScrape, Twilio, GoDaddy, Muse Code, Outlook, Cloudflare, Resend, Gemini). **Skips** Railway / Claude API / Codex (known). **Holds** Squarespace vs Shopify, Gmail, iCloud until ownership confirmed. **No** charges, subscriptions, credits, or prices.

```bash
# HQ Postgres only (AMMAR_HQ_DATABASE_URL host). owner_id = NAVI_OWNER_USER_ID.
psql "$HQ_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -v owner_id="$NAVI_OWNER_USER_ID" \
  -f api/migrations/20261124_001_budgeter_vendor_name_seed.sql
```

Idempotent on `(created_by, company, account_label)`. Re-run safe. Then hard-refresh staff CFO Budgeter once `cfo-vitals` is routed to this API.

## Out of scope here

- Production merge / Railway / Vercel cutover or Git re-point (Ammar plain yes; no Vercel from seed PR)
- Applying this seed before HQ Postgres + billing tables exist
- Broadening Money register writes beyond Ammar
- Customer revenue / Stripe ticket totals (separate board analytics)
- Seat→service binds and invoice lines (Ammar records real bills later)
