import type { NextConfig } from "next";

// Image optimization is disabled; desktop runtimes share the remaining JS/assets.
const desktopBuild = process.env.POFIS_DESKTOP_BUILD === "1";
const desktopExcludes = desktopBuild
  ? ["**/node_modules/sharp/**/*", "**/node_modules/@img/**/*"] : [];

const config: NextConfig = {
  output: process.env.POFIS_STANDALONE === "1" ? "standalone" : undefined,
  // Runtime cache files would change the signed macOS bundle.
  experimental: process.env.POFIS_STANDALONE === "1" ? { isrFlushToDisk: false } : undefined,
  // Next traces the shared server separately from route handlers.
  outputFileTracingExcludes: { "/*": ["./dist/**/*", ...desktopExcludes], "next-server": desktopExcludes },
  // Next's standalone trace omits the runtimes loaded by Turbopack app pages and API routes.
  outputFileTracingIncludes: {
    "/*": [
      "./node_modules/next/dist/compiled/next-server/app-page-turbo.runtime.prod.js",
      "./node_modules/next/dist/build/adapter/setup-node-env.external.js",
      ...(desktopBuild ? [] : ["./node_modules/@img/sharp-*/lib/**/*"]),
    ],
    "/api/*": [
      "./node_modules/next/dist/compiled/next-server/app-route-turbo.runtime.prod.js",
      "./node_modules/next/dist/build/adapter/setup-node-env.external.js",
    ],
  },
  poweredByHeader: false,
  devIndicators: false,
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default config;
