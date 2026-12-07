import "reflect-metadata";
import { Controller, HttpCode, Post, Body, type INestApplication, type Type } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { randomInt, randomUUID } from "node:crypto";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { loadEnv } from "../src/config/env";
import { ConsoleMailProvider, MAIL_PROVIDER } from "../src/auth/providers/mail.provider";
import { ConsoleSmsProvider, SMS_PROVIDER } from "../src/auth/providers/sms.provider";
import { GOOGLE_VERIFIER, type GoogleProfile, type GoogleVerifier } from "../src/auth/providers/google-verifier";
import { PrismaService } from "../src/common/prisma.service";
import { RedisService } from "../src/common/redis";
import { PAYMENT_GATEWAY, RazorpayGateway, type GatewayOrder } from "../src/commerce/payment-gateway";
import { ENV } from "../src/config/env";

/** Real signature checks (same secrets as setup-env), but no calls to Razorpay's servers. */
export class FakeRazorpay extends RazorpayGateway {
  orders: GatewayOrder[] = [];
  refunds: Array<{ paymentId: string; amount: number }> = [];
  failNextCreate = false;
  override async createOrder(amount: number): Promise<GatewayOrder> {
    if (this.failNextCreate) {
      this.failNextCreate = false;
      throw new Error("Razorpay down");
    }
    const o = { id: `order_${randomUUID().replace(/-/g, "").slice(0, 14)}`, amount, currency: "INR" };
    this.orders.push(o);
    return o;
  }
  override async refund(paymentId: string, amount: number) {
    this.refunds.push({ paymentId, amount });
    return { id: `rfnd_${randomUUID().replace(/-/g, "").slice(0, 14)}`, status: "processed" };
  }
}

/** Accepts tokens of the form "google-test:<sub>:<email>:<verified>". */
export class FakeGoogleVerifier implements GoogleVerifier {
  async verify(idToken: string): Promise<GoogleProfile | null> {
    const [prefix, sub, email, verified] = idToken.split(":");
    if (prefix !== "google-test" || !sub) return null;
    return { sub, email: email || null, emailVerified: verified === "true", name: "Google User", picture: null };
  }
}

export interface TestApp {
  app: INestApplication;
  http: ReturnType<typeof request>;
  sms: ConsoleSmsProvider;
  mail: ConsoleMailProvider;
  razorpay: FakeRazorpay;
  prisma: PrismaService;
  redis: RedisService;
  close(): Promise<void>;
}

export async function createTestApp(opts: { env?: Record<string, string>; controllers?: Type[] } = {}): Promise<TestApp> {
  const env = loadEnv({ ...process.env, ...opts.env });
  const sms = new ConsoleSmsProvider();
  const mail = new ConsoleMailProvider();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(env)],
    controllers: opts.controllers ?? [],
  })
    .overrideProvider(SMS_PROVIDER)
    .useValue(sms)
    .overrideProvider(MAIL_PROVIDER)
    .useValue(mail)
    .overrideProvider(GOOGLE_VERIFIER)
    .useValue(new FakeGoogleVerifier())
    .overrideProvider(PAYMENT_GATEWAY)
    .useFactory({ factory: (e: never) => new FakeRazorpay(e), inject: [ENV] })
    .compile();
  const app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  configureApp(app, env);
  await app.init();
  return {
    app,
    http: request(app.getHttpServer()),
    sms,
    mail,
    razorpay: app.get(PAYMENT_GATEWAY) as FakeRazorpay,
    prisma: app.get(PrismaService),
    redis: app.get(RedisService),
    close: () => app.close(),
  };
}

export function randomPhone(): string {
  return `+919${String(randomInt(0, 1_000_000_000)).padStart(9, "0")}`;
}

export function randomEmail(): string {
  return `user-${randomUUID().slice(0, 8)}@test.local`;
}

export function lastOtp(sms: ConsoleSmsProvider, phone: string): string {
  const entry = [...sms.sent].reverse().find((s) => s.phone === phone);
  if (!entry) throw new Error(`No OTP sent to ${phone}`);
  return entry.code;
}

/** Sign in a brand-new customer via phone OTP and return its access token. */
export async function signUpCustomer(t: TestApp, platform = "ANDROID") {
  const phone = randomPhone();
  await t.http.post("/api/v1/auth/otp/request").send({ phone }).expect(202);
  const res = await t.http
    .post("/api/v1/auth/otp/verify")
    .set("X-Client-Platform", platform)
    .send({ phone, code: lastOtp(t.sms, phone), fullName: "Test Customer" })
    .expect(200);
  return { phone, accessToken: res.body.data.accessToken as string, refreshToken: res.body.data.refreshToken as string, user: res.body.data.user };
}

export async function loginOwner(t: TestApp) {
  const res = await t.http
    .post("/api/v1/auth/login")
    .set("X-Client-Platform", "ANDROID")
    .send({ email: "owner@test.local", password: "OwnerPass1" })
    .expect(200);
  return res.body.data.accessToken as string;
}

/** Create a staff user with the given role codes (global unless branchId given) and sign in. */
export async function createStaff(t: TestApp, roles: Array<{ code: string; branchId?: string | null }>, homeBranchId?: string) {
  const branch = homeBranchId ?? (await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } })).id;
  const email = randomEmail();
  const { hash } = await import("@node-rs/argon2");
  const roleRows = await t.prisma.role.findMany({ where: { code: { in: roles.map((r) => r.code) } } });
  const user = await t.prisma.user.create({
    data: {
      type: "STAFF",
      email,
      phone: randomPhone(),
      passwordHash: await hash("StaffPass1"),
      staffProfile: { create: { branchId: branch, employeeCode: `E${randomInt(0, 1e9)}`, designation: "Staff" } },
      userRoles: {
        create: roles.map((r) => ({ roleId: roleRows.find((x) => x.code === r.code)!.id, branchId: r.branchId ?? null })),
      },
    },
  });
  const res = await t.http.post("/api/v1/auth/login").set("X-Client-Platform", "ANDROID").send({ email, password: "StaffPass1" }).expect(200);
  return { userId: user.id, email, accessToken: res.body.data.accessToken as string };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

// Test-only controller to exercise the idempotency interceptor.
import { Idempotent } from "../src/common/decorators";
let idempotentCalls = 0;
@Controller("test-idempotency")
export class IdempotencyProbeController {
  @Post()
  @HttpCode(201)
  @Idempotent()
  async create(@Body() body: { value: string }) {
    idempotentCalls += 1;
    await new Promise((r) => setTimeout(r, 50));
    return { data: { value: body.value, call: idempotentCalls } };
  }
}
export const idempotencyCalls = () => idempotentCalls;
