// Proves the integration setup: fixtures land in the local stack, and a signed-in client is
// scoped by RLS like the app's own.
import { expect, test } from "vitest";
import { signIn, setupFixtures } from "./fixtures";

const fx = setupFixtures();

test("a Student account reads its own Student and not another one", async () => {
  const ada = await fx.student({ firstName: "Ada" });
  const ben = await fx.student({ firstName: "Ben" });
  const account = await fx.studentAccount(ada.id);

  const db = await signIn(account);
  const { data, error } = await db.from("students").select("id").in("id", [ada.id, ben.id]);

  expect(error).toBeNull();
  expect(data).toEqual([{ id: ada.id }]);
});

test("staff read every Student", async () => {
  const ada = await fx.student({ firstName: "Ada" });
  const ben = await fx.student({ firstName: "Ben" });

  const db = await signIn(await fx.staff());
  const { data, error } = await db.from("students").select("id").in("id", [ada.id, ben.id]).order("id");

  expect(error).toBeNull();
  expect(data).toEqual([{ id: ada.id }, { id: ben.id }]);
});

test("a Student account reads its own Club's plan, Uni plan and Exceptions, not another Student's", async () => {
  const ada = await fx.student({ firstName: "Ada" });
  const ben = await fx.student({ firstName: "Ben" });
  const season = await fx.season();
  const hall = await fx.location("Sports hall");
  const chess = await fx.club("Chess", [ada.id]);
  const football = await fx.group("Football", [ben.id]);
  const monday = { seasonId: season.id, weekday: 1, locationId: hall.id };
  const chessEntry = await fx.groupEntry(chess.id, { ...monday, start: "16:00", end: "17:00" });
  await fx.groupEntry(football.id, { ...monday, start: "14:00", end: "16:00" });
  const adaUni = await fx.uniEntry(ada.id, { weekday: 1, start: "08:00", end: "12:00", title: "Lecture" });
  await fx.uniEntry(ben.id, { weekday: 1, start: "09:00", end: "11:00" });
  const hour = { startsAt: "2026-11-16T12:00:00Z", endsAt: "2026-11-16T13:00:00Z", locationId: hall.id };
  const adaExc = await fx.exception(ada.id, { ...hour, title: "Doctor" });
  await fx.exception(ben.id, { ...hour, title: "Dentist" });

  const db = await signIn(await fx.studentAccount(ada.id));
  const entries = await db.from("group_schedule_entries").select("id").in("group_id", [chess.id, football.id]);
  const uni = await db.from("student_schedule_entries").select("id").in("student_id", [ada.id, ben.id]);
  const exceptions = await db.from("student_exceptions").select("id").in("student_id", [ada.id, ben.id]);

  expect(entries.data).toEqual([{ id: chessEntry.id }]);
  expect(uni.data).toEqual([{ id: adaUni.id }]);
  expect(exceptions.data).toEqual([{ id: adaExc.id }]);
});
