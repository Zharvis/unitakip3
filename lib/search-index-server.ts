// The server side of the staff search palette's index (see SearchIndex in ./search.ts): the active
// Students and the Groups and Clubs, as JSON, loaded when the palette first opens instead of with
// every render of the staff shell.
//
//   // app/api/search-index/route.ts
//   export async function GET() {
//     return searchIndexResponse(await getSupabase());
//   }
import "server-only";
import { NextResponse } from "next/server";
import { resolveStaffAccess } from "@/lib/auth";
import * as groups from "@/lib/groups";
import type { SearchIndex } from "@/lib/search";
import * as students from "@/lib/students";
import type { Supabase } from "@/lib/supabase";

const NO_STORE = { "Cache-Control": "no-store" } as const;

const fail = (status: 401 | 403, error: string) => NextResponse.json({ error }, { status, headers: NO_STORE });

/**
 * The search index for the caller, checked like a staff page checks it: 401 signed out, 403 for
 * anyone who isn't staff (requireStaff's rule); otherwise 200 with every active Student and every
 * Group and Club, by name. Never cached: it is as fresh as the request.
 */
export async function searchIndexResponse(supabase: Supabase): Promise<NextResponse> {
  const access = await resolveStaffAccess(supabase);
  if (access.status === "unauthenticated") return fail(401, "Unauthorized");
  if (access.status === "forbidden") return fail(403, "Forbidden");
  const [active, allGroups] = await Promise.all([
    students.active(access.supabase, { groupId: null }),
    groups.getGroups(access.supabase),
  ]);
  const index: SearchIndex = {
    students: active.map((s) => ({ publicId: s.publicId, firstName: s.firstName, lastName: s.lastName })),
    groups: allGroups.map((g) => ({ publicId: g.publicId, name: g.name, kind: g.kind })),
  };
  return NextResponse.json(index, { status: 200, headers: NO_STORE });
}
