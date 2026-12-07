import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer, createTestApp, lastOtp, randomPhone, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe("phone OTP login", () => {
  it("registers a new customer and returns tokens", async () => {
    const phone = randomPhone();
    const sent = await t.http.post("/api/v1/auth/otp/request").send({ phone: phone.replace("+91", "") }).expect(202);
    expect(sent.body.data).toEqual({ expiresIn: 300, resendIn: 30 });

    const res = await t.http
      .post("/api/v1/auth/otp/verify")
      .set("X-Client-Platform", "ANDROID")
      .send({ phone, code: lastOtp(t.sms, phone), fullName: "Asha Verma" })
      .expect(200);
    expect(res.body.data).toMatchObject({ expiresIn: 900, isNewUser: true, user: { phone, type: "CUSTOMER", phoneVerified: true, fullName: "Asha Verma" } });
    expect(res.body.data.refreshToken).toMatch(/^[0-9a-f-]{36}\./);
    expect(res.body.data.user.referralCode).toMatch(/^[A-Z2-9]{8}$/);

    const me = await t.http.get("/api/v1/auth/me").set(bearer(res.body.data.accessToken)).expect(200);
    expect(me.body.data).toMatchObject({ phone, roles: ["CUSTOMER"], permissions: [] });
  });

  it("logs an existing customer back in without creating a duplicate", async () => {
    const first = await signUpCustomer(t);
    await t.redis.del(`otp:cooldown:${first.phone}`);
    await t.http.post("/api/v1/auth/otp/request").send({ phone: first.phone }).expect(202);
    const res = await t.http.post("/api/v1/auth/otp/verify").send({ phone: first.phone, code: lastOtp(t.sms, first.phone) }).expect(200);
    expect(res.body.data.isNewUser).toBe(false);
    expect(res.body.data.user.id).toBe(first.user.id);
  });

  it("stores only a hash of the code", async () => {
    const phone = randomPhone();
    await t.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    const row = await t.prisma.otpCode.findFirstOrThrow({ where: { target: phone } });
    expect(row.codeHash).toHaveLength(64);
    expect(row.codeHash).not.toContain(lastOtp(t.sms, phone));
  });

  it("rejects a wrong code and locks after too many attempts", async () => {
    const phone = randomPhone();
    await t.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    const good = lastOtp(t.sms, phone);
    const bad = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      const r = await t.http.post("/api/v1/auth/otp/verify").send({ phone, code: bad }).expect(422);
      expect(r.body.error.code).toBe("OTP_INVALID");
    }
    const locked = await t.http.post("/api/v1/auth/otp/verify").send({ phone, code: good }).expect(422);
    expect(locked.body.error.code).toBe("OTP_TOO_MANY_ATTEMPTS");
  });

  it("does not accept a code twice", async () => {
    const phone = randomPhone();
    await t.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    const code = lastOtp(t.sms, phone);
    await t.http.post("/api/v1/auth/otp/verify").send({ phone, code }).expect(200);
    const again = await t.http.post("/api/v1/auth/otp/verify").send({ phone, code }).expect(422);
    expect(again.body.error.code).toBe("OTP_INVALID");
  });

  it("rejects an expired code", async () => {
    const phone = randomPhone();
    await t.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    await t.prisma.otpCode.updateMany({ where: { target: phone }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const r = await t.http.post("/api/v1/auth/otp/verify").send({ phone, code: lastOtp(t.sms, phone) }).expect(422);
    expect(r.body.error.code).toBe("OTP_EXPIRED");
  });

  it("invalidates the previous code when a new one is sent", async () => {
    const phone = randomPhone();
    await t.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    const oldCode = lastOtp(t.sms, phone);
    await t.redis.del(`otp:cooldown:${phone}`);
    await t.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    const newCode = lastOtp(t.sms, phone);
    if (oldCode !== newCode) {
      await t.http.post("/api/v1/auth/otp/verify").send({ phone, code: oldCode }).expect(422);
    }
    await t.http.post("/api/v1/auth/otp/verify").send({ phone, code: newCode }).expect(200);
  });

  it("validates Indian mobile numbers", async () => {
    const r = await t.http.post("/api/v1/auth/otp/request").send({ phone: "12345" }).expect(400);
    expect(r.body.error).toMatchObject({ code: "VALIDATION_ERROR", details: [{ path: "phone" }] });
  });

  it("applies a referral code and rejects unknown ones", async () => {
    const referrer = await signUpCustomer(t);
    const phone = randomPhone();
    await t.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    const bad = await t.http.post("/api/v1/auth/otp/verify").send({ phone, code: lastOtp(t.sms, phone), referralCode: "ZZZZZZZZ" }).expect(400);
    expect(bad.body.error.details[0].path).toBe("referralCode");
    await t.http
      .post("/api/v1/auth/otp/verify")
      .send({ phone, code: lastOtp(t.sms, phone), referralCode: referrer.user.referralCode })
      .expect(200);
    const created = await t.prisma.user.findUniqueOrThrow({ where: { phone } });
    expect(created.referredById).toBe(referrer.user.id);
  });
});

describe("OTP rate limits", () => {
  let limited: TestApp;
  beforeAll(async () => {
    limited = await createTestApp({ env: { RATE_LIMIT_ENABLED: "true" } });
  });
  afterAll(() => limited.close());

  it("enforces a resend cooldown and at most 3 codes per number per 15 minutes", async () => {
    const phone = randomPhone();
    await limited.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    const cooldown = await limited.http.post("/api/v1/auth/otp/request").send({ phone }).expect(429);
    expect(cooldown.body.error.code).toBe("RATE_LIMITED");
    expect(cooldown.headers["retry-after"]).toBe("30");

    for (let i = 0; i < 2; i++) {
      await limited.redis.del(`otp:cooldown:${phone}`);
      await limited.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
    }
    await limited.redis.del(`otp:cooldown:${phone}`);
    await limited.http.post("/api/v1/auth/otp/request").send({ phone }).expect(429);
  });
});
