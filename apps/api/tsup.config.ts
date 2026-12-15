import { defineConfig } from "tsup";

/**
 * Bundles the API and the workspace packages it imports (@erp/*, which ship as
 * TypeScript source) into dist/main.js. Because tsconfig enables
 * emitDecoratorMetadata, tsup compiles with SWC so NestJS dependency injection
 * metadata is preserved. Third-party packages stay external (node_modules).
 */
export default defineConfig({
  entry: ["src/main.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  sourcemap: true,
  clean: true,
  noExternal: [/^@erp\//],
  external: [/^@prisma\//, "mssql", "msnodesqlv8", "async-mutex"],
});
