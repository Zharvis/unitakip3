// Every audited table belongs to exactly one of the Core and the Modules (lib/history.ts, through
// the registry), checked against the local database's schema: a new audited table without a
// Module fails here. (Two claims on one table already fail when the registry loads.)
//
// The schema is read with psql over TEST_DATABASE_URL, as `pnpm test:db` does, since the API
// exposes no catalog.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import { createAnnouncement, updateAnnouncement } from "@/lib/announcements-server";
import * as cycles from "@/lib/cycles-server";
import type { HistoryEntry } from "@/lib/history";
import { readHistory } from "@/lib/history-server";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey, nextDayKey } from "@/lib/time";
import { history } from "@/modules/registry";
import en from "@/locales/en/messages.json";

/** One column of rows from a query, run as the database owner. */
function psql(sql: string): string[] {
  const envFile = path.resolve(import.meta.dirname, "..", ".env.test.local");
  if (!process.env.TEST_DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  // Through libpq's environment, so the password doesn't show up in the process list.
  const env = {
    ...process.env,
    PGHOST: decodeURIComponent(url.hostname),
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)) || "postgres",
  };
  const run = spawnSync("psql", ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], { env, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`psql failed: ${run.stderr || run.error}`);
  return run.stdout.split("\n").filter(Boolean);
}

describe("audited tables", () => {
  test("each belongs to the Core or a registered Module", () => {
    // A table is audited when one of its triggers writes to audit_log; the tables entries are
    // logged under (some triggers log under another name, e.g. Travel time) are claimed by name.
    const audited = psql(`
      select distinct c.relname
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_proc p on p.oid = t.tgfoid
      where n.nspname = 'public' and not t.tgisinternal and p.prosrc ~* 'insert\\s+into\\s+(public\\.)?audit_log'
      union
      select distinct table_name from public.audit_log
      order by 1`);
    expect(audited).toContain("students");
    expect(audited).toContain("announcements");
    expect(audited).toContain("cycles");
    expect(audited).toContain("duty_types");
    expect(history.moduleOf("announcements")).toBe("core");
    expect(history.moduleOf("cycles")).toBe("core");
    expect(history.moduleOf("duty_types")).toBe("duties");
    expect(history.moduleOf("duty_plans")).toBe("duties");
    expect(history.moduleOf("duty_assignments")).toBe("duties");
    const unclaimed = audited.filter((table) => history.moduleOf(table) === undefined);
    expect(unclaimed, "audited tables without a Module: claim each in its Module's (or the Core's) History describer").toEqual([]);
  });
});

describe("names", () => {
  const fx = setupFixtures();
  const i18n = createI18n(localeSettings("en"), en);
  const core = { student: (id: number) => `Student ${id}`, group: (id: number) => `Group ${id}` };

  test("each Module loads the names its entries mention, a deleted one by its fallback, and degrades legacy Season rows without querying seasons", async () => {
    const staff = await signIn(await fx.staff());
    const hall = await fx.location("Hall");
    const gone = 2_000_000_000;
    const exception = { student_id: 1, starts_at: "2026-11-24T10:00:00Z", ends_at: "2026-11-24T11:00:00Z", location_id: hall.id };
    const entries: HistoryEntry[] = [
      { table: "student_exceptions", action: "insert", before: null, after: exception },
      { table: "schedules_settings", action: "update", before: { active_season_id: 1 }, after: { active_season_id: gone } },
    ];

    const names = { ...(await history.names(staff, entries, i18n)), ...core };

    expect(history.summary("student_exceptions", exception, i18n, names)).toContain(hall.name);
    expect(history.value(i18n, names, "schedules_settings", "active_season_id", 1)).toBe("deleted #1");
    expect(history.value(i18n, names, "schedules_settings", "active_season_id", gone)).toBe(`deleted #${gone}`);
  });
});

describe("Announcements in History", () => {
  const fx = setupFixtures();
  const i18n = createI18n(localeSettings("en"), en);
  const createdAnnouncementIds: number[] = [];

  afterAll(async () => {
    if (createdAnnouncementIds.length > 0) {
      const { error } = await fx.db.from("announcements").delete().in("id", createdAnnouncementIds);
      if (error) throw new Error(`Announcement cleanup failed: ${error.message}`);
    }
  });

  test("records create, edit, and Club cascade delete under Core and the Club filter, retaining the deleted Club's name and kind", async () => {
    const author = await fx.staff();
    const editor = await fx.staff();
    const club = await fx.club("HistoryRobotics", []);
    const authorClient = await signIn(author);
    const editorClient = await signIn(editor);

    const today = localDayKey(new Date());
    const tomorrow = nextDayKey(today);

    const ann = await createAnnouncement(
      authorClient,
      {
        title: "Lab kickoff",
        body: "Bring your laptop.",
        audienceType: "group",
        groupId: club.id,
        showUntil: tomorrow,
      },
    );
    createdAnnouncementIds.push(ann.id);

    await updateAnnouncement(editorClient, ann.id, {
      title: "Lab kickoff (updated)",
      body: "Bring your laptop.",
      showUntil: null,
    });

    // Cascade-delete the Announcement by deleting its Club.
    const { error: delClubErr } = await fx.db.from("groups").delete().eq("id", club.id);
    expect(delClubErr).toBeNull();

    // Read History through the real server module when filtering by Core + this deleted Club.
    const page = await readHistory(authorClient, history, i18n, { module: "core", groupId: club.id });
    expect(page.filter).toEqual({ studentId: null, studentPublicId: null, groupId: club.id, groupPublicId: null, module: "core", kind: null, page: 1 });
    expect(page.kindTabs).toEqual([]);
    expect(page.target).toEqual({ type: "club", id: club.id, name: club.name });

    const annItems = page.items.filter((item) => item.table === "announcements" && item.rowId === ann.id).reverse();
    expect(annItems.map((item) => item.action)).toEqual(["insert", "update", "delete"]);
    expect(annItems[0].actorId).toBe(author.id);
    expect(annItems[1].actorId).toBe(editor.id);

    // Diff on the edit entry lists title and show_until (cleared to "none").
    expect(annItems[1].changes.map((c) => c.field)).toEqual(["title", "show_until"]);
    expect(annItems[1].changes.find((c) => c.field === "show_until")?.after).toBe("none");

    // Deleted Club retains its real name and club kind, rendered as a non-live group subject.
    expect(annItems[2].subject).toEqual({
      type: "group",
      group: { id: club.id, publicId: null, name: club.name, kind: "club", color: null, live: false },
    });
    expect(annItems[2].summary).toBe(`Lab kickoff (updated) · Club: ${club.name}`);
  });
});

describe("Cycles in History", () => {
  const fx = setupFixtures();
  const dotted = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
  const createdCycleIds: number[] = [];

  afterAll(async () => {
    if (createdCycleIds.length > 0) {
      const { error } = await fx.db.from("cycles").delete().in("id", createdCycleIds);
      if (error) throw new Error(`Cycle cleanup failed: ${error.message}`);
    }
  });

  test("claims cycles under Core and formats insert, update, and delete entries with no subject", async () => {
    const [adminUser, staffUser] = await Promise.all([fx.admin(), fx.staff()]);
    const [adminClient, staffClient] = await Promise.all([signIn(adminUser), signIn(staffUser)]);

    const created = await cycles.add(adminClient, { firstDay: "2099-10-01", lastDay: "2099-10-20" });
    createdCycleIds.push(created.id);
    await cycles.update(adminClient, created.id, { firstDay: "2099-10-02", lastDay: "2099-10-25" });
    await cycles.remove(adminClient, created.id);

    const single = await cycles.add(adminClient, { firstDay: "2099-11-15", lastDay: "2099-11-15" });
    createdCycleIds.push(single.id);
    await cycles.remove(adminClient, single.id);

    const page = await readHistory(staffClient, history, dotted, { module: "core", kind: "cycles" });
    expect(page.filter).toEqual({ studentId: null, studentPublicId: null, groupId: null, groupPublicId: null, module: "core", kind: "cycles", page: 1 });
    expect(page.target).toBeNull();

    const multiItems = page.items.filter((i) => i.table === "cycles" && i.rowId === created.id).reverse();
    expect(multiItems.map((i) => i.action)).toEqual(["insert", "update", "delete"]);
    for (const item of multiItems) {
      expect(item.actorId).toBe(adminUser.id);
      expect(item.tableLabel).toBe("cycle");
      expect(item.subject).toBeNull();
    }
    expect(multiItems[0].summary).toBe("01.10.2099 – 20.10.2099");
    expect(multiItems[1].summary).toBe("02.10.2099 – 25.10.2099");
    expect(multiItems[1].changes).toEqual([
      { field: "first_day", label: "First day", before: "01.10.2099", after: "02.10.2099" },
      { field: "last_day", label: "Last day", before: "20.10.2099", after: "25.10.2099" },
    ]);
    expect(multiItems[2].summary).toBe("02.10.2099 – 25.10.2099");

    const singleInsert = page.items.find((i) => i.table === "cycles" && i.rowId === single.id && i.action === "insert");
    expect(singleInsert?.summary).toBe("15.11.2099");
  });
});

describe("readHistory", () => {
  const fx = setupFixtures();
  const i18n = createI18n(localeSettings("en"), en);

  test("recovers a deleted Student's name, paginates cleanly, clamps invalid filters, and hides rows from Student accounts", async () => {
    const [staffUser, student, otherStudent, club] = await Promise.all([
      fx.staff(),
      fx.student({ firstName: "Grace", lastName: "Hopper" }),
      fx.student({ firstName: "Linus", lastName: "Viewer" }),
      fx.club("ClampClub", []),
    ]);
    const studentAccount = await fx.studentAccount(otherStudent.id);
    const [staffClient, studentClient] = await Promise.all([signIn(staffUser), signIn(studentAccount)]);
    const expectedName = `${student.first_name} ${student.last_name}`;

    // Edit notes as staff, then delete the Student so only audit_log keeps their name.
    const { error: updErr } = await staffClient.from("students").update({ notes: "Compiler notes" }).eq("id", student.id);
    expect(updErr).toBeNull();
    const { error: delErr } = await fx.db.from("students").delete().eq("id", student.id);
    expect(delErr).toBeNull();

    // First page of size 2 returns the delete + update with hasNext = true.
    const p1 = await readHistory(staffClient, history, i18n, { studentId: student.id, page: 1, pageSize: 2 });
    expect(p1.target).toEqual({ type: "student", id: student.id, name: expectedName });
    expect(p1.hasNext).toBe(true);
    expect(p1.items).toHaveLength(2);
    expect(p1.items.map((item) => item.action)).toEqual(["delete", "update"]);
    expect(p1.items[1].actorId).toBe(staffUser.id);
    expect(p1.items[1].actionLabel).toBe("notes changed");
    expect(p1.items[1].changes).toEqual([{ field: "notes", label: "Notes", before: "—", after: "Compiler notes" }]);
    expect(p1.items[1].subject).toEqual({
      type: "student",
      student: { id: student.id, publicId: null, name: expectedName, live: false },
    });

    // Second page returns the initial insert with hasNext = false and no overlap.
    const p2 = await readHistory(staffClient, history, i18n, { studentId: student.id, page: 2, pageSize: 2 });
    expect(p2.hasNext).toBe(false);
    expect(p2.items.map((item) => item.action)).toEqual(["insert"]);
    expect(p2.items[0].id).not.toBe(p1.items[1].id);

    // Invalid/mismatched filters clamp to valid defaults; studentId overrides groupId.
    const clamped = await readHistory(staffClient, history, i18n, {
      studentId: student.id,
      groupId: club.id,
      module: "core",
      kind: "uni",
      page: 0,
    });
    expect(clamped.filter).toEqual({
      studentId: student.id,
      studentPublicId: null,
      groupId: null,
      groupPublicId: null,
      module: "core",
      kind: null,
      page: 1,
    });

    // Student accounts cannot read audit_log under RLS.
    const asStudent = await readHistory(studentClient, history, i18n);
    expect(asStudent.items).toEqual([]);
    expect(asStudent.hasNext).toBe(false);
  });

  test("resolves studentPublicId to the Student filter and populates publicId on live Student subjects", async () => {
    const staffUser = await fx.staff();
    const student = await fx.student({ firstName: "Pub", lastName: "Filter" });
    const staffClient = await signIn(staffUser);

    const { error } = await staffClient.from("students").update({ notes: "Public filter" }).eq("id", student.id);
    expect(error).toBeNull();

    const page = await readHistory(staffClient, history, i18n, { studentPublicId: student.public_id });
    expect(page.filter).toEqual({
      studentId: student.id,
      studentPublicId: student.public_id,
      groupId: null,
      groupPublicId: null,
      module: null,
      kind: null,
      page: 1,
    });
    expect(page.target).toEqual({ type: "student", id: student.id, name: `Pub ${student.last_name}` });
    expect(page.items[0]?.subject).toEqual({
      type: "student",
      student: { id: student.id, publicId: student.public_id, name: `Pub ${student.last_name}`, live: true },
    });
  });

  test.each([
    ["legacy numeric id", "42"],
    ["uppercase public_id", "K9X2M8"],
    ["disallowed Crockford letter", "i12345"],
    ["too short", "abc12"],
    ["unknown valid public_id", "000000"],
  ])("ignores invalid or unknown studentPublicId (%s: %s)", async (_, raw) => {
    const staffClient = await signIn(await fx.staff());
    const page = await readHistory(staffClient, history, i18n, { studentPublicId: raw });
    expect(page.filter.studentId).toBeNull();
    expect(page.filter.studentPublicId).toBeNull();
    expect(page.target).toBeNull();
  });

  test("resolves groupPublicId to the Group/Club filter and populates publicId on live Group/Club subjects", async () => {
    const [staffUser, ada, club] = await Promise.all([
      fx.staff(),
      fx.student({ firstName: "Pub", lastName: "GroupMember" }),
      fx.club("PubFilterClub", []),
    ]);
    const staffClient = await signIn(staffUser);

    const { error } = await staffClient
      .from("group_members")
      .insert({ group_id: club.id, group_kind: "club", student_id: ada.id });
    expect(error).toBeNull();

    const page = await readHistory(staffClient, history, i18n, { groupPublicId: club.public_id });
    expect(page.filter).toEqual({
      studentId: null,
      studentPublicId: null,
      groupId: club.id,
      groupPublicId: club.public_id,
      module: null,
      kind: null,
      page: 1,
    });
    expect(page.target).toEqual({ type: "club", id: club.id, name: club.name });
    expect(page.items[0]?.subject).toEqual({
      type: "membership",
      student: { id: ada.id, publicId: ada.public_id, name: `Pub ${ada.last_name}`, live: true },
      group: { id: club.id, publicId: club.public_id, name: club.name, kind: "club", color: null, live: true },
    });
  });

  test.each([
    ["legacy numeric id", "42"],
    ["uppercase public_id", "K9X2M8"],
    ["disallowed Crockford letter", "i12345"],
    ["too short", "abc12"],
    ["unknown valid public_id", "000000"],
  ])("ignores invalid or unknown groupPublicId (%s: %s)", async (_, raw) => {
    const staffClient = await signIn(await fx.staff());
    const page = await readHistory(staffClient, history, i18n, { groupPublicId: raw });
    expect(page.filter.groupId).toBeNull();
    expect(page.filter.groupPublicId).toBeNull();
    expect(page.target).toBeNull();
  });
});

describe("Archived plans in History", () => {
  const fx = setupFixtures();
  const i18n = createI18n(localeSettings("en"), en);

  test("logs one clean archive entry under the Club without per-entry delete noise, preserving Club labels after Club deletion", async () => {
    const [staffUser, club, hall] = await Promise.all([
      fx.staff(),
      fx.club("HistoryArchClub", []),
      fx.location("HistoryArchHall"),
    ]);
    const staffClient = await signIn(staffUser);

    const { error: addErr } = await staffClient.from("group_schedule_entries").insert([
      { group_id: club.id, weekday: 1, start_time: "15:00", end_time: "16:30", location_id: hall.id, title: "Drill" },
      { group_id: club.id, weekday: 3, start_time: "17:00", end_time: "18:30", location_id: hall.id, title: "Match" },
    ]);
    expect(addErr).toBeNull();
    const { data: archiveId, error: archErr } = await staffClient.rpc("archive_group_plan", {
      p_group: club.id,
      p_name: "Summer",
    });
    expect(archErr).toBeNull();
    expect(typeof archiveId).toBe("number");

    const livePage = await readHistory(staffClient, history, i18n, { module: "schedules", groupId: club.id });
    expect(livePage.items.filter((i) => i.table === "group_schedule_entries" && i.action === "delete")).toEqual([]);
    expect(livePage.items.filter((i) => i.table === "group_schedule_entries" && i.action === "insert")).toHaveLength(2);

    const archiveItems = livePage.items.filter((i) => i.table === "group_plan_archives" && i.rowId === archiveId);
    expect(archiveItems).toHaveLength(1);
    expect(archiveItems[0]).toMatchObject({
      action: "insert",
      actorId: staffUser.id,
      actionLabel: "archived",
      tableLabel: "archived club plan",
      summary: "Summer · 2 entries",
      changes: [],
      subject: { type: "group", group: { id: club.id, publicId: club.public_id, name: club.name, kind: "club", live: true } },
    });

    // Delete the Club; History still labels the archived plan entry as a Club plan and keeps the Club's name.
    const { error: delErr } = await fx.db.from("groups").delete().eq("id", club.id);
    expect(delErr).toBeNull();

    const deletedPage = await readHistory(staffClient, history, i18n, { module: "schedules", groupId: club.id });
    expect(deletedPage.target).toEqual({ type: "club", id: club.id, name: club.name });
    const afterDelete = deletedPage.items.find((i) => i.table === "group_plan_archives" && i.rowId === archiveId);
    expect(afterDelete).toMatchObject({
      actionLabel: "archived",
      tableLabel: "archived club plan",
      summary: "Summer · 2 entries",
      subject: { type: "group", group: { id: club.id, publicId: null, name: club.name, kind: "club", color: null, live: false } },
    });
    // Parent Club cascade delete emits no redundant archive delete History entry.
    expect(
      deletedPage.items.filter((i) => i.table === "group_plan_archives" && i.rowId === archiveId && i.action === "delete"),
    ).toEqual([]);
  });

  test("logs rename diffs (ignoring no-ops) and direct archive deletion with pre-cascade entry_count", async () => {
    const [staffUser, club, hall] = await Promise.all([
      fx.staff(),
      fx.club("HistoryMutateClub", []),
      fx.location("HistoryMutateHall"),
    ]);
    const staffClient = await signIn(staffUser);

    const { error: addErr } = await staffClient.from("group_schedule_entries").insert([
      { group_id: club.id, weekday: 2, start_time: "15:00", end_time: "16:30", location_id: hall.id, title: "Session 1" },
      { group_id: club.id, weekday: 4, start_time: "17:00", end_time: "18:30", location_id: hall.id, title: "Session 2" },
    ]);
    expect(addErr).toBeNull();
    const { data: archiveId, error: archErr } = await staffClient.rpc("archive_group_plan", { p_group: club.id });
    expect(archErr).toBeNull();
    expect(typeof archiveId).toBe("number");

    // Meaningful renames + a no-op rename that must not log.
    for (const nextName of ["Autumn", "Autumn", "Winter", null]) {
      const { error } = await staffClient.from("group_plan_archives").update({ name: nextName }).eq("id", archiveId!);
      expect(error).toBeNull();
    }

    // Direct delete preserves pre-cascade entry_count = 2.
    const { error: delErr } = await staffClient.from("group_plan_archives").delete().eq("id", archiveId!);
    expect(delErr).toBeNull();

    const page = await readHistory(staffClient, history, i18n, { module: "schedules", groupId: club.id });
    const items = page.items.filter((i) => i.table === "group_plan_archives" && i.rowId === archiveId).reverse();

    // 1 archive + 3 meaningful renames (no-op skipped) + 1 direct delete = 5 rows.
    expect(items.map((i) => [i.action, i.actionLabel])).toEqual([
      ["insert", "archived"],
      ["update", "renamed"],
      ["update", "renamed"],
      ["update", "renamed"],
      ["delete", "removed"],
    ]);

    expect(items[1].changes).toEqual([{ field: "name", label: "Name", before: "none", after: "Autumn" }]);
    expect(items[1].summary).toBe("Autumn · 2 entries");
    expect(items[2].changes).toEqual([{ field: "name", label: "Name", before: "Autumn", after: "Winter" }]);
    expect(items[2].summary).toBe("Winter · 2 entries");
    expect(items[3].changes).toEqual([{ field: "name", label: "Name", before: "Winter", after: "none" }]);
    expect(items[3].summary).toMatch(/^\d{4}-\d{2}-\d{2} · 2 entries$/);

    expect(items[4]).toMatchObject({
      action: "delete",
      actionLabel: "removed",
      tableLabel: "archived club plan",
      changes: [],
      subject: { type: "group", group: { id: club.id, publicId: club.public_id, name: club.name, kind: "club", live: true } },
    });
    expect(items[4].summary).toMatch(/^\d{4}-\d{2}-\d{2} · 2 entries$/);
  });

  test("logs clean activation entries (empty and non-empty auto-archive) without per-entry noise, preserving Club labels after deletion", async () => {
    const [staffUser, club, hall] = await Promise.all([
      fx.staff(),
      fx.club("HistoryActClub", []),
      fx.location("HistoryActHall"),
    ]);
    const staffClient = await signIn(staffUser);

    // Seed two archived plans via direct active inserts + archive RPC.
    const { error: add1 } = await staffClient.from("group_schedule_entries").insert([
      { group_id: club.id, weekday: 1, start_time: "15:00", end_time: "16:30", location_id: hall.id, title: "Winter drill" },
    ]);
    expect(add1).toBeNull();
    const { data: winterId, error: arch1 } = await staffClient.rpc("archive_group_plan", {
      p_group: club.id,
      p_name: "Winter",
    });
    expect(arch1).toBeNull();

    const { error: add2 } = await staffClient.from("group_schedule_entries").insert([
      { group_id: club.id, weekday: 3, start_time: "17:00", end_time: "18:30", location_id: hall.id, title: "Spring drill" },
      { group_id: club.id, weekday: 5, start_time: "18:00", end_time: "19:00", location_id: hall.id, title: "Match" },
    ]);
    expect(add2).toBeNull();

    // Activate Winter onto the non-empty active plan (auto-archiving outgoing as "Spring").
    const { data: actRes, error: actErr } = await staffClient.rpc("activate_group_plan_archive", {
      p_archive: winterId as number,
      p_outgoing_name: "Spring",
      p_replace_active: true,
    });
    expect(actErr).toBeNull();
    const outgoingId = (actRes as { outgoing_archive_id: number }).outgoing_archive_id;

    const livePage = await readHistory(staffClient, history, i18n, { module: "schedules", groupId: club.id });
    // Only the 3 manual inserts ever appeared under group_schedule_entries (zero bulk deletes or activation inserts).
    expect(livePage.items.filter((i) => i.table === "group_schedule_entries")).toHaveLength(3);

    const activation = livePage.items.find(
      (i) => i.table === "group_plan_archives" && i.rowId === winterId && i.action === "update",
    );
    expect(activation).toMatchObject({
      actorId: staffUser.id,
      actionLabel: "activated",
      tableLabel: "archived club plan",
      summary: "Winter · 1 entry",
      changes: [],
      subject: { type: "group", group: { id: club.id, publicId: club.public_id, name: club.name, kind: "club", live: true } },
    });

    const autoArchived = livePage.items.find(
      (i) => i.table === "group_plan_archives" && i.rowId === outgoingId && i.action === "insert",
    );
    expect(autoArchived).toMatchObject({
      actorId: staffUser.id,
      actionLabel: "archived",
      tableLabel: "archived club plan",
      summary: "Spring · 2 entries",
      changes: [],
    });

    // Delete the Club; activation entry still renders cleanly with Club label and name.
    const { error: delErr } = await fx.db.from("groups").delete().eq("id", club.id);
    expect(delErr).toBeNull();

    const deletedPage = await readHistory(staffClient, history, i18n, { module: "schedules", groupId: club.id });
    const afterDelete = deletedPage.items.find(
      (i) => i.table === "group_plan_archives" && i.rowId === winterId && i.action === "update",
    );
    expect(afterDelete).toMatchObject({
      actionLabel: "activated",
      tableLabel: "archived club plan",
      summary: "Winter · 1 entry",
      subject: { type: "group", group: { id: club.id, publicId: null, name: club.name, kind: "club", color: null, live: false } },
    });
  });
});
