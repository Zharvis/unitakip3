// Schedules' Location (modules/schedules/location.ts) and scalar settings
// (modules/schedules/settings.ts) modules through their interfaces, against the local stack,
// signed in as admin and staff so RLS applies.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { getLocations, getSettings } from "@/modules/schedules/data";
import * as location from "@/modules/schedules/location";
import * as schedulesSettings from "@/modules/schedules/settings";

const fx = setupFixtures();
const madeLocations: number[] = [];

let admin: UserClient;
let staff: UserClient;
let initialSettings: { active_season_id: number | null; holiday_mode: boolean };

beforeAll(async () => {
  const [adminUser, staffUser, current] = await Promise.all([fx.admin(), fx.staff(), fx.settings()]);
  initialSettings = { active_season_id: current.active_season_id, holiday_mode: current.holiday_mode };
  [admin, staff] = await Promise.all([signIn(adminUser), signIn(staffUser)]);
});

afterAll(async () => {
  const errors: string[] = [];
  const { error: settingsErr } = await fx.db
    .from("schedules_settings")
    .update(initialSettings)
    .eq("id", 1);
  if (settingsErr) errors.push(`restore schedules_settings: ${settingsErr.message}`);

  if (madeLocations.length > 0) {
    const { error: locErr } = await fx.db.from("locations").delete().in("id", madeLocations);
    if (locErr) errors.push(`cleanup locations: ${locErr.message}`);
  }
  if (errors.length > 0) throw new Error(errors.join("\n"));
});

describe("Location commands", () => {
  test("creates, updates, and removes a custom Location with name trimming and colour validation", async () => {
    const name1 = uniqueName("Library");
    const name2 = uniqueName("Reading Room");

    const id = await location.create(admin, { name: `  ${name1}  `, color: " #2563eb " });
    madeLocations.push(id);

    const created = (await getLocations(admin)).find((l) => l.id === id);
    expect(created).toMatchObject({ id, name: name1, color: "#2563eb", role: null });

    await location.update(admin, id, { name: ` ${name2} `, color: "" });
    const updated = (await getLocations(admin)).find((l) => l.id === id);
    expect(updated).toMatchObject({ id, name: name2, color: null });

    await location.remove(admin, id);
    expect((await getLocations(admin)).some((l) => l.id === id)).toBe(false);
  });

  test("validates blank names, bad colours, duplicates, unknown ids, system locations, and in-use locations", async () => {
    const existing = await fx.location("Sports");
    const facility = await fx.systemLocation("facility");
    const [group, season] = await Promise.all([fx.group("LocRefGroup"), fx.season("LocRefSeason")]);
    await fx.groupEntry(group.id, {
      seasonId: season.id,
      weekday: 1,
      start: "15:00",
      end: "16:00",
      locationId: existing.id,
    });

    await expect(location.create(admin, { name: "   " })).rejects.toMatchObject({ key: "errors.nameRequired" });
    await expect(location.create(admin, { name: uniqueName("BadColor"), color: "red" })).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(location.create(admin, { name: existing.name })).rejects.toMatchObject({ key: "errors.exists" });
    await expect(location.update(admin, 2 ** 52, { name: uniqueName("Missing") })).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(location.remove(admin, 2 ** 52)).rejects.toMatchObject({ key: "errors.invalidSelection" });

    // Referenced custom Location cannot be deleted.
    await expect(location.remove(admin, existing.id)).rejects.toMatchObject({ key: "errors.inUse" });
    // System locations can be renamed/recoloured, never deleted.
    await expect(location.remove(admin, facility.id)).rejects.toMatchObject({ key: "errors.inUse" });
  });

  test("denies non-admin staff via RLS", async () => {
    const existing = await fx.location("AdminOnlyLoc");

    await expect(location.create(staff, { name: uniqueName("DeniedLoc") })).rejects.toMatchObject({
      key: "errors.forbidden",
    });
    // UPDATE/DELETE RLS filters the row out (0 rows returned -> invalidSelection) without mutating it.
    await expect(location.update(staff, existing.id, { name: uniqueName("DeniedEdit") })).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(location.remove(staff, existing.id)).rejects.toMatchObject({ key: "errors.invalidSelection" });
    expect((await getLocations(admin)).find((l) => l.id === existing.id)?.name).toBe(existing.name);
  });
});

describe("Schedules scalar settings commands", () => {
  test("switches Active season and toggles Holiday mode, and rejects invalid Season ids", async () => {
    const s = await fx.season("ActiveTest");

    try {
      await schedulesSettings.setActiveSeason(admin, s.id);
      expect((await getSettings(admin)).active_season_id).toBe(s.id);

      await schedulesSettings.setActiveSeason(admin, null);
      expect((await getSettings(admin)).active_season_id).toBeNull();

      await expect(schedulesSettings.setActiveSeason(admin, 2 ** 52)).rejects.toMatchObject({
        key: "errors.invalidSelection",
      });

      await schedulesSettings.setHolidayMode(admin, !initialSettings.holiday_mode);
      expect((await getSettings(admin)).holiday_mode).toBe(!initialSettings.holiday_mode);
    } finally {
      await schedulesSettings.setActiveSeason(admin, initialSettings.active_season_id);
      await schedulesSettings.setHolidayMode(admin, initialSettings.holiday_mode);
    }
  });

  test("denies non-admin staff via RLS", async () => {
    await expect(schedulesSettings.setHolidayMode(staff, initialSettings.holiday_mode)).rejects.toMatchObject({
      key: "errors.forbidden",
    });
    await expect(schedulesSettings.setActiveSeason(staff, initialSettings.active_season_id)).rejects.toMatchObject({
      key: "errors.forbidden",
    });
  });
});
