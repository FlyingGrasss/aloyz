# Decisions

Retrospective ADRs extracted from `progress.md` on 2026-12-10. Add new ADRs going forward; do not rewrite these.

## ADR-001: Salonappy sync uses a durable job, not one long request

- Date: 2026-11-30
- Status: accepted
- Context: the owner-triggered Salonappy sync can exceed a serverless request and fail mid-import.
- Options considered:
  - Chosen: a durable per-business job with a conditional lease/fencing, bounded phase and cursor progress, a safe status API, and dashboard-driven continuation.
  - Rejected: one long request — not resumable and prone to timeouts.
  - Rejected: a cron worker — the user explicitly does not want a cron.
- Decision: implement a resumable job with bounded batches and no cron.
- Reason: the sync must survive a serverless timeout, retry safely, and remain owner-driven.
- Consequences: job rows, lease handling, progress UI, and idempotent apply are required; raw customer payloads should not be stored in job rows.
- Links: `progress.md` 2026-11-30, `prisma/schema.prisma`, `app/api/admin/salonappy-sync/route.ts`.

## ADR-002: Cancellations wait for a complete booking scan

- Date: 2026-11-30
- Status: accepted
- Context: a partial booking scan can make an existing booking look missing.
- Options considered:
  - Chosen: gate cancellations on a completed booking page/detail scan.
  - Rejected: cancel appointments as pages arrive — a later page could prove the appointment still exists.
- Decision: only apply cancellations after the scan is complete.
- Reason: prevents destructive false cancellations.
- Consequences: the job needs a booking-complete checkpoint before the cancellation phase.
- Links: `progress.md` 2026-11-30.

## ADR-003: Package session deduction is idempotent on Geldi

- Date: 2026-11-07
- Status: accepted
- Context: marking a checkout or appointment as Geldi must deduct one package session without double-counting.
- Options considered:
  - Chosen: apply and revert usage on state transitions with an idempotency key; repeat Geldi is a no-op.
  - Rejected: a plain decrement on every click — repeated clicks and reversions would corrupt remaining counts.
- Decision: derive package usage from appointment/checkout transitions and store an idempotent usage key.
- Reason: the same action must produce the same result on retry.
- Consequences: matching by customer and service must be explicit; revert on Gelmedi/delete must restore the session.
- Links: `progress.md` 2026-11-07, `lib/packageUsage.ts`.

## ADR-004: Mobile calendar is a full-bleed daily staff view

- Date: 2026-11-05
- Status: accepted
- Context: the desktop weekly calendar does not fit a phone and requires horizontal scrolling.
- Options considered:
  - Chosen: a daily staff-column calendar with a single full-width date header, all visible staff columns fitting the viewport, compact appointment blocks, and no page-level filters.
  - Rejected: reuse the desktop weekly layout on phone — unreadable and scroll-heavy.
  - Rejected: keep page-level staff/settings controls above the mobile grid — consumed the limited vertical space.
- Decision: mobile opens the daily staff view with only the top navbar and date header above the grid.
- Reason: the schedule itself is the task on a phone.
- Consequences: desktop weekly/monthly views stay unchanged; phone-width manual checks are still recommended.
- Links: `progress.md` 2026-11-05, `components/dashboard/app/calendar.tsx`.

## ADR-005: Admin sync authorization is global admin or active owner

- Date: 2026-11-25
- Status: accepted
- Context: the Salonappy sync button is visible on the dashboard but must not be available to every authenticated employee.
- Options considered:
  - Chosen: allow a global admin or an `ACTIVE` owner membership for the target business.
  - Rejected: allow any authenticated employee — violates least privilege.
- Decision: authorize the exact business and role at the route boundary.
- Reason: the sync mutates bookings, package sales, and payments.
- Consequences: anonymous and employee requests return 403; the button is rendered only for the permitted roles.
- Links: `progress.md` 2026-11-25, `app/api/admin/salonappy-sync/route.ts`.

## ADR-006: Package usage is derived from Geldi transitions

- Date: 2026-11-07
- Status: accepted
- Context: marking a checkout or appointment as Geldi must deduct one package session; repeated clicks and reversals must not corrupt counts.
- Options considered:
  - Chosen: derive usage from state transitions with an idempotent usage key; repeat Geldi is a no-op; Gelmedi or delete restores the session.
  - Rejected: decrement on every click — double-counts and cannot revert safely.
  - Rejected: store a mutable counter without provenance — no way to audit or repair.
- Decision: apply and revert package usage on transitions; match customer by phone then name, service by `serviceId` then description, and return the changed sale/line.
- Reason: retries and UI double-submits must be safe.
- Consequences: usage keys and transaction boundaries need tests; package rows show used and remaining counts.
- Links: `progress.md` 2026-11-07, `lib/packageUsage.ts`, feature `package-session-usage`.
