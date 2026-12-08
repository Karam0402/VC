import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { JwtService } from "@nestjs/jwt";
import { bearer, createTestApp, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe("refresh tokens", () => {
  it("rotates the refresh token for mobile clients", async () => {
    const c = await signUpCustomer(t);
    const r1 = await t.http.post("/api/v1/auth/refresh").set("X-Client-Platform", "ANDROID").send({ refreshToken: c.refreshToken }).expect(200);
    expect(r1.body.data.refreshToken).not.toBe(c.refreshToken);
    await t.http.get("/api/v1/auth/me").set(bearer(r1.body.data.accessToken)).expect(200);
    const stored = await t.prisma.authSession.findMany({ where: { userId: c.user.id } });
    expect(stored.every((s) => !s.refreshTokenHash.includes(".") && s.refreshTokenHash.length === 64)).toBe(true);
  });

  it("detects reuse of a rotated token and revokes the whole chain", async () => {
    const c = await signUpCustomer(t);
    const r1 = await t.http.post("/api/v1/auth/refresh").send({ refreshToken: c.refreshToken }).set("X-Client-Platform", "IOS").expect(200);
    // attacker replays the old token
    await t.http.post("/api/v1/auth/refresh").send({ refreshToken: c.refreshToken }).expect(401);
    // the legitimate new token is now dead too
    await t.http.post("/api/v1/auth/refresh").send({ refreshToken: r1.body.data.refreshToken }).expect(401);
    await t.http.get("/api/v1/auth/me").set(bearer(r1.body.data.accessToken)).expect(401);
  });

  it("uses an httpOnly, SameSite=Strict cookie for browsers", async () => {
    const c = await signUpCustomer(t, "WEB");
    expect(c.refreshToken).toBeUndefined();
    const agent = (await import("supertest")).default.agent(t.app.getHttpServer());
    const phone = c.phone;
    await t.redis.del(`otp:cooldown:${phone}`);
    await agent.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    const login = await agent.post("/api/v1/auth/otp/verify").send({ phone, code: t.sms.sent.at(-1)!.code }).expect(200);
    const cookie = login.headers["set-cookie"]![0]!;
    expect(cookie).toMatch(/^erp_rt=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    const refreshed = await agent.post("/api/v1/auth/refresh").send({}).expect(200);
    expect(refreshed.body.data.refreshToken).toBeUndefined();
    expect(refreshed.body.data.accessToken).toBeTruthy();
  });

  it("keeps the back office cookie apart from the shop's, so a shop sign-in can't take over the admin", async () => {
    // One browser: admin and shop share cookies on the same host (ports don't separate cookies).
    const agent = (await import("supertest")).default.agent(t.app.getHttpServer());
    const admin = await agent
      .post("/api/v1/auth/login")
      .set("X-Client-App", "admin")
      .send({ email: "owner@test.local", password: "OwnerPass1" })
      .expect(200);
    expect(admin.headers["set-cookie"]![0]).toMatch(/^erp_rt_admin=/);
    const c = await signUpCustomer(t, "WEB");
    await t.redis.del(`otp:cooldown:${c.phone}`);
    await agent.post("/api/v1/auth/otp/request").send({ phone: c.phone }).expect(202);
    await agent.post("/api/v1/auth/otp/verify").send({ phone: c.phone, code: t.sms.sent.at(-1)!.code }).expect(200);

    const refreshed = await agent.post("/api/v1/auth/refresh").set("X-Client-App", "admin").send({}).expect(200);
    const me = await t.http.get("/api/v1/auth/me").set(bearer(refreshed.body.data.accessToken)).expect(200);
    expect(me.body.data.roles).toContain("OWNER");
    const shop = await agent.post("/api/v1/auth/refresh").send({}).expect(200);
    const shopper = await t.http.get("/api/v1/auth/me").set(bearer(shop.body.data.accessToken)).expect(200);
    expect(shopper.body.data.id).toBe(c.user.id);
  });

  it("rejects garbage refresh tokens", async () => {
    await t.http.post("/api/v1/auth/refresh").send({ refreshToken: "0193a7e4-0000-7000-8000-000000000000.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }).expect(401);
    await t.http.post("/api/v1/auth/refresh").send({}).expect(401);
  });
});

describe("access tokens and sessions", () => {
  it("logout revokes the access token immediately", async () => {
    const c = await signUpCustomer(t);
    await t.http.get("/api/v1/auth/me").set(bearer(c.accessToken)).expect(200);
    await t.http.post("/api/v1/auth/logout").set(bearer(c.accessToken)).expect(204);
    await t.http.get("/api/v1/auth/me").set(bearer(c.accessToken)).expect(401);
    await t.http.post("/api/v1/auth/refresh").send({ refreshToken: c.refreshToken }).expect(401);
  });

  it("logout-all ends every session", async () => {
    const c = await signUpCustomer(t);
    const second = await t.http.post("/api/v1/auth/refresh").send({ refreshToken: c.refreshToken }).set("X-Client-Platform", "ANDROID").expect(200);
    await t.http.post("/api/v1/auth/logout-all").set(bearer(second.body.data.accessToken)).expect(204);
    await t.http.get("/api/v1/auth/me").set(bearer(second.body.data.accessToken)).expect(401);
  });

  it("blocks a suspended account on its next request", async () => {
    const c = await signUpCustomer(t);
    await t.prisma.user.update({ where: { id: c.user.id }, data: { status: "BLOCKED" } });
    const sessions = await t.prisma.authSession.findMany({ where: { userId: c.user.id } });
    await t.redis.del(...sessions.map((s) => `auth:session:${s.id}`)); // admin status change invalidates cache (Phase 6 endpoint)
    const r = await t.http.get("/api/v1/auth/me").set(bearer(c.accessToken)).expect(403);
    expect(r.body.error.code).toBe("ACCOUNT_INACTIVE");
  });

  it("reports expired and forged tokens distinctly", async () => {
    const c = await signUpCustomer(t);
    const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET });
    const expired = await jwt.signAsync({ sub: c.user.id, sid: "x", typ: "CUSTOMER" }, { expiresIn: -10, issuer: "erp-api" });
    const r1 = await t.http.get("/api/v1/auth/me").set(bearer(expired)).expect(401);
    expect(r1.body.error.code).toBe("TOKEN_EXPIRED");
    const forged = await new JwtService({ secret: "another-secret-another-secret-12345" }).signAsync({ sub: c.user.id, sid: "x", typ: "ADMIN" }, { issuer: "erp-api" });
    const r2 = await t.http.get("/api/v1/auth/me").set(bearer(forged)).expect(401);
    expect(r2.body.error.code).toBe("UNAUTHENTICATED");
    const none = c.accessToken.split(".").slice(0, 2).join(".") + ".";
    await t.http.get("/api/v1/auth/me").set(bearer(none)).expect(401);
  });
});

describe("Google sign-in", () => {
  it("creates an account once and signs the same user in again", async () => {
    const sub = `g-${Date.now()}`;
    const email = `${sub}@gmail.com`;
    const first = await t.http.post("/api/v1/auth/google").send({ idToken: `google-test:${sub}:${email}:true` }).expect(200);
    expect(first.body.data).toMatchObject({ isNewUser: true, user: { email, emailVerified: true, hasPassword: false } });
    const second = await t.http.post("/api/v1/auth/google").send({ idToken: `google-test:${sub}:${email}:true` }).expect(200);
    expect(second.body.data.isNewUser).toBe(false);
    expect(second.body.data.user.id).toBe(first.body.data.user.id);
  });

  it("links to an existing account only when Google verified the email", async () => {
    const email = `link-${Date.now()}@gmail.com`;
    const reg = await t.http
      .post("/api/v1/auth/register")
      .send({ fullName: "Link Me", email, phone: `+9198${String(Date.now()).slice(-8)}`, password: "Secret123" })
      .expect(201);
    const unverified = await t.http.post("/api/v1/auth/google").send({ idToken: `google-test:u-${Date.now()}:${email}:false` }).expect(200);
    expect(unverified.body.data.user.id).not.toBe(reg.body.data.user.id);
    const verified = await t.http.post("/api/v1/auth/google").send({ idToken: `google-test:v-${Date.now()}:${email}:true` }).expect(200);
    expect(verified.body.data.user.id).toBe(reg.body.data.user.id);
  });

  it("rejects invalid Google tokens", async () => {
    const r = await t.http.post("/api/v1/auth/google").send({ idToken: "not-a-real-google-token-at-all" }).expect(401);
    expect(r.body.error.code).toBe("GOOGLE_TOKEN_INVALID");
  });
});
