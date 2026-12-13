import { render } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ClearAddParam } from "./clear-add-param";

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => "/en/exceptions",
  useSearchParams: () => new URLSearchParams(nav.search),
}));

test.each([
  ["add=1", "/en/exceptions"],
  ["days=14&add=1&group=abc", "/en/exceptions?days=14&group=abc"],
])("?%s is replaced by %s without scrolling", (search, url) => {
  nav.replace.mockClear();
  nav.search = search;
  render(<ClearAddParam />);
  expect(nav.replace).toHaveBeenCalledWith(url, { scroll: false });
});

test("a URL without add is left alone", () => {
  nav.replace.mockClear();
  nav.search = "days=14";
  render(<ClearAddParam />);
  expect(nav.replace).not.toHaveBeenCalled();
});
