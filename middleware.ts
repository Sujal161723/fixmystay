import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

const ADMIN_HOSTS = new Set(["admin.fixmystay.in"]);
const PARTNER_HOSTS = new Set(["partner.fixmystay.in"]);

function portalPath(host: string, pathname: string): string | null {
  if (ADMIN_HOSTS.has(host)) {
    if (pathname === "/" || pathname === "/login") return "/admin/login";
    if (pathname === "/dashboard") return "/admin/dashboard";
    if (pathname.startsWith("/hotels/")) return `/admin${pathname}`;
    if (pathname === "/admin" || pathname.startsWith("/admin/")) return pathname;
    // An admin origin must never expose customer or partner route families.
    return "/admin/login";
  }

  if (PARTNER_HOSTS.has(host)) {
    if (pathname === "/" || pathname === "/login") return "/partner/login";
    if (pathname === "/signup") return "/partner/signup";
    if (pathname === "/apply") return "/partner/apply";
    if (pathname === "/dashboard") return "/partner/dashboard";
    if (pathname === "/auth/confirm" || pathname === "/auth/check-email") return pathname;
    if (pathname === "/partner" || pathname.startsWith("/partner/")) return pathname;
    // A partner origin must never expose customer or admin route families.
    return "/partner/login";
  }

  return null;
}

export async function middleware(request: NextRequest) {
  const sessionResponse = await updateSession(request);
  const rawHost =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    request.nextUrl.host;
  const host = rawHost.split(":")[0].toLowerCase();
  const destination = portalPath(host, request.nextUrl.pathname);

  if (!destination || destination === request.nextUrl.pathname) {
    return sessionResponse;
  }

  const url = request.nextUrl.clone();
  url.pathname = destination;
  const rewriteResponse = NextResponse.rewrite(url);

  // Preserve refreshed Supabase auth cookies produced by updateSession.
  sessionResponse.cookies.getAll().forEach((cookie) => {
    rewriteResponse.cookies.set(cookie);
  });

  return rewriteResponse;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
