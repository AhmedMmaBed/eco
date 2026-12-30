import { NextResponse } from "next/server"

/**
 * Redirects to a path on this site. The Location stays relative because behind
 * the proxy `req.nextUrl.origin` is the container's own address (0.0.0.0:8000),
 * which a customer's browser cannot open. 303 always continues with GET.
 */
export const redirectTo = (path: string) =>
  new NextResponse(null, { status: 303, headers: { Location: path || "/" } })
