import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { FloatingActionButton, PageActionsProvider } from "@/components/page-actions";
import { BoardView } from "./board-view";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => "/board" };
});
const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const search = vi.hoisted(() => ({ query: "", setQuery: vi.fn() }));
vi.mock("@/components/app-shell", () => ({
  useShellSearch: () => ({ ...search, registerSubmit: () => () => {} }),
}));
vi.mock("./changing-soon", () => ({ ChangingSoon: () => null }));

beforeEach(() => {
  for (const fn of Object.values(router)) fn.mockClear();
  search.query = "";
  search.setQuery.mockClear();
});

const groups = [
  { id: 1, publicId: "g-b", name: "Beta", color: "#336699", kind: "group" as const },
  { id: 2, publicId: "g-a", name: "Alpha", color: null, kind: "group" as const },
  { id: 3, publicId: "c-1", name: "Chess", color: null, kind: "club" as const },
];

function board(over: Partial<React.ComponentProps<typeof BoardView>> = {}) {
  return (
    <BoardView
      students={[]}
      locations={[]}
      groups={groups}
      groupPublicId={null}
      instant="2026-03-02T13:30:00Z"
      localValue="2026-03-02T14:30"
      isLive
      holidayMode={null}
      days={new Promise(() => {})}
      {...over}
    />
  );
}

const filter = () => screen.getByRole("combobox", { name: "Group or Club" });

test("the Group filter lists everyone, then Groups and Clubs by name, and picking one goes to its URL", async () => {
  const user = userEvent.setup();
  render(board());
  const chip = filter();
  expect(chip.textContent).toBe("All students");

  await user.click(chip);
  const options = await screen.findAllByRole("option");
  expect(options.map((o) => o.textContent)).toEqual(["All students", "Alpha", "Beta", "Chess"]);
  await user.click(options[2]);

  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/board?group=g-b", { scroll: false });
  await waitFor(() => expect(document.activeElement).toBe(chip));
});

test("on a phone the Group filter stays an inline chip, and the floating button only adds an entry", async () => {
  render(
    <PageActionsProvider>
      {board({ groupPublicId: "g-b" })}
      <FloatingActionButton />
    </PageActionsProvider>,
  );
  const add = await screen.findByRole("link", { name: "Add one-off entry" });
  expect(add.getAttribute("href")).toBe("/exceptions?add=1");
  expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
  // One chip at every width: nothing hides it below md.
  expect(filter().closest(".hidden")).toBeNull();
});

test.each<[string, () => HTMLElement, string | null]>([
  ["the chip's ✕", () => screen.getByRole("button", { name: "Show all students (clear Beta)" }), null],
  ["All students in the list", () => filter(), "All students"],
])("a picked Group shows on the chip, and %s clears it, keeping a shown time", async (_, control, option) => {
  const user = userEvent.setup();
  render(board({ groupPublicId: "g-b", isLive: false }));
  expect(filter().textContent).toBe("Beta");

  await user.click(control());
  if (option) await user.click(await screen.findByRole("option", { name: option }));

  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/board?at=2026-03-02T14:30", { scroll: false });
});

test.each([
  { key: "{ArrowRight}", clock: "14:45", href: "/board?at=2026-03-02T14:45" },
  { key: "{ArrowLeft}", clock: "14:15", href: "/board?at=2026-03-02T14:15" },
  { key: "{PageUp}", clock: "15:30", href: "/board?at=2026-03-02T15:30" },
  { key: "{End}", clock: "23:45", href: "/board?at=2026-03-02T23:45" },
])("the time slider reads as a clock time; $key moves it to $clock and then the board", async ({ key, clock, href }) => {
  const user = userEvent.setup();
  render(board({ groupPublicId: "g-a" }));
  const slider = screen.getByRole("slider", { name: "Time of day" });
  expect(slider.getAttribute("aria-valuetext")).toBe("14:30");

  slider.focus();
  await user.keyboard(key);

  expect(slider.getAttribute("aria-valuetext")).toBe(clock);
  expect(screen.getByText(clock)).toBeTruthy();
  expect(router.replace).not.toHaveBeenCalled();
  await waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith(`${href}&group=g-a`, { scroll: false }));
});

test.each([
  { isLive: true, pressed: "true", href: "/board" },
  { isLive: false, pressed: "false", href: "/board" },
])("Now is pressed while live ($isLive) and goes to the live board", async ({ isLive, pressed, href }) => {
  const user = userEvent.setup();
  render(board({ isLive }));
  const now = screen.getByRole("button", { name: "Now" });
  expect(now.getAttribute("aria-pressed")).toBe(pressed);

  await user.click(now);

  expect(router.replace).toHaveBeenCalledExactlyOnceWith(href, { scroll: false });
  expect(now.getAttribute("aria-pressed")).toBe(pressed);
});

test("a board that isn't live says so, with a button back to now", async () => {
  const user = userEvent.setup();
  render(board({ isLive: false }));

  await user.click(screen.getByRole("button", { name: "Back to now" }));

  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/board", { scroll: false });
});

test("an active search shows its query on the board, and Clear search drops it", async () => {
  const user = userEvent.setup();
  search.query = " ay ";
  render(board());

  expect(screen.getByText("Searching for “ay”")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear search" }));

  expect(search.setQuery).toHaveBeenCalledExactlyOnceWith("");
});

test("without a search the board shows no query", () => {
  render(board());

  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
});

test("while Holiday mode is on, the board says so in a notice that links to Holidays", () => {
  const { rerender } = render(board());
  expect(screen.queryByText(/Holiday mode/)).toBeNull();

  rerender(board({ holidayMode: { period: null, manual: true } }));
  const notice = screen.getByText(/Holiday mode: uni plans paused/).closest("[role=status]")!;
  expect(notice).toBeTruthy();
  const link = notice.querySelector("a")!;
  expect([link.textContent, link.getAttribute("href")]).toEqual(["Holidays", "/administration/schedules#holidays"]);
});

test("a search that finds one student says until when they stay, tomorrow by name", () => {
  search.query = "ada";
  const block = { source: "group", label: "Football", detail: null, color: null, club: false, oneOff: false } as never;
  const ada = {
    id: 1,
    publicId: "s-1",
    name: "Ada Lovelace",
    outsidePaused: false,
    groupIds: [],
    groupId: null,
    locationId: 1,
    byDefault: false,
    uniPlanMissing: false,
    now: { studentId: 1, locationId: 1, block, startsAt: null, endsAt: "2026-03-03T09:00:00Z" },
    next: null,
  };
  render(board({ students: [ada], locations: [{ id: 1, name: "Hall", color: null, role: null }] }));

  const answer = document.querySelector<HTMLElement>("section[aria-live]")!;
  expect(within(answer).getByText("until tomorrow 10:00")).toBeTruthy();
});
