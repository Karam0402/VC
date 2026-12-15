import { defineConfig } from "vitest/config";

// SQL Server queries run on libuv worker threads; see mssql-adapter.ts. Test workers inherit this.
process.env.UV_THREADPOOL_SIZE ??= "16";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
