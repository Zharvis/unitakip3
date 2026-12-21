import { describe, expect, test } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import type { Supabase } from "@/lib/supabase";
import en from "@/locales/en/messages.json";
import { dutyPlanOverview } from "./student-duties";

const i18nEn = createI18n(localeSettings("en"), en);

function fakeOverviewClient(rows: unknown[]): Supabase {
  return {
    rpc: async () => ({ data: rows, error: null }),
  } as unknown as Supabase;
}

const row = (dutyTypeId: number, assignees: unknown) => ({
  duty_type_id: dutyTypeId,
  duty_name: `Duty ${dutyTypeId}`,
  duty_description: null,
  kind: "duty",
  area_id: 1,
  area_name: "General",
  plan_id: 1,
  plan_title: "Active Plan",
  published_at: "2026-12-01T10:00:00Z",
  assignees,
});

describe("dutyPlanOverview JSONB boundary sanitization", () => {
  test("drops non-arrays and malformed entries, coerces non-boolean is_me to false, and strips extra keys", async () => {
    const supabase = fakeOverviewClient([
      row(1, null),
      row(2, "not-an-array"),
      row(3, [
        null,
        42,
        { first_name: "OnlyFirst" },
        { first_name: "Ada", last_name: "Lovelace", is_me: "yes", id: 99, email: "ada@example.com" },
        { first_name: "Ben", last_name: "Parker", is_me: true, secret: "nope" },
      ]),
    ]);

    const overview = await dutyPlanOverview(supabase, i18nEn);

    expect(overview).toEqual({
      planTitle: "Active Plan",
      publishedAt: "2026-12-01T10:00:00Z",
      ownDuties: [{ dutyTypeId: 3, dutyName: "Duty 3", partners: ["Ada Lovelace"] }],
      ownReps: [],
      areas: [
        {
          areaId: 1,
          areaName: "General",
          duties: [
            { dutyTypeId: 1, dutyName: "Duty 1", dutyDescription: null, kind: "duty", assignees: [], isMine: false },
            { dutyTypeId: 2, dutyName: "Duty 2", dutyDescription: null, kind: "duty", assignees: [], isMine: false },
            {
              dutyTypeId: 3,
              dutyName: "Duty 3",
              dutyDescription: null,
              kind: "duty",
              assignees: [
                { name: "Ada Lovelace", isMe: false },
                { name: "Ben Parker", isMe: true },
              ],
              isMine: true,
            },
          ],
        },
      ],
    });
  });
});

describe("dutyPlanOverview ownDuties", () => {
  test("lists the caller's Duties in plan order with the other Students on each as partners", async () => {
    const me = { first_name: "Zoe", last_name: "Me", is_me: true };
    const supabase = fakeOverviewClient([
      row(1, [{ first_name: "Ada", last_name: "Lovelace", is_me: false }]),
      row(2, [{ first_name: "Cem", last_name: "Kaya", is_me: false }, me, { first_name: "Ben", last_name: "Parker", is_me: false }]),
      row(3, [me]),
    ]);

    const overview = await dutyPlanOverview(supabase, i18nEn);

    expect(overview?.ownDuties).toEqual([
      { dutyTypeId: 2, dutyName: "Duty 2", partners: ["Ben Parker", "Cem Kaya"] },
      { dutyTypeId: 3, dutyName: "Duty 3", partners: [] },
    ]);
  });

  test("is empty when the caller holds no Duty", async () => {
    const supabase = fakeOverviewClient([row(1, [{ first_name: "Ada", last_name: "Lovelace", is_me: false }])]);

    expect((await dutyPlanOverview(supabase, i18nEn))?.ownDuties).toEqual([]);
  });
});
