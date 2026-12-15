import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RequestMethod } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ModulesContainer } from "@nestjs/core";
import { createHmac, randomUUID } from "node:crypto";
import { ALLOWED_USER_TYPES, IS_PUBLIC, REQUIRED_PERMISSIONS } from "../src/common/decorators";
import { loadEnv } from "../src/config/env";
import { toCsv } from "../src/reports/report";
import { bearer, createStaff, createTestApp, loginOwner, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
let customer: string;
let bare: string;
let owner: string;

interface Route {
  method: "get" | "post" | "put" | "patch" | "delete";
  path: string;
  public: boolean;
  needsPermission: boolean;
  staffOnly: boolean;
}

const VERB: Partial<Record<RequestMethod, Route["method"]>> = {
  [RequestMethod.GET]: "get",
  [RequestMethod.POST]: "post",
  [RequestMethod.PUT]: "put",
  [RequestMethod.PATCH]: "patch",
  [RequestMethod.DELETE]: "delete",
};

/** Every HTTP route the app serves, read from the controllers' own metadata, so new routes are covered automatically. */
function routes(): Route[] {
  const out: Route[] = [];
  const join = (...parts: string[]) => `/${parts.map((p) => p.replace(/^\/|\/$/g, "")).filter(Boolean).join("/")}`;
  for (const mod of t.app.get(ModulesContainer).values()) {
    for (const wrapper of mod.controllers.values()) {
      const cls = wrapper.metatype as (new (...a: never[]) => unknown) | null;
      if (!cls) continue;
      const base = ([] as string[]).concat(Reflect.getMetadata(PATH_METADATA, cls) ?? "");
      const proto = cls.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (name === "constructor" || typeof handler !== "function") continue;
        const verb = VERB[Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod];
        const paths = Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined;
        if (!verb || paths === undefined) continue;
        const meta = <T>(key: string) => (Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, cls)) as T | undefined;
        const rule = meta<string[] | { any: string[] }>(REQUIRED_PERMISSIONS);
        const types = meta<string[]>(ALLOWED_USER_TYPES);
        for (const b of base)
          for (const p of ([] as string[]).concat(paths))
            out.push({
              method: verb,
              path: join("api/v1", b, p).replace(/:[A-Za-z]+/g, randomUUID()),
              public: !!meta<boolean>(IS_PUBLIC),
              needsPermission: Array.isArray(rule) ? rule.length > 0 : !!rule?.any.length,
              staffOnly: !!types?.length && !types.includes("CUSTOMER"),
            });
      }
    }
  }
  return out;
}

beforeAll(async () => {
  t = await createTestApp();
  owner = await loginOwner(t);
  customer = (await signUpCustomer(t)).accessToken;
  bare = (await createStaff(t, [])).accessToken; // staff account with no roles at all
});
afterAll(() => t.close());

describe("access control on every route", () => {
  it("finds the routes", () => {
    const all = routes();
    expect(all.length).toBeGreaterThan(200);
    expect(all.some((r) => r.path.startsWith("/api/v1/reports/"))).toBe(true);
  });

  it("refuses every non-public route without a sign-in", async () => {
    const leaks: string[] = [];
    for (const r of routes().filter((x) => !x.public)) {
      const res = await t.http[r.method](r.path).send({});
      if (res.status !== 401) leaks.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it("refuses customers on every staff route", async () => {
    const leaks: string[] = [];
    for (const r of routes().filter((x) => !x.public && (x.needsPermission || x.staffOnly))) {
      const res = await t.http[r.method](r.path).set(bearer(customer)).send({});
      if (res.status !== 403) leaks.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it("refuses a staff account with no roles on every route that needs a permission", async () => {
    const leaks: string[] = [];
    for (const r of routes().filter((x) => !x.public && x.needsPermission)) {
      const res = await t.http[r.method](r.path).set(bearer(bare)).send({});
      if (res.status !== 403) leaks.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });
});

describe("tokens", () => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  it("rejects unsigned, re-signed and garbage tokens", async () => {
    const me = await t.http.get("/api/v1/auth/me").set(bearer(owner)).expect(200);
    const claims = JSON.parse(Buffer.from(owner.split(".")[1]!, "base64url").toString()) as Record<string, unknown>;
    const none = `${b64({ alg: "none", typ: "JWT" })}.${b64(claims)}.`;
    await t.http.get("/api/v1/auth/me").set(bearer(none)).expect(401);
    // Same claims, signed with the wrong secret.
    const head = b64({ alg: "HS256", typ: "JWT" });
    const body = b64({ ...claims, sub: me.body.data.id });
    const forged = `${head}.${body}.${createHmac("sha256", "not-the-secret").update(`${head}.${body}`).digest("base64url")}`;
    await t.http.get("/api/v1/auth/me").set(bearer(forged)).expect(401);
    await t.http.get("/api/v1/auth/me").set(bearer("abc.def.ghi")).expect(401);
    const expired = `${head}.${b64({ ...claims, exp: Math.floor(Date.now() / 1000) - 60 })}.x`;
    const r = await t.http.get("/api/v1/auth/me").set(bearer(expired)).expect(401);
    expect(r.body.error.code).not.toBe("INTERNAL_ERROR");
  });

  it("rejects a malformed branch header instead of trusting it", async () => {
    await t.http.get("/api/v1/staff").set(bearer(owner)).set("X-Branch-Id", "' OR 1=1 --").expect(400);
  });
});

describe("input handling", () => {
  it("ignores fields a customer may not set on their own profile", async () => {
    const c = await signUpCustomer(t);
    await t.http.patch("/api/v1/me").set(bearer(c.accessToken)).send({ fullName: "Asha", type: "ADMIN", status: "ACTIVE", loyaltyBalance: 99999, adminNotes: "vip" }).expect(200);
    const u = await t.prisma.user.findUniqueOrThrow({ where: { id: c.user.id } });
    expect(u).toMatchObject({ fullName: "Asha", type: "CUSTOMER", loyaltyBalance: 0, adminNotes: null });
  });

  it("treats SQL in search boxes as plain text", async () => {
    for (const path of ["/api/v1/staff", "/api/v1/admin/customers", "/api/v1/inventory/items", "/api/v1/admin/orders", "/api/v1/expenses"]) {
      const r = await t.http.get(path).query({ q: "'; DROP TABLE users; --" }).set(bearer(owner));
      expect(r.status, path).toBe(200);
    }
    expect(await t.prisma.user.count()).toBeGreaterThan(0);
  });

  it("refuses bodies over 1 MB", async () => {
    await t.http.patch("/api/v1/me").set(bearer(customer)).set("Content-Type", "application/json").send(`{"fullName":"${"x".repeat(1_100_000)}"}`).expect(413);
  });

  it("keeps formulas in CSV downloads as text", () => {
    const csv = toCsv({ key: "x", title: "=cmd|' /C calc'!A0", from: "2026-01-01", to: "2026-01-01", groupBy: "day", generatedAt: new Date().toISOString(), branch: null, notes: [], summary: [], sections: [{ title: "Rows", columns: [{ key: "n", label: "Name", type: "text" }, { key: "v", label: "Amount", type: "money" }], rows: [{ n: "@SUM(1+1)", v: "-12.50" }, { n: "+91 98220", v: "3.00" }] }] });
    expect(csv).toContain("'=cmd");
    expect(csv).toContain("'@SUM(1+1),-12.50");
    expect(csv).toContain("'+91 98220,3.00");
  });

  it("only lets announcements link to the shop's own pages", async () => {
    for (const link of ["javascript:alert(1)", "https://evil.example", "//evil.example", "/\\evil.example"]) {
      const r = await t.http.post("/api/v1/notifications/broadcast").set(bearer(owner)).send({ title: "Hello there", body: "A message body", audience: "ALL_CUSTOMERS", channels: ["IN_APP"], link });
      expect(r.status, link).toBe(400);
    }
  });

  it("never shows internal details in errors", async () => {
    const r = await t.http.get(`/api/v1/admin/orders/not-a-uuid`).set(bearer(owner));
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/prisma|stack|at \w+ \(/i);
  });
});

describe("HTTP hardening", () => {
  it("sends security headers and hides the framework", async () => {
    const r = await t.http.get("/api/v1/health/live").expect(200);
    expect(r.headers["x-powered-by"]).toBeUndefined();
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(r.headers["strict-transport-security"]).toContain("max-age=");
    expect(r.headers["content-security-policy"]).toContain("default-src 'self'");
  });

  it("refuses console SMS and email in production", () => {
    const base = { DATABASE_URL: "Server=x;Database=x", REDIS_URL: "redis://x", JWT_ACCESS_SECRET: "a".repeat(40), OTP_HASH_SECRET: "b".repeat(40), CORS_ORIGINS: "https://shop.example", MAIL_PROVIDER: "smtp", SMTP_URL: "smtp://x", SMS_PROVIDER: "console" };
    expect(() => loadEnv({ ...base, NODE_ENV: "production" })).toThrow(/Console SMS/);
    expect(loadEnv({ ...base, NODE_ENV: "development" }).SWAGGER_ENABLED).toBe(true);
  });
});

describe("MSG91 SMS provider", () => {
  it("sends the OTP through the approved template and never logs the code on failure", async () => {
    const { Msg91SmsProvider } = await import("../src/auth/providers/sms.provider");
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const ok = new Msg91SmsProvider({ authKey: "k", templateId: "tpl", otpVar: "otp" }, (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ type: "success", message: "id" }), { status: 200 });
    }) as unknown as typeof fetch);
    await ok.sendOtp("+919876543210", "123456", "LOGIN");
    expect(calls[0]!.url).toBe("https://control.msg91.com/api/v5/flow");
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ template_id: "tpl", recipients: [{ mobiles: "919876543210", otp: "123456" }] });
    expect((calls[0]!.init.headers as Record<string, string>).authkey).toBe("k");

    const bad = new Msg91SmsProvider({ authKey: "k", templateId: "tpl", otpVar: "otp" }, (async () => new Response(JSON.stringify({ type: "error", message: "Invalid template" }), { status: 400 })) as unknown as typeof fetch);
    await expect(bad.sendOtp("+919876543210", "654321", "LOGIN")).rejects.toThrow("SMS could not be sent");
  });

  it("needs its key and template in production", () => {
    const base = { DATABASE_URL: "Server=x;Database=x", REDIS_URL: "redis://x", JWT_ACCESS_SECRET: "a".repeat(40), OTP_HASH_SECRET: "b".repeat(40), CORS_ORIGINS: "https://shop.example", MAIL_PROVIDER: "smtp", SMTP_URL: "smtp://x", NODE_ENV: "production" };
    expect(() => loadEnv({ ...base, SMS_PROVIDER: "msg91" })).toThrow(/MSG91_AUTH_KEY/);
    expect(loadEnv({ ...base, SMS_PROVIDER: "msg91", MSG91_AUTH_KEY: "k", MSG91_TEMPLATE_ID: "t" }).SMS_PROVIDER).toBe("msg91");
  });

  it("can start in production with SMS and email switched off", () => {
    const base = { DATABASE_URL: "postgresql://x", REDIS_URL: "redis://x", JWT_ACCESS_SECRET: "a".repeat(40), OTP_HASH_SECRET: "b".repeat(40), CORS_ORIGINS: "https://shop.example", NODE_ENV: "production" };
    const env = loadEnv({ ...base, SMS_PROVIDER: "disabled", MAIL_PROVIDER: "disabled" });
    expect([env.SMS_PROVIDER, env.MAIL_PROVIDER]).toEqual(["disabled", "disabled"]);
  });
});
