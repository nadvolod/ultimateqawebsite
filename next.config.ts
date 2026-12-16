import type { NextConfig } from "next";
import { PRACTICE_PAGES } from "./src/data/practice-pages";

const nextConfig: NextConfig = {
  // Legacy Site URLs all end in a slash; keep them byte-for-byte identical
  trailingSlash: true,
  // src/middleware.ts adds the slash itself, together with any Legacy redirect, so old URLs take one hop
  skipTrailingSlashRedirect: true,
  outputFileTracingIncludes: { '/api/practice-form': ['./public/practice/pages/*.html'] },
  async rewrites() {
    return {
      // Practice Pages are frozen static HTML (ADR 0002); serve them before any app route can match
      beforeFiles: PRACTICE_PAGES.map((p) => ({ source: p.path, destination: `/practice/pages/${p.key}.html` })),
    };
  },
};

export default nextConfig;
