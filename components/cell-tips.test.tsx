import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { useCellTips } from "./cell-tips";
import { Button } from "./ui/button";
import { Tip } from "./ui/tooltip";

function Cells() {
  const { tipHandlers, clearTips, tooltip } = useCellTips();
  return (
    <div {...tipHandlers} onScroll={clearTips} data-testid="scroller">
      {["Kitchen", "Garden", ""].map((tip, i) => (
        <span key={i} tabIndex={0} aria-label={`cell ${i}`} data-tip={tip}>
          {i}
        </span>
      ))}
      <span data-tip="Full name" data-tip-overflow>
        Fits
      </span>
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

test("hover opens it after a delay, moves it at once to the next cell, and leaving hides it", async () => {
  const user = userEvent.setup();
  render(<Cells />);

  await user.hover(screen.getByLabelText("cell 0"));
  expect(shownTip()).toEqual([]);
  await waitFor(() => expect(shownTip().map((t) => t.textContent)).toEqual(["Kitchen"]), { timeout: 2000 });

  await user.hover(screen.getByLabelText("cell 1"));
  await waitFor(() => expect(shownTip().map((t) => t.textContent)).toEqual(["Garden"]));

  await user.unhover(screen.getByTestId("scroller"));
  await waitFor(() => expect(shownTip()).toEqual([]));
});

test("a cell marked data-tip-overflow shows nothing while its text fits", async () => {
  const user = userEvent.setup();
  render(<Cells />);

  await user.hover(screen.getByText("Fits"));
  await new Promise((r) => setTimeout(r, 800));
  expect(shownTip()).toEqual([]);
});

test("another tooltip taking over closes it, and it opens again on the next cell", async () => {
  const user = userEvent.setup();
  render(
    <>
      <Cells />
      <Tip label="Close">
        <Button>x</Button>
      </Tip>
    </>,
  );
  await user.tab();
  await waitFor(() => expect(shownTip().map((t) => t.textContent)).toEqual(["Kitchen"]));

  await user.hover(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(shownTip().map((t) => t.textContent)).toEqual(["Close"]), { timeout: 2000 });

  await user.unhover(screen.getByRole("button", { name: "Close" }));
  screen.getByLabelText("cell 1").focus();
  await waitFor(() => expect(shownTip().map((t) => t.textContent)).toContain("Garden"));
});

test("a plain Tip leaves its child as it is and points the hover tip at that child", async () => {
  const user = userEvent.setup();
  render(
    <Tip label="07:30 Morning roll call" plain>
      <span data-testid="day">18</span>
    </Tip>,
  );
  const day = screen.getByTestId("day");
  vi.spyOn(day, "getBoundingClientRect").mockReturnValue(new DOMRect(200, 40, 38, 38));

  expect(day.hasAttribute("data-tip")).toBe(false);
  await user.hover(day);

  await waitFor(() => expect(shownTip().map((t) => t.textContent)).toEqual(["07:30 Morning roll call"]), { timeout: 2000 });
  await waitFor(() => expect(shownTip()[0].style.left).not.toBe(""));
});
