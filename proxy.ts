import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/utils/supabase/middleware";
import { LOCALE_COOKIE, isLocale, negotiateLocale } from "@/lib/i18n/config";
import { movedPath } from "@/lib/access";

/**
 * Every page lives under app/[lang], but URLs carry no locale: "/students" is rewritten to
 * "/<locale>/students", where the locale comes from the `locale` cookie, else Accept-Language.
 * A URL with a locale prefix ("/tr/students") switches to that language and redirects to the
 * plain URL, so language-specific links can still be shared. Pages that moved (`/my-week/*`, now
 * `/me/week/*`) redirect permanently to their new path, query string kept: a legacy-URL redirect
 * kept for old links (see movedPath).
 */
export async function proxy(request: NextRequest) {
    const { pathname, search } = request.nextUrl;
    const first = pathname.split("/")[1];

    if (isLocale(first)) {
        if (request.method !== "GET" && request.method !== "HEAD") return await updateSession(request);
        const url = request.nextUrl.clone();
        url.pathname = pathname.slice(first.length + 1) || "/";
        const res = NextResponse.redirect(url);
        res.cookies.set(LOCALE_COOKIE, first, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
        return res;
    }

    const moved = movedPath(pathname);
    if (moved && (request.method === "GET" || request.method === "HEAD")) {
        const url = request.nextUrl.clone();
        url.pathname = moved;
        return NextResponse.redirect(url, 308);
    }

    const locale = negotiateLocale(request.cookies.get(LOCALE_COOKIE)?.value, request.headers.get("accept-language"));
    const target = new URL(`/${locale}${pathname}${search}`, request.url);
    return await updateSession(request, () => NextResponse.rewrite(target, { request }));
}

export const config = {
    matcher: [
        /*
         * Match all request paths except:
         * - _next/static (static files)
         * - _next/image (image optimization files)
         * - api/* (route handlers handle their own auth without locale rewrites)
         * - sw.js (service worker)
         * - favicon.ico, manifest.json (favicon, web app manifest)
         * - image files (svg, png, jpg, jpeg, gif, webp, ico)
         */
        "/((?!_next/static|_next/image|api/|sw\\.js|favicon.ico|manifest.json|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
    ],
};
