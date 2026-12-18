// Schedules' Group summaries on the Groups and Clubs lists, read as the lists read them: through
// the Module registry, for a set of Groups or Clubs, against the local stack and real locale copy.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import { groupSummaries } from "@/modules/registry";
import * as groupPlan from "@/modules/schedules/group-plan";
import { groupNextSessions } from "@/modules/schedules/group-summaries";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

let staff: UserClient;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
});

describe("Schedules' Group summaries", () => {
  test("report active-plan entry counts (or No active plan) and Archived plan counts only when present", async () => {
    const [emptyGroup, activeGroup, archivedClub, loc] = await Promise.all([
      fx.group("Empty"),
      fx.group("Active"),
      fx.club("Archived"),
      fx.location("Room"),
    ]);

    await groupPlan.add(
      staff,
      activeGroup.id,
      [
        { weekday: 1, start_time: "14:00", end_time: "15:00", title: "Study" },
        { weekday: 3, start_time: "16:00", end_time: "17:00", title: null },
      ],
      loc.id,
    );

    // Archive once (leaves active plan empty, 1 archived), then archive a second and add 1 active entry.
    await groupPlan.add(staff, archivedClub.id, [{ weekday: 2, start_time: "10:00", end_time: "11:00", title: "A" }], loc.id);
    await groupPlan.archive(staff, archivedClub.id, "Autumn");
    await groupPlan.add(staff, archivedClub.id, [{ weekday: 4, start_time: "10:00", end_time: "11:00", title: "B" }], loc.id);
    await groupPlan.archive(staff, archivedClub.id, "Winter");
    await groupPlan.add(staff, archivedClub.id, [{ weekday: 5, start_time: "10:00", end_time: "11:00", title: "C" }], loc.id);

    const summaries = await groupSummaries(staff, i18n, [emptyGroup.id, activeGroup.id, archivedClub.id]);

    expect(summaries.get(emptyGroup.id)).toEqual(["No active plan"]);
    expect(summaries.get(activeGroup.id)).toEqual(["2 entries"]);
    expect(summaries.get(archivedClub.id)).toEqual(["1 entry", "2 archived plans"]);
  });

  test("show No active plan alongside Archived plan count when the active plan was cleared by archiving", async () => {
    const [group, loc] = await Promise.all([fx.group("ClearedByArchive"), fx.location("Hall")]);
    await groupPlan.add(staff, group.id, [{ weekday: 1, start_time: "09:00", end_time: "10:00", title: null }], loc.id);
    await groupPlan.archive(staff, group.id, "Saved");

    const summaries = await groupSummaries(staff, i18n, [group.id]);

    expect(summaries.get(group.id)).toEqual(["No active plan", "1 archived plan"]);
  });

  test("cover only the Groups or Clubs asked for", async () => {
    const [asked, other] = await Promise.all([fx.group("Asked"), fx.group("Other")]);

    const summaries = await groupSummaries(staff, i18n, [asked.id]);

    expect([...summaries.keys()]).toEqual([asked.id]);
    expect(summaries.has(other.id)).toBe(false);
  });

  test("show a Student account and a Roll call taker no other Group's summary", async () => {
    const [ownStudent, takingStudent, loc] = await Promise.all([
      fx.student(),
      fx.student(),
      fx.location("Studio"),
    ]);
    const [ownGroup, otherGroup] = await Promise.all([
      fx.group("OwnGroup", [ownStudent.id]),
      fx.group("OtherGroup"),
    ]);
    await groupPlan.add(staff, otherGroup.id, [{ weekday: 1, start_time: "12:00", end_time: "13:00", title: null }], loc.id);
    await groupPlan.archive(staff, otherGroup.id, "Hidden");

    const account = await signIn(await fx.studentAccount(ownStudent.id));
    const taker = await signIn(await fx.rollCallTaker(takingStudent.id));
    const ids = [ownGroup.id, otherGroup.id];

    expect((await groupSummaries(staff, i18n, ids)).get(otherGroup.id)).toEqual(["No active plan", "1 archived plan"]);
    expect((await groupSummaries(account, i18n, ids)).has(otherGroup.id)).toBe(false);
    expect((await groupSummaries(taker, i18n, ids)).has(otherGroup.id)).toBe(false);
  });

  test("name each Group's next session from its active plan, and leave out a Group without one", async () => {
    const [weekly, empty, hall, studio] = await Promise.all([
      fx.group("Weekly"),
      fx.group("NoPlan"),
      fx.location("Music room"),
      fx.location("Studio"),
    ]);
    await groupPlan.add(staff, weekly.id, [{ weekday: 3, start_time: "18:00", end_time: "19:00", title: null }], hall.id);
    await groupPlan.add(staff, weekly.id, [{ weekday: 1, start_time: "09:00", end_time: "10:00", title: null }], studio.id);

    // Friday 2026-12-18, 14:30 in Berlin: Monday's comes before Wednesday's.
    const sessions = await groupNextSessions(staff, i18n, [weekly.id, empty.id], new Date("2026-12-18T13:30:00Z"));

    expect([...sessions]).toEqual([[weekly.id, `Mon 09:00 · ${studio.name}`]]);
  });
});
