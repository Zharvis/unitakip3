import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { homePath, isPublicPath, linkedStudentId } from "@/lib/access";
import type { Database } from "@/lib/database.types";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/**
 * Refreshes the Supabase session, sends signed-out users to /login and signed-in users past the
 * landing page.
 * `next` builds the pass-through response (the proxy uses it to rewrite to the locale route).
 */
export async function updateSession(
    request: NextRequest,
    next: () => NextResponse = () => NextResponse.next({ request }),
) {
    let supabaseResponse = next();

    const supabase = createServerClient<Database>(
        supabaseUrl!,
        supabaseKey!,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll();
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
                    supabaseResponse = next();
                    cookiesToSet.forEach(({ name, value, options }) =>
                        supabaseResponse.cookies.set(name, value, options)
                    );
                },
            },
        },
    );

    // Do not run code between createServerClient and getClaims().
    // getClaims() validates the JWT and refreshes the session if it has expired,
    // writing the new auth cookies via setAll() above.
    const { data } = await supabase.auth.getClaims();

    // Signed-out users go to the login page (the landing, login and legal pages stay public).
    // Signed-in users skip the landing page and go straight to their home; old board links (the
    // board was once at "/") keep their ?at= and still open the board. Copy the refreshed auth cookies onto the redirect so the session stays in sync.
    const { pathname } = request.nextUrl;
    const isPageLoad = request.method === "GET" || request.method === "HEAD";
    const url = request.nextUrl.clone();
    if (!data?.claims && !isPublicPath(pathname)) {
        url.pathname = "/login";
        url.search = "";
    } else if (data?.claims && pathname === "/" && isPageLoad) {
        url.pathname = await signedInHome(supabase, data.claims.sub);
        // Legacy-URL redirect, kept for old links: the board (a Schedules page) was once at "/",
        // so "/?at=…" still opens it at that instant. That's the only reason the Core names
        // "/board" here; don't add Module URLs otherwise.
        if (url.pathname === "/home" && url.searchParams.has("at")) url.pathname = "/board";
        if (url.pathname !== "/board") url.search = "";
    }
    if (url.pathname !== pathname) {
        const redirect = NextResponse.redirect(url);
        supabaseResponse.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
        return redirect;
    }

    // IMPORTANT: return supabaseResponse as-is. If you create a new response,
    // copy its cookies over, or the browser and server sessions will go out of sync.
    return supabaseResponse;
}

/**
 * The home of a signed-in user (see homePath), resolved here so "/" redirects once, on the
 * server. A missing profile, or an error, falls back to staff Home, whose requireStaff() sorts it out.
 */
async function signedInHome(supabase: SupabaseClient<Database>, userId: string) {
    try {
        const { data: profile } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
        if (!profile) return "/home";
        return homePath({ role: profile.role, studentId: await linkedStudentId(supabase, profile.role) });
    } catch {
        return "/home";
    }
}
