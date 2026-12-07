import { describe, expect, it, vi } from "vitest";
import { ApiError, createApi, formatINR, formatPhone, type TokenStore } from "../src";

type Call = { url: string; init: RequestInit };

function fakeFetch(handler: (call: Call, n: number) => { status: number; body?: unknown }) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    const call = { url, init };
    calls.push(call);
    const r = handler(call, calls.length);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const memoryStore = (initial: string | null = null): TokenStore & { value: string | null } => ({
  value: initial,
  async getRefreshToken() {
    return this.value;
  },
  async setRefreshToken(t) {
    this.value = t;
  },
});

const header = (c: Call, name: string) => (c.init.headers as Record<string, string>)[name];

describe("api client", () => {
  it("web: sends cookies, refreshes once for concurrent 401s and retries", async () => {
    let token = "old";
    const { fn, calls } = fakeFetch((c) => {
      if (c.url.endsWith("/auth/refresh")) {
        token = "new";
        return { status: 200, body: { data: { accessToken: "new", expiresIn: 900 } } };
      }
      if (header(c, "Authorization") !== `Bearer ${token}` || token === "old") return { status: 401, body: { error: { code: "TOKEN_EXPIRED", message: "Session expired" } } };
      return { status: 200, body: { data: { id: "u1" } } };
    });
    const api = createApi({ baseUrl: "/api/v1", platform: "WEB", fetch: fn });
    await api.http.setSession({ accessToken: "old" });
    const [a, b] = await Promise.all([api.me.profile(), api.me.addresses()]);
    expect(a).toEqual({ id: "u1" });
    expect(b).toEqual({ id: "u1" });
    expect(calls.filter((c) => c.url.endsWith("/auth/refresh"))).toHaveLength(1);
    expect(calls.every((c) => c.init.credentials === "include")).toBe(true);
  });

  it("native: keeps the refresh token in the store and sends the platform header", async () => {
    const store = memoryStore();
    const { fn, calls } = fakeFetch((c) => {
      if (c.url.endsWith("/auth/otp/verify")) return { status: 200, body: { data: { accessToken: "a1", refreshToken: "s.r1", expiresIn: 900 } } };
      if (c.url.endsWith("/auth/refresh")) return { status: 200, body: { data: { accessToken: "a2", refreshToken: "s.r2", expiresIn: 900 } } };
      return { status: 204 };
    });
    const api = createApi({ baseUrl: "https://api.test/api/v1", platform: "ANDROID", tokenStore: store, fetch: fn });
    await api.auth.verifyOtp({ phone: "9876543210", code: "123456" });
    expect(store.value).toBe("s.r1");
    expect(await api.auth.restore()).toBe(true);
    expect(store.value).toBe("s.r2");
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ refreshToken: "s.r1" });
    expect(header(calls[0]!, "X-Client-Platform")).toBe("ANDROID");
    expect(calls[0]!.init.credentials).toBe("omit");
  });

  it("ends the session when refresh is refused", async () => {
    const onSessionExpired = vi.fn();
    const store = memoryStore("s.bad");
    const { fn } = fakeFetch((c) =>
      c.url.endsWith("/auth/refresh") ? { status: 401, body: { error: { code: "UNAUTHENTICATED", message: "x" } } } : { status: 401, body: { error: { code: "TOKEN_EXPIRED", message: "x" } } },
    );
    const api = createApi({ baseUrl: "", platform: "IOS", tokenStore: store, fetch: fn, onSessionExpired });
    await api.http.setSession({ accessToken: "a" });
    await expect(api.me.profile()).rejects.toBeInstanceOf(ApiError);
    expect(store.value).toBeNull();
    expect(api.http.hasAccessToken).toBe(false);
    expect(onSessionExpired).toHaveBeenCalledOnce();
  });

  it("turns error envelopes into ApiError with field errors", async () => {
    const { fn, calls } = fakeFetch(() => ({
      status: 400,
      body: { error: { code: "VALIDATION_FAILED", message: "Invalid input", details: [{ path: "pincode", message: "Invalid PIN code" }], requestId: "r1" } },
    }));
    const api = createApi({ baseUrl: "/api/v1", platform: "WEB", fetch: fn });
    const err = (await api.catalog.products({ q: "cake", page: 2, diet: undefined }).catch((e) => e)) as ApiError;
    expect(err.code).toBe("VALIDATION_FAILED");
    expect(err.fieldErrors()).toEqual({ pincode: "Invalid PIN code" });
    expect(calls[0]!.url).toBe("/api/v1/products?q=cake&page=2");
  });

  it("formats rupees and phone numbers the Indian way", () => {
    expect(formatINR("149999.00")).toBe("₹1,49,999");
    expect(formatINR("49.50")).toBe("₹49.50");
    expect(formatPhone("+919876543210")).toBe("+91 98765 43210");
  });
});

describe("commerce helpers", () => {
  it("keeps the guest cart token the server hands out and drops it once merged", async () => {
    const emptyCart = (cartToken: string | null) => ({ data: { cartToken, items: [], issues: [], coupon: null, itemCount: 0, totals: null } });
    const { fn, calls } = fakeFetch((_c, n) => ({ status: n === 3 ? 200 : 201, body: emptyCart(n < 3 ? "guest-token-abcdefghijklmnop" : null) }));
    let stored: string | null = null;
    const api = createApi({ baseUrl: "/api/v1", platform: "WEB", fetch: fn, cartTokenStore: { get: () => stored, set: (t) => void (stored = t) } });
    await api.cart.add({ variantId: "v1", quantity: 1 });
    expect(header(calls[0]!, "X-Cart-Token")).toBeUndefined();
    expect(stored).toBe("guest-token-abcdefghijklmnop");
    await api.cart.add({ variantId: "v1", quantity: 1 });
    expect(header(calls[1]!, "X-Cart-Token")).toBe("guest-token-abcdefghijklmnop");
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ addons: [], variantId: "v1", quantity: 1 });
    await api.cart.get();
    expect(stored).toBeNull();
  });

  it("sends the idempotency key when placing an order", async () => {
    const { fn, calls } = fakeFetch(() => ({ status: 201, body: { data: { order: { id: "o1" }, payment: null } } }));
    const api = createApi({ baseUrl: "/api/v1", platform: "WEB", fetch: fn });
    const r = await api.orders.place({ checkout: { fulfillmentType: "PICKUP" }, paymentMethod: "COD" }, "key-12345678");
    expect(r.order.id).toBe("o1");
    expect(header(calls[0]!, "Idempotency-Key")).toBe("key-12345678");
  });
});
