import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";

/**
 * OAuth redirect target. Exchanges the one-time `code` from Supabase for a session (stored in
 * cookies), then sends the user to the board. Lives under /login so the proxy lets signed-out
 * users through.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  // The proxy rewrites to /<locale>/login/callback; build redirects from the public URL.
  const home = new URL("/", request.url);
  const failed = new URL("/login?error=oauth", request.url);

  if (!code) return NextResponse.redirect(failed);

  const supabase = createClient(await cookies());
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  return NextResponse.redirect(error ? failed : home);
}
