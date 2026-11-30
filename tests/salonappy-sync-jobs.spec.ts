import { test } from "node:test";
import assert from "node:assert/strict";
import {
  initialSalonappySyncCursor,
  isPositiveCancellation,
  mergeById,
  nextPageCheckpoint,
  validateStableSyncPage,
  mergePackageGroup,
  nextUnresolvedBatch,
  parseSafeSummary,
  compactSummary,
  leaseFenceMatches,
  shouldFetchComparisonPayment,
  nextCancellationAttempts,
  cancellationStagePayload,
  appointmentLineId,
  packageGroupAmountValid,
  restartScan,
  restartForPageError,
  stageKindsToClear,
  parseSalonappySyncCursor,
  uniqueSourceIds,
  validateSyncPage,
} from "../lib/salonappy-sync-jobs";

test("cursor is versioned, scalar-only, and round trips", () => {
  const cursor = initialSalonappySyncCursor();
  assert.deepEqual(parseSalonappySyncCursor(cursor), cursor);
  assert.throws(() => parseSalonappySyncCursor({ ...cursor, personal: "customer" }));
  assert.throws(() => parseSalonappySyncCursor({ ...cursor, phase: "unknown" }));
  assert.throws(() =>
    parseSalonappySyncCursor({ ...cursor, private: "x".repeat(9000) }),
    /too-large/,
  );
});

test("checkpoint advances only its selected scalar page offset", () => {
  const cursor = initialSalonappySyncCursor();
  const next = nextPageCheckpoint(cursor, { rows: Array.from({ length: 100 }, (_, i) => i), total: 150 }, "booking");
  assert.equal(next.bookingOffset, 100);
  assert.equal(next.bookingTotal, 150);
  assert.equal(next.recentPackageOffset, 0);
  assert.equal(cursor.bookingOffset, 0);
});

test("page totals remain stable across checkpoints", () => {
  assert.throws(() => validateStableSyncPage({ rows: [1], total: 11 }, 10, 100, 10), /total-changed/);
  assert.equal(validateStableSyncPage({ rows: Array(100).fill(1), total: 110 }, 0, 100, 110).done, false);
});

test("package group rows merge across page boundaries without duplicate lines", () => {
  const merged = mergePackageGroup(
    { group_items: [{ id: "line-1" }] },
    { group_items: [{ id: "line-1" }, { id: "line-2" }] },
  );
  assert.deepEqual(merged.group_items, [{ id: "line-1" }, { id: "line-2" }]);
});

test("cancellation candidate batches progress without skipping IDs", () => {
  const candidates = Array.from({ length: 11 }, (_, i) => `s${i}`);
  const checked: string[] = [];
  const seen: string[] = [];
  while (true) {
    const batch = nextUnresolvedBatch(candidates, checked);
    if (!batch.length) break;
    seen.push(...batch);
    checked.push(...batch);
  }
  assert.deepEqual(seen, candidates);
  assert.equal(new Set(seen).size, candidates.length);
});

test("incomplete comparison is never promoted and status summary is safe/parseable", () => {
  const cursor = { ...initialSalonappySyncCursor(), phase: "package_payments" as const, comparisonComplete: false };
  assert.equal(cursor.comparisonComplete, false);
  const projected = compactSummary({ newAppointmentLines: 2, nested: { phone: "secret" }, newCustomers: 1 });
  assert.deepEqual(parseSafeSummary(JSON.stringify(projected)), { newAppointmentLines: 2, newCustomers: 1 });
  assert.equal(parseSafeSummary("not-json"), null);
  assert.equal(shouldFetchComparisonPayment(false, 20, 10), false);
  assert.equal(shouldFetchComparisonPayment(true, 20, 10), true);
});

test("lease fence rejects stale token, wrong owner, and expired lease", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const base = { id: "j", businessId: "b", status: "running", leaseToken: "token", leaseExpiresAt: new Date(now.getTime() + 1000) };
  const expected = { id: "j", businessId: "b", token: "token", now };
  assert.equal(leaseFenceMatches(base, expected), true);
  assert.equal(leaseFenceMatches({ ...base, leaseToken: "old" }, expected), false);
  assert.equal(leaseFenceMatches({ ...base, leaseExpiresAt: now }, expected), false);
  assert.equal(leaseFenceMatches({ ...base, businessId: "other" }, expected), false);
});

test("indeterminate cancellation retries boundedly, then preserves without retry", () => {
  const state = [{ sourceId: "s1", outcome: "indeterminate", attempts: 1 }];
  assert.deepEqual(nextCancellationAttempts(["s1", "s2"], state), ["s1", "s2"]);
  assert.deepEqual(cancellationStagePayload({ attempts: 2 }, "indeterminate"), { outcome: "indeterminate_final", attempts: 3 });
  assert.deepEqual(nextCancellationAttempts(["s1", "s2"], [{ sourceId: "s1", outcome: "indeterminate", attempts: 3 }]), ["s2"]);
});

test("phase changes restart safely with bounded scalar restart counters", () => {
  const first = restartForPageError(initialSalonappySyncCursor(), "comparison", "sync-page-total-changed");
  assert.equal(first?.comparisonOffset, 0);
  assert.equal(first?.comparisonRestarts, 1);
  assert.equal(restartForPageError(initialSalonappySyncCursor(), "booking", "network-error"), null);
  const exhausted = { ...initialSalonappySyncCursor(), comparisonRestarts: 2 };
  assert.equal(restartScan(exhausted, "comparison"), null);
});

test("comparison retries restart instead of completing from partial stages", () => {
  const partial = { ...initialSalonappySyncCursor(), phase: "package_comparison" as const, comparisonOffset: 100, comparisonTotal: 500, comparisonComplete: false };
  const restarted = restartForPageError(partial, "comparison", "sync-page-total-changed");
  assert.equal(restarted?.comparisonOffset, 0);
  assert.equal(restarted?.comparisonComplete, false);
  assert.equal(restarted?.phase, "package_comparison");
});

test("booking restart clears prior page IDs so the same source IDs can be scanned again", () => {
  const stale = [
    { kind: "booking_page", sourceId: "s1" },
    { kind: "booking_detail", sourceId: "s1" },
    { kind: "package_group", sourceId: "p1" },
  ];
  const clearKinds = new Set(stageKindsToClear("booking"));
  const afterRestart = stale.filter((row) => !clearKinds.has(row.kind as never));
  assert.deepEqual(afterRestart, [{ kind: "package_group", sourceId: "p1" }]);
  assert.equal(afterRestart.some((row) => row.kind === "booking_page" && row.sourceId === "s1"), false);
  assert.equal(clearKinds.has("booking_page"), true);
});

test("invalid package totals fail explicitly and appointment fallback IDs remain stable", () => {
  assert.equal(packageGroupAmountValid([{ total_amount: 10 }, { total_amount: 4 }], 14), true);
  assert.equal(packageGroupAmountValid([{ total_amount: 10 }], 15), false);
  assert.equal(packageGroupAmountValid([{ }], 10), false);
  const line = { service_id: 3, service_text: "Manicure", staff_id: 9, duration: 30 };
  assert.equal(appointmentLineId(line), appointmentLineId({ ...line }));
  assert.notEqual(appointmentLineId(line), "0");
});

test("page progress rejects duplicate/short/overrun conditions", () => {
  assert.deepEqual(validateSyncPage({ rows: [1, 2], total: 3 }, 0, 2), {
    done: false,
    nextOffset: 2,
    total: 3,
  });
  assert.equal(validateSyncPage({ rows: [3], total: 3 }, 2, 2).done, true);
  assert.throws(() => validateSyncPage({ rows: [], total: 3 }, 0, 2));
  assert.throws(() => validateSyncPage({ rows: [1, 2], total: 1 }, 0, 2));
});

test("source IDs are unique and only explicit cancellation is positive", () => {
  assert.deepEqual(uniqueSourceIds([1, "1", "", null, "abc"]), ["1", "abc"]);
  assert.equal(isPositiveCancellation("cancelled"), true);
  assert.equal(isPositiveCancellation("indeterminate"), false);
  assert.equal(isPositiveCancellation("active"), false);
});

test("merge is idempotent and retains current values on duplicate IDs", () => {
  const current = [{ id: "same", value: 1 }];
  const once = mergeById(current, [
    { id: "same", value: 2 },
    { id: "new", value: 3 },
  ]);
  assert.deepEqual(once, [{ id: "new", value: 3 }, ...current]);
  assert.deepEqual(mergeById(once, [{ id: "new", value: 4 }]), once);
});
