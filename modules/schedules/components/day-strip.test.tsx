import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { DayStrip } from "@/modules/schedules/components/day-strip";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

test("the day strip shows the chosen day as pressed and reports another; the chosen one stays", async () => {
  const user = userEvent.setup();
  const onDay = vi.fn();
  render(<DayStrip day={2} onDay={onDay} />);

  const strip = screen.getByRole("group", { name: "Day" });
  expect(strip.querySelectorAll("button").length).toBe(7);
  const tuesday = screen.getByRole("button", { name: "Tuesday" });
  expect(tuesday.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Friday" }).getAttribute("aria-pressed")).toBe("false");

  await user.click(tuesday);
  expect(onDay).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Friday" }));
  expect(onDay).toHaveBeenCalledExactlyOnceWith(5);
});

test("arrow keys move along the week without choosing; Enter chooses", async () => {
  const user = userEvent.setup();
  const onDay = vi.fn();
  render(<DayStrip day={2} onDay={onDay} />);

  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tuesday" }));
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Wednesday" }));
  expect(onDay).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(onDay).toHaveBeenCalledExactlyOnceWith(3);
});
