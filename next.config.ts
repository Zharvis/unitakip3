import type { NextConfig } from "next";
import { discoverLocales, discoverPageErrorMessages } from "./lib/i18n/discover";
import { securityHeaders } from "./lib/security-headers";
import pkg from "./package.json";

const nextConfig: NextConfig = {
  // Self-contained server in .next/standalone, used by the Dockerfile.
  output: "standalone",
  // Languages are the folders in /locales; see lib/i18n/discover.ts.
  env: {
    I18N_REGISTRY: JSON.stringify(discoverLocales()),
    // The few messages app/global-error.tsx shows, per locale; see discoverPageErrorMessages.
    PAGE_ERROR_MESSAGES: JSON.stringify(discoverPageErrorMessages()),
    APP_VERSION: pkg.version,
  },
  // The Docker build and CI set SKIP_TYPECHECK: both run `pnpm typecheck` as a separate
  // step, so next build skips its own tsc pass. A plain local build still checks types.
  typescript: { ignoreBuildErrors: process.env.SKIP_TYPECHECK === "1" },
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      // CSP, HSTS and friends on every route (lib/security-headers.ts). Headers with other
      // keys below are added on top; a later entry setting the same key would override it.
      { source: "/:path*", headers: securityHeaders({ dev: process.env.NODE_ENV === "development" }) },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
