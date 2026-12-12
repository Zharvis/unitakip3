import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { OverviewFilters } from "./overview-filters";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeEach(() => push.mockClear());

const groups = [{ publicId: "g-a", name: "Alpha", kind: "group" as const }];

test.each([
  { days: 30, group: null, shown: "Today and the next 30 days", pick: "Today and the next 90 days", href: "/exceptions?days=90" },
  { days: 30, group: "g-a", shown: "Today and the next 30 days", pick: "Today and the next 60 days", href: "/exceptions?days=60&group=g-a" },
  // A period typed into the URL is listed too.
  { days: 45, group: null, shown: "Today and the next 45 days", pick: "Today and the next 30 days", href: "/exceptions?days=30" },
])("the period select shows $days days and picking '$pick' goes to $href", async ({ days, group, shown, pick, href }) => {
  const user = userEvent.setup();
  render(<OverviewFilters days={days} groupPublicId={group} groups={groups} />);

  const period = screen.getByRole("combobox", { name: "Period" });
  expect(period.textContent).toBe(shown);
  await user.click(period);
  await user.click(await screen.findByRole("option", { name: pick }));

  expect(push).toHaveBeenCalledExactlyOnceWith(href);
});

test("the Group filter keeps the period in the URL", async () => {
  const user = userEvent.setup();
  render(<OverviewFilters days={60} groupPublicId={null} groups={groups} />);

  await user.click(screen.getByRole("combobox", { name: "Group or Club" }));
  await user.click(await screen.findByRole("option", { name: "Alpha" }));

  expect(push).toHaveBeenCalledExactlyOnceWith("/exceptions?days=60&group=g-a");
});
