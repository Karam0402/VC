import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run the real API (built) against a throwaway database and the
 * production build of this site. Nothing is mocked.
 *
 *   pnpm --filter @erp/api build && pnpm --filter @erp/web-customer test:e2e
 */
export const E2E = {
  apiPort: 4100,
  webPort: 3100,
  databaseUrl: process.env.E2E_DATABASE_URL ?? "Driver={ODBC Driver 18 for SQL Server};Server=localhost\\SQLEXPRESS;Trusted_Connection=yes;TrustServerCertificate=yes;Database=VelvetCrust_e2e;",
  redisUrl: process.env.E2E_REDIS_URL ?? "redis://localhost:6379/13",
  apiLog: "e2e/.api.log",
};
const api = `http://localhost:${E2E.apiPort}`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${E2E.webPort}`,
    trace: "off",
    ...(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : {}),
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: [
    {
      // Reset the e2e database, then start the API with console SMS (OTP codes go to the log file).
      command: `pnpm --filter @erp/database db:reset-test && node ../../api/dist/main.js > ${E2E.apiLog} 2>&1`,
      url: `${api}/api/v1/health/live`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NODE_ENV: "development",
        PORT: String(E2E.apiPort),
        DATABASE_URL: E2E.databaseUrl,
        REDIS_URL: E2E.redisUrl,
        JWT_ACCESS_SECRET: "e2e-access-secret-0123456789abcdef0123456789",
        OTP_HASH_SECRET: "e2e-otp-secret-0123456789abcdef0123456789abcd",
        RATE_LIMIT_ENABLED: "false",
        LOG_LEVEL: "info",
        CORS_ORIGINS: `http://localhost:${E2E.webPort}`,
        SEED_OWNER_EMAIL: "owner@e2e.local",
        SEED_OWNER_PHONE: "+919000000009",
        SEED_OWNER_PASSWORD: "OwnerPass1",
      },
    },
    {
      command: `pnpm exec next build && pnpm exec next start --port ${E2E.webPort}`,
      url: `http://localhost:${E2E.webPort}/robots.txt`, // static: doesn't warm any catalogue cache
      reuseExistingServer: false,
      timeout: 300_000,
      env: { API_ORIGIN: api, CATALOG_REVALIDATE_SECONDS: "0", NEXT_PUBLIC_STORE_NAME: "Test Bakery", NEXT_PUBLIC_SITE_URL: `http://localhost:${E2E.webPort}` },
    },
  ],
});
