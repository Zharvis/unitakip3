import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DutyPlanMeta, PublishedRound } from "@/modules/duties/plans-model";
import { ArchiveMatrix } from "./archive-matrix";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeEach(() =>
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
);
afterEach(() => {
  vi.unstubAllGlobals();
  push.mockReset();
});

const kitchen: DutyType = {
  id: 10,
  name: "Kitchen",
  code: "K",
  description: null,
  kind: "duty",
  areaId: 1,
  areaName: "House",
  areaPosition: 0,
  position: 0,
  retiredAt: null,
};

function round(id: number, roundNumber: number, status: DutyPlanMeta["status"], publishedAt: string): PublishedRound {
  return {
    roundNumber,
    plan: {
      id,
      publicId: `p-${id}`,
      status,
      title: null,
      publishedAt,
      publishedBy: null,
      publishedByName: null,
      createdAt: publishedAt,
      updatedAt: publishedAt,
    },
    assignments: [{ dutyTypeId: 10, studentId: 1 }],
  };
}

test("shows every round's duty codes, and a round's header opens that round", async () => {
  render(
    <ArchiveMatrix
      rounds={[round(1, 1, "archived", "2026-11-01T09:00:00Z"), round(2, 2, "active", "2026-12-01T09:00:00Z")]}
      dutyTypes={[kitchen]}
      students={[{ id: 1, firstName: "Ada", lastName: "Lovelace", isActive: true, groupIds: [] }]}
      groups={[]}
    />,
  );
  const user = userEvent.setup();
  const row = screen.getByRole("row", { name: /Ada Lovelace/ });
  expect(row.textContent?.match(/K/g)).toHaveLength(2);

  const [archived, active] = screen.getAllByRole("button", { name: /^Open/ });
  await user.click(archived);
  expect(push).toHaveBeenLastCalledWith("/duties/archive/p-1");
  await user.click(active);
  expect(push).toHaveBeenLastCalledWith("/duties");
});
