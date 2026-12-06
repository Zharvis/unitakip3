import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { publicOrigin } from "@/lib/origin";
import { linkedStudentId } from "@/lib/access";
import { landingPath } from "@/modules/registry";

/**
 * OAuth redirect target. Exchanges the one-time `code` from Supabase for a session (stored in
 * cookies), then sends the user home: staff to the board, Student accounts to their Home, everyone
 * else to the waiting room. Lives under /login so the proxy lets signed-out users through.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  // Build redirects from the public origin, not request.url (see lib/origin.ts).
  const origin = await publicOrigin();
  const failed = new URL("/login?error=oauth", origin);

  if (!code) return NextResponse.redirect(failed);

  const supabase = createClient(await cookies());
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(failed);

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  if (!profile) return NextResponse.redirect(new URL("/login?error=no-profile", origin));
  const studentId = await linkedStudentId(supabase, profile.role);
  return NextResponse.redirect(new URL(landingPath({ role: profile.role, studentId }), origin));
}
