import { act, render, screen, waitFor, within } from "@testing-library/react";
import Link from "next/link";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { WeekBlock } from "@/modules/schedules/board";
import { DayPreview, DayPreviewProvider, type BoardDays } from "./day-preview";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});
const device = vi.hoisted(() => ({ coarse: false }));
vi.mock("@/lib/device", async (original) => ({
  ...(await original<typeof import("@/lib/device")>()),
  useMediaQuery: () => device.coarse,
}));

beforeEach(() => {
  device.coarse = false;
});

const block = (startsAt: string, endsAt: string, label: string) =>
  ({
    startsAt,
    endsAt,
    block: { source: "group", label, detail: null, place: null, color: null, oneOff: false, club: false },
  }) as unknown as WeekBlock;

const days: BoardDays = {
  7: [block("2026-03-02T07:00:00Z", "2026-03-02T09:00:00Z", "Maths"), block("2026-03-02T09:00:00Z", "2026-03-02T11:00:00Z", "Football")],
};

async function card() {
  const value = { days: Promise.resolve(days), instant: "2026-03-02T09:30:00Z" };
  await act(async () => {
    render(
      <DayPreviewProvider value={value}>
        <DayPreview studentId={7} studentPublicId="s-7" name="Ada Berg">
          {(describedBy, action) => (
            <>
              <Link href="/students/s-7" aria-describedby={describedBy}>
                Ada Berg
              </Link>
              {action}
            </>
          )}
        </DayPreview>
      </DayPreviewProvider>,
    );
  });
  return screen.getByRole("link", { name: "Ada Berg" });
}

test("keyboard focus on the card's link shows the Student's day in a tooltip that describes the link; Escape puts it away", async () => {
  const user = userEvent.setup();
  const link = await card();
  expect(link.getAttribute("aria-describedby")).toBeNull();
  expect(screen.queryByText("Maths")).toBeNull();

  await user.tab();
  expect(document.activeElement).toBe(link);

  const tip = await screen.findByRole("tooltip");
  await waitFor(() => expect(link.getAttribute("aria-describedby")).toBe(tip.id));
  const rows = await within(tip).findAllByRole("listitem");
  expect(rows.map((r) => r.getAttribute("aria-current"))).toEqual([null, "time"]);
  expect(rows[1].textContent).toContain("Football");

  await user.keyboard("{Escape}");

  await waitFor(() => expect(link.getAttribute("aria-describedby")).toBeNull());
  expect(screen.queryByText("Maths")).toBeNull();
  expect(document.activeElement).toBe(link);
});

test("focus leaving the card closes the preview", async () => {
  const user = userEvent.setup();
  const link = await card();
  await user.tab();
  await screen.findByText("Maths");

  await user.tab();

  await waitFor(() => expect(link.getAttribute("aria-describedby")).toBeNull());
  expect(screen.queryByText("Maths")).toBeNull();
});

test("a fine pointer gets no day button", async () => {
  await card();
  expect(screen.queryByRole("button")).toBeNull();
});

test("on a touch device the card has a day button that opens the day in a sheet named for the Student", async () => {
  device.coarse = true;
  const user = userEvent.setup();
  await card();
  const button = screen.getByRole("button", { name: "Day schedule for Ada Berg" });

  await user.click(button);

  const sheet = await screen.findByRole("dialog", { name: "Ada Berg" });
  expect((await within(sheet).findAllByRole("listitem")).length).toBe(2);
  expect(within(sheet).getByRole("link", { name: "Open student page" }).getAttribute("href")).toBe("/students/s-7");

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(button);
});
