import { NextResponse, type NextRequest } from "next/server";

/**
 * Runs before every page and API route (except static assets):
 * 1. Content-Security-Policy with a fresh nonce per request (SPEC §13, ARCHITECTURE Q8).
 *    Next.js reads the nonce from the request's CSP header and adds it to its own inline scripts.
 * 2. Fast redirect to /login when there is NO session cookie. This is only a convenience:
 *    the real check (valid, unexpired session; active user; permission; scope) is always on the server.
 *    Server actions are not redirected here: the browser can't follow that redirect and the page would crash (the cookie
 *    expires while somebody fills a form). Every action checks the session itself (requireUser) and answers properly.
 */

const SESSION_COOKIE = "sid"; // same as src/server/auth.ts (middleware can't import server-only modules)
const PUBLIC_PATHS = ["/login"];

function buildCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    // 'unsafe-eval' only in development (React dev tooling / fast refresh need it).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are used by Recharts and Radix UI positioning.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE)?.value);

  const isAction = request.method === "POST" && request.headers.has("next-action");

  if (!isPublic && !hasSessionCookie && !(isAction && !pathname.startsWith("/api/"))) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") loginUrl.searchParams.set("next", pathname + search);
    return NextResponse.redirect(loginUrl);
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // All pages and API routes, except static build assets, the public brand files (logo/icon are
    // needed on the login page, before any session exists) and prefetches.
    {
      source: "/((?!_next/static|_next/image|favicon.ico|brand/).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
