// One student's Roll calls (the per-student page), against the local stack, signed in as staff.
// The stack is shared, so every test uses students of its own.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { ofStudent } from "@/modules/attendance/student-roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
});

const start = (titleId: number, studentIds: number[]) => rollCalls.start(staff, t, { titleId, scope: { kind: "selection" }, studentIds });

describe("a student's Roll calls", () => {
  test("lists exactly the Roll calls the student was in, newest first, open ones as open", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const evening = await fx.rollCallTitle("Evening");
    const { present, absent } = await fx.seededMarks();

    const first = await start(evening.id, [ada.id, ben.id]);
    await rollCalls.setMark(staff, first, ada.id, absent.id);
    await rollCalls.setNote(staff, first, ada.id, "  at the doctor ");
    await rollCalls.save(staff, first);
    await start(evening.id, [ben.id]); // Ada isn't in this one
    const third = await start(evening.id, [ada.id]);
    await rollCalls.setMark(staff, third, ada.id, present.id);

    const page = await ofStudent(staff, ada.id);

    expect(page?.student).toEqual({ id: ada.id, firstName: ada.first_name, lastName: ada.last_name, isActive: true });
    expect(page?.rollCalls.map((r) => r.rollCallId)).toEqual([third, first]);
    const [open, saved] = page!.rollCalls;
    expect(open).toMatchObject({ title: evening.name, status: "open", mark: { id: present.id, key: "present", name: present.name, code: "p", color: present.color }, note: null });
    expect(saved).toMatchObject({ title: evening.name, status: "saved", mark: { id: absent.id, name: absent.name }, note: "at the doctor" });
    expect(Date.parse(open.startedAt)).toBeGreaterThan(Date.parse(saved.startedAt));
  });

  test("an unmarked row reads as unmarked, with the Block the board gave at the start", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const facility = await fx.systemLocation("facility");
    const title = await fx.rollCallTitle("Fire drill");
    const id = await start(title.id, [ada.id]);

    const [entry] = (await ofStudent(staff, ada.id))!.rollCalls;

    expect(entry).toMatchObject({ rollCallId: id, mark: null, note: null });
    expect(entry.block).toEqual({ label: facility.name, source: "default", detail: null, location: { name: facility.name, color: facility.color } });
  });

  test("retired titles and marks still read by their names", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Outing");
    const late = await fx.rollCallMark("Late");
    const id = await start(title.id, [ada.id]);
    await rollCalls.setMark(staff, id, ada.id, late.id);
    await rollCalls.save(staff, id);
    const retiredAt = new Date().toISOString();
    await fx.db.from("roll_call_titles").update({ retired_at: retiredAt }).eq("id", title.id);
    await fx.db.from("roll_call_marks").update({ retired_at: retiredAt }).eq("id", late.id);

    const [entry] = (await ofStudent(staff, ada.id))!.rollCalls;

    expect(entry).toMatchObject({ title: title.name, mark: { id: late.id, name: late.name, code: late.code, color: late.color } });
  });

  test("works for an inactive Student, who keeps their Roll calls", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Evening");
    const id = await start(title.id, [ada.id]);
    await rollCalls.save(staff, id);
    await fx.db.from("students").update({ is_active: false }).eq("id", ada.id);

    const page = await ofStudent(staff, ada.id);

    expect(page?.student.isActive).toBe(false);
    expect(page?.rollCalls.map((r) => r.rollCallId)).toEqual([id]);
  });

  test("a student in no Roll call gets an empty list; an unknown one gets none", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    expect((await ofStudent(staff, ada.id))?.rollCalls).toEqual([]);
    await fx.db.from("students").delete().eq("id", ada.id);
    expect(await ofStudent(staff, ada.id)).toBeNull();
  });

  test("a Student account reads nothing", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Evening");
    await start(title.id, [ada.id]);
    const account = await signIn(await fx.studentAccount(ada.id));

    expect((await ofStudent(account, ada.id))?.rollCalls ?? []).toEqual([]);
  });

  test("includes an untitled open Roll call with null title", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const id = await rollCalls.start(staff, t, { titleId: null, scope: { kind: "everyone" }, studentIds: [ada.id] });

    const page = await ofStudent(staff, ada.id);
    expect(page?.rollCalls).toEqual([
      expect.objectContaining({ rollCallId: id, title: null, status: "open" }),
    ]);
  });
});
