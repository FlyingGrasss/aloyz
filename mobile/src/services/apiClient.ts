import { sessionStorage } from "@/storage/sessionStorage";

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL || "https://www.aloyz.co"
).replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const REQUEST_TIMEOUT_MS = 30_000;

type JsonRequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  authenticated?: boolean;
};

async function request<T>(path: string, options: JsonRequestOptions = {}): Promise<T> {
  const { body, authenticated = true, ...requestOptions } = options;
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (authenticated) {
    const token = await sessionStorage.getToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }

  const requestInit: RequestInit = {
    ...requestOptions,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...requestInit,
      signal: controller.signal,
    });
  } catch (caught) {
    if (caught instanceof Error && caught.name === "AbortError") {
      throw new ApiError(
        "İstek zaman aşımına uğradı. Lütfen bağlantınızı kontrol edip yeniden deneyin.",
        408,
        "REQUEST_TIMEOUT",
      );
    }
    throw new ApiError(
      "Sunucuya bağlanılamadı. Lütfen internet bağlantınızı kontrol edin.",
      0,
      "NETWORK_ERROR",
    );
  } finally {
    clearTimeout(timeout);
  }

  if (response.status === 204) return undefined as T;
  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  } & T;

  if (!response.ok) {
    if (response.status === 401) await sessionStorage.clearToken();
    throw new ApiError(payload.error || "İstek tamamlanamadı.", response.status, payload.code);
  }
  return payload;
}

export const apiClient = {
  get<T>(path: string, authenticated = true) {
    return request<T>(path, { method: "GET", authenticated });
  },
  post<T>(path: string, body?: unknown, authenticated = true) {
    return request<T>(path, { method: "POST", body, authenticated });
  },
  patch<T>(path: string, body?: unknown) {
    return request<T>(path, { method: "PATCH", body });
  },
  delete<T>(path: string, body?: unknown) {
    return request<T>(path, { method: "DELETE", body });
  },
};
