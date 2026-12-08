import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer, createStaff, createTestApp, lastOtp, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const address = (overrides: Record<string, unknown> = {}) => ({
  recipientName: "Asha Verma",
  phone: "9876543210",
  addressLine1: "12 MG Road",
  city: "Pune",
  state: "Maharashtra",
  pincode: "411001",
  ...overrides,
});

describe("profile", () => {
  it("reads and updates the profile", async () => {
    const c = await signUpCustomer(t);
    const r = await t.http
      .patch("/api/v1/me")
      .set(bearer(c.accessToken))
      .send({ fullName: "Asha V", email: "asha.v@test.local", dateOfBirth: "1995-08-15" })
      .expect(200);
    expect(r.body.data).toMatchObject({ fullName: "Asha V", email: "asha.v@test.local", emailVerified: false });
    const me = await t.http.get("/api/v1/me").set(bearer(c.accessToken)).expect(200);
    expect(me.body.data.dateOfBirth).toBe("1995-08-15T00:00:00.000Z");
    expect(me.body.data.loyaltyBalance).toBe(0);
    expect(me.body.data).not.toHaveProperty("passwordHash");
  });

  it("rejects an email already used by another account", async () => {
    const a = await signUpCustomer(t);
    const b = await signUpCustomer(t);
    await t.http.patch("/api/v1/me").set(bearer(a.accessToken)).send({ email: "taken@test.local" }).expect(200);
    const r = await t.http.patch("/api/v1/me").set(bearer(b.accessToken)).send({ email: "TAKEN@test.local" }).expect(409);
    expect(r.body.error.code).toBe("DUPLICATE");
  });
});

describe("addresses", () => {
  it("makes the first address default and keeps exactly one default", async () => {
    const c = await signUpCustomer(t);
    const a1 = await t.http.post("/api/v1/me/addresses").set(bearer(c.accessToken)).send(address()).expect(201);
    expect(a1.body.data).toMatchObject({ isDefault: true, phone: "+919876543210" });
    const a2 = await t.http.post("/api/v1/me/addresses").set(bearer(c.accessToken)).send(address({ label: "WORK", isDefault: true })).expect(201);
    expect(a2.body.data.isDefault).toBe(true);
    let list = await t.http.get("/api/v1/me/addresses").set(bearer(c.accessToken)).expect(200);
    expect(list.body.data.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);
    expect(list.body.data[0].id).toBe(a2.body.data.id);

    await t.http.post(`/api/v1/me/addresses/${a1.body.data.id}/default`).set(bearer(c.accessToken)).expect(200);
    await t.http.delete(`/api/v1/me/addresses/${a1.body.data.id}`).set(bearer(c.accessToken)).expect(204);
    list = await t.http.get("/api/v1/me/addresses").set(bearer(c.accessToken)).expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ id: a2.body.data.id, isDefault: true });
  });

  it("validates PIN codes and phone numbers", async () => {
    const c = await signUpCustomer(t);
    const r = await t.http.post("/api/v1/me/addresses").set(bearer(c.accessToken)).send(address({ pincode: "12", phone: "123" })).expect(400);
    expect(r.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual(["phone", "pincode"]);
  });

  it("hides other customers' addresses", async () => {
    const owner = await signUpCustomer(t);
    const intruder = await signUpCustomer(t);
    const a = await t.http.post("/api/v1/me/addresses").set(bearer(owner.accessToken)).send(address()).expect(201);
    await t.http.patch(`/api/v1/me/addresses/${a.body.data.id}`).set(bearer(intruder.accessToken)).send({ city: "Hacked" }).expect(404);
    await t.http.delete(`/api/v1/me/addresses/${a.body.data.id}`).set(bearer(intruder.accessToken)).expect(404);
  });

  it("deletes a customer's account: details erased, signed out, phone free to sign up again", async () => {
    const c = await signUpCustomer(t);
    await t.http.post("/api/v1/me/addresses").set(bearer(c.accessToken)).send(address()).expect(201);
    await t.http.delete("/api/v1/me").set(bearer(c.accessToken)).send({}).expect(400); // must type DELETE
    await t.http.delete("/api/v1/me").set(bearer(c.accessToken)).send({ confirm: "DELETE" }).expect(204);

    const u = await t.prisma.user.findUniqueOrThrow({ where: { id: c.user.id } });
    expect(u).toMatchObject({ fullName: null, email: null, phone: null, passwordHash: null, promoOptIn: false });
    expect(u.deletedAt).not.toBeNull();
    expect(await t.prisma.customerAddress.count({ where: { userId: c.user.id } })).toBe(0);
    await t.http.get("/api/v1/me").set(bearer(c.accessToken)).expect(401);
    await t.http.post("/api/v1/auth/refresh").set("X-Client-Platform", "ANDROID").send({ refreshToken: c.refreshToken }).expect(401);

    // The same number can make a fresh account.
    await t.http.post("/api/v1/auth/otp/request").send({ phone: c.phone }).expect(202);
    const again = await t.http.post("/api/v1/auth/otp/verify").set("X-Client-Platform", "ANDROID").send({ phone: c.phone, code: lastOtp(t.sms, c.phone), fullName: "New Me" }).expect(200);
    expect(again.body.data.user.id).not.toBe(c.user.id);
  });

  it("doesn't let staff delete their own account", async () => {
    const s = await createStaff(t, [{ code: "CASHIER" }]);
    const r = await t.http.delete("/api/v1/me").set(bearer(s.accessToken)).send({ confirm: "DELETE" }).expect(403);
    expect(r.body.error.code).toBe("STAFF_ACCOUNT");
  });
});
