import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { useFocusTooltip } from "./focus-tooltip";

function Cells() {
  const { showFocusTip, clearFocusTip, tooltip } = useFocusTooltip();
  return (
    <div onScroll={clearFocusTip} data-testid="scroller">
      {["Kitchen", "Garden", ""].map((tip, i) => (
        <span key={i} tabIndex={0} aria-label={`cell ${i}`} onFocus={(e) => showFocusTip(e.currentTarget, tip)} onBlur={clearFocusTip}>
          {i}
        </span>
      ))}
      {tooltip}
    </div>
  );
}

const shownTip = () => screen.queryAllByRole("tooltip").filter((t) => t.hasAttribute("data-open"));

test("nothing shows until a cell has focus", () => {
  render(<Cells />);

  expect(shownTip()).toEqual([]);
});

test("the tooltip follows keyboard focus from cell to cell and hides on a cell without text", async () => {
  const user = userEvent.setup();
  render(<Cells />);
  vi.spyOn(screen.getByLabelText("cell 0"), "getBoundingClientRect").mockReturnValue(new DOMRect(10, 20, 40, 20));
  vi.spyOn(screen.getByLabelText("cell 1"), "getBoundingClientRect").mockReturnValue(new DOMRect(300, 20, 40, 20));

  await user.tab();
  await waitFor(() => expect(shownTip().map((t) => t.textContent)).toEqual(["Kitchen"]));
  const under = () => shownTip()[0].style.left;
  await waitFor(() => expect(under()).not.toBe(""));
  const first = under();

  await user.tab();
  await waitFor(() => expect(shownTip().map((t) => t.textContent)).toEqual(["Garden"]));
  await waitFor(() => expect(under()).not.toBe(first));

  await user.tab();
  await waitFor(() => expect(shownTip()).toEqual([]));
});

test("blur hides it, and focus stays on the page's own elements", async () => {
  const user = userEvent.setup();
  render(<Cells />);
  await user.tab();
  await waitFor(() => expect(shownTip()).toHaveLength(1));
  expect(document.activeElement).toBe(screen.getByLabelText("cell 0"));

  (document.activeElement as HTMLElement).blur();

  await waitFor(() => expect(shownTip()).toEqual([]));
});

test("Escape hides the tooltip and leaves focus on the cell", async () => {
  const user = userEvent.setup();
  render(<Cells />);
  await user.tab();
  await waitFor(() => expect(shownTip()).toHaveLength(1));

  await user.keyboard("{Escape}");

  await waitFor(() => expect(shownTip()).toEqual([]));
  expect(document.activeElement).toBe(screen.getByLabelText("cell 0"));
});
