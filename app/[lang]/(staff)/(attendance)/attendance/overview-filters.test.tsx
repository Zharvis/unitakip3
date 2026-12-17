import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { OverviewFilter } from "@/modules/attendance/overview-filter";
import { OverviewFilters } from "./overview-filters";

const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const titles = [
  { id: 10, name: "Morning", retiredAt: null },
  { id: 11, name: "Old", retiredAt: "2026-01-01T00:00:00Z" },
];
const none: OverviewFilter = { titleId: null, from: null, to: null, page: 1 };

function setup(filter = none) {
  render(<OverviewFilters filter={filter} titles={titles} />);
  return userEvent.setup();
}

beforeEach(() => router.push.mockReset());

test("the form and its fields are named and show the URL's filter", () => {
  setup({ titleId: 11, from: "2026-03-01", to: null, page: 3 });

  expect(screen.getByRole("form", { name: "Filter roll calls" })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Title" }).textContent).toBe("Old (retired)");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "From" }).value).toBe("01/03/2026");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "To" }).value).toBe("");
  expect(screen.getByRole("link", { name: "Clear filters" }).getAttribute("href")).toBe("/attendance");
});

test("with no filter the title reads Any title and there is nothing to clear", () => {
  setup();

  expect(screen.getByRole("combobox", { name: "Title" }).textContent).toBe("Any title");
  expect(screen.queryByRole("link", { name: "Clear filters" })).toBeNull();
});

test.each([
  { pick: "Morning", day: "", href: "/attendance?title=10" },
  { pick: null, day: "05/03/2026", href: "/attendance?from=2026-03-05" },
  { pick: "Morning", day: "05/03/2026", href: "/attendance?title=10&from=2026-03-05" },
  { pick: null, day: "", href: "/attendance" },
])("Filter with title $pick and from '$day' goes to $href", async ({ pick, day, href }) => {
  const user = setup();

  if (pick) {
    await user.click(screen.getByRole("combobox", { name: "Title" }));
    await user.click(await screen.findByRole("option", { name: pick }));
  }
  if (day) await user.type(screen.getByRole("textbox", { name: "From" }), day);
  await user.click(screen.getByRole("button", { name: "Filter" }));

  expect(router.push).toHaveBeenCalledExactlyOnceWith(href);
});

test("Any title takes the title out of the URL", async () => {
  const user = setup({ ...none, titleId: 10 });

  await user.click(screen.getByRole("combobox", { name: "Title" }));
  await user.click(await screen.findByRole("option", { name: "Any title" }));
  await user.click(screen.getByRole("button", { name: "Filter" }));

  expect(router.push).toHaveBeenCalledExactlyOnceWith("/attendance");
});
