import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { WeekChart, type WeekChartDay } from "./week-chart";

const text = (percent: number | null) => (percent === null ? "none" : `${percent}%`);
const day = (i: number, current: number | null, previous: number | null): WeekChartDay => ({
  key: `2026-03-0${i + 2}`,
  label: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i],
  title: `Day ${i}`,
  current: { percent: current, date: `0${i + 2}/03`, text: text(current) },
  previous: { percent: previous, date: `2${i + 3}/02`, text: text(previous) },
});

// The last 7 days: Mon-Tue a run, Wed a gap, Thu alone, Fri-Sun gaps. The 7 days before: every day.
const days = [day(0, 90, 80), day(1, 70, 85), day(2, null, 90), day(3, 60, 75), day(4, null, 80), day(5, null, 70), day(6, null, 95)];
const ticks = [0, 50, 100].map((value) => ({ value, label: `${value}%` }));

function renderChart() {
  return render(<WeekChart days={days} ticks={ticks} legend={{ current: "Last 7 days", previous: "The 7 days before" }} />);
}

test("draws a line per run of counted days, thinner, lighter and dashed for the 7 days before", () => {
  const { container } = renderChart();

  const lines = [...container.querySelectorAll("path[fill=none]")];
  expect(lines).toHaveLength(2);
  expect(lines[0].getAttribute("stroke-dasharray")).toBe("5 4");
  expect([lines[0], lines[1]].map((l) => [l.getAttribute("class"), l.getAttribute("stroke-width")])).toEqual([
    ["stroke-pine", "1.5"],
    ["stroke-pine", "2"],
  ]);
  expect(lines[1].getAttribute("stroke-dasharray")).toBeNull();
  // The last 7 days' line runs Monday (x 0, the left edge) to Tuesday (x 100) only.
  expect(lines[1].getAttribute("d")).toMatch(/^M0,10C.* 100,30$/);
});

test("marks a day alone between gaps with a dot, at its rate", () => {
  const { container } = renderChart();

  const dots = [...container.querySelectorAll<HTMLElement>("span.rounded-full.size-2:not([data-hover-dot])")];
  expect(dots.map((d) => [d.style.left, d.style.top])).toEqual([["50%", "40%"]]);
});

test("labels every weekday and both series, and is hidden from assistive technology", () => {
  const { container } = renderChart();

  expect(container.textContent).toContain("MonTueWedThuFriSatSun");
  expect(container.textContent).toContain("Last 7 days");
  expect(container.textContent).toContain("The 7 days before");
  const hidden = [...container.firstElementChild!.children].filter((c) => c.getAttribute("aria-hidden") === "true");
  expect(hidden).toHaveLength(2);
});

test("hovering a day shows both days' rates by date in a card, with a dot on each line, until the pointer leaves", async () => {
  const user = userEvent.setup();
  const { container } = renderChart();
  const card = () => container.querySelector("[data-hover-card]");
  const hoverDots = () => [...container.querySelectorAll<HTMLElement>("[data-hover-dot]")].map((d) => d.style.top);

  await user.hover(container.querySelectorAll("[data-day]")[1]);
  expect(card()?.textContent).toBe("Day 103/0370%24/0285%");
  expect(hoverDots()).toEqual(["15%", "30%"]);

  // Wednesday has no Roll calls in the last 7 days: one dot, and the card says so.
  await user.hover(container.querySelectorAll("[data-day]")[2]);
  expect(card()?.textContent).toBe("Day 204/03none25/0290%");
  expect(hoverDots()).toEqual(["10%"]);

  await user.unhover(container.querySelectorAll("[data-day]")[2]);
  expect(card()).toBeNull();
});
