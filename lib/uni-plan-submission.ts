// The Uni plan submission module (see docs/CONTEXT.md): a Student account proposes a whole new Uni
// plan, staff confirm or reject it, the student may withdraw it while it's pending.
//
// Commands check their input and turn each database function's error contract into user-facing
// errors (UserError), so Server Actions only check the role, read the form and call one command.
// Queries return ready-to-show records. The SQL functions enforce the same rules again (see
// supabase/migrations, latest definition of each function, and supabase/tests).
//
// Every function takes the caller's Supabase client: RLS decides what it may read and do.

import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, check } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import { planEntriesFromJson, planEntryFromRow } from "@/lib/plan-entry";
import { diffUniPlan } from "@/lib/uni-plan-diff";

type Client = SupabaseClient<Database>;
export type SubmissionStatus = Database["public"]["Enums"]["uni_plan_submission_status"];

/** Most entries a submission may have (as in submit_uni_plan()). */
export const MAX_SUBMISSION_ENTRIES = 100;

/** Longest reason staff can give when rejecting a submission (as in reject_uni_plan_submission()). */
export const MAX_REASON_LENGTH = 500;

/** Badge tone for each submission status. */
export const STATUS_TONE = { pending: "amber", confirmed: "blue", rejected: "red", withdrawn: "slate" } as const;

// ── Commands ─────────────────────────────────────────────────

/**
 * Submits the student's proposed Uni plan: the editor's entries as a JSON array. A pending
 * submission of theirs is replaced; the Uni plan itself changes only when staff confirm.
 * Returns the new submission's id.
 */
export async function submit(supabase: Client, entriesJson: string): Promise<number> {
  const entries = planEntriesFromJson(entriesJson, { max: MAX_SUBMISSION_ENTRIES });
  const { data, error } = await supabase.rpc("submit_uni_plan", { p_entries: entries });
  // The entries were validated above: a failed check or cast means a hand-made request.
  throwFor(error, { "22023": "errors.invalidPlan", "23502": "errors.invalidPlan", "23514": "errors.invalidPlan", "22007": "errors.invalidPlan", "22008": "errors.invalidPlan" });
  return data as number;
}

/** Withdraws the student's own pending submission. */
export async function withdraw(supabase: Client, id: number): Promise<void> {
  const { error } = await supabase.rpc("withdraw_uni_plan_submission", { p_id: id });
  throwFor(error, { P0002: "errors.noPendingSubmission" });
}

/** Confirms a pending submission (staff): the student's Uni plan becomes exactly the submitted entries. */
export async function confirm(supabase: Client, id: number): Promise<void> {
  const { error } = await supabase.rpc("confirm_uni_plan_submission", { p_id: id });
  throwFor(error, { P0002: "errors.submissionNotPending" });
}

/** Rejects a pending submission (staff), with an optional reason the student sees. */
export async function reject(supabase: Client, id: number, reason: string | null): Promise<void> {
  const text = reason?.trim() || null;
  // Characters, as SQL length() counts them (not UTF-16 units).
  if (text && [...text].length > MAX_REASON_LENGTH) throw reasonTooLong();
  const { error } = await supabase.rpc("reject_uni_plan_submission", { p_id: id, ...(text ? { p_reason: text } : {}) });
  if (error?.code === "23514") throw reasonTooLong();
  throwFor(error, { P0002: "errors.submissionNotPending" });
}

// ── Queries ──────────────────────────────────────────────────

/** The student's pending submission, if any. */
export async function pendingFor(supabase: Client, studentId: number) {
  const { data } = check(
    await supabase
      .from("uni_plan_submissions")
      .select("id, submitted_at")
      .eq("student_id", studentId)
      .eq("status", "pending")
      .maybeSingle(),
  );
  return data;
}

/** The student's latest submission (pending, or how it ended), if any. */
export async function latestFor(supabase: Client, studentId: number) {
  const { data } = check(
    await supabase
      .from("uni_plan_submissions")
      .select("id, status, submitted_at, reviewed_at, reason")
      .eq("student_id", studentId)
      .order("submitted_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  return data;
}

export type HistoryItem = {
  id: number;
  status: Exclude<SubmissionStatus, "pending">;
  submitted_at: string;
  /** When staff confirmed or rejected it. */
  reviewed_at: string | null;
  /** The reviewer's name (or email). */
  reviewer: string | null;
  reason: string | null;
  /** When it was withdrawn, if it was and the audit log has it. */
  withdrawnAt: string | null;
};

/** The student's decided (confirmed, rejected, withdrawn) submissions, newest first. */
export async function historyFor(supabase: Client, studentId: number, { limit }: { limit: number }): Promise<HistoryItem[]> {
  const { data } = check(
    await supabase
      .from("uni_plan_submissions")
      .select(`id, status, submitted_at, reviewed_at, reason, ${REVIEWER}`)
      .eq("student_id", studentId)
      .neq("status", "pending")
      .order("submitted_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit),
  );
  const withdrawnAt = await withdrawalTimes(
    supabase,
    data.filter((s) => s.status === "withdrawn").map((s) => s.id),
  );
  return data.map(({ reviewer, ...s }) => ({
    ...s,
    status: s.status as HistoryItem["status"],
    reviewer: reviewerName(reviewer),
    withdrawnAt: withdrawnAt.get(s.id) ?? null,
  }));
}

/** Pending submissions, oldest first: the staff review queue. */
export async function pendingQueue(supabase: Client) {
  const { data } = check(
    await supabase
      .from("uni_plan_submissions")
      .select("id, submitted_at, student:students(first_name, last_name), entries:uni_plan_submission_entries(count)")
      .eq("status", "pending")
      .order("submitted_at")
      .order("id"),
  );
  return data.map(({ entries, ...s }) => ({ ...s, entryCount: entries[0]?.count ?? 0 }));
}

/** How many submissions are pending. */
export async function pendingCount(supabase: Client): Promise<number> {
  const { count } = check(
    await supabase.from("uni_plan_submissions").select("id", { count: "exact", head: true }).eq("status", "pending"),
  );
  return count ?? 0;
}

/**
 * One submission for review: its entries, the student's Uni plan as it is now, and what
 * confirming it would change. Null when it doesn't exist (or isn't readable).
 */
export async function forReview(supabase: Client, id: number) {
  const { data } = check(
    await supabase
      .from("uni_plan_submissions")
      .select(
        `id, status, submitted_at, reviewed_at, reason, ${REVIEWER}, entries:uni_plan_submission_entries(${ENTRY}), student:students(id, first_name, last_name, student_schedule_entries(${ENTRY}))`,
      )
      .eq("id", id)
      .maybeSingle(),
  );
  if (!data?.student) return null;
  const { entries, reviewer, student, ...submission } = data;
  const submitted = entries.map((e) => planEntryFromRow(e));
  const current = student.student_schedule_entries.map((e) => planEntryFromRow(e));
  return {
    ...submission,
    reviewer: reviewerName(reviewer),
    student: { id: student.id, first_name: student.first_name, last_name: student.last_name },
    submitted,
    current,
    diff: diffUniPlan(current, submitted),
  };
}

// ── Internals ────────────────────────────────────────────────

const ENTRY = "id, weekday, start_time, end_time, title";
// Two foreign keys point at profiles; this one is the reviewer.
const REVIEWER = "reviewer:profiles!uni_plan_submissions_reviewed_by_fkey(full_name, email)";

function reviewerName(reviewer: { full_name: string | null; email: string | null } | null) {
  return reviewer?.full_name || reviewer?.email || null;
}

const reasonTooLong = () => new UserError("errors.reasonTooLong", { max: MAX_REASON_LENGTH });

/** Throws the UserError mapped to the error's SQLSTATE, or whatever check() makes of it. */
function throwFor(error: { message: string; code?: string } | null, errors: Record<string, UserError["key"]>) {
  const key = error?.code ? errors[error.code] : undefined;
  if (key) throw new UserError(key);
  check({ data: null, error });
}

/**
 * When each submission was withdrawn. A withdrawal has no column of its own, so the time comes
 * from the audit log; ids without a logged withdrawal are left out.
 */
async function withdrawalTimes(supabase: Client, ids: number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const { data } = check(
    await supabase
      .from("audit_log")
      .select("row_id, changed_at")
      .eq("table_name", "uni_plan_submissions")
      .eq("action", "update")
      .eq("new_data->>status", "withdrawn")
      .in("row_id", ids),
  );
  return new Map(data.map((w) => [w.row_id, w.changed_at]));
}
