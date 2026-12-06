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
      hasOwnDuty: true,
      areas: [
        {
          areaId: 1,
          areaName: "General",
          duties: [
            { dutyTypeId: 1, dutyName: "Duty 1", dutyDescription: null, assignees: [], isMine: false },
            { dutyTypeId: 2, dutyName: "Duty 2", dutyDescription: null, assignees: [], isMine: false },
            {
              dutyTypeId: 3,
              dutyName: "Duty 3",
              dutyDescription: null,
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

    for (const a of overview!.areas[0].duties[2].assignees) {
      expect(Object.keys(a).sort()).toEqual(["isMe", "name"]);
    }
  });
});
