import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { TrendBars, type TrendBar } from "./trend-bars";

const bars: TrendBar[] = [
  { day: "2026-03-02", tip: "02/03/2026: 92%", percent: 92, tone: "green" },
  { day: "2026-03-03", tip: "03/03/2026: no Roll calls", percent: null, tone: "red" },
  { day: "2026-03-04", tip: "04/03/2026: 40%", percent: 40, tone: "red" },
];

test("draws a bar per counted day in its band's colour, and a dashed stub for a gap", () => {
  const { container } = render(<TrendBars bars={bars} />);

  const days = [...container.querySelectorAll<HTMLElement>("[data-tip]")];
  expect(days.map((d) => d.dataset.tip)).toEqual(bars.map((b) => b.tip));
  expect(days.map((d) => d.firstElementChild?.className.match(/bg-\w+|border-dashed/)?.[0])).toEqual([
    "bg-ok",
    "border-dashed",
    "bg-danger",
  ]);
  expect((days[2].firstElementChild as HTMLElement).style.height).toBe("40%");
});

test("is hidden from assistive technology and holds no tooltip of its own per day", () => {
  const { container } = render(<TrendBars bars={bars} />);

  expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  expect(container.firstElementChild?.querySelector("[role=tooltip]")).toBeNull();
  expect(container.querySelectorAll("[aria-describedby], [aria-labelledby]")).toHaveLength(0);
});

test("shows a day's text in the shared tooltip on hover", async () => {
  const user = userEvent.setup();
  const { container } = render(<TrendBars bars={bars} />);

  await user.hover(container.querySelectorAll("[data-tip]")[2]);

  await waitFor(
    () => expect(screen.queryAllByRole("tooltip").filter((t) => t.hasAttribute("data-open")).map((t) => t.textContent)).toEqual(["04/03/2026: 40%"]),
    { timeout: 3000 },
  );
});
