
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */

  cacheComponents: true,

  partialPrefetching: true,

  // Keep PDF parsing packages outside the Next.js server bundle.
  // This helps prevent PDF.js worker loading errors.
  serverExternalPackages: [
    "pdf-parse",
    "@napi-rs/canvas",
  ],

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
