import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

const csv = z
  .string()
  .default("")
  .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean));

/**
 * Every environment variable the API reads, validated at startup. The process
 * refuses to start with a missing or weak secret instead of failing later.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z.string().min(1), // ODBC connection string for SQL Server
  REDIS_URL: z.string().url(),
  CORS_ORIGINS: csv, // e.g. https://shop.example.com,https://admin.example.com
  TRUST_PROXY: bool.default(false),

  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  OTP_HASH_SECRET: z.string().min(32, "OTP_HASH_SECRET must be at least 32 characters"),
  OTP_TTL_SECONDS: z.coerce.number().int().default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().default(5),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().default(30),
  PASSWORD_RESET_URL: z.string().url().default("http://localhost:3000/reset-password"),
  GOOGLE_OAUTH_CLIENT_IDS: csv,

  // Real providers are plugged in once the business picks a DLT-registered SMS
  // gateway and an email service (see docs/ROADMAP.md). Console is dev/test only.
  SMS_PROVIDER: z.enum(["console", "msg91", "disabled"]).default("console"),
  MSG91_AUTH_KEY: z.string().optional(),
  MSG91_TEMPLATE_ID: z.string().optional(), // DLT-approved OTP template (flow) id
  MSG91_OTP_VAR: z.string().default("otp"), // the template's variable that holds the code
  MSG91_SENDER: z.string().optional(), // 6-letter DLT sender id, if the template doesn't fix one
  MAIL_PROVIDER: z.enum(["console", "smtp", "disabled"]).default("console"),
  SMTP_URL: z.string().optional(), // smtps://user:password@smtp.example.com:465 (any SMTP service: SES, Zoho, Gmail Workspace…)
  MAIL_FROM: z.string().default("Food & Bakery ERP <no-reply@localhost>"),

  CLOUDINARY_URL: z.string().optional(), // cloudinary://<api_key>:<api_secret>@<cloud_name>
  MEDIA_FOLDER_PREFIX: z.string().regex(/^[a-z0-9-]+$/).default("erp"),
  DEFAULT_BRANCH_CODE: z.string().default("MAIN"), // branch used by public catalogue reads

  // Payments. Without these keys online payment is switched off and only cash on delivery works.
  RAZORPAY_KEY_ID: z.string().optional(), // public, sent to the apps to open the checkout
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  PENDING_PAYMENT_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(20),

  // Maps: road distance and geocoding. Without a key, straight-line distance from saved coordinates is used.
  GOOGLE_MAPS_SERVER_KEY: z.string().optional(),

  // Notifications. Without these, messages are recorded and logged but not sent.
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(), // base64 of the service account JSON
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_ORDER_TEMPLATE: z.string().default("order_update"), // approved template with {{1}} order no, {{2}} status

  /** Background jobs (expire unpaid orders). Off in tests, which call the jobs directly. */
  JOBS_ENABLED: bool.default(true),
  RATE_LIMIT_ENABLED: bool.default(true),
  SWAGGER_ENABLED: bool.default(true),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  // An empty value means "not set" (secret stores often hold "" for keys not filled in yet).
  const source = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== "")) as NodeJS.ProcessEnv;
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  // API docs describe every route: off in production unless switched on deliberately.
  if (env.NODE_ENV === "production" && source.SWAGGER_ENABLED === undefined) env.SWAGGER_ENABLED = false;
  if (env.NODE_ENV === "production") {
    if (env.SMS_PROVIDER === "console" || env.MAIL_PROVIDER === "console") {
      throw new Error("Console SMS/mail providers log OTPs and reset links and are not allowed in production");
    }
    if (env.SMS_PROVIDER === "msg91" && (!env.MSG91_AUTH_KEY || !env.MSG91_TEMPLATE_ID)) throw new Error("MSG91_AUTH_KEY and MSG91_TEMPLATE_ID are required when SMS_PROVIDER is msg91");
    if (env.MAIL_PROVIDER === "smtp" && !env.SMTP_URL) throw new Error("SMTP_URL is required when MAIL_PROVIDER is smtp");
    if (env.CORS_ORIGINS.length === 0) throw new Error("CORS_ORIGINS must be set in production");
    if (env.RAZORPAY_KEY_ID && (!env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET)) {
      throw new Error("RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET are required when RAZORPAY_KEY_ID is set");
    }
  }
  return env;
}

export const ENV = Symbol("ENV");
