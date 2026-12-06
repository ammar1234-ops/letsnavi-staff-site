# Fair-pay video attribution (staff stubs)

**Spec:** Project `docs/fair-pay-video-attribution.md`  
**ACL:** Project `docs/staff-agents-dashboard-matrix.md`  
**As of:** 24 Nov 2026 (America/Chicago)

## What this PR stubs

- Nav **Fair pay** on staff.letsnavi.com (role-gated).
- Empty contract UI for tours, signups, video credits, Adan schedule, Hassan cut-on-4, Jophil solo viral, review queue, Sameer objectives / board rollup, and agent companion daily/weekly summaries.
- HQ API `GET /api/staff/hq/fair-pay/*` returning ACL-gated stub contracts — **no invented rows or dollars**.
- Dashboard ACL slices: `fair_pay_own`, `fair_pay_schedule`, `fair_pay_production_lead`, `fair_pay_jophil_solo`, `fair_pay_review`, `fair_pay_objectives`, `fair_pay_assign_split`, `fair_pay_board_rollup`, `fair_pay_payouts_company` (locked off / awaiting Ammar rates).

## Locked rules (do not invent)

| Rule | Stub behavior |
|---|---|
| Log tours / signups | Panels ready; empty until ingestion exists |
| Log video production credits | Panels ready; empty until credit register exists |
| Adan 7-day 21-post (Reel/TikTok/YT, max 2 copies → ~10 creatives) | Schedule contract shown to CMO; no fake slots |
| Hassan cut on 4 | Ledger panel for production lead; empty |
| Jophil full solo viral | Solo-flag panel; empty |
| Submit → Adan+Sameer review → assign | Review queue stub |
| Sameer objectives → Adan split | Objectives + split panels |
| Sameer → board | Board rollup stub |
| Employee dashboard + companion | Today module + companion daily/weekly stubs |

## Access

| Who | Fair-pay lane |
|---|---|
| Marketing staff | Own logs + companion |
| Hassan | Own + production lead / cut-on-4 |
| Adan | Schedule, review, assign/split, combined marketing credit view |
| Sameer (`board_coo`) | Review + objectives + board rollup — **COO only**, not marketing money |
| Ammar + Shivam | Company payout slice only when rates exist |

## Merge gate

Ammar release yes 24 Nov 2026 — merge authorized for this PR. **No Vercel** cutover from this release.
