import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: "security",
    optimizePackageImports: ["lucide-react"],
  },
  cacheComponents: true,
  partialPrefetching: true,
  // Dev-only overlay. At bottom-left it sat on top of the sidebar's
  // "Appearance" footer, hiding the first letters of the label.
  // Set to { position: "bottom-right" } to keep the tools without the overlap.
  devIndicators: false,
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
