import type { NextConfig } from "next";
import { discoverLocales } from "./lib/i18n/discover";

const nextConfig: NextConfig = {
  // Languages are the folders in /locales; see lib/i18n/discover.ts.
  env: {
    I18N_REGISTRY: JSON.stringify(discoverLocales()),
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
