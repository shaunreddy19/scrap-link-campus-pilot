import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/operator",
  "/collector",
  "/requester",
  "/sorting",
  "/ai-segregation",
  "/buyer",
  "/handovers",
];

/**
 * Server-side route guard:
 * Redirects signed-out users trying to access any dashboard page directly to /signin
 * while preserving the intended destination in ?next=...
 * Full cryptographic session verification also runs inside Server Components and every API route.
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  if (!isProtected) {
    return NextResponse.next();
  }

  const sessionCookie = request.cookies.get("scraplink_session")?.value;
  if (!sessionCookie || !sessionCookie.includes(".")) {
    const signInUrl = new URL("/signin", request.url);
    signInUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(signInUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/operator/:path*",
    "/collector/:path*",
    "/requester/:path*",
    "/sorting/:path*",
    "/ai-segregation/:path*",
    "/buyer/:path*",
    "/handovers/:path*",
  ],
};
