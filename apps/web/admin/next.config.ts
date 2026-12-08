import path from "node:path";
import type { NextConfig } from "next";

// On Vercel the live API is the default, so the projects need no settings to build.
const ON_VERCEL = Boolean(process.env.VERCEL);
const API_ORIGIN = process.env.API_ORIGIN ?? (ON_VERCEL ? "https://api.velvetcrust.in" : "http://localhost:4000");

const config: NextConfig = {
  reactStrictMode: true,
  // Self-contained server for the Docker image (infrastructure/docker/web.Dockerfile).
  // Vercel builds its own output; the Docker image needs the standalone server.
  output: process.env.VERCEL ? undefined : "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../../.."),
  poweredByHeader: false,
  transpilePackages: ["@erp/api-client", "@erp/shared-types", "@erp/ui", "@erp/validation"],
  // Same-origin /api/v1 keeps the refresh cookie first-party and no API address in the browser.
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${API_ORIGIN}/api/v1/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
          // Staff screens must never be indexed.
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default config;
