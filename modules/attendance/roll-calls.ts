// Roll calls (docs/CONTEXT.md, "Roll call"): starting one for a set of students, marking them per
// tap, adding and removing students, saving, copying, and reading them back.
//
//   import * as rollCalls from "@/modules/attendance/roll-calls";
//   const studentIds = await rollCalls.scopeStudents(supabase, { kind: "group", id });
//   const { id, publicId } = await rollCalls.start(supabase, t, { titleId, scope: { kind: "group", id }, studentIds });
//   await rollCalls.setMark(supabase, id, studentId, markId); // null clears it to unmarked
//   await rollCalls.save(supabase, id);
//   const next = await rollCalls.copy(supabase, t, id, { titleId }); // open, same students and marks
//   await rollCalls.remove(supabase, id); // open or saved, rows and all
//
// Every function takes the caller's Supabase client and does no role checks: the database decides.
// Staff read and write every Roll call; a Roll call taker (ADR 0008) starts Roll calls, and reads
// and works in every one dated today (facility-local) not scoped to a Location, open or saved
// (correcting a saved one like staff), but never touches an earlier day, deletes one, scopes one by
// Location, or reads or writes a Block (see the attendance_roll_call_takers_read, _write, _limits
// and attendance_takers_see_today migrations). The students a Roll call can hold,
// and the Groups and Clubs with their members, come from reads both may use (takers can't read the
// students tables). A taker can't read the board either: the server reads the Blocks a new row
// stores with a client of its own (`blocksFrom`). The database sets who
// started, marked and saved, and keeps History (see the attendance_roll_calls migration). A student row is addressed by its Roll
// call and student. Ids may come straight from a client: they are checked here.
//
// Where the board expects each student comes from Schedules' board read (its published entry,
// ADR 0004): a row stores the student's Block when they are added, as values, and it is only
// shown. `t` is the caller's translator (getI18n().t), for the labels the board writes itself.
import "server-only";
import { UserError, check, idArg, parsePublicId, throwFor } from "@/lib/action";
import type { GroupKind } from "@/lib/group-kind";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase } from "@/lib/supabase";
import { localDayKey } from "@/lib/time";
import { board } from "@/modules/schedules";
import { NOTE_MAX } from "./marking";
import { OVERVIEW_PAGE_SIZE, startedWithin, type OverviewFilter } from "./overview-filter";
import type { WorkingOn } from "./working-on-names";
import { replaceRollCallDay } from "./roll-call-date";
import * as workingOn from "./working-on";

/** The caller's translator, as the board read takes it. */
export type Translate = Parameters<typeof board.now>[1];

/**
 * How the students of a Roll call were chosen: every active Student, the active Members of one
 * Group or Club, the active Students the board expects at one Location, or a hand-picked
 * selection. The chosen list is adjustable before the start.
 */
export type Scope = { kind: "everyone" } | { kind: "group" | "club" | "location"; id: number } | { kind: "selection" };

export type ScopeKind = Scope["kind"];

export type Status = "open" | "saved";

/** A stored status (the table's check allows only these); anything else throws. */
export function parseStatus(value: string | null): Status {
  if (value === "open" || value === "saved") return value;
  throw new Error(`Unknown Roll call status: ${value}`);
}

/**
 * The board's Block for a student when they were added to a Roll call, as values: its label,
 * which rule gave it (Schedules' Block source, e.g. "exception" or "default"), the entry's title
 * when it isn't the label, and its Location. It sets no mark, except a Prefilled mark: an
 * Exception at a Location linked to a mark gives the student that mark when they are added (the
 * database decides, from the Location id it stores with the Block; ADR 0009).
 */
export type BlockSnapshot = {
  label: string;
  source: string;
  detail: string | null;
  location: { name: string; color: string | null } | null;
};

/** One student in a Roll call. No mark (`markId` null) is unmarked. */
export type RollCallStudent = {
  studentId: number;
  studentPublicId: string | null;
  firstName: string;
  lastName: string;
  isActive: boolean;
  /** The student's current Group (Clubs don't count); null for none. */
  groupId: number | null;
  markId: number | null;
  /**
   * Whether the mark is a Prefilled mark (ADR 0009): given by the schedule, not a person, until
   * someone changes it. While it's the last change, `markedBy` is null and `markedAt` is when.
   */
  prefilled: boolean;
  note: string | null;
  /** Who last changed the mark or note, and when; null while untouched. */
  markedBy: string | null;
  markedById: string | null;
  markedAt: string | null;
  /** Where the board expected them when they were added; null when it had no Block for them. */
  block: BlockSnapshot | null;
};

export type RollCall = {
  id: number;
  publicId: string;
  titleId: number | null;
  title: string | null;
  status: Status;
  /** How the students were chosen; `label` is the Group's or Club's name at the start. */
  scope: { kind: ScopeKind; label: string | null };
  startedAt: string;
  startedBy: string | null;
  savedAt: string | null;
  /** In no particular order: screens sort them by name. */
  students: RollCallStudent[];
};

/**
 * A Roll call as the overview lists it. `counts` maps a mark id to how many students have it;
 * `workingOn` names the others Working on it (never the caller), unordered.
 */
export type Summary = {
  id: number;
  publicId: string;
  titleId: number | null;
  title: string | null;
  status: Status;
  startedAt: string;
  startedBy: string | null;
  savedAt: string | null;
  total: number;
  unmarked: number;
  counts: Record<number, number>;
  workingOn: WorkingOn[];
};

// ── Choosing students ─────────────────────────────────────────

/**
 * The students a scope chooses: active ones only. A selection chooses none (staff pick them). A
 * Location chooses those the board puts there at `at`.
 */
export async function scopeStudents(supabase: Supabase, scope: Scope, at = new Date()): Promise<number[]> {
  switch (scope.kind) {
    case "selection":
      return [];
    case "everyone":
      return (await activeStudents(supabase)).map((s) => s.id);
    case "group":
    case "club":
      return [...(await groupOfScope(supabase, scope)).memberIds];
    case "location": {
      await scopeLabel(supabase, scope);
      // Only the Location is read here, so the labels needn't be translated.
      const blocks = await board.now(supabase, () => "", at);
      return [...blocks.values()].filter((b) => b.locationId === scope.id).map((b) => b.studentId);
    }
  }
}

/** A student a checklist offers. */
export type Candidate = { id: number; firstName: string; lastName: string; groupId: number | null };

/**
 * Every active Student, the ones a Roll call can hold, in no particular order: for whoever can
 * take Roll calls (none for anyone else).
 */
export async function activeStudents(supabase: Supabase): Promise<Candidate[]> {
  const { data } = check(await supabase.rpc("roll_call_candidates"));
  return data.map((s) => ({ id: s.id, firstName: s.first_name, lastName: s.last_name, groupId: s.group_id }));
}

/** The Group or Club a scope names, which must be of that kind. */
async function groupOfScope(supabase: Supabase, scope: { kind: ScopeKind; id: number }): Promise<RollCallGroup> {
  const id = idArg(scope.id);
  const group = (await groups(supabase)).find((g) => g.id === id && g.kind === scope.kind);
  if (!group) throw new UserError("errors.invalidSelection");
  return group;
}

/** The name a scope is recorded under: its Group's or Club's (which must be of that kind), or its Location's. */
async function scopeLabel(supabase: Supabase, scope: Scope): Promise<string | null> {
  if (scope.kind === "location") {
    const id = idArg(scope.id);
    const location = (await board.locations(supabase)).find((l) => l.id === id);
    if (!location) throw new UserError("errors.invalidSelection");
    return location.name;
  }
  if (scope.kind !== "group" && scope.kind !== "club") return null;
  return (await groupOfScope(supabase, scope)).name;
}

/**
 * The Block snapshots of the rows of one Roll call or one student, keyed by `blockKey`. Staff
 * only: for anyone else the database returns none, so their rows read with no Block.
 */
export async function blocks(
  supabase: Supabase,
  filter: { rollCallId: number } | { studentId: number },
): Promise<Map<string, BlockSnapshot>> {
  const { data } = check(
    await supabase.rpc(
      "roll_call_blocks",
      "rollCallId" in filter ? { p_roll_call_id: idArg(filter.rollCallId) } : { p_student_id: idArg(filter.studentId) },
    ),
  );
  const byRow = new Map<string, BlockSnapshot>();
  for (const row of data) {
    const block = blockSnapshot(row);
    if (block) byRow.set(blockKey(row.roll_call_id, row.student_id), block);
  }
  return byRow;
}

/** How `blocks` keys a row: its Roll call and student. */
export const blockKey = (rollCallId: number, studentId: number) => `${rollCallId}:${studentId}`;

/** A Group or Club as a Roll call shows and filters by it, with its active members. */
export type RollCallGroup = { id: number; name: string; color: string | null; kind: GroupKind; memberIds: readonly number[] };

/**
 * Every Group and Club by name and colour, with its active members, for whoever can take Roll
 * calls (staff and Roll call takers; none for anyone else).
 */
export async function groups(supabase: Supabase): Promise<RollCallGroup[]> {
  const { data } = check(await supabase.rpc("roll_call_groups"));
  return data.map(({ id, name, color, kind, member_ids }) => ({ id, name, color, kind: kind as GroupKind, memberIds: member_ids ?? [] }));
}

/** A student's row as it is added, the board's Block at that moment included. */
type NewRow = {
  student_id: number;
  block_label: string | null;
  block_source: string | null;
  block_detail: string | null;
  block_location_name: string | null;
  block_location_color: string | null;
  block_location_id: number | null;
};

/**
 * Where new rows' Blocks come from: the board at `at` (by default now), read with `blocksFrom`.
 * By default that is the caller's client (staff), and the rows carry their Blocks from the start.
 * A Roll call taker can't read the board, and the database stores no Block a taker sends: pass
 * either a service-role client or a getter (such as `createAdminClient`), which runs only after
 * the rows exist to read the board and store their Blocks (store_roll_call_blocks). That backfill
 * is best-effort: if the client isn't configured or fails, the failure is logged and the already
 * committed Roll call succeeds without Blocks. Pass `null` to skip Block snapshots altogether.
 */
export type Snapshot = { at?: Date; blocksFrom?: Supabase | (() => Supabase) | null };

/** The rows `ids` are added with: with their Blocks when the caller reads the board, else bare (see Snapshot). */
async function newRows(supabase: Supabase, t: Translate, ids: readonly number[], at: Date, blocksFrom: Snapshot["blocksFrom"]) {
  return blocksFrom === supabase ? studentRows(supabase, t, ids, at) : ids.map((student_id) => ({ student_id }));
}

/** For a taker's Roll call, stores the Blocks of the rows `added` got, with the server's client (see Snapshot). */
async function storeBlocks(
  supabase: Supabase,
  t: Translate,
  rollCallId: number,
  added: readonly number[],
  at: Date,
  blocksFrom: Snapshot["blocksFrom"],
  facilityId?: number,
) {
  if (!blocksFrom || blocksFrom === supabase || added.length === 0) return;
  try {
    const admin = typeof blocksFrom === "function" ? blocksFrom() : blocksFrom;
    const resolvedFacilityId = facilityId ?? (await readRollCallInfo(supabase, rollCallId)).facilityId;
    const rows = await studentRows(admin, t, added, at, resolvedFacilityId);
    check(await admin.rpc("store_roll_call_blocks", { p_roll_call_id: rollCallId, p_students: rows }));
  } catch (error) {
    // Best-effort: the Roll call / roster write has already committed, and Blocks are informational only.
    console.error("[attendance] block snapshot failed", { rollCallId, error });
  }
}

/** How the database's refusals of a start or a refilter read. */
const ROSTER_ERRORS = {
  "22023": "errors.invalidSelection",
  P0002: "errors.pickStudents",
  "23503": "errors.invalidSelection",
  "42501": "errors.forbidden",
} as const;

/**
 * The rows `studentIds` get in a Roll call, at the start or when added later: each with the
 * Block the board gives the student at `at`, as values (none for a student it doesn't place,
 * such as an inactive one).
 */
async function studentRows(
  supabase: Supabase,
  t: Translate,
  studentIds: readonly number[],
  at: Date,
  facilityId?: number,
): Promise<NewRow[]> {
  const [blocks, locations] = await Promise.all([
    facilityId === undefined ? board.now(supabase, t, at) : board.now(supabase, t, at, undefined, facilityId),
    facilityId === undefined ? board.locations(supabase) : board.locations(supabase, facilityId),
  ]);
  const locationById = new Map(locations.map((l) => [l.id, l]));
  return studentIds.map((student_id) => {
    const timed = blocks.get(student_id);
    const location = timed ? locationById.get(timed.locationId) : undefined;
    return {
      student_id,
      block_label: timed?.block.label ?? null,
      block_source: timed?.block.source ?? null,
      block_detail: timed?.block.detail ?? null,
      block_location_name: location?.name ?? null,
      block_location_color: location?.color ?? null,
      block_location_id: location?.id ?? null,
    };
  });
}

/** A stored snapshot, from a row's block_* columns. */
export function blockSnapshot(row: Omit<NewRow, "student_id" | "block_location_id">): BlockSnapshot | null {
  if (row.block_label === null || row.block_source === null) return null;
  return {
    label: row.block_label,
    source: row.block_source,
    detail: row.block_detail,
    location: row.block_location_name === null ? null : { name: row.block_location_name, color: row.block_location_color },
  };
}

// ── Commands ──────────────────────────────────────────────────

export type CreatedRollCall = { id: number; publicId: string };

async function readRollCallInfo(supabase: Supabase, id: number): Promise<{ publicId: string; facilityId: number | undefined }> {
  const { data } = check(await supabase.from("roll_calls").select("public_id, facility_id").eq("id", id).single());
  return { publicId: data.public_id, facilityId: data.facility_id };
}

/** A Roll call starts under a title (docs/modules/attendance.md, "Roll call title"): its id, checked. */
function requiredTitle(titleId: unknown): number {
  if (titleId == null || titleId === "") throw new UserError("attendance.errors.pickTitle");
  return idArg(titleId);
}

/**
 * Starts a Roll call under an active title for `studentIds` (as chosen by `scope`, then adjusted),
 * and returns its id and publicId. Without a title it isn't started. Inactive Students are left out
 * and repeated ids count once; with none left it isn't started. The Roll call and its rows are
 * created in one transaction; nothing else is changed. Each row stores the student's Block (see
 * Snapshot).
 */
export async function start(
  supabase: Supabase,
  t: Translate,
  {
    titleId,
    scope,
    studentIds,
    at = new Date(),
    blocksFrom = supabase,
  }: { titleId: number; scope: Scope; studentIds: readonly unknown[] } & Snapshot,
): Promise<CreatedRollCall> {
  const title = requiredTitle(titleId);
  const ids = [...new Set(studentIds.map(idArg))];
  if (ids.length === 0) throw new UserError("errors.pickStudents");
  const [label, rows] = await Promise.all([scopeLabel(supabase, scope), newRows(supabase, t, ids, at, blocksFrom)]);
  const { data, error } = await supabase.rpc("start_roll_call", {
    p_title_id: title,
    p_scope_kind: scope.kind,
    p_scope_label: label ?? "",
    p_students: rows,
  });
  throwFor(error, ROSTER_ERRORS);
  const id = data!;
  const { publicId, facilityId } = await readRollCallInfo(supabase, id);
  await storeBlocks(supabase, t, id, ids, at, blocksFrom, facilityId);
  return { id, publicId };
}

/**
 * Opens a copy of a Roll call the caller may read under an active title, and returns its id and
 * publicId: a new open Roll call, chosen the same way for the same students (the active ones),
 * each with the mark they had (unless that mark is retired). Notes don't carry over. Without a
 * title it isn't copied. Each row stores the student's Block now (see Snapshot).
 */
export async function copy(
  supabase: Supabase,
  t: Translate,
  rollCallId: number,
  { titleId, at = new Date(), blocksFrom = supabase }: { titleId: number } & Snapshot,
): Promise<CreatedRollCall> {
  const title = requiredTitle(titleId);
  const id = idArg(rollCallId);
  const { data: source } = check(await supabase.from("roll_call_students").select("student_id").eq("roll_call_id", id));
  if (source.length === 0) throw new UserError("errors.invalidSelection");
  const ids = source.map((s) => s.student_id);
  const rows = await newRows(supabase, t, ids, at, blocksFrom);
  const { data, error } = await supabase.rpc("copy_roll_call", { p_roll_call_id: id, p_students: rows, p_title_id: title });
  throwFor(error, ROSTER_ERRORS);
  const copyId = data!;
  const { publicId, facilityId } = await readRollCallInfo(supabase, copyId);
  await storeBlocks(supabase, t, copyId, ids, at, blocksFrom, facilityId);
  return { id: copyId, publicId };
}

/**
 * A Roll call dated today under a title, as the Used today warning lists it (docs/modules/
 * attendance.md, "Roll call title"). One the caller can't open (a Roll call taker's view of one
 * scoped to a Location) gives only who started it and when.
 */
export type TodayRollCall = { titleId: number; startedBy: string | null; startedAt: string } & (
  | { canOpen: true; publicId: string; status: Status }
  | { canOpen: false }
);

/**
 * Every Roll call dated today (facility-local) under a title, open or saved, marked or not, oldest
 * first, leaving out `except` (the one whose title is being switched). Anyone who takes Roll calls
 * gets them all, a Roll call taker the ones they can't read too, as not openable.
 */
export async function usedToday(supabase: Supabase, { except }: { except?: number } = {}): Promise<TodayRollCall[]> {
  const { data } = check(await supabase.rpc("roll_calls_used_today", except === undefined ? {} : { p_except: idArg(except) }));
  return data.map((r) => {
    const base = { titleId: r.title_id, startedBy: r.started_by_name ?? null, startedAt: r.started_at };
    return r.can_open ? { ...base, canOpen: true, publicId: r.public_id, status: parseStatus(r.status) } : { ...base, canOpen: false };
  });
}

/** Sets or changes a Roll call's title (an active one; null is only allowed while open). */
export async function setTitle(supabase: Supabase, rollCallId: number, titleId: number | null): Promise<void> {
  const { data, error } = await supabase
    .from("roll_calls")
    .update({ title_id: titleId === null ? null : idArg(titleId) })
    .eq("id", idArg(rollCallId))
    .select("id");
  throwFor(error, {
    "22023": "errors.invalidSelection",
    "23503": "errors.invalidSelection",
    "23514": "attendance.errors.pickTitle",
  });
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/**
 * Changes a Roll call's facility-local calendar day (`YYYY-MM-DD` in `Europe/Berlin`) while
 * keeping its existing wall-clock time of day; open and saved Roll calls included. Staff move any,
 * a Roll call taker today's (moved to an earlier day, it leaves their reach). Rejects future dates
 * and malformed date strings.
 */
export async function setDate(
  supabase: Supabase,
  rollCallId: number,
  day: string,
  now: Date = new Date(),
): Promise<void> {
  const id = idArg(rollCallId);
  const { data: current } = check(await supabase.from("roll_calls").select("started_at").eq("id", id).maybeSingle());
  if (!current) throw new UserError("errors.invalidSelection");

  const next = replaceRollCallDay(current.started_at, day, now);
  if (!next.ok) {
    throw new UserError(next.error === "future" ? "attendance.errors.futureDate" : "errors.invalidSelection");
  }

  const { data, error } = await supabase.rpc("set_roll_call_date", { p_roll_call_id: id, p_started_at: next.startedAt });
  throwFor(error, { "22023": "attendance.errors.futureDate", "42501": "errors.forbidden" });
  if (!data) throw new UserError("errors.invalidSelection");
}

/**
 * Replaces a Roll call's student roster and scope atomically: students who remain keep their mark,
 * note and original Block snapshot; dropped students leave; newly included active students enter
 * unmarked (or with a Prefilled mark) with their Block (see Snapshot). Inactive students are left
 * out; with none left, nothing changes.
 */
export async function setStudents(
  supabase: Supabase,
  t: Translate,
  rollCallId: number,
  { scope, studentIds, at = new Date(), blocksFrom = supabase }: { scope: Scope; studentIds: readonly unknown[] } & Snapshot,
): Promise<void> {
  const id = idArg(rollCallId);
  const ids = [...new Set(studentIds.map(idArg))];
  if (ids.length === 0) throw new UserError("errors.pickStudents");
  const [label, rows] = await Promise.all([scopeLabel(supabase, scope), newRows(supabase, t, ids, at, blocksFrom)]);
  const { data, error } = await supabase.rpc("set_roll_call_students", {
    p_roll_call_id: id,
    p_scope_kind: scope.kind,
    p_scope_label: label ?? "",
    p_students: rows,
  });
  throwFor(error, ROSTER_ERRORS);
  await storeBlocks(supabase, t, id, data ?? [], at, blocksFrom);
}

/** Updates one student's row; a student who isn't in the Roll call is an invalid selection. */
async function updateRow(supabase: Supabase, rollCallId: number, studentId: number, patch: { mark_id?: number | null; note?: string | null }) {
  const { data, error } = await supabase
    .from("roll_call_students")
    .update(patch)
    .eq("roll_call_id", idArg(rollCallId))
    .eq("student_id", idArg(studentId))
    .select("id");
  throwFor(error, { "22023": "errors.invalidSelection", "23503": "errors.invalidSelection" });
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Gives a student a mark (an active one), or clears it to unmarked with null. The last write wins. */
export async function setMark(supabase: Supabase, rollCallId: number, studentId: number, markId: number | null): Promise<void> {
  await updateRow(supabase, rollCallId, studentId, { mark_id: markId === null ? null : idArg(markId) });
}

export type BatchMarkEdit = {
  rollCallId: number;
  studentId: number;
  expectedMarkId: number | null;
  markId: number | null;
  /** A note to store (trimmed; empty clears it), checked against the note it had when loaded. Left out, the note stays. */
  note?: { expected: string | null; value: string };
};

export type BatchMarkConflict = { rollCallId: number; studentId: number };

export type BatchSetMarksResult = { ok: true } | { ok: false; conflicts: BatchMarkConflict[] };

/**
 * Atomically updates marks on existing rows across one or more saved Roll calls (staff, and a Roll
 * call taker on the ones dated today; any other Roll call fails as unknown).
 * Verifies every row's current mark matches `expectedMarkId` before writing; on any mismatch,
 * aborts without updating any rows or logging History and returns all conflicting cells.
 * Preserves existing notes unless an edit carries one (checked like the mark), clears `mark_prefilled` on changed Prefilled marks, updates
 * `marked_by`/`marked_at`, and records standard per-row History entries (skipping no-ops).
 */
export async function batchSetMarks(
  supabase: Supabase,
  edits: readonly BatchMarkEdit[],
): Promise<BatchSetMarksResult> {
  if (!Array.isArray(edits) || edits.length === 0) throw new UserError("errors.invalidSelection");

  const seen = new Set<string>();
  const payload = edits.map((e) => {
    const rollCallId = idArg(e.rollCallId);
    const studentId = idArg(e.studentId);
    const key = `${rollCallId}:${studentId}`;
    if (seen.has(key)) throw new UserError("errors.invalidSelection");
    seen.add(key);

    const expectedMarkId = e.expectedMarkId === null ? null : idArg(e.expectedMarkId);
    const markId = e.markId === null ? null : idArg(e.markId);
    return {
      roll_call_id: rollCallId,
      student_id: studentId,
      expected_mark_id: expectedMarkId,
      mark_id: markId,
      ...(e.note && { expected_note: e.note.expected, note: cleanNote(e.note.value) }),
    };
  });

  const { data, error } = await supabase.rpc("batch_update_roll_call_marks", { p_edits: payload });
  throwFor(error, {
    "22023": "errors.invalidSelection",
    "23503": "errors.invalidSelection",
    "42501": "errors.forbidden",
  });

  const conflicts = (data ?? []).map((row) => ({
    rollCallId: row.roll_call_id,
    studentId: row.student_id,
  }));
  return conflicts.length > 0 ? { ok: false, conflicts } : { ok: true };
}

/** A note as it is stored: trimmed, null when empty; one longer than NOTE_MAX is refused. */
function cleanNote(note: unknown): string | null {
  const trimmed = String(note).trim();
  if (trimmed.length > NOTE_MAX) throw new UserError("attendance.errors.noteTooLong", { max: NOTE_MAX });
  return trimmed || null;
}

/** Sets a student's note, trimmed; an empty one clears it. */
export async function setNote(supabase: Supabase, rollCallId: number, studentId: number, note: string): Promise<void> {
  await updateRow(supabase, rollCallId, studentId, { note: cleanNote(note) });
}

/**
 * Adds rows for `ids` to a Roll call, each with `values` and its Block (see Snapshot); students
 * already in it stay as they are, their Block too.
 */
async function insertStudents(
  supabase: Supabase,
  t: Translate,
  rollCallId: number,
  ids: readonly number[],
  values: { mark_id?: number | null; note?: string | null },
  { at, blocksFrom }: { at: Date; blocksFrom: Snapshot["blocksFrom"] },
): Promise<void> {
  const rows = await newRows(supabase, t, ids, at, blocksFrom);
  const { data, error } = await supabase
    .from("roll_call_students")
    .upsert(rows.map((row) => ({ ...row, ...values, roll_call_id: rollCallId })), {
      onConflict: "roll_call_id,student_id",
      ignoreDuplicates: true,
    })
    .select("student_id");
  throwFor(error, { "22023": "attendance.errors.inactiveStudent", "23503": "errors.invalidSelection" });
  await storeBlocks(supabase, t, rollCallId, (data ?? []).map((r) => r.student_id), at, blocksFrom);
}

/**
 * Adds active students to a Roll call, unmarked (or with a Prefilled mark), each with their Block
 * (see Snapshot); those already in it stay as they are, their Block too.
 */
export async function addStudents(
  supabase: Supabase,
  t: Translate,
  rollCallId: number,
  studentIds: readonly unknown[],
  { at = new Date(), blocksFrom = supabase }: Snapshot = {},
): Promise<void> {
  const ids = [...new Set(studentIds.map(idArg))];
  if (ids.length === 0) throw new UserError("errors.pickStudents");
  await insertStudents(supabase, t, idArg(rollCallId), ids, {}, { at, blocksFrom });
}

/** Takes a student out of a Roll call, their mark and note with them. */
export async function removeStudent(supabase: Supabase, rollCallId: number, studentId: number): Promise<void> {
  const { data } = check(
    await supabase.from("roll_call_students").delete().eq("roll_call_id", idArg(rollCallId)).eq("student_id", idArg(studentId)).select("id"),
  );
  if (!data.length) throw new UserError("errors.invalidSelection");
}

/** What a removed student's row held, for putting them back (`restoreStudent`). */
export type RemovedStudent = { studentId: number; markId: number | null; note: string | null; prefilled: boolean };

/**
 * Puts a removed student back in a Roll call with the mark and note they had (Undo after
 * `removeStudent`), with their Block as `addStudents` gives it (see Snapshot). A Prefilled mark is
 * left for the database to give again from that Block, so it stays the schedule's; any other mark
 * becomes the caller's. A student already back in it stays as they are.
 */
export async function restoreStudent(
  supabase: Supabase,
  t: Translate,
  rollCallId: number,
  removed: RemovedStudent,
  { at = new Date(), blocksFrom = supabase }: Snapshot = {},
): Promise<void> {
  const note = removed.note === null ? null : cleanNote(removed.note);
  const markId = removed.prefilled || removed.markId === null ? null : idArg(removed.markId);
  await insertStudents(supabase, t, idArg(rollCallId), [idArg(removed.studentId)], { mark_id: markId, note }, { at, blocksFrom });
}

/**
 * Deletes a Roll call, open or saved, with its students' rows. History gets one entry for the
 * Roll call and none for the rows (see the attendance_roll_calls migration).
 */
export async function remove(supabase: Supabase, rollCallId: number): Promise<void> {
  const { data } = check(await supabase.from("roll_calls").delete().eq("id", idArg(rollCallId)).select("id"));
  if (!data.length) throw new UserError("errors.invalidSelection");
}

/**
 * Saves an open Roll call (requires a title), whatever is still unmarked. A Roll call taker may
 * save any open one dated today; saving another User's doesn't make it theirs.
 */
export async function save(supabase: Supabase, rollCallId: number): Promise<void> {
  const { data, error } = await supabase.rpc("save_roll_call", { p_roll_call_id: idArg(rollCallId) });
  throwFor(error, { "23514": "attendance.errors.pickTitle" });
  if (!data) throw new UserError("errors.invalidSelection");
}

// ── Reads ─────────────────────────────────────────────────────

const ROLL_CALL_SELECT = `id, public_id, title_id, status, scope_kind, scope_label, started_at, saved_at,
  title:roll_call_titles(name),
  roll_call_students(student_id, mark_id, mark_prefilled, note, marked_by, marked_at,
    marker:profiles!roll_call_students_marked_by_fkey(full_name))` as const;

type RollCallRow = {
  id: number;
  public_id: string;
  title_id: number | null;
  status: string;
  scope_kind: string;
  scope_label: string | null;
  started_at: string;
  saved_at: string | null;
  title: { name: string } | null;
  roll_call_students: {
    student_id: number;
    mark_id: number | null;
    mark_prefilled: boolean;
    note: string | null;
    marked_by: string | null;
    marked_at: string | null;
    marker: { full_name: string } | null;
  }[];
};

type RosterRow = {
  student_id: number;
  first_name: string;
  last_name: string;
  is_active: boolean;
  group_id: number | null;
};

async function studentPublicIds(
  supabase: Supabase,
  roster: readonly RosterRow[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  const ids = roster.map((s) => s.student_id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = check(await supabase.from("students").select("id, public_id").in("id", ids.slice(i, i + 200)));
    for (const row of data) map.set(row.id, row.public_id);
  }
  return map;
}

/** Who started a Roll call, for a Roll call taker too (profiles' RLS hides staff from them); null when gone. */
async function starterName(supabase: Supabase, rollCallId: number): Promise<string | null> {
  const { data } = check(await supabase.rpc("roll_call_starter_name", { p_roll_call_id: rollCallId }));
  return data ?? null;
}

function toRollCall(
  data: RollCallRow,
  roster: readonly RosterRow[],
  blocksByRow: ReadonlyMap<string, BlockSnapshot>,
  publicIds: ReadonlyMap<number, string>,
  startedBy: string | null,
): RollCall {
  const studentOf = new Map(roster.map((s) => [s.student_id, s]));
  return {
    id: data.id,
    publicId: data.public_id,
    titleId: data.title_id,
    title: data.title?.name ?? null,
    status: parseStatus(data.status),
    scope: { kind: data.scope_kind as ScopeKind, label: data.scope_label },
    startedAt: data.started_at,
    startedBy,
    savedAt: data.saved_at,
    students: data.roll_call_students.flatMap((s) => {
      const student = studentOf.get(s.student_id);
      if (!student) return []; // added after the roster was read
      return [
        {
          studentId: s.student_id,
          studentPublicId: publicIds.get(s.student_id) ?? null,
          firstName: student.first_name,
          lastName: student.last_name,
          isActive: student.is_active,
          groupId: student.group_id,
          markId: s.mark_id,
          prefilled: s.mark_prefilled,
          note: s.note,
          markedBy: s.marker?.full_name ?? null,
          markedById: s.marked_by,
          markedAt: s.marked_at,
          block: blocksByRow.get(blockKey(data.id, s.student_id)) ?? null,
        },
      ];
    }),
  };
}

/**
 * One Roll call with its students; null when there is none the caller may read. The students'
 * names come from the Roll call's roster, which a Roll call taker may read too (they can't read
 * the students themselves); their Blocks only reach staff. Who started it reads for anyone who may
 * read it (roll_call_starter_name); who marked a row reads as null where the caller can't see that User.
 */
export async function read(supabase: Supabase, rollCallId: number): Promise<RollCall | null> {
  const id = idArg(rollCallId);
  const [{ data }, { data: roster }, blocksByRow, startedBy] = await Promise.all([
    supabase.from("roll_calls").select(ROLL_CALL_SELECT).eq("id", id).maybeSingle().then(check),
    supabase.rpc("roll_call_roster", { p_roll_call_id: id }).then(check),
    blocks(supabase, { rollCallId: id }),
    starterName(supabase, id),
  ]);
  if (!data) return null;
  const publicIds = await studentPublicIds(supabase, roster);
  return toRollCall(data, roster, blocksByRow, publicIds, startedBy);
}

/**
 * Resolves a Roll call by its URL `public_id`; returns null for malformed IDs, missing rows, or
 * rows hidden by RLS.
 */
export async function readByPublicId(supabase: Supabase, publicId: string): Promise<RollCall | null> {
  const parsed = parsePublicId(publicId);
  if (parsed === null) return null;
  const { data } = check(await supabase.from("roll_calls").select(ROLL_CALL_SELECT).eq("public_id", parsed).maybeSingle());
  if (!data) return null;
  const [{ data: roster }, blocksByRow, startedBy] = await Promise.all([
    supabase.rpc("roll_call_roster", { p_roll_call_id: data.id }).then(check),
    blocks(supabase, { rollCallId: data.id }),
    starterName(supabase, data.id),
  ]);
  const publicIds = await studentPublicIds(supabase, roster);
  return toRollCall(data, roster, blocksByRow, publicIds, startedBy);
}

/** One page of the overview, and whether there's a page after it. */
export type OverviewPage = { rollCalls: Summary[]; hasNext: boolean };

/**
 * The Roll calls a filter matches (see overview-filter.ts), a page of OVERVIEW_PAGE_SIZE at a
 * time: open ones first, then newest first, with their counts. Any title can be filtered on,
 * retired ones too; the date range is on the start, in facility-time days.
 */
export async function overview(
  supabase: Supabase,
  { titleId = null, from = null, to = null, page = 1 }: Partial<OverviewFilter> = {},
): Promise<OverviewPage> {
  const offset = (Math.max(1, Math.trunc(page)) - 1) * OVERVIEW_PAGE_SIZE;
  let query = supabase
    .from("roll_call_summaries")
    .select(SUMMARY_COLUMNS)
    .order("status", { ascending: true })
    .order("started_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + OVERVIEW_PAGE_SIZE); // one extra row tells whether there's a next page
  if (titleId !== null) query = query.eq("title_id", idArg(titleId));
  const range = startedWithin(from, to);
  if (range.from) query = query.gte("started_at", range.from);
  if (range.before) query = query.lt("started_at", range.before);
  const { data } = check(await query);
  return { rollCalls: await withWorkingOn(supabase, data.slice(0, OVERVIEW_PAGE_SIZE)), hasNext: data.length > OVERVIEW_PAGE_SIZE };
}

/**
 * The open Roll calls the caller can read, newest first: every one for staff; for a Roll call
 * taker, RLS leaves out those scoped to a Location (ADR 0008).
 */
export async function open(supabase: Supabase): Promise<Summary[]> {
  const { data } = check(
    await supabase
      .from("roll_call_summaries")
      .select(SUMMARY_COLUMNS)
      .eq("status", "open")
      .order("started_at", { ascending: false })
      .order("id", { ascending: false }),
  );
  return withWorkingOn(supabase, data);
}

/** Summaries of `rows`, each with the others Working on it, read for all of them at once. */
async function withWorkingOn(supabase: Supabase, rows: SummaryRow[]): Promise<Summary[]> {
  const summaries = rows.map(summaryFromRow);
  const byRollCall = await workingOn.read(supabase, summaries.map((s) => s.id));
  return summaries.map((s) => ({ ...s, workingOn: byRollCall.get(s.id) ?? [] }));
}

/**
 * How an open Roll call is offered to continue (staff's Home tile, a Roll call taker's Home): its
 * title, or "Untitled roll call", and when it started, as a time today or a date and time before.
 */
export function continueLabel(
  { t, f }: Pick<I18n, "t" | "f">,
  rc: { title: string | null; startedAt: string },
  now: Date = new Date(),
): string {
  return t("attendance.hub.continue", {
    title: rc.title ?? t("attendance.untitled"),
    when: localDayKey(rc.startedAt) === localDayKey(now) ? f.time(rc.startedAt) : f.dateTime(rc.startedAt),
  });
}

/** The columns of roll_call_summaries a Summary is read from. */
export const SUMMARY_COLUMNS =
  "id, public_id, title_id, title, status, started_at, started_by_name, saved_at, total, unmarked, counts" as const;

/** A `counts` column (mark id as text → count, as jsonb) with its keys as mark ids. */
export function countsByMark(counts: unknown): Record<number, number> {
  return Object.fromEntries(Object.entries((counts ?? {}) as Record<string, number>).map(([mark, n]) => [Number(mark), n]));
}

type SummaryRow = {
  id: number | null;
  public_id: string | null;
  title_id: number | null;
  title: string | null;
  status: string | null;
  started_at: string | null;
  started_by_name: string | null;
  saved_at: string | null;
  total: number | null;
  unmarked: number | null;
  counts: unknown;
};

/** A row of roll_call_summaries (a view, so every column reads as nullable). */
export function summaryFromRow(row: SummaryRow): Omit<Summary, "workingOn"> {
  return {
    id: row.id!,
    publicId: row.public_id!,
    titleId: row.title_id,
    title: row.title,
    status: parseStatus(row.status),
    startedAt: row.started_at!,
    startedBy: row.started_by_name,
    savedAt: row.saved_at,
    total: row.total ?? 0,
    unmarked: row.unmarked ?? 0,
    counts: countsByMark(row.counts),
  };
}
