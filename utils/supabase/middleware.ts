import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const publicPaths = ["/login", "/privacy", "/terms"];

/**
 * Refreshes the Supabase session and sends signed-out users to /login.
 * `next` builds the pass-through response (the proxy uses it to rewrite to the locale route).
 */
export async function updateSession(
    request: NextRequest,
    next: () => NextResponse = () => NextResponse.next({ request }),
) {
    let supabaseResponse = next();

    const supabase = createServerClient(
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

    // Send signed-out users to the login page (the legal pages stay public). Copy the
    // refreshed auth cookies onto the redirect so the session stays in sync.
    const isPublic = publicPaths.some((p) => request.nextUrl.pathname.startsWith(p));
    if (!data?.claims && !isPublic) {
        const url = request.nextUrl.clone();
        url.pathname = "/login";
        url.search = "";
        const redirect = NextResponse.redirect(url);
        supabaseResponse.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
        return redirect;
    }

    // IMPORTANT: return supabaseResponse as-is. If you create a new response,
    // copy its cookies over, or the browser and server sessions will go out of sync.
    return supabaseResponse;
}
