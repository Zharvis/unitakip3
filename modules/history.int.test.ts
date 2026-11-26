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
import { groupHistoryLookups, type Action, type HistoryEntry, type HistoryNames, type RowData } from "@/lib/history";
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
    expect(audited).toContain("duty_types");
    expect(history.moduleOf("announcements")).toBe("core");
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

  test("each Module loads the names its entries mention, a deleted one by its fallback", async () => {
    const staff = await signIn(await fx.staff());
    const [hall, winter] = await Promise.all([fx.location("Hall"), fx.season("Winter")]);
    const gone = 2_000_000_000;
    const exception = { student_id: 1, starts_at: "2026-11-24T10:00:00Z", ends_at: "2026-11-24T11:00:00Z", location_id: hall.id };
    const entries: HistoryEntry[] = [
      { table: "student_exceptions", action: "insert", before: null, after: exception },
      { table: "schedules_settings", action: "update", before: { active_season_id: winter.id }, after: { active_season_id: gone } },
    ];

    const names = { ...(await history.names(staff, entries, i18n)), ...core };

    expect(history.summary("student_exceptions", exception, i18n, names)).toContain(hall.name);
    expect(history.value(i18n, names, "schedules_settings", "active_season_id", winter.id)).toBe(winter.name);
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

    // Query audit_log the same way History does when filtering by Core + this deleted Club.
    const { data: logRows, error: logErr } = await authorClient
      .from("audit_log")
      .select("id, table_name, row_id, action, actor_id, old_data, new_data")
      .in("table_name", history.tables({ module: "core", group: true }))
      .or(`new_data->>group_id.eq.${club.id},old_data->>group_id.eq.${club.id}`)
      .order("id", { ascending: true });
    expect(logErr).toBeNull();

    const annRows = (logRows ?? []).filter((r) => r.table_name === "announcements" && r.row_id === ann.id);
    expect(annRows.map((r) => r.action)).toEqual(["insert", "update", "delete"]);
    expect(annRows[0].actor_id).toBe(author.id);
    expect(annRows[1].actor_id).toBe(editor.id);

    const entries: HistoryEntry[] = annRows.map((r) => ({
      table: r.table_name,
      action: r.action as Action,
      before: r.old_data as RowData | null,
      after: r.new_data as RowData | null,
    }));

    // Diff on the edit entry lists title and show_until (cleared to "none").
    expect(history.changes(entries[1])).toEqual(["title", "show_until"]);
    expect(history.value(i18n, { student: (id) => `#${id}`, group: (id) => `#${id}` }, "announcements", "show_until", null)).toBe("none");

    // Deleted Club retains its real name and club kind both via groups delete snapshot and via
    // the Announcement's own cascade-delete snapshot alone.
    const { groupKind, groupName } = groupHistoryLookups(new Map(), new Map(), entries, i18n);
    expect(groupKind(club.id)).toBe("club");
    expect(groupName(club.id)).toBe(club.name);

    const names: HistoryNames = { student: (id) => `Student ${id}`, group: groupName };
    expect(history.subject("announcements", entries[2].before!)).toEqual({ type: "group", id: club.id });
    expect(history.summary("announcements", entries[2].before!, i18n, names)).toBe(`Lab kickoff (updated) · Club: ${club.name}`);
  });
});
