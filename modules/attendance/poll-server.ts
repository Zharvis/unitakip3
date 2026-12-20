// The server side of an open Roll call page's poll (see ./poll.ts): the Roll call alone, as JSON,
// so a tick reads one Roll call instead of rendering the whole page and its shell again.
//
//   // app/api/(attendance)/attendance/roll-calls/[id]/route.ts
//   export async function GET(_req, ctx) {
//     const editing = new URL(req.url).searchParams.has("editing");
//     return rollCallPollResponse(await getSupabase(), (await ctx.params).id, { editing });
//   }
import "server-only";
import { NextResponse } from "next/server";
import { resolveRollCallAccess } from "@/lib/auth";
import type { Supabase } from "@/lib/supabase";
import { readByPublicId } from "./roll-calls";
import * as workingOn from "./working-on";
import type { PolledRollCall } from "./poll";

const NO_STORE = { "Cache-Control": "no-store" } as const;

const fail = (status: 401 | 403 | 404, error: string) => NextResponse.json({ error }, { status, headers: NO_STORE });

/**
 * The Roll call `publicId` for the caller, checked like the page checks it: 401 signed out, 403
 * for a User who can't take Roll calls (requireRollCallAccess's rule), 404 for one the caller may
 * not read (RLS: a taker reads the open ones and, for an hour, the ones they took) or that doesn't
 * exist; otherwise 200 with `{ rollCall, workingOn }`: the others Working on it. The poll records
 * the caller as Working on an open Roll call, and on a saved one only while `editing` (the page
 * under Edit). Never cached.
 */
export async function rollCallPollResponse(
  supabase: Supabase,
  publicId: string,
  { editing = false }: { editing?: boolean } = {},
): Promise<NextResponse> {
  const access = await resolveRollCallAccess(supabase);
  if (access.status === "unauthenticated") return fail(401, "Unauthorized");
  if (access.status === "forbidden") return fail(403, "Forbidden");
  const rollCall = await readByPublicId(access.supabase, publicId);
  if (!rollCall) return fail(404, "Not found");
  const [, others] = await Promise.all([
    rollCall.status === "open" || editing ? workingOn.record(access.supabase, rollCall.id) : null,
    workingOn.read(access.supabase, [rollCall.id]),
  ]);
  const body: PolledRollCall = { rollCall, workingOn: others.get(rollCall.id) ?? [] };
  return NextResponse.json(body, { status: 200, headers: NO_STORE });
}
