import { render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ScrollIntoViewOnOpen } from "@/components/scroll-to-hash";

afterEach(() => {
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
});

function target(top: number, bottom: number) {
  const el = document.createElement("div");
  el.id = "today";
  el.getBoundingClientRect = () => ({ top, bottom }) as DOMRect;
  el.scrollIntoView = vi.fn();
  document.body.append(el);
  return el;
}

test.each([
  ["below the fold", 900, 1200, true],
  ["already in view", 100, 300, false],
])("scrolls to a target %s: %s", (_, top, bottom, scrolls) => {
  const el = target(top, bottom);
  render(<ScrollIntoViewOnOpen id="today" />);
  expect(vi.mocked(el.scrollIntoView).mock.calls.length > 0).toBe(scrolls);
});

test("leaves the page where a hash put it", () => {
  window.history.replaceState(null, "", "/#elsewhere");
  const el = target(900, 1200);
  render(<ScrollIntoViewOnOpen id="today" />);
  expect(el.scrollIntoView).not.toHaveBeenCalled();
});
