import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_PERMISSIONS } from "@erp/shared-types";
import { bearer, createStaff, createTestApp, loginOwner, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
let ownerToken: string;
let mainBranchId: string;
beforeAll(async () => {
  t = await createTestApp();
  ownerToken = await loginOwner(t);
  mainBranchId = (await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } })).id;
});
afterAll(() => t.close());

describe("role-based access control", () => {
  it("gives the owner every permission", async () => {
    const me = await t.http.get("/api/v1/auth/me").set(bearer(ownerToken)).expect(200);
    expect(me.body.data.roles).toContain("OWNER");
    expect(me.body.data.permissions).toEqual([...ALL_PERMISSIONS].sort());
    const perms = await t.http.get("/api/v1/permissions").set(bearer(ownerToken)).expect(200);
    expect(perms.body.data).toHaveLength(ALL_PERMISSIONS.length);
  });

  it("requires a token on protected routes", async () => {
    const r = await t.http.get("/api/v1/roles").expect(401);
    expect(r.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("never lets customers into staff endpoints", async () => {
    const c = await signUpCustomer(t);
    const r = await t.http.get("/api/v1/roles").set(bearer(c.accessToken)).expect(403);
    expect(r.body.error.code).toBe("FORBIDDEN");
  });

  it("limits staff to their role's permissions", async () => {
    const cashier = await createStaff(t, [{ code: "CASHIER" }]);
    const me = await t.http.get("/api/v1/auth/me").set(bearer(cashier.accessToken)).expect(200);
    expect(me.body.data.permissions).toContain("pos.access");
    expect(me.body.data.permissions).not.toContain("roles.manage");
    expect(me.body.data.branchId).toBe(mainBranchId);
    await t.http.get("/api/v1/roles").set(bearer(cashier.accessToken)).expect(403);
  });

  it("applies permission changes to signed-in staff immediately", async () => {
    const role = await t.http
      .post("/api/v1/roles")
      .set(bearer(ownerToken))
      .send({ code: `AUDITOR_${Date.now()}`, name: "Auditor", permissions: ["audit_logs.view"] })
      .expect(201);
    const staff = await createStaff(t, [{ code: role.body.data.code }]);
    await t.http.get("/api/v1/roles").set(bearer(staff.accessToken)).expect(403);

    await t.http
      .put(`/api/v1/roles/${role.body.data.id}/permissions`)
      .set(bearer(ownerToken))
      .send({ permissions: ["audit_logs.view", "roles.manage"] })
      .expect(200);
    await t.http.get("/api/v1/roles").set(bearer(staff.accessToken)).expect(200);

    const audit = await t.prisma.auditLog.findFirst({ where: { action: "role.permissions_update", entityId: role.body.data.id } });
    expect(audit?.before).toEqual(["audit_logs.view"]);
    expect(audit?.after).toEqual(["audit_logs.view", "roles.manage"]);
  });

  it("rejects unknown permission codes", async () => {
    const r = await t.http
      .post("/api/v1/roles")
      .set(bearer(ownerToken))
      .send({ code: "BAD_ROLE", name: "Bad", permissions: ["orders.fly_to_moon"] })
      .expect(400);
    expect(r.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("protects built-in roles", async () => {
    const owner = await t.prisma.role.findUniqueOrThrow({ where: { code: "OWNER" } });
    await t.http.put(`/api/v1/roles/${owner.id}/permissions`).set(bearer(ownerToken)).send({ permissions: [] }).expect(409);
    await t.http.delete(`/api/v1/roles/${owner.id}`).set(bearer(ownerToken)).expect(409);
  });

  it("scopes branch roles to their branch", async () => {
    const other = await t.prisma.branch.create({
      data: { code: `B${Date.now() % 1e6}`, name: "Second", addressLine1: "x", city: "x", state: "x", stateCode: "27", pincode: "411001" },
    });
    const manager = await createStaff(t, [{ code: "STORE_MANAGER", branchId: mainBranchId }]);
    const inMain = await t.http.get("/api/v1/auth/me").set(bearer(manager.accessToken)).expect(200);
    expect(inMain.body.data.permissions).toContain("orders.view");
    const r = await t.http.get("/api/v1/auth/me").set(bearer(manager.accessToken)).set("X-Branch-Id", other.id).expect(403);
    expect(r.body.error.code).toBe("BRANCH_FORBIDDEN");
  });

  it("assigns roles to staff, audits it, and keeps at least one owner", async () => {
    const staff = await createStaff(t, [{ code: "CASHIER" }]);
    const kitchen = await t.prisma.role.findUniqueOrThrow({ where: { code: "KITCHEN_STAFF" } });
    await t.http.put(`/api/v1/users/${staff.userId}/roles`).set(bearer(ownerToken)).send({ roles: [{ roleId: kitchen.id }] }).expect(200);
    const me = await t.http.get("/api/v1/auth/me").set(bearer(staff.accessToken)).expect(200);
    expect(me.body.data.roles).toEqual(["KITCHEN_STAFF"]);
    expect(me.body.data.permissions).toContain("kitchen.update");
    expect(me.body.data.permissions).not.toContain("pos.access");

    const ownerUser = await t.prisma.user.findUniqueOrThrow({ where: { email: "owner@test.local" } });
    const r = await t.http.put(`/api/v1/users/${ownerUser.id}/roles`).set(bearer(ownerToken)).send({ roles: [{ roleId: kitchen.id }] }).expect(409);
    expect(r.body.error.code).toBe("LAST_OWNER");
  });

  it("does not let an admin promote anyone to owner", async () => {
    const admin = await createStaff(t, [{ code: "ADMIN" }]);
    // ADMIN lacks roles.manage by default; grant it via a custom role to test the owner rule specifically
    const rm = await t.http.post("/api/v1/roles").set(bearer(ownerToken)).send({ code: `RM_${Date.now()}`, name: "RM", permissions: ["roles.manage"] }).expect(201);
    const adminRole = await t.prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
    await t.http.put(`/api/v1/users/${admin.userId}/roles`).set(bearer(ownerToken)).send({ roles: [{ roleId: adminRole.id }, { roleId: rm.body.data.id }] }).expect(200);
    const target = await createStaff(t, [{ code: "CASHIER" }]);
    const owner = await t.prisma.role.findUniqueOrThrow({ where: { code: "OWNER" } });
    await t.http.put(`/api/v1/users/${target.userId}/roles`).set(bearer(admin.accessToken)).send({ roles: [{ roleId: owner.id }] }).expect(403);
  });

  it("refuses staff roles for customer accounts", async () => {
    const c = await signUpCustomer(t);
    const cashier = await t.prisma.role.findUniqueOrThrow({ where: { code: "CASHIER" } });
    const r = await t.http.put(`/api/v1/users/${c.user.id}/roles`).set(bearer(ownerToken)).send({ roles: [{ roleId: cashier.id }] }).expect(409);
    expect(r.body.error.code).toBe("NOT_STAFF");
  });
});
