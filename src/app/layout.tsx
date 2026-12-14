import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import { headers } from "next/headers";
import { Toaster } from "@/components/ui/sonner";
import { APP_TITLE, BRAND } from "@/lib/constants";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Downloaded at build time and served from this app (no font CDN at runtime — SPEC §3, §13).
const cairo = Cairo({
  subsets: ["arabic", "latin"],
  variable: "--font-cairo",
  display: "swap",
});

export const metadata: Metadata = {
  title: APP_TITLE,
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: BRAND.icon.src, type: "image/png", sizes: `${BRAND.icon.width}x${BRAND.icon.height}` }],
    apple: BRAND.icon.src,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // the phone's browser bar: white, or the dark card colour when the device is dark
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
    { media: "(prefers-color-scheme: dark)", color: "#1E1C1A" },
  ],
};

// Every page is rendered per request: needed for the per-request CSP nonce (src/middleware.ts),
// and every real page depends on the logged-in user anyway.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // The theme script runs before the first paint, so it is inline: it carries this request's CSP nonce (src/middleware.ts).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    // suppressHydrationWarning: THEME_SCRIPT may add the "dark" class before React starts (one level only, not the page)
    <html lang="ar" dir="rtl" className={cairo.variable} suppressHydrationWarning>
      <head>
        {/* Text, not raw HTML: React writes it as it is (it only escapes "</script"). A constant with no data in it. */}
        <script nonce={nonce} suppressHydrationWarning>
          {THEME_SCRIPT}
        </script>
      </head>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
