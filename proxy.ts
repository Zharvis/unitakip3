import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/utils/supabase/middleware";
import { LOCALE_COOKIE, isLocale, negotiateLocale } from "@/lib/i18n/config";
import { movedUrl } from "@/lib/access";
import { logErrorReport } from "@/lib/report-error";

/**
 * Every page lives under app/[lang], but URLs carry no locale: "/students" is rewritten to
 * "/<locale>/students", where the locale comes from the `locale` cookie, else Accept-Language.
 * A URL with a locale prefix ("/tr/students") switches to that language and redirects to the
 * plain URL, so language-specific links can still be shared. Pages that moved (`/my-week/*`, now
 * `/me/week/*`, and Settings, the admin console and History, now in Administration) redirect permanently to their new path, query string kept: a legacy-URL redirect
 * kept for old links (see movedUrl).
 *
 * An error thrown here is reported by hand: this Next.js version passes a Node.js proxy's errors
 * to `onRequestError` only on the Edge runtime, so instrumentation.ts never sees them (it skips
 * routeType "proxy", so a fixed Next.js can't log one twice).
 */
export async function proxy(request: NextRequest) {
    try {
        return await route(request);
    } catch (error) {
        logErrorReport(error, {
            source: "proxy",
            method: request.method,
            path: request.nextUrl.pathname,
            next: { routeType: "proxy" },
        });
        throw error;
    }
}

async function route(request: NextRequest) {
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

    const moved = movedUrl(pathname, search);
    if (moved && (request.method === "GET" || request.method === "HEAD")) {
        return NextResponse.redirect(new URL(moved, request.url), 308);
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
         * - favicon.ico, manifest.json, sw.js (favicon, web app manifest, service worker)
         * - api/* (JSON API route handlers enforce their own auth in the server-only DAL)
         * - static media and font files (svg, png, jpg, jpeg, gif, webp, ico, ttf, otf, woff, woff2)
         */
        "/((?!_next/static|_next/image|favicon.ico|manifest.json|sw\\.js$|api(?:/|$)|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|ttf|otf|woff|woff2)$).*)",
    ],
};
