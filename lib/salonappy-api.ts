const API_BASE = "https://web-api.salonappy.com/api";

type FetchOptions = {
  timeoutMs?: number;
  attempts?: number;
};
export type SalonappyRequestOptions = FetchOptions;

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

export type SalonappyBooking = {
  session: string | number;
  client_name: string;
  client_phone_number?: string;
  date: string;
  time_text?: string;
  status_text?: string;
  service_title?: string;
  [key: string]: unknown;
};

export type SalonappyBookingDetail = {
  details?: {
    client_name?: string;
    client_phone_number?: string;
    date?: string;
    time_text?: string;
    time_text_24?: string;
    notes?: string;
    created_at?: string;
    is_cancelled?: boolean;
    [key: string]: unknown;
  };
  services?: Array<{
    id?: string | number;
    staff_id?: string | number;
    staff_name?: string;
    service_id?: string | number;
    service_text?: string;
    duration?: string | number;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
};

export type SalonappyCancellationOutcome = "cancelled" | "active" | "indeterminate";

/** Classifies only the explicit boolean field; all other shapes stay unknown. */
export function classifySalonappyCancellation(value: unknown): SalonappyCancellationOutcome {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "indeterminate";
  const envelope = value as Record<string, unknown>;
  if (envelope.status !== undefined && envelope.status !== 1) return "indeterminate";
  const data = envelope.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return "indeterminate";
  const booking = (data as Record<string, unknown>).booking;
  if (!booking || typeof booking !== "object" || Array.isArray(booking)) return "indeterminate";
  const details = (booking as Record<string, unknown>).details;
  if (!details || typeof details !== "object" || Array.isArray(details)) return "indeterminate";
  const cancelled = (details as Record<string, unknown>).is_cancelled;
  return cancelled === true ? "cancelled" : cancelled === false ? "active" : "indeterminate";
}

export type SalonappyPackageSale = {
  id: string | number;
  group_id?: string | number;
  is_group?: boolean;
  client_id?: string | number;
  client_name?: string;
  client_phone_number?: string;
  client_phone_number_local?: string;
  date?: string;
  service_id?: string | number;
  service_text?: string;
  quantity?: string | number;
  total_amount?: string | number;
  paid_amount?: string | number;
  seller_id?: string | number;
  seller_text?: string;
  notes?: string;
  created_at?: string;
  created_by?: string;
  type?: string;
  group_items?: SalonappyPackageLine[];
  [key: string]: unknown;
};

export type SalonappyPackageLine = {
  id?: string | number;
  service_id?: string | number;
  service_text?: string;
  quantity?: string | number;
  total_amount?: string | number;
  remaining_usage?: string | number;
  type?: string;
  [key: string]: unknown;
};

export type SalonappyPayment = {
  id: string | number;
  payment_method?: string;
  payment_method_text?: string;
  amount?: string | number;
  date?: string;
  created_at?: string;
  [key: string]: unknown;
};

function salonappyHeaders(): HeadersInit {
  const token = process.env.SALONAPPY_TOKEN;
  if (!token) throw new Error("Salonappy token is not configured");
  return {
    accept: "application/json, text/plain, */*",
    "accept-language": "tr-TR,tr;q=0.9,en;q=0.8",
    "user-agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    authorization: `Bearer ${token}`,
    origin: "https://webapp.salonappy.com",
    referer: "https://webapp.salonappy.com/",
    "x-language": "en",
    "x-platform": "web",
    "x-product": "sappy",
    "x-version": "2026.10.23.1",
    "x-device": "yE9CuHrHGQOKyLqwhfj463lwcOmqdscy",
  };
}

export type SalonappyResponseClass = "rate-limited" | "server-error" | "network-timeout" | "non-json" | "malformed-json" | "valid-object" | "http-error" | "invalid-envelope";
export type SalonappyDiagnostic = { status: number | null; contentType: string | null; size: number; path: string; errorClass: SalonappyResponseClass };
const MAX_RESPONSE_BYTES = 1_000_000;
export function classifySalonappyHttpStatus(status: number): SalonappyResponseClass {
  if (status === 429) return "rate-limited";
  if (status >= 500) return "server-error";
  return "http-error";
}
export function validateSalonappyEnvelope(value: Record<string, unknown>, path: string): boolean {
  if (value.status !== undefined && value.status !== 1 && !(value.status === 2 && path.endsWith("/booking/list"))) return false;
  const data = value.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  if (path.endsWith("/booking/list")) return Array.isArray((data as Record<string, unknown>).bookings);
  if (path.endsWith("/package_sale/list") || path.endsWith("/package_sale/list_v2")) {
    return Array.isArray((data as Record<string, unknown>).package_sales);
  }
  if (path.endsWith("/booking/detail")) {
    const booking = (data as Record<string, unknown>).booking;
    return booking !== null && typeof booking === "object" && !Array.isArray(booking);
  }
  if (path.endsWith("/package_sale/payments_v2")) {
    const paymentData = data as Record<string, unknown>;
    const total = paymentData.total_payment;
    return (typeof total === "number" && Number.isFinite(total)
      || typeof total === "string" && total.trim() !== "" && Number.isFinite(Number(total)))
      && Array.isArray(paymentData.payments);
  }
  return true;
}
export function parseSalonappyResponse(text: string, status: number, contentType: string | null, path: string): { value?: Record<string, unknown>; diagnostic: SalonappyDiagnostic } {
  const base: SalonappyDiagnostic = { status, contentType: contentType?.slice(0, 100) ?? null, size: Math.min(text.length, MAX_RESPONSE_BYTES), path, errorClass: "non-json" };
  if (text.length > MAX_RESPONSE_BYTES || !contentType?.toLowerCase().includes("json")) return { diagnostic: base };
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { diagnostic: { ...base, errorClass: "malformed-json" } }; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { diagnostic: base };
  return { value: value as Record<string, unknown>, diagnostic: { ...base, errorClass: "valid-object" } };
}

async function fetchJson<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const path = new URL(url).pathname;
  const attempts = Math.max(1, Math.min(options.attempts ?? 2, 2));
  let last: SalonappyDiagnostic = { status: null, contentType: null, size: 0, path, errorClass: "network-timeout" };
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(url, { headers: salonappyHeaders(), signal: AbortSignal.timeout(Math.min(options.timeoutMs ?? 4000, 4000)), cache: "no-store" });
      if (!response.ok) {
        const errorClass = classifySalonappyHttpStatus(response.status);
        last = { status: response.status, contentType: response.headers.get("content-type")?.slice(0, 100) ?? null, size: 0, path, errorClass };
        if (attempt + 1 < attempts && (errorClass === "server-error" || errorClass === "rate-limited")) continue;
        break;
      }
      const result = parseSalonappyResponse(await readBoundedResponse(response), response.status, response.headers.get("content-type"), path);
      last = result.diagnostic;
      if (result.value) {
        if (!validateSalonappyEnvelope(result.value, path)) {
          last = { ...result.diagnostic, errorClass: "invalid-envelope" };
          break;
        }
        return result.value as T;
      }
    } catch (error) {
      const errorClass = error instanceof Error && error.message === "response-too-large" ? "non-json" : "network-timeout";
      last = { status: null, contentType: null, size: 0, path, errorClass };
    }
  }
  console.warn("Salonappy response diagnostic", last);
  throw new Error(`Salonappy ${last.errorClass} (${path})`);
}
async function readBoundedResponse(response: Response): Promise<string> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("response-too-large");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("response-too-large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const run = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  };
  const size = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: size }, () => run()));
  return results;
}

export async function fetchCurrentBookingsPage(
  dateStart: string,
  offset: number,
  limit: number,
  options: SalonappyRequestOptions = {},
): Promise<{ rows: SalonappyBooking[]; total: number }> {
  const safeLimit = Math.max(1, Math.min(limit, 500));
  const url = `${API_BASE}/booking/list?offset=${Math.max(0, offset)}&limit=${safeLimit}&date_start=${dateStart}&date_end=2027-12-31&status=`;
  const json = await fetchJson<{ status?: number; data?: { bookings?: SalonappyBooking[]; total_records?: number } }>(url, options);
  if (!Array.isArray(json.data?.bookings)) throw new Error("Randevu listesi alınamadı");
  return { rows: json.data.bookings, total: Number(json.data.total_records) || 0 };
}

export async function fetchCurrentBookings(
  dateStart: string,
): Promise<SalonappyBooking[]> {
  const rows: SalonappyBooking[] = [];
  let offset = 0;
  for (let page = 0; page < 20; page += 1) {
    const { rows: pageRows, total } = await fetchCurrentBookingsPage(dateStart, offset, 500);
    rows.push(...pageRows);
    offset += pageRows.length;
    if (pageRows.length === 0 || (total > 0 && rows.length >= total)) break;
  }
  return rows;
}

export async function fetchBookingDetails(
  sessions: string[],
  options: SalonappyRequestOptions = {},
): Promise<Record<string, SalonappyBookingDetail>> {
  if (sessions.length > 100) throw new Error("Salonappy detail batch is too large");
  const pairs = await mapWithConcurrency(sessions, 4, async (session) => {
    const url = `${API_BASE}/booking/detail?session=${encodeURIComponent(session)}`;
    const json = await fetchJson<{
      status: number;
      data?: { booking?: SalonappyBookingDetail };
    }>(url, options);
    await sleep(100);
    if (json.status !== 1 || !json.data?.booking) return null;
    return { session, detail: json.data.booking };
  });
  const result: Record<string, SalonappyBookingDetail> = {};
  for (const pair of pairs) {
    if (pair) result[pair.session] = pair.detail;
  }
  return result;
}

/**
 * Checks up to four specific sessions omitted from the listing endpoint.
 * This is intentionally conservative: errors and ambiguous responses are unknown.
 */
export async function checkBookingCancellation(
  sessions: string[],
  options: SalonappyRequestOptions = {},
): Promise<Record<string, SalonappyCancellationOutcome>> {
  if (sessions.length > 4) throw new Error("Salonappy cancellation batch is too large");
  const boundedSessions = sessions;
  const outcomes: Record<string, SalonappyCancellationOutcome> = {};
  await Promise.all(boundedSessions.map(async (session) => {
    try {
      const url = `${API_BASE}/booking/detail?session=${encodeURIComponent(session)}`;
      const json = await fetchJson<unknown>(url, {
        ...options,
        attempts: 1,
        timeoutMs: Math.min(options.timeoutMs ?? 2500, 2500),
      });
      outcomes[session] = classifySalonappyCancellation(json);
    } catch {
      outcomes[session] = "indeterminate";
    }
  }));
  return outcomes;
}

export async function fetchRecentPackageSales(
  dateStart: string,
  dateEnd: string,
  options: SalonappyRequestOptions = {},
): Promise<SalonappyPackageSale[]> {
  const rows: SalonappyPackageSale[] = [];
  let offset = 0;
  for (let page = 0; page < 20; page += 1) {
    const { rows: pageRows, total } = await fetchRecentPackageSalesPage(dateStart, dateEnd, offset, 500, options);
    rows.push(...pageRows);
    offset += pageRows.length;
    if (pageRows.length === 0 || (total > 0 && rows.length >= total)) break;
  }
  return rows.filter(
    (row) => row.is_valid !== false && !(row as { deleted_at?: unknown }).deleted_at,
  );
}

export async function fetchRecentPackageSalesPage(
  dateStart: string,
  dateEnd: string,
  offset: number,
  limit: number,
  options: SalonappyRequestOptions = {},
): Promise<{ rows: SalonappyPackageSale[]; total: number }> {
  const safeLimit = Math.max(1, Math.min(limit, 500));
  const url = `${API_BASE}/package_sale/list?offset=${Math.max(0, offset)}&limit=${safeLimit}&date_start=${dateStart}&date_end=${dateEnd}`;
  const json = await fetchJson<{ status?: number; data?: { package_sales?: SalonappyPackageSale[]; total_records?: number } }>(url, options);
  if (!Array.isArray(json.data?.package_sales)) throw new Error("Paket satış listesi alınamadı");
  return { rows: json.data.package_sales, total: Number(json.data.total_records) || 0 };
}

export async function fetchAllPackageSales(
  attempts = 3,
): Promise<SalonappyPackageSale[]> {
  const fetchPage = (offset: number) => fetchAllPackageSalesPage(offset, 500, { attempts });

  const first = await fetchPage(0);
  const rows = [...first.rows];
  const offsets: number[] = [];
  for (let offset = 500; offset < first.total && offset < 30000; offset += 500) {
    offsets.push(offset);
  }
  if (offsets.length > 0) {
    const pages = await mapWithConcurrency(offsets, 4, fetchPage);
    for (const page of pages) rows.push(...page.rows);
  }
  return rows.filter(
    (row) => row.is_valid !== false && !(row as { deleted_at?: unknown }).deleted_at,
  );
}

export async function fetchAllPackageSalesPage(
  offset: number,
  limit: number,
  options: SalonappyRequestOptions = {},
): Promise<{ rows: SalonappyPackageSale[]; total: number }> {
  const safeLimit = Math.max(1, Math.min(limit, 500));
  const url = `${API_BASE}/package_sale/list_v2?offset=${Math.max(0, offset)}&limit=${safeLimit}`;
  const json = await fetchJson<{ status?: number; data?: { package_sales?: SalonappyPackageSale[]; total_records?: number } }>(url, options);
  if (!Array.isArray(json.data?.package_sales)) throw new Error("Paket satış listesi alınamadı");
  return { rows: json.data.package_sales, total: Number(json.data.total_records) || 0 };
}

export async function fetchPackagePayments(
  groupIds: string[],
  options: SalonappyRequestOptions = {},
): Promise<Record<string, { totalPayment: number; payments: SalonappyPayment[] }>> {
  if (groupIds.length > 100) throw new Error("Salonappy payment batch is too large");
  const pairs = await mapWithConcurrency(groupIds, 4, async (groupId) => {
    const url = `${API_BASE}/package_sale/payments_v2?package_sale_group_id=${encodeURIComponent(groupId)}`;
    const json = await fetchJson<{
      status: number;
      data?: { total_payment?: number; payments?: SalonappyPayment[] };
    }>(url, options);
    await sleep(100);
    if (json.status !== 1 || !json.data) return null;
    return {
      groupId,
      totalPayment: Number(json.data.total_payment) || 0,
      payments: Array.isArray(json.data.payments) ? json.data.payments : [],
    };
  });
  const result: Record<string, { totalPayment: number; payments: SalonappyPayment[] }> = {};
  for (const pair of pairs) {
    if (pair) result[pair.groupId] = pair;
  }
  return result;
}
