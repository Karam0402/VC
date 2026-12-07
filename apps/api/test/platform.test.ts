import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DocumentNumberService, financialYear } from "../src/common/document-number.service";
import { bearer, createTestApp, idempotencyCalls, IdempotencyProbeController, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ controllers: [IdempotencyProbeController] });
});
afterAll(() => t.close());

describe("health and docs", () => {
  it("reports liveness and readiness", async () => {
    await t.http.get("/api/v1/health/live").expect(200, { data: { status: "ok" } });
    const r = await t.http.get("/api/v1/health/ready").expect(200);
    expect(r.body.data.checks).toMatchObject({ database: { status: "up" }, redis: { status: "up" } });
  });

  it("serves the OpenAPI document", async () => {
    const r = await t.http.get("/api/docs-json").expect(200);
    expect(Object.keys(r.body.paths)).toEqual(expect.arrayContaining(["/api/v1/auth/login", "/api/v1/me/addresses", "/api/v1/roles"]));
  });
});

describe("HTTP hardening", () => {
  it("sets security headers and a request id, and hides the framework", async () => {
    const r = await t.http.get("/api/v1/health/live").set("X-Request-Id", "client-req-12345");
    expect(r.headers["x-request-id"]).toBe("client-req-12345");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["strict-transport-security"]).toBeDefined();
    expect(r.headers["x-powered-by"]).toBeUndefined();
  });

  it("returns the error envelope for unknown routes", async () => {
    const r = await t.http.get("/api/v1/does-not-exist").expect(404);
    expect(r.body.error).toMatchObject({ code: "NOT_FOUND" });
    const c = await signUpCustomer(t);
    const r2 = await t.http.get("/api/v1/does-not-exist").set(bearer(c.accessToken)).expect(404);
    expect(r2.body.error.code).toBe("NOT_FOUND");
    expect(r2.body.error.requestId).toBeTruthy();
  });

  it("rejects malformed JSON with a 400 envelope", async () => {
    const r = await t.http.post("/api/v1/auth/login").set("Content-Type", "application/json").send('{"email":').expect(400);
    expect(r.body.error.code).toBe("BAD_REQUEST");
  });

  it("strips unknown fields (no mass assignment)", async () => {
    const c = await signUpCustomer(t);
    await t.http.patch("/api/v1/me").set(bearer(c.accessToken)).send({ fullName: "Fine Name", type: "ADMIN", loyaltyBalance: 99999 }).expect(200);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { id: c.user.id } });
    expect(user.type).toBe("CUSTOMER");
    expect(user.loyaltyBalance).toBe(0);
  });
});

describe("rate limiting", () => {
  let limited: TestApp;
  beforeAll(async () => {
    limited = await createTestApp({ env: { RATE_LIMIT_ENABLED: "true" } });
    await limited.redis.flushdb();
  });
  afterAll(() => limited.close());

  it("limits login attempts per client", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await limited.http.post("/api/v1/auth/login").send({ email: "nobody@test.local", password: "Wrong1234" });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });
});

describe("idempotency", () => {
  it("requires a key, replays the stored response and rejects key reuse with a different body", async () => {
    const c = await signUpCustomer(t);
    await t.http.post("/api/v1/test-idempotency").set(bearer(c.accessToken)).send({ value: "a" }).expect(400);

    const key = `key-${Date.now()}`;
    const first = await t.http.post("/api/v1/test-idempotency").set(bearer(c.accessToken)).set("Idempotency-Key", key).send({ value: "a" }).expect(201);
    const calls = idempotencyCalls();
    const replay = await t.http.post("/api/v1/test-idempotency").set(bearer(c.accessToken)).set("Idempotency-Key", key).send({ value: "a" }).expect(201);
    expect(replay.body).toEqual(first.body);
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect(idempotencyCalls()).toBe(calls);

    const misuse = await t.http.post("/api/v1/test-idempotency").set(bearer(c.accessToken)).set("Idempotency-Key", key).send({ value: "b" }).expect(422);
    expect(misuse.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("runs concurrent duplicates only once", async () => {
    const c = await signUpCustomer(t);
    const key = `conc-${Date.now()}`;
    const before = idempotencyCalls();
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        t.http.post("/api/v1/test-idempotency").set(bearer(c.accessToken)).set("Idempotency-Key", key).send({ value: "x" }),
      ),
    );
    expect(idempotencyCalls() - before).toBe(1);
    expect(results.filter((r) => r.status === 201).length).toBeGreaterThanOrEqual(1);
    expect(results.every((r) => r.status === 201 || r.status === 409)).toBe(true);
  });
});

describe("document numbering", () => {
  it("computes the Indian financial year in IST", () => {
    expect(financialYear(new Date("2026-03-31T18:29:00Z"))).toBe("2025-26"); // 23:59 IST on 31 Mar
    expect(financialYear(new Date("2026-03-31T18:31:00Z"))).toBe("2026-27"); // 00:01 IST on 1 Apr
  });

  it("issues consecutive numbers and reuses a number when the transaction rolls back", async () => {
    const numbers = t.app.get(DocumentNumberService);
    const branch = await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } });
    const at = new Date("2026-12-07T10:00:00Z");
    const a = await t.prisma.$transaction((tx) => numbers.next(tx, branch.id, "INVOICE", at));
    await expect(
      t.prisma.$transaction(async (tx) => {
        await numbers.next(tx, branch.id, "INVOICE", at);
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    const b = await t.prisma.$transaction((tx) => numbers.next(tx, branch.id, "INVOICE", at));
    // Other test files may have issued invoices already, so compare relative to the first number.
    expect(a).toMatch(/^INV\/MAIN\/2026-27\/\d{6}$/);
    const seq = (n: string) => Number(n.split("/").at(-1));
    expect(seq(b)).toBe(seq(a) + 1);
  });

  it("never duplicates numbers under concurrency", async () => {
    const numbers = t.app.get(DocumentNumberService);
    const branch = await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } });
    const results = await Promise.all(
      Array.from({ length: 10 }, () => t.prisma.$transaction((tx) => numbers.next(tx, branch.id, "POS_BILL"))),
    );
    expect(new Set(results).size).toBe(10);
  });
});
