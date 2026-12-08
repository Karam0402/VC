import path from "node:path";
import type { NextConfig } from "next";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:4000";

const config: NextConfig = {
  reactStrictMode: true,
  // Self-contained server for the Docker image (infrastructure/docker/web.Dockerfile).
  // Vercel builds its own output; the Docker image needs the standalone server.
  output: process.env.VERCEL ? undefined : "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../../.."),
  poweredByHeader: false,
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@erp/api-client", "@erp/shared-types", "@erp/ui", "@erp/validation"],
  // The browser talks to /api/v1 on this origin, so the refresh cookie stays first-party (SameSite=Strict).
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${API_ORIGIN}/api/v1/:path*` }];
  },
  images: {
    remotePatterns: [{ protocol: "https", hostname: "res.cloudinary.com" }],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
        ],
      },
    ];
  },
};

export default config;
