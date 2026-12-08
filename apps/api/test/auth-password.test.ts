import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer, createTestApp, lastOtp, randomEmail, randomPhone, type TestApp } from "./app";

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

async function register(overrides: Record<string, string> = {}) {
  const body = { fullName: "Rahul Mehta", email: randomEmail(), phone: randomPhone(), password: "Secret123", ...overrides };
  const res = await t.http.post("/api/v1/auth/register").set("X-Client-Platform", "IOS").send(body);
  return { body, res };
}

describe("email registration and login", () => {
  it("registers, hashes the password with argon2id and signs in", async () => {
    const { body, res } = await register();
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ email: body.email, phoneVerified: false, hasPassword: true, type: "CUSTOMER" });
    const user = await t.prisma.user.findUniqueOrThrow({ where: { email: body.email } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);

    const login = await t.http.post("/api/v1/auth/login").send({ email: body.email.toUpperCase(), password: "Secret123" }).expect(200);
    expect(login.body.data.accessToken).toBeTruthy();
  });

  it("rejects duplicate email or phone", async () => {
    const { body } = await register();
    const dupEmail = await register({ email: body.email });
    expect(dupEmail.res.status).toBe(409);
    expect(dupEmail.res.body.error.code).toBe("ACCOUNT_EXISTS");
    const dupPhone = await register({ phone: body.phone });
    expect(dupPhone.res.status).toBe(409);
  });

  it("returns the same error for a wrong password and an unknown email", async () => {
    const { body } = await register();
    const wrong = await t.http.post("/api/v1/auth/login").send({ email: body.email, password: "Nope12345" }).expect(401);
    const unknown = await t.http.post("/api/v1/auth/login").send({ email: randomEmail(), password: "Nope12345" }).expect(401);
    expect(wrong.body.error).toMatchObject({ code: "INVALID_CREDENTIALS", message: "Incorrect email or password" });
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it("enforces password strength and returns field errors", async () => {
    const { res } = await register({ password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toContain("password");
  });

  it("blocks suspended accounts", async () => {
    const { body } = await register();
    await t.prisma.user.update({ where: { email: body.email }, data: { status: "SUSPENDED" } });
    const r = await t.http.post("/api/v1/auth/login").send({ email: body.email, password: "Secret123" }).expect(403);
    expect(r.body.error.code).toBe("ACCOUNT_INACTIVE");
  });
});

describe("password reset", () => {
  it("resets via emailed link, signs out every device and the link works once", async () => {
    const { body, res } = await register();
    const oldAccess = res.body.data.accessToken;
    await t.http.post("/api/v1/auth/password/forgot").send({ email: body.email }).expect(202);
    const message = t.mail.sent.find((m) => m.to === body.email)!;
    const token = /token=([\w-]+)/.exec(message.text)![1];

    await t.http.post("/api/v1/auth/password/reset").send({ token, newPassword: "NewSecret456" }).expect(204);
    await t.http.get("/api/v1/auth/me").set(bearer(oldAccess)).expect(401);
    await t.http.post("/api/v1/auth/login").send({ email: body.email, password: "Secret123" }).expect(401);
    await t.http.post("/api/v1/auth/login").send({ email: body.email, password: "NewSecret456" }).expect(200);

    const reuse = await t.http.post("/api/v1/auth/password/reset").send({ token, newPassword: "Another789" }).expect(422);
    expect(reuse.body.error.code).toBe("RESET_TOKEN_INVALID");
    const audit = await t.prisma.auditLog.findFirst({ where: { action: "auth.password_reset", entityId: res.body.data.user.id } });
    expect(audit).not.toBeNull();
  });

  it("does not reveal whether an email is registered", async () => {
    const r = await t.http.post("/api/v1/auth/password/forgot").send({ email: randomEmail() }).expect(202);
    expect(r.body.data.message).toMatch(/If an account exists/);
  });

  it("rejects expired reset links", async () => {
    const { body } = await register();
    await t.http.post("/api/v1/auth/password/forgot").send({ email: body.email }).expect(202);
    const token = /token=([\w-]+)/.exec(t.mail.sent.find((m) => m.to === body.email)!.text)![1];
    await t.prisma.passwordResetToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) }, where: { usedAt: null } });
    await t.http.post("/api/v1/auth/password/reset").send({ token, newPassword: "NewSecret456" }).expect(422);
  });

  it("resets with a phone OTP", async () => {
    const { body } = await register();
    await t.http.post("/api/v1/auth/otp/request").send({ phone: body.phone, purpose: "RESET_PASSWORD" }).expect(202);
    await t.http
      .post("/api/v1/auth/password/reset")
      .send({ phone: body.phone, code: lastOtp(t.sms, body.phone), newPassword: "ViaPhone789" })
      .expect(204);
    await t.http.post("/api/v1/auth/login").send({ email: body.email, password: "ViaPhone789" }).expect(200);
  });

  it("sends no reset OTP to unregistered numbers but answers the same", async () => {
    const phone = randomPhone();
    const before = t.sms.sent.length;
    await t.http.post("/api/v1/auth/otp/request").send({ phone, purpose: "RESET_PASSWORD" }).expect(202);
    expect(t.sms.sent.length).toBe(before);
  });

  it("changes password, keeps this device and signs out the others", async () => {
    const { body, res } = await register();
    const thisDevice = res.body.data.accessToken;
    const other = await t.http.post("/api/v1/auth/login").send({ email: body.email, password: "Secret123" }).expect(200);
    await t.http
      .post("/api/v1/auth/password/change")
      .set(bearer(thisDevice))
      .send({ currentPassword: "Wrong1234", newPassword: "Changed123" })
      .expect(422);
    await t.http
      .post("/api/v1/auth/password/change")
      .set(bearer(thisDevice))
      .send({ currentPassword: "Secret123", newPassword: "Changed123" })
      .expect(204);
    await t.http.get("/api/v1/auth/me").set(bearer(thisDevice)).expect(200);
    await t.http.get("/api/v1/auth/me").set(bearer(other.body.data.accessToken)).expect(401);
  });

  it("verifies a phone number on an email account", async () => {
    const { body, res } = await register();
    await t.http.post("/api/v1/auth/otp/request").send({ phone: body.phone, purpose: "VERIFY_PHONE" }).expect(202);
    const r = await t.http
      .post("/api/v1/auth/phone/verify")
      .set(bearer(res.body.data.accessToken))
      .send({ phone: body.phone, code: lastOtp(t.sms, body.phone) })
      .expect(200);
    expect(r.body.data.phoneVerified).toBe(true);
  });
});
