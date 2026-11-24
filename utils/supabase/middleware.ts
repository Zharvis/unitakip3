import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isPublicPath, linkedStudentId } from "@/lib/access";
import { landingPath } from "@/modules/registry";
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
    // Signed-in users skip the landing page and open the app (see landingPath). Copy the refreshed auth cookies onto the redirect so the session stays in sync.
    const { pathname } = request.nextUrl;
    const isPageLoad = request.method === "GET" || request.method === "HEAD";
    const url = request.nextUrl.clone();
    if (!data?.claims && !isPublicPath(pathname)) {
        url.pathname = "/login";
        url.search = "";
    } else if (data?.claims && pathname === "/" && isPageLoad) {
        url.pathname = await signedInLanding(supabase, data.claims.sub);
        // Old board links (the board was once at "/") keep their ?at= on the staff landing, the board.
        if (url.pathname !== STAFF_LANDING) url.search = "";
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

const STAFF_LANDING = landingPath({ role: "staff", studentId: null });

/**
 * Where a signed-in user opens the app (see landingPath), resolved here so "/" redirects once, on
 * the server. A missing profile, or an error, falls back to the staff landing, whose page sorts it out.
 */
async function signedInLanding(supabase: SupabaseClient<Database>, userId: string) {
    try {
        const { data: profile } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
        if (!profile) return STAFF_LANDING;
        return landingPath({ role: profile.role, studentId: await linkedStudentId(supabase, profile.role) });
    } catch {
        return STAFF_LANDING;
    }
}
