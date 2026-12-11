import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Pager } from "@/components/pager";

vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const pager = (page: number, hasNext: boolean) =>
  render(<Pager page={page} hasNext={hasNext} newerHref="/inbox" olderHref={`/inbox?page=${page + 1}`} newer="Newer" older="Older" />);

test("a middle page links to the newer and older pages inside a named navigation", () => {
  pager(2, true);
  const nav = screen.getByRole("navigation", { name: "Pages" });
  expect(nav).toBeTruthy();
  expect(screen.getByRole("link", { name: "Newer" }).getAttribute("href")).toBe("/inbox");
  expect(screen.getByRole("link", { name: "Older" }).getAttribute("href")).toBe("/inbox?page=3");
});

test.each([
  { page: 1, hasNext: true, links: ["Older"] },
  { page: 3, hasNext: false, links: ["Newer"] },
])("page $page with hasNext $hasNext offers only $links", ({ page, hasNext, links }) => {
  pager(page, hasNext);
  expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(links);
});

test("a single page shows no pager", () => {
  pager(1, false);
  expect(screen.queryByRole("navigation")).toBeNull();
});
