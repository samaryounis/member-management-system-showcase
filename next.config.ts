import type { NextConfig } from "next";

/**
 * Static security headers for every response (SPEC §13).
 * The Content-Security-Policy is NOT here: it needs a per-request nonce, so it is set in src/middleware.ts.
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
];

const nextConfig: NextConfig = {
  // Optional separate build folder (e.g. NEXT_DIST_DIR=.next-test for test builds), so a test build never
  // overwrites the .next folder a running `npm run dev` is using. Default: .next
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  reactStrictMode: true,
  // No next/image optimizer: member photos are served only by the authenticated /api/photos route.
  images: { unoptimized: true },
  // One member save can carry a photo (3 MB) and two ID card images (5 MB each), SPEC §5. Both limits are needed:
  // the server action default is 1 MB, and requests passing through the middleware are CUT at 10 MB by default.
  experimental: { serverActions: { bodySizeLimit: "14mb" }, middlewareClientMaxBodySize: "14mb" },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
