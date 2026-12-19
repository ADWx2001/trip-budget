import { NextResponse, type NextRequest } from "next/server";

// Optimistic gate only: redirects requests with no session cookie to /login.
// Real authorization happens server-side in requireUser() on every page and action,
// which validates the session against the database.
export function proxy(request: NextRequest) {
  if (!request.cookies.has("tripfund_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/trips/:path*", "/settings/:path*"],
};
