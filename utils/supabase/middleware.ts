import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export async function updateSession(request: NextRequest) {
    let supabaseResponse = NextResponse.next({
        request,
    });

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
                    supabaseResponse = NextResponse.next({
                        request,
                    });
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

    // Send signed-out users to the login page. Copy the refreshed auth cookies
    // onto the redirect so the session stays in sync.
    const isPublic = request.nextUrl.pathname.startsWith("/login");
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
