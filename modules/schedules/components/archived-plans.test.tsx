import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ArchivedPlansCard } from "@/modules/schedules/components/archived-plans";
import type { GroupPlanArchive } from "@/modules/schedules/group-plan";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});
vi.mock("@/modules/schedules/components/weekly-plan", () => ({ WeekView: () => <div data-testid="week" /> }));

const archive = (id: number, name: string) =>
  ({ id, name, entry_count: 2, archived_at: "2026-03-01T10:00:00Z", entries: [] }) as unknown as GroupPlanArchive;

test("each Archived plan is a closed disclosure named by the plan; opening one shows its week and actions", async () => {
  const user = userEvent.setup();
  render(
    <ArchivedPlansCard archives={[archive(1, "Winter"), archive(2, "Summer")]} renderActions={(a) => <span>actions {a.id}</span>} />,
  );

  const winter = screen.getByRole("button", { name: /Winter/ });
  expect(winter.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByTestId("week")).toBeNull();

  await user.click(winter);

  expect(winter.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getAllByTestId("week").length).toBe(1);
  expect(screen.getByText("actions 1")).toBeTruthy();
  expect(screen.queryByText("actions 2")).toBeNull();
  expect(screen.getByRole("button", { name: /Summer/ }).getAttribute("aria-expanded")).toBe("false");
});

test("no Archived plans, no card", () => {
  const { container } = render(<ArchivedPlansCard archives={[]} />);
  expect(container.innerHTML).toBe("");
});
