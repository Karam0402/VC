import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// SQL Server queries run on libuv worker threads; see mssql-adapter.ts. Test workers inherit this.
process.env.UV_THREADPOOL_SIZE ??= "16";

export default defineConfig({
  // SWC keeps decorator metadata, which NestJS dependency injection needs.
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    setupFiles: ["test/setup-env.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
