/**
 * Fetch-based API client with automatic access-token refresh.
 *
 * Website: the refresh token lives in an httpOnly cookie the browser sends to /api/v1/auth/refresh,
 * so the client only keeps the short-lived access token in memory.
 * Native apps: send X-Client-Platform, receive the refresh token in the body and keep it in secure storage
 * (expo-secure-store) through the TokenStore interface.
 */
import type { Platform } from "./types";

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Array<{ path: string; message: string }> | Record<string, unknown> | null;
  requestId?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ApiErrorBody["details"] = null,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Field errors as { path: message }, for showing next to form inputs. */
  fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries(this.details.map((d) => [d.path, d.message]));
  }
}

export interface TokenStore {
  getRefreshToken(): Promise<string | null>;
  setRefreshToken(token: string | null): Promise<void>;
}

export interface ClientOptions {
  /** e.g. "https://api.example.com/api/v1" or "/api/v1" when the website proxies the API. */
  baseUrl: string;
  platform: Platform;
  /** Required for native apps. Ignored on the web (cookie). */
  tokenStore?: TokenStore;
  fetch?: typeof fetch;
  /** Called when the session can't be refreshed any more (signed out elsewhere, expired). */
  onSessionExpired?: () => void;
  /** Extra headers on every request, e.g. a fixed X-Branch-Id. */
  headers?: Record<string, string>;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  idempotencyKey?: string;
  /** Skip the Authorization header (public endpoints that behave differently when signed in still get it by default). */
  anonymous?: boolean;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export function buildQuery(query?: RequestOptions["query"]): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : "";
}

const RETRYABLE_AUTH_CODES = new Set(["TOKEN_EXPIRED", "UNAUTHENTICATED"]);

export class HttpClient {
  private accessToken: string | null = null;
  private refreshing: Promise<boolean> | null = null;
  private readonly fetchImpl: typeof fetch;
  private listeners = new Set<(signedIn: boolean) => void>();

  constructor(readonly options: ClientOptions) {
    this.fetchImpl = options.fetch ?? ((...args) => globalThis.fetch(...args));
    if (options.platform !== "WEB" && !options.tokenStore) throw new Error("Native clients need a tokenStore");
  }

  get isNative() {
    return this.options.platform !== "WEB";
  }

  get hasAccessToken() {
    return this.accessToken !== null;
  }

  /** A current access token for a realtime (Socket.IO) handshake, refreshed first if there is none. */
  async realtimeToken(): Promise<string | null> {
    if (!this.accessToken) await this.refresh();
    return this.accessToken;
  }

  onAuthChange(listener: (signedIn: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Store tokens from a login/refresh response. */
  async setSession(tokens: { accessToken: string; refreshToken?: string }): Promise<void> {
    this.accessToken = tokens.accessToken;
    if (this.isNative && tokens.refreshToken) await this.options.tokenStore!.setRefreshToken(tokens.refreshToken);
    for (const l of this.listeners) l(true);
  }

  async clearSession(): Promise<void> {
    const had = this.accessToken !== null;
    this.accessToken = null;
    if (this.isNative) await this.options.tokenStore!.setRefreshToken(null);
    if (had) for (const l of this.listeners) l(false);
  }

  /**
   * Get a fresh access token from the refresh token (cookie or secure storage).
   * Concurrent callers share one network call, so a burst of 401s rotates the token only once
   * (a second rotation with the same token would trip reuse detection and end the session).
   */
  refresh(): Promise<boolean> {
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<boolean> {
    let body: Record<string, string> = {};
    if (this.isNative) {
      const rt = await this.options.tokenStore!.getRefreshToken();
      if (!rt) return false;
      body = { refreshToken: rt };
    }
    try {
      const res = await this.raw("/auth/refresh", { method: "POST", body, anonymous: true });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) await this.clearSession();
        return false;
      }
      const json = (await res.json()) as { data: { accessToken: string; refreshToken?: string } };
      await this.setSession(json.data);
      return true;
    } catch {
      return false; // offline: keep the stored refresh token and try again later
    }
  }

  private raw(path: string, opts: RequestOptions): Promise<Response> {
    const headers: Record<string, string> = { Accept: "application/json", ...this.options.headers, ...opts.headers };
    if (this.isNative) headers["X-Client-Platform"] = this.options.platform;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
    if (!opts.anonymous && this.accessToken) headers.Authorization = `Bearer ${this.accessToken}`;
    return this.fetchImpl(`${this.options.baseUrl}${path}${buildQuery(opts.query)}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: this.isNative ? "omit" : "include",
      signal: opts.signal,
    });
  }

  /** For binary downloads (invoice PDFs): same auth handling, returns the body as a Blob. */
  async blob(path: string, opts: RequestOptions = {}): Promise<Blob> {
    const res = await this.send(path, opts);
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: ApiErrorBody } | null;
      throw new ApiError(res.status, err?.error?.code ?? "HTTP_ERROR", err?.error?.message ?? `Request failed (${res.status})`);
    }
    return res.blob();
  }

  async request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const res = await this.send(path, opts);
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : undefined;
    if (!res.ok) {
      const err = (json as { error?: ApiErrorBody } | undefined)?.error;
      throw new ApiError(res.status, err?.code ?? "HTTP_ERROR", err?.message ?? `Request failed (${res.status})`, err?.details ?? null, err?.requestId);
    }
    return json as T;
  }

  private async send(path: string, opts: RequestOptions): Promise<Response> {
    let res = await this.raw(path, opts);
    if (res.status === 401 && !opts.anonymous) {
      // Expired access token, or none in memory yet (fresh page load with a refresh cookie).
      const hadSession = this.accessToken !== null;
      const code = await peekCode(res);
      if (RETRYABLE_AUTH_CODES.has(code) && (await this.refresh())) {
        res = await this.raw(path, opts);
      } else if (hadSession) {
        await this.clearSession();
        this.options.onSessionExpired?.();
      }
    }
    return res;
  }
}

async function peekCode(res: Response): Promise<string> {
  try {
    const body = (await res.clone().json()) as { error?: { code?: string } };
    return body.error?.code ?? "";
  } catch {
    return "";
  }
}
