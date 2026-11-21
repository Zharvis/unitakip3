import type { NextConfig } from "next";
import { discoverLocales } from "./lib/i18n/discover";
import pkg from "./package.json";

const nextConfig: NextConfig = {
  // Self-contained server in .next/standalone, used by the Dockerfile.
  output: "standalone",
  // Languages are the folders in /locales; see lib/i18n/discover.ts.
  env: {
    I18N_REGISTRY: JSON.stringify(discoverLocales()),
    APP_VERSION: pkg.version,
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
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
