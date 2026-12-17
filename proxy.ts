import { NextRequest, NextResponse } from "next/server"
import { getToken } from "next-auth/jwt"

// Pfade ohne Anmeldung. Alles andere verlangt eine gültige Session (Verteidigung in der Tiefe:
// die Seiten und Actions prüfen zusätzlich selbst, falls eine neue Route diese Liste vergisst).
const PUBLIC_PATHS = ["/login"]

function buildCsp(nonce: string) {
  const isDev = process.env.NODE_ENV === "development"
  return [
    "default-src 'self'",
    // 'strict-dynamic' + Nonce: nur Skripte mit frischem Nonce laufen, kein 'unsafe-inline'.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ")
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const secret = process.env.NEXTAUTH_SECRET

  // Grobes Gate: ohne Token zur Login-Seite. Ohne Secret (nur lokale Entwicklung) entscheiden die Seiten selbst.
  if (secret && !PUBLIC_PATHS.includes(pathname)) {
    const token = await getToken({
      req: request,
      secret,
      secureCookie: process.env.NEXTAUTH_URL?.startsWith("https://") ?? false,
    })
    if (!token?.sub) {
      const loginUrl = new URL("/login", request.url)
      return NextResponse.redirect(loginUrl)
    }
    // Admin bereich schon hier abweisen (richtiger Status statt 200 mit Weiterleitung im Seiteninhalt).
    // Die Seite prüft die Rolle zusätzlich frisch aus der Datenbank.
    if ((pathname === "/admin" || pathname.startsWith("/admin/")) && token.role !== "ADMIN") {
      return NextResponse.redirect(new URL("/", request.url))
    }
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64")
  const csp = buildCsp(nonce)

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set("Content-Security-Policy", csp)

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set("Content-Security-Policy", csp)
  // Seiten mit Benutzerdaten dürfen nicht von Zwischenspeichern oder dem Browser-Verlauf wiederverwendet werden.
  response.headers.set("Cache-Control", "no-store")
  return response
}

export const config = {
  matcher: [
    // Nicht für API-Routen (NextAuth regelt sich selbst), statische Dateien und Bilder.
    "/((?!api/|_next/static|_next/image|favicon.ico).*)",
  ],
}
