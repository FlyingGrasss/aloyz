/** Pure protocol helpers for the durable Salonappy job worker. */
export const SALONAPPY_SYNC_BUSINESS_ID = "cmsg51y28000004l6hacg2plq";
export const SALONAPPY_CURSOR_VERSION = 1;
export const SALONAPPY_CURSOR_MAX_BYTES = 8 * 1024;

export type SalonappySyncPhase =
  | "booking_scan"
  | "booking_details"
  | "booking_cancel_check"
  | "recent_packages"
  | "package_comparison"
  | "package_payments"
  | "apply"
  | "cleanup";

export type SalonappySyncCursor = {
  version: 1;
  phase: SalonappySyncPhase;
  bookingOffset: number;
  bookingTotal: number | null;
  recentPackageOffset: number;
  recentPackageTotal: number | null;
  comparisonOffset: number;
  comparisonTotal: number | null;
  comparisonComplete: boolean;
  cancellationCursor: number;
  bookingRestarts: number;
  recentPackageRestarts: number;
  comparisonRestarts: number;
};

const phases: ReadonlySet<string> = new Set([
  "booking_scan",
  "booking_details",
  "booking_cancel_check",
  "recent_packages",
  "package_comparison",
  "package_payments",
  "apply",
  "cleanup",
]);

export function initialSalonappySyncCursor(): SalonappySyncCursor {
  return {
    version: SALONAPPY_CURSOR_VERSION,
    phase: "booking_scan",
    bookingOffset: 0,
    bookingTotal: null,
    recentPackageOffset: 0,
    recentPackageTotal: null,
    comparisonOffset: 0,
    comparisonTotal: null,
    comparisonComplete: false,
    cancellationCursor: 0,
    bookingRestarts: 0,
    recentPackageRestarts: 0,
    comparisonRestarts: 0,
  };
}

/** Validate scalar-only resumable state, rejecting PII and oversized JSON. */
export function parseSalonappySyncCursor(value: unknown): SalonappySyncCursor {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid-sync-cursor");
  }
  const raw = value as Record<string, unknown>;
  const bytes = new TextEncoder().encode(JSON.stringify(raw)).byteLength;
  if (bytes > SALONAPPY_CURSOR_MAX_BYTES) throw new Error("sync-cursor-too-large");
  const validCount = (n: unknown) =>
    n === null || (typeof n === "number" && Number.isSafeInteger(n) && n >= 0);
  if (
    raw.version !== 1 ||
    typeof raw.phase !== "string" ||
    !phases.has(raw.phase) ||
    !Number.isSafeInteger(raw.bookingOffset) ||
    Number(raw.bookingOffset) < 0 ||
    !validCount(raw.bookingTotal) ||
    !Number.isSafeInteger(raw.recentPackageOffset) ||
    Number(raw.recentPackageOffset) < 0 ||
    !validCount(raw.recentPackageTotal) ||
    !Number.isSafeInteger(raw.comparisonOffset) ||
    Number(raw.comparisonOffset) < 0 ||
    !validCount(raw.comparisonTotal) ||
    typeof raw.comparisonComplete !== "boolean" ||
    !Number.isSafeInteger(raw.cancellationCursor) || Number(raw.cancellationCursor) < 0 ||
    !Number.isSafeInteger(raw.bookingRestarts) || Number(raw.bookingRestarts) < 0 ||
    !Number.isSafeInteger(raw.recentPackageRestarts) || Number(raw.recentPackageRestarts) < 0 ||
    !Number.isSafeInteger(raw.comparisonRestarts) || Number(raw.comparisonRestarts) < 0 ||
    Object.keys(raw).some((key) =>
      ![
        "version",
        "phase",
        "bookingOffset",
        "bookingTotal",
        "recentPackageOffset",
        "recentPackageTotal",
        "comparisonOffset",
        "comparisonTotal",
        "comparisonComplete",
        "cancellationCursor",
        "bookingRestarts",
        "recentPackageRestarts",
        "comparisonRestarts",
      ].includes(key),
    )
  ) {
    throw new Error("invalid-sync-cursor");
  }
  return raw as unknown as SalonappySyncCursor;
}

/** Validate API pagination without treating a failed/short page as completion. */
export function validateSyncPage<T>(
  page: { rows: T[]; total: number },
  offset: number,
  limit: number,
): { done: boolean; nextOffset: number; total: number } {
  if (
    !Array.isArray(page.rows) ||
    !Number.isSafeInteger(page.total) ||
    page.total < 0 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    page.rows.length > limit ||
    offset + page.rows.length > page.total ||
    (page.rows.length < limit && offset + page.rows.length < page.total)
  ) {
    throw new Error("invalid-sync-page");
  }
  return {
    done: offset + page.rows.length >= page.total,
    nextOffset: offset + page.rows.length,
    total: page.total,
  };
}

export function uniqueSourceIds(values: readonly unknown[]): string[] {
  const ids = new Set<string>();
  for (const value of values) {
    const id = String(value ?? "").trim();
    if (id) ids.add(id);
  }
  return [...ids];
}

export function isPositiveCancellation(value: unknown): boolean {
  return value === "cancelled";
}

/** Merge helper used by apply code: additions are idempotent by stable ID. */
export function mergeById<T extends { id: string }>(
  current: readonly T[],
  additions: readonly T[],
): T[] {
  const existing = new Set(current.map((row) => row.id));
  return [...additions.filter((row) => !existing.has(row.id)), ...current];
}

export function advanceCursor(cursor: SalonappySyncCursor): SalonappySyncCursor {
  const next = { ...cursor };
  const phases: SalonappySyncPhase[] = [
    "booking_scan", "booking_details", "booking_cancel_check",
    "recent_packages", "package_comparison", "package_payments", "apply", "cleanup",
  ];
  const index = phases.indexOf(next.phase);
  next.phase = phases[Math.min(index + 1, phases.length - 1)];
  return next;
}

export function nextPageCheckpoint(
  cursor: SalonappySyncCursor,
  page: { rows: unknown[]; total: number },
  kind: "booking" | "recentPackage" | "comparison",
): SalonappySyncCursor {
  const offsetKey = kind === "booking" ? "bookingOffset" : kind === "recentPackage" ? "recentPackageOffset" : "comparisonOffset";
  const totalKey = kind === "booking" ? "bookingTotal" : kind === "recentPackage" ? "recentPackageTotal" : "comparisonTotal";
  const result = validateSyncPage(page, cursor[offsetKey], 100);
  return { ...cursor, [offsetKey]: result.nextOffset, [totalKey]: result.total } as SalonappySyncCursor;
}

export function validateStableSyncPage<T>(page: { rows: T[]; total: number }, offset: number, limit: number, expectedTotal: number | null) {
  const result = validateSyncPage(page, offset, limit);
  if (expectedTotal !== null && expectedTotal !== result.total) throw new Error("sync-page-total-changed");
  return result;
}

export function mergePackageGroup<T extends { group_items?: unknown[] }>(previous: T | null, incoming: T): T {
  if (!previous) return incoming;
  const items = [...(previous.group_items || []), ...(incoming.group_items || [])];
  const ids = new Set<string>();
  const unique = items.filter((item) => {
    const id = item && typeof item === "object" ? String((item as { id?: unknown }).id ?? "") : "";
    if (!id) return true;
    if (ids.has(id)) return false;
    ids.add(id);
    return true;
  });
  return { ...previous, ...incoming, group_items: unique };
}

export function nextUnresolvedBatch(candidates: readonly string[], checked: readonly string[], limit = 4): string[] {
  const done = new Set(checked);
  return uniqueSourceIds(candidates).filter((id) => !done.has(id)).slice(0, Math.min(4, limit));
}

export function leaseFenceMatches(job: { id: string; businessId: string; status: string; leaseToken: string | null; leaseExpiresAt: Date | null }, expected: { id: string; businessId: string; token: string; now: Date }): boolean {
  return job.id === expected.id &&
    job.businessId === expected.businessId &&
    job.status === "running" &&
    job.leaseToken === expected.token &&
    job.leaseExpiresAt !== null &&
    job.leaseExpiresAt.getTime() > expected.now.getTime();
}

export function shouldFetchComparisonPayment(comparisonComplete: boolean, sourcePaid: number, currentPaid: number): boolean {
  return comparisonComplete && Number.isFinite(sourcePaid) && Number.isFinite(currentPaid) && sourcePaid > currentPaid + 0.01;
}

export function nextCancellationAttempts(
  candidates: readonly string[],
  outcomes: readonly { sourceId: string; outcome: string; attempts: number }[],
  limit = 4,
  maxAttempts = 3,
): string[] {
  const state = new Map(outcomes.map((row) => [row.sourceId, row]));
  return uniqueSourceIds(candidates).filter((id) => {
    const row = state.get(id);
    return !row || (row.outcome === "indeterminate" && row.attempts < maxAttempts);
  }).slice(0, Math.min(4, limit));
}

export function cancellationStagePayload(previous: unknown, outcome: string): { outcome: string; attempts: number } {
  const prior = previous && typeof previous === "object" ? previous as { attempts?: unknown } : {};
  const attempts = Number.isSafeInteger(prior.attempts) && Number(prior.attempts) >= 0 ? Number(prior.attempts) + 1 : 1;
  return {
    outcome: outcome === "cancelled" || outcome === "active" ? outcome : attempts >= 3 ? "indeterminate_final" : "indeterminate",
    attempts,
  };
}

export function appointmentLineId(line: { id?: string | number; service_id?: string | number; service_text?: string; staff_id?: string | number; duration?: string | number }): string {
  if (line.id !== undefined && String(line.id).trim()) return String(line.id);
  const key = [line.service_id, line.service_text, line.staff_id, line.duration].map((v) => String(v ?? "").trim()).join("|");
  if (key.replace(/\|/g, "")) return `derived-${Array.from(key).reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261).toString(36)}`;
  throw new Error("invalid-booking-service-line");
}

export function packageGroupAmountValid(items: readonly { total_amount?: unknown }[], sourceTotal: unknown): boolean {
  const total = Number(sourceTotal);
  if (!items.length || items.some((item) => item.total_amount === undefined || item.total_amount === null || item.total_amount === "" || !Number.isFinite(Number(item.total_amount)))) return false;
  const sum = items.reduce((value, item) => value + Number(item.total_amount), 0);
  return Number.isFinite(total) && Math.abs(Math.round(sum * 100) / 100 - Math.round(total * 100) / 100) <= 0.01;
}

export type RestartKind = "booking" | "recentPackage" | "comparison";
export function stageKindsToClear(kind: RestartKind): Array<"booking_page" | "booking_detail" | "booking_cancel_check" | "package_group" | "package_payment"> {
  if (kind === "booking") return ["booking_page", "booking_detail", "booking_cancel_check"];
  if (kind === "recentPackage") return ["package_group", "package_payment"];
  return ["package_group"];
}

export function restartScan(cursor: SalonappySyncCursor, kind: RestartKind, maxRestarts = 2): SalonappySyncCursor | null {
  const countKey = kind === "booking" ? "bookingRestarts" : kind === "recentPackage" ? "recentPackageRestarts" : "comparisonRestarts";
  if (cursor[countKey] >= maxRestarts) return null;
  const next = { ...cursor, [countKey]: cursor[countKey] + 1 };
  if (kind === "booking") return { ...next, phase: "booking_scan", bookingOffset: 0, bookingTotal: null };
  if (kind === "recentPackage") return { ...next, phase: "recent_packages", recentPackageOffset: 0, recentPackageTotal: null };
  return { ...next, phase: "package_comparison", comparisonOffset: 0, comparisonTotal: null, comparisonComplete: false };
}

export function restartForPageError(cursor: SalonappySyncCursor, kind: RestartKind, errorCode: string, maxRestarts = 2): SalonappySyncCursor | null {
  if (errorCode !== "invalid-sync-page" && errorCode !== "sync-page-total-changed") return null;
  return restartScan(cursor, kind, maxRestarts);
}

export function compactSummary(value: unknown): Record<string, number | string> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, number | string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === "number" && Number.isFinite(raw)) result[key] = raw;
    else if (typeof raw === "string") result[key] = raw;
  }
  return result;
}

export function parseSafeSummary(value: string | null): Record<string, number | string> | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return compactSummary(parsed);
  } catch { return null; }
}
