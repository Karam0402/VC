import { defineConfig } from "vitest/config";

// Logic-only tests (no React Native runtime). Screens are checked by typecheck + `expo export`.
export default defineConfig({ test: { include: ["tests/**/*.test.ts"] } });
