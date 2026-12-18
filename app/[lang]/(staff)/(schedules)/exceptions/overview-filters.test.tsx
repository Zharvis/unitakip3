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

const upcoming = (days: number) => ({ kind: "upcoming", days }) as const;
const past = (range: "week" | "30") => ({ kind: "past", range }) as const;

test.each([
  { period: upcoming(30), group: null, shown: "Today and the next 30 days", pick: "Today and the next 90 days", href: "/exceptions?days=90" },
  { period: upcoming(30), group: "g-a", shown: "Today and the next 30 days", pick: "Today and the next 60 days", href: "/exceptions?days=60&group=g-a" },
  // A period typed into the URL is listed too.
  { period: upcoming(45), group: null, shown: "Today and the next 45 days", pick: "Today and the next 30 days", href: "/exceptions?days=30" },
  // Looking back.
  { period: upcoming(14), group: "g-a", shown: "Today and the next 14 days", pick: "Last week", href: "/exceptions?past=week&group=g-a" },
  { period: past("week"), group: null, shown: "Last week", pick: "Last 30 days", href: "/exceptions?past=30" },
  { period: past("30"), group: null, shown: "Last 30 days", pick: "Today and the next 14 days", href: "/exceptions" },
])("the period select shows '$shown' and picking '$pick' goes to $href", async ({ period, group, shown, pick, href }) => {
  const user = userEvent.setup();
  render(<OverviewFilters period={period} groupPublicId={group} groups={groups} />);

  const select = screen.getByRole("combobox", { name: "Period" });
  expect(select.textContent).toBe(shown);
  await user.click(select);
  await user.click(await screen.findByRole("option", { name: pick }));

  expect(push).toHaveBeenCalledExactlyOnceWith(href);
});

test.each([
  { period: upcoming(60), href: "/exceptions?days=60&group=g-a" },
  { period: past("30"), href: "/exceptions?past=30&group=g-a" },
])("the Group filter keeps the period in the URL: $href", async ({ period, href }) => {
  const user = userEvent.setup();
  render(<OverviewFilters period={period} groupPublicId={null} groups={groups} />);

  await user.click(screen.getByRole("combobox", { name: "Group or Club" }));
  await user.click(await screen.findByRole("option", { name: "Alpha" }));

  expect(push).toHaveBeenCalledExactlyOnceWith(href);
});
