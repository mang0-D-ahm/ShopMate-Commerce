export type DataMode = "mock" | "api";

export const DATA_MODE: DataMode =
  process.env.NEXT_PUBLIC_DATA_MODE === "api" ? "api" : "mock";

export const IS_API_MODE = DATA_MODE === "api";

function resolveApiBaseUrl(rawValue: string | undefined): string {
  if (rawValue === undefined) {
    return "http://localhost:8000";
  }
  const trimmed = rawValue.trim();
  if (trimmed === "" || trimmed.toLowerCase() === "same-origin") {
    return "";
  }
  return trimmed.replace(/\/$/, "");
}

export const API_BASE_URL = resolveApiBaseUrl(
  process.env.NEXT_PUBLIC_API_BASE_URL
);

export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  code?: string;
  instance?: string;
  errors?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly title?: string;
  readonly code?: string;
  readonly errors?: unknown;
  readonly requestId?: string;

  constructor(params: {
    status: number;
    detail: string;
    title?: string;
    code?: string;
    errors?: unknown;
    requestId?: string;
  }) {
    super(params.detail);
    this.name = "ApiError";
    this.status = params.status;
    this.detail = params.detail;
    this.title = params.title;
    this.code = params.code;
    this.errors = params.errors;
    this.requestId = params.requestId;
  }
}

export function getErrorMessage(error: unknown, fallback = "Something went wrong."): string {
  if (error instanceof ApiError) {
    return error.detail || error.title || fallback;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function apiUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

let csrfPromise: Promise<string | null> | null = null;

export async function ensureCsrfToken(forceRefresh = false): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (!forceRefresh) {
    const existing = getCookie("csrf_token");
    if (existing) return existing;
  }
  if (!csrfPromise) {
    csrfPromise = (async () => {
      try {
        const res = await fetch(apiUrl("/v1/auth/csrf"), {
          method: "GET",
          credentials: "include",
        });
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as { csrfToken?: string } | null;
          return data?.csrfToken || getCookie("csrf_token");
        }
      } catch {
        // Ignore network errors here; actual mutating request will surface error cleanly
      } finally {
        csrfPromise = null;
      }
      return getCookie("csrf_token");
    })();
  }
  return csrfPromise;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const NO_REFRESH_PATHS = new Set([
  "/v1/auth/csrf",
  "/v1/auth/customer/login",
  "/v1/auth/customer/register",
  "/v1/auth/customer/refresh",
  "/v1/auth/customer/logout",
  "/v1/auth/customer/forgot-password",
  "/v1/auth/customer/reset-password",
  "/v1/auth/admin/login",
  "/v1/auth/admin/mfa/verify",
  "/v1/auth/admin/refresh",
  "/v1/auth/admin/logout",
]);

let customerRefreshInFlight: Promise<boolean> | null = null;
let staffRefreshInFlight: Promise<boolean> | null = null;

function inferRealm(path: string): "admin" | "customer" {
  if (
    path.startsWith("/v1/admin") ||
    path.startsWith("/v1/auth/admin") ||
    path.startsWith("/v1/ai/admin")
  ) {
    return "admin";
  }
  return "customer";
}

export async function refreshSession(realm: "admin" | "customer"): Promise<boolean> {
  const existing = realm === "admin" ? staffRefreshInFlight : customerRefreshInFlight;
  if (existing) return existing;

  const task = (async () => {
    try {
      const csrf = await ensureCsrfToken();
      const headers: Record<string, string> = {};
      if (csrf) {
        headers["X-CSRF-Token"] = csrf;
      }
      const endpoint =
        realm === "admin" ? "/v1/auth/admin/refresh" : "/v1/auth/customer/refresh";
      const res = await fetch(apiUrl(endpoint), {
        method: "POST",
        credentials: "include",
        headers,
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      if (realm === "admin") {
        staffRefreshInFlight = null;
      } else {
        customerRefreshInFlight = null;
      }
    }
  })();

  if (realm === "admin") {
    staffRefreshInFlight = task;
  } else {
    customerRefreshInFlight = task;
  }
  return task;
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  const requestId = res.headers.get("X-Request-Id") || undefined;
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("json")) {
    try {
      const payload = (await res.json()) as ProblemDetails & { message?: string };
      let detail = payload.detail || payload.message || payload.title;
      if (Array.isArray(payload.detail)) {
        detail = payload.detail
          .map((item: { msg?: string }) => item?.msg || JSON.stringify(item))
          .join("; ");
      }
      if (!detail) {
        detail = `Request failed (${res.status})`;
      }
      return new ApiError({
        status: payload.status ?? res.status,
        detail: String(detail),
        title: payload.title,
        code: payload.code,
        errors: payload.errors,
        requestId,
      });
    } catch {
      // Fallback below
    }
  }
  const text = await res.text().catch(() => "");
  return new ApiError({
    status: res.status,
    detail: text || res.statusText || `Request failed (${res.status})`,
    requestId,
  });
}

export interface ApiFetchOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  realm?: "customer" | "admin" | "none";
  skipRefresh?: boolean;
  responseType?: "json" | "text" | "blob" | "void";
}

async function executeFetch(
  path: string,
  options: ApiFetchOptions,
  allowRetry: boolean
): Promise<Response> {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers);
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;

  if (options.body !== undefined && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (MUTATING_METHODS.has(method) && !headers.has("X-CSRF-Token")) {
    const csrf = await ensureCsrfToken();
    if (csrf) {
      headers.set("X-CSRF-Token", csrf);
    }
  }

  const bodyInit: BodyInit | undefined =
    options.body === undefined
      ? undefined
      : isFormData || typeof options.body === "string"
        ? (options.body as BodyInit)
        : JSON.stringify(options.body);

  const res = await fetch(apiUrl(path), {
    ...options,
    method,
    headers,
    body: bodyInit,
    credentials: "include",
  });

  const cleanPath = path.split("?")[0];
  if (
    res.status === 401 &&
    allowRetry &&
    !options.skipRefresh &&
    options.realm !== "none" &&
    !NO_REFRESH_PATHS.has(cleanPath)
  ) {
    const realm =
      options.realm === "admin" || options.realm === "customer"
        ? options.realm
        : inferRealm(cleanPath);
    const refreshed = await refreshSession(realm);
    if (refreshed) {
      return executeFetch(path, options, false);
    }
  }

  return res;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const res = await executeFetch(path, options, true);
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  if (options.responseType === "void" || res.status === 204) {
    return undefined as T;
  }
  if (options.responseType === "blob") {
    return (await res.blob()) as unknown as T;
  }
  if (options.responseType === "text") {
    return (await res.text()) as unknown as T;
  }
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("json")) {
    return (await res.text()) as unknown as T;
  }
  return (await res.json()) as T;
}

export const apiGet = <T = unknown>(path: string, options?: ApiFetchOptions) =>
  apiRequest<T>(path, { ...options, method: "GET" });

export const apiPost = <T = unknown>(
  path: string,
  body?: unknown,
  options?: ApiFetchOptions
) => apiRequest<T>(path, { ...options, method: "POST", body });

export const apiPatch = <T = unknown>(
  path: string,
  body?: unknown,
  options?: ApiFetchOptions
) => apiRequest<T>(path, { ...options, method: "PATCH", body });

export const apiPut = <T = unknown>(
  path: string,
  body?: unknown,
  options?: ApiFetchOptions
) => apiRequest<T>(path, { ...options, method: "PUT", body });

export const apiDelete = <T = unknown>(path: string, options?: ApiFetchOptions) =>
  apiRequest<T>(path, { ...options, method: "DELETE" });
