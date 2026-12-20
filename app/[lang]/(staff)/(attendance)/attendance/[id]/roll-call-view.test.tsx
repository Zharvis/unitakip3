import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { RollCall, RollCallStudent } from "@/modules/attendance/roll-calls";
import { hydrationErrors } from "@/test/hydrate";
import { RollCallView } from "./roll-call-view";

const actions = vi.hoisted(() => ({
  addStudents: vi.fn(),
  copyRollCall: vi.fn(),
  deleteRollCall: vi.fn(),
  removeStudent: vi.fn(),
  restoreStudent: vi.fn(),
  saveRollCall: vi.fn(),
  saveRollCallEdits: vi.fn(),
  scopeStudentIds: vi.fn(),
  setMark: vi.fn(),
  setNote: vi.fn(),
  setRollCallDate: vi.fn(),
  setRollCallTitle: vi.fn(),
  updateRollCallStudents: vi.fn(),
  usedTodayRollCalls: vi.fn(),
}));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock("../actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const PRESENT = { id: 1, key: "present", name: "Present", code: "p", color: "#00aa00", retiredAt: null } as const;
const ABSENT = { id: 2, key: "absent", name: "Absent", code: "a", color: "#aa0000", retiredAt: null } as const;
const LATE = { id: 3, key: null, name: "Late", code: "l", color: "#aaaa00", retiredAt: null } as const;
const SICK = { id: 4, key: null, name: "Sick", code: "s", color: "#0000aa", retiredAt: null } as const;
const marks = [PRESENT, ABSENT, LATE, SICK];

const titles = [
  { id: 10, name: "Morning", usualTime: null, retiredAt: null },
  { id: 11, name: "Evening", usualTime: null, retiredAt: null },
  { id: 12, name: "Old", usualTime: null, retiredAt: "2026-01-01T00:00:00Z" },
];

const student = (studentId: number, firstName: string, more: Partial<RollCallStudent> = {}): RollCallStudent => ({
  studentId,
  studentPublicId: `s-${studentId}`,
  firstName,
  lastName: "Kaya",
  isActive: true,
  groupId: null,
  markId: null,
  prefilled: false,
  note: null,
  markedBy: null,
  markedById: null,
  markedAt: null,
  block: null,
  ...more,
});

const rollCall = (more: Partial<RollCall> = {}): RollCall => ({
  id: 7,
  publicId: "rc-7",
  titleId: null,
  title: null,
  status: "open",
  scope: { kind: "everyone", label: null },
  startedAt: "2026-03-02T08:00:00Z",
  startedBy: null,
  savedAt: null,
  students: [student(1, "Ali"), student(2, "Bora", { markId: PRESENT.id }), student(3, "Cem", { markId: SICK.id })],
  ...more,
});

const candidates = [
  { id: 1, firstName: "Ali", lastName: "Kaya", groupId: null },
  { id: 2, firstName: "Bora", lastName: "Kaya", groupId: null },
  { id: 3, firstName: "Cem", lastName: "Kaya", groupId: null },
  { id: 4, firstName: "Deniz", lastName: "Kaya", groupId: 20 },
];

type Props = React.ComponentProps<typeof RollCallView>;

const props = (more: Partial<Props> = {}): Props => ({
  rollCall: rollCall(),
  titles,
  marks,
  groups: [{ id: 20, name: "Year 5", color: null }],
  allGroups: [
    { id: 20, name: "Year 5", color: null, kind: "group" },
    { id: 30, name: "Chess", color: null, kind: "club" },
  ],
  locations: [{ id: 40, name: "Library" }],
  candidates,
  viewerId: "me",
  ...more,
});

function setup(more: Partial<Props> = {}) {
  render(<RollCallView {...props(more)} />);
  return userEvent.setup();
}

/** The poll endpoint, stubbed: each test says what it answers. */
const fetchMock = vi.fn<typeof fetch>();
const answer = (rc: RollCall) => Response.json({ rollCall: rc });
/**
 * The page polls once as it loads, then on the interval; showing it again polls at once
 * (pollWhileVisible), without waiting for the interval. Unless a test says otherwise, the load's
 * poll gets the server error `fetch` answers by default and changes nothing.
 */
const poll = () => act(() => document.dispatchEvent(new Event("visibilitychange")));

const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name} Kaya: `) }).closest("li")!;
const sent = (mock: ReturnType<typeof vi.fn>) => {
  const form = mock.mock.calls[0].at(-1) as FormData;
  return [...form.entries()].map(([key, value]) => `${key}=${String(value)}`);
};

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset().mockResolvedValue(null);
  actions.usedTodayRollCalls.mockResolvedValue({ rollCalls: [] });
  router.push.mockReset();
  router.refresh.mockReset();
  vi.stubGlobal("fetch", fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 500 })));
});

afterEach(() => vi.unstubAllGlobals());

/** The mark a row's mark button shows. */
const markOn = (name: string) =>
  within(row(name))
    .getByRole("button", { name: new RegExp(`^Mark and note for ${name} Kaya: `) })
    .getAttribute("aria-label")!
    .replace(/^.*: /, "");
const markButtons = () => screen.queryAllByRole("button", { name: /^Mark and note for / });
/** Taps a student's name `times` times: unmarked → present → absent → unmarked. */
async function tapName(user: ReturnType<typeof userEvent.setup>, name: string, times = 1) {
  for (let i = 0; i < times; i++) await user.click(screen.getByRole("button", { name: new RegExp(`^${name} Kaya: `) }));
}

test("polling, from the moment the page loads, shows other takers' marks and students in place, without rendering the page again", async () => {
  fetchMock.mockResolvedValue(
    answer(
      rollCall({
        students: [
          student(1, "Ali", { markId: ABSENT.id, markedBy: "Defne", markedById: "other", markedAt: "2026-03-02T08:05:00Z" }),
          student(2, "Bora", { markId: PRESENT.id }),
          student(3, "Cem", { markId: SICK.id }),
          student(4, "Deniz", { groupId: 20 }),
        ],
      }),
    ),
  );

  setup();
  expect(screen.getByRole("checkbox", { name: "Deniz Kaya", hidden: true })).toBeTruthy();

  await waitFor(() => expect(markOn("Ali")).toBe("Absent"));
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/attendance/roll-calls/rc-7", expect.objectContaining({ cache: "no-store" }));
  expect(row("Deniz")).toBeTruthy();
  expect(screen.queryByRole("checkbox", { name: "Deniz Kaya", hidden: true })).toBeNull();
  expect(router.refresh).not.toHaveBeenCalled();
});

test("a poll never undoes a mark still being saved", async () => {
  let saved: (res: null) => void = () => {};
  actions.setMark.mockReturnValue(new Promise((resolve) => (saved = resolve)));
  const user = setup();
  await tapName(user, "Ali");
  fetchMock.mockResolvedValue(
    answer(rollCall({ students: [student(1, "Ali"), student(2, "Bora", { markId: ABSENT.id }), student(3, "Cem", { markId: SICK.id })] })),
  );

  await poll();

  await waitFor(() => expect(markOn("Bora")).toBe("Absent"));
  expect(markOn("Ali")).toBe("Present");
  // React entangles later transitions with a pending one: let it finish.
  await act(async () => saved(null));
});

test("an answer to a poll sent before the page was rendered again is dropped", async () => {
  let respond: (res: Response) => void = () => {};
  fetchMock.mockReturnValue(new Promise((resolve) => (respond = resolve)));
  // The load's poll, still waiting for its answer.
  const view = render(<RollCallView {...props()} />);
  const newer = rollCall({ students: [student(1, "Ali", { markId: PRESENT.id }), student(2, "Bora"), student(3, "Cem")] });
  view.rerender(<RollCallView {...props({ rollCall: newer })} />);

  await act(async () => respond(answer(rollCall({ students: [student(1, "Ali", { markId: ABSENT.id })] }))));

  expect(markOn("Ali")).toBe("Present");
  expect(router.refresh).not.toHaveBeenCalled();
});

test.each([
  { when: "the Roll call is gone (or no longer readable)", res: () => new Response(null, { status: 404 }), refreshed: 1 },
  { when: "someone saved it", res: () => answer(rollCall({ status: "saved", savedAt: "2026-03-02T09:00:00Z" })), refreshed: 1 },
  { when: "the server fails", res: () => new Response(null, { status: 500 }), refreshed: 0 },
])("the page renders again only when it must: $when", async ({ res, refreshed }) => {
  fetchMock.mockImplementation(async () => res());
  setup();

  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  await act(async () => {});
  expect(router.refresh).toHaveBeenCalledTimes(refreshed);
  expect(row("Ali")).toBeTruthy();
});

test("the header names the others Working on it as each poll answers, from the load on, and nobody once they leave", async () => {
  fetchMock.mockResolvedValue(
    Response.json({
      rollCall: rollCall(),
      workingOn: [
        { userId: "u2", name: "Zeynep Ak" },
        { userId: "u1", name: "Ali Er" },
      ],
    }),
  );
  setup();

  await waitFor(() => expect(screen.getByText("Also working on it: Ali Er and Zeynep Ak")).toBeTruthy());
  fetchMock.mockResolvedValue(Response.json({ rollCall: rollCall(), workingOn: [] }));
  await poll();
  await waitFor(() => expect(screen.queryByText(/Also working on it/)).toBeNull());
});

test("a saved Roll call's poll counts the viewer as Working on it only under Edit", async () => {
  const user = setup({ rollCall: rollCall({ titleId: 10, status: "saved", savedAt: "2026-03-02T09:00:00Z" }) });
  fetchMock.mockImplementation(async () => new Response(null, { status: 500 }));

  // The load's poll.
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  await act(async () => {});
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await poll();

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/attendance/roll-calls/rc-7",
    "/api/attendance/roll-calls/rc-7?editing=1",
    "/api/attendance/roll-calls/rc-7?editing=1",
  ]);
});

test("turning on Edit polls at once, so the others see the viewer Working on it without waiting for the interval", async () => {
  const user = setup({ rollCall: rollCall({ titleId: 10, status: "saved", savedAt: "2026-03-02T09:00:00Z" }) });
  fetchMock.mockImplementation(async () => new Response(null, { status: 500 }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  await act(async () => {});

  await user.click(screen.getByRole("button", { name: "Edit" }));

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(fetchMock.mock.calls[1][0]).toBe("/api/attendance/roll-calls/rc-7?editing=1");
});

// A mismatch renders the page again on load, and a mark tapped meanwhile is lost.
test.each([
  { who: "staff on an open Roll call (the date is a button with a hint)", more: {} },
  { who: "a Roll call taker", more: { staff: false } },
  { who: "staff on a saved Roll call", more: { rollCall: rollCall({ titleId: 10, status: "saved", savedAt: "2026-03-02T09:00:00Z" }) } },
])("the server's markup hydrates without a mismatch for $who", async ({ more }) => {
  expect(await hydrationErrors(<RollCallView {...props(more)} />)).toEqual([]);
});

test("the title is a named select of the active titles that saves the picked one", async () => {
  const user = setup();
  const title = screen.getByRole("combobox", { name: "Title" });
  expect(title.textContent).toBe("Choose a title…");

  await user.click(title);
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Morning", "Evening"]);
  await user.click(screen.getByRole("option", { name: "Evening" }));

  expect(actions.setRollCallTitle).toHaveBeenCalledExactlyOnceWith(7, 11);
});

test("a retired title still on the Roll call is shown, and stays selectable", async () => {
  const user = setup({ rollCall: rollCall({ titleId: 12 }) });
  const title = screen.getByRole("combobox", { name: "Title" });
  expect(title.textContent).toBe("Old (retired)");

  await user.click(title);
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Morning", "Evening", "Old (retired)"]);
});

const eveningToday = { titleId: 11, canOpen: true, publicId: "rc-9", status: "open", startedBy: "Ayşe", startedAt: "2026-03-02T17:00:00Z" } as const;

test("titles another Roll call used today are marked as such, stay selectable, and can replace a preselected one", async () => {
  const user = setup({ rollCall: rollCall({ titleId: 10 }), usedToday: [eveningToday] });
  const title = screen.getByRole("combobox", { name: "Title" });
  expect(title.textContent).toBe("Morning");

  await user.click(title);
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Morning", "EveningUsed today"]);
  await user.click(screen.getByRole("option", { name: /Evening/ }));

  expect(actions.setRollCallTitle).toHaveBeenCalledExactlyOnceWith(7, 11);
});

test("switching to a title used today warns with Open the other one or Keep this title, and keeps this Roll call as it is", async () => {
  actions.usedTodayRollCalls.mockResolvedValue({ rollCalls: [eveningToday] });
  const user = setup({ rollCall: rollCall({ titleId: 10 }) });

  await user.click(screen.getByRole("combobox", { name: "Title" }));
  await user.click(await screen.findByRole("option", { name: /Evening/ }));

  const warning = await screen.findByRole("dialog", { name: "This title was already used today" });
  expect(actions.usedTodayRollCalls).toHaveBeenCalledWith(7);
  expect(within(warning).getByRole("link", { name: "Open the other one" }).getAttribute("href")).toBe("/attendance/rc-9");
  await user.click(within(warning).getByRole("button", { name: "Keep this title" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(actions.setRollCallTitle).toHaveBeenCalledExactlyOnceWith(7, 11);
});

test("switching to a title no other Roll call used today doesn't warn", async () => {
  actions.usedTodayRollCalls.mockResolvedValue({ rollCalls: [eveningToday] });
  const user = setup({ rollCall: rollCall({ titleId: 11 }) });

  await user.click(screen.getByRole("combobox", { name: "Title" }));
  await user.click(await screen.findByRole("option", { name: "Morning" }));

  await waitFor(() => expect(actions.setRollCallTitle).toHaveBeenCalledExactlyOnceWith(7, 10));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("Save without a title marks the select invalid, says why and focuses it instead of saving", async () => {
  const user = setup();
  const title = screen.getByRole("combobox", { name: "Title" });
  expect(title.getAttribute("aria-invalid")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(actions.saveRollCall).not.toHaveBeenCalled();
  expect(title.getAttribute("aria-invalid")).toBe("true");
  const error = screen.getByText("Pick a title.");
  expect(error.getAttribute("role")).toBe("alert");
  expect(title.getAttribute("aria-describedby")).toBe(error.id);
  expect(document.activeElement).toBe(title);
});

const allMarked = () => [student(1, "Ali", { markId: ABSENT.id }), student(2, "Bora", { markId: PRESENT.id })];

test("Save with a title and every student marked saves without asking", async () => {
  const user = setup({ rollCall: rollCall({ titleId: 10, students: allMarked() }) });

  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(actions.saveRollCall).toHaveBeenCalledExactlyOnceWith(7);
});

test.each([
  { answer: "Cancel", saved: false },
  { answer: "Save anyway", saved: true },
])("Save with unmarked students asks first: $answer", async ({ answer, saved }) => {
  const user = setup({
    rollCall: rollCall({ titleId: 10, students: [...allMarked(), student(3, "Cem"), student(4, "Deniz")] }),
  });

  await user.click(screen.getByRole("button", { name: "Save" }));
  const question = await screen.findByRole("alertdialog", { name: "2 students unmarked. Save anyway?" });
  expect(actions.saveRollCall).not.toHaveBeenCalled();
  await user.click(within(question).getByRole("button", { name: answer }));

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(actions.saveRollCall.mock.calls).toEqual(saved ? [[7]] : []);
});

test("once saved, a success message links back to the Roll calls list", async () => {
  const user = setup({ rollCall: rollCall({ titleId: 10, students: allMarked() }) });
  expect(screen.queryByText("Roll call saved.")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Save" }));

  const message = (await screen.findByText("Roll call saved.")).closest<HTMLElement>("[role=status]")!;
  expect(within(message).getByRole("link", { name: "Back to roll calls" }).getAttribute("href")).toBe("/attendance");
});

test("no success message when saving fails", async () => {
  actions.saveRollCall.mockResolvedValue({ error: { key: "errors.generic" } });
  const user = setup({ rollCall: rollCall({ titleId: 10, students: allMarked() }) });

  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(await screen.findByText("Something went wrong.")).toBeTruthy();
  expect(screen.queryByText("Roll call saved.")).toBeNull();
});

const savedRollCall = () => rollCall({ titleId: 10, status: "saved", savedAt: "2026-03-02T09:00:00Z" });

test("a saved Roll call opens read-only for staff; Edit turns on corrections and Cancel turns them off", async () => {
  const user = setup({ rollCall: savedRollCall() });
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(markButtons()).toEqual([]);
  expect(screen.queryByRole("button", { name: "Delete roll call" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Filter students" })).toBeNull();
  expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Edit" }));
  expect(markButtons()).toHaveLength(3);
  expect(screen.getByRole("combobox", { name: "Title" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Delete roll call" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(markButtons()).toEqual([]);
  expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
});

test("correcting a saved Roll call keeps the changes until they are reviewed and confirmed", async () => {
  actions.saveRollCallEdits.mockResolvedValue({ ok: true });
  const user = setup({ rollCall: savedRollCall() });
  await user.click(screen.getByRole("button", { name: "Edit" }));

  await tapName(user, "Ali", 2);
  await tapName(user, "Bora");
  expect(actions.setMark).not.toHaveBeenCalled();
  expect(markOn("Ali")).toBe("Absent");

  await user.click(screen.getByRole("button", { name: "Save changes (2)" }));
  const review = screen.getByRole("dialog", { name: "Save roll call changes" });
  expect(within(review).getByText("Ali Kaya").closest("li")!.textContent).toContain("Unmarked");
  expect(within(review).getByText("Bora Kaya").closest("li")!.textContent).toContain("Present");
  expect(within(review).queryByText("Cem Kaya")).toBeNull();

  await user.click(within(review).getByRole("button", { name: "Confirm & save" }));
  expect(actions.saveRollCallEdits).toHaveBeenCalledExactlyOnceWith([
    { rollCallId: 7, studentId: 1, expectedMarkId: null, markId: ABSENT.id },
    { rollCallId: 7, studentId: 2, expectedMarkId: PRESENT.id, markId: ABSENT.id },
  ]);
  expect(await screen.findByText("Saved 2 changes.")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
});

test("a corrected note waits for the review too, which shows it from the old note to the new", async () => {
  actions.saveRollCallEdits.mockResolvedValue({ ok: true });
  const user = setup({ rollCall: rollCall({ ...savedRollCall(), students: [student(1, "Ali", { markId: PRESENT.id, note: "on time" })] }) });
  await user.click(screen.getByRole("button", { name: "Edit" }));

  const { sheet } = await openSheet(user, "Ali");
  const note = within(sheet).getByRole("textbox", { name: "Note" });
  await user.clear(note);
  await user.type(note, "left early");
  await user.click(within(sheet).getByRole("button", { name: "Save note" }));
  await user.keyboard("{Escape}");
  expect(actions.setNote).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Save changes (1)" }));
  const line = within(screen.getByRole("dialog", { name: "Save roll call changes" })).getByText("Ali Kaya").closest("li")!;
  expect(within(line).getByText("on time")).toBeTruthy();
  expect(within(line).getByText("left early")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Confirm & save" }));
  expect(actions.saveRollCallEdits).toHaveBeenCalledExactlyOnceWith([
    { rollCallId: 7, studentId: 1, expectedMarkId: PRESENT.id, markId: PRESENT.id, note: { expected: "on time", value: "left early" } },
  ]);
});

test("Cancel with unsaved corrections asks first: Keep editing keeps them, Discard changes drops them", async () => {
  const user = setup({ rollCall: savedRollCall() });
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await tapName(user, "Ali", 2);

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(within(screen.getByRole("dialog", { name: "Discard unsaved changes?" })).getByRole("button", { name: "Keep editing" }));
  expect(markOn("Ali")).toBe("Absent");

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("button", { name: "Discard changes" }));
  expect(markButtons()).toEqual([]);
  expect(actions.saveRollCallEdits).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Edit" }));
  expect(markOn("Ali")).toBe("Unmarked");
});

test("a save someone else got to first names their students and offers to reload instead", async () => {
  actions.saveRollCallEdits.mockResolvedValue({ ok: false, conflicts: [{ rollCallId: 7, studentId: 2 }] });
  const user = setup({ rollCall: savedRollCall() });
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await tapName(user, "Ali", 2);
  await tapName(user, "Bora");
  await user.click(screen.getByRole("button", { name: "Save changes (2)" }));
  await user.click(screen.getByRole("button", { name: "Confirm & save" }));

  const review = screen.getByRole("dialog", { name: "Save roll call changes" });
  const changedElsewhere = await within(review).findAllByText("Changed elsewhere");
  expect(changedElsewhere.map((badge) => badge.closest("li")!.textContent)).toEqual([expect.stringContaining("Bora Kaya")]);
  expect(within(review).queryByRole("button", { name: "Confirm & save" })).toBeNull();

  await user.click(within(review).getByRole("button", { name: "Reload" }));
  expect(router.refresh).toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
});

test("a Roll call taker corrects a saved Roll call with Edit too, without deleting it", async () => {
  const user = setup({ rollCall: savedRollCall(), staff: false });
  expect(markButtons()).toEqual([]);

  await user.click(screen.getByRole("button", { name: "Edit" }));

  expect(markButtons()).toHaveLength(3);
  expect(screen.getByRole("combobox", { name: "Title" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Delete roll call" })).toBeNull();
});

test("each row has one button besides the name, which shows the row's mark", () => {
  const OLD = { id: 5, key: null, name: "Old mark", code: "o", color: "#555555", retiredAt: "2026-01-01T00:00:00Z" } as const;
  setup({ marks: [...marks, OLD], rollCall: rollCall({ students: [student(1, "Ali"), student(2, "Bora", { markId: ABSENT.id }), student(3, "Cem", { markId: OLD.id })] }) });

  expect(within(row("Ali")).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
    "Ali Kaya: Unmarked. Tap for the next mark.",
    "Mark and note for Ali Kaya: Unmarked",
  ]);
  expect(within(row("Bora")).getByRole("button", { name: "Mark and note for Bora Kaya: Absent" })).toBeTruthy();
  expect(within(row("Cem")).getByRole("button", { name: "Mark and note for Cem Kaya: Old mark" })).toBeTruthy();
});

test.each([
  { note: "at the doctor", shows: "at the doctor" },
  { note: null, shows: "Library · Chess" },
])("a row's one line under the name shows its note, else its Block (note $note)", ({ note, shows }) => {
  const block = { label: "Library", source: "x", detail: "Chess", location: { name: "Library", color: null } };
  const marked = { markedBy: "Defne", markedById: "other", markedAt: "2026-03-02T08:05:00Z" };
  setup({ rollCall: rollCall({ students: [student(1, "Ali", { note, block, ...marked })] }) });

  const name = screen.getByRole("button", { name: /^Ali Kaya: / });

  expect([...name.querySelectorAll("[data-meta]")].map((el) => el.textContent)).toEqual([shows]);
  expect(name.textContent).not.toMatch(/Defne/);
});

test.each([
  { from: null, to: PRESENT.id },
  { from: PRESENT.id, to: ABSENT.id },
  { from: ABSENT.id, to: null },
  { from: SICK.id, to: PRESENT.id },
])("tapping the name of a student with mark $from sets mark $to", async ({ from, to }) => {
  const user = setup({ rollCall: rollCall({ students: [student(1, "Ali", { markId: from })] }) });

  await user.click(screen.getByRole("button", { name: /^Ali Kaya: / }));

  expect(actions.setMark).toHaveBeenCalledExactlyOnceWith(7, 1, to);
});

test("a mark that can't reach the server says so and keeps the Roll call on screen", async () => {
  const user = setup();
  actions.setMark.mockRejectedValueOnce(new TypeError("Failed to fetch"));

  await tapName(user, "Ali");

  expect(await screen.findByText("Not saved. Check your connection and try again.")).toBeTruthy();
  // The mark wasn't saved, so it isn't shown as given; the other rows stay as they were.
  await waitFor(() => expect(markOn("Ali")).toBe("Unmarked"));
  expect(markOn("Bora")).toBe("Present");
});

test.each([
  { answer: "Cancel", deleted: false },
  { answer: "Delete roll call", deleted: true },
])("deleting asks first: $answer", async ({ answer, deleted }) => {
  const user = setup();
  const opener = screen.getByRole("button", { name: "Delete roll call" });

  await user.click(opener);
  const question = await screen.findByRole("alertdialog", {
    name: "Delete this roll call? Its marks and notes go with it.",
  });
  await user.click(within(question).getByRole("button", { name: answer }));

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(actions.deleteRollCall.mock.calls).toEqual(deleted ? [[7]] : []);
  if (!deleted) expect(document.activeElement).toBe(opener);
});

test("a Roll call taker gets no delete, but may change the date", () => {
  setup({ staff: false });

  expect(screen.queryByRole("button", { name: "Delete roll call" })).toBeNull();
  expect(screen.getByRole("button", { name: /02\/03\/2026/ })).toBeTruthy();
});

test("Copy asks for the copy's title first: Cancel copies nothing, confirming copies under the picked one", async () => {
  actions.usedTodayRollCalls.mockResolvedValue({ rollCalls: [eveningToday] });
  const user = setup({ rollCall: rollCall({ titleId: 10, status: "saved", savedAt: "2026-03-02T09:00:00Z" }) });

  await user.click(screen.getByRole("button", { name: "Copy" }));
  let picker = await screen.findByRole("dialog", { name: "Copy roll call" });
  await waitFor(() => expect(within(picker).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Morning", "EveningUsed today"]));
  await user.click(within(picker).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(actions.copyRollCall).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Copy" }));
  picker = await screen.findByRole("dialog", { name: "Copy roll call" });
  await user.click(await within(picker).findByRole("radio", { name: /Evening.*Used today/ }));
  expect(within(picker).getByRole("link", { name: "Open it" }).getAttribute("href")).toBe("/attendance/rc-9");
  await user.click(within(picker).getByRole("button", { name: "Start a new one anyway" }));

  await waitFor(() => expect(actions.copyRollCall).toHaveBeenCalledExactlyOnceWith(7, 11));
});

async function openSheet(user: ReturnType<typeof userEvent.setup>, name: string) {
  const opener = within(row(name)).getByRole("button", { name: new RegExp(`^Mark and note for ${name} Kaya: `) });
  await user.click(opener);
  return { opener, sheet: await screen.findByRole("dialog", { name: `${name} Kaya` }) };
}

test.each([
  { press: "Absent", markId: ABSENT.id },
  { press: "Present", markId: null },
  { press: "Clear mark", markId: null },
  { press: "Sick", markId: SICK.id },
])("in a student's sheet, $press sets mark $markId", async ({ press, markId }) => {
  const user = setup();
  const { sheet } = await openSheet(user, "Bora");
  expect(within(sheet).getByRole("button", { name: "Present" }).getAttribute("aria-pressed")).toBe("true");

  await user.click(within(sheet).getByRole("button", { name: press }));

  expect(actions.setMark).toHaveBeenCalledExactlyOnceWith(7, 2, markId);
});

test("the sheet's note saves once it differs, and Clear mark is off for an unmarked student", async () => {
  const user = setup();
  const { sheet } = await openSheet(user, "Ali");
  const save = within(sheet).getByRole<HTMLButtonElement>("button", { name: "Save note" });
  expect(within(sheet).getByRole<HTMLButtonElement>("button", { name: "Clear mark" }).disabled).toBe(true);
  expect(save.disabled).toBe(true);

  await user.type(within(sheet).getByRole("textbox", { name: "Note" }), "back at 9");
  expect(save.disabled).toBe(false);
  await user.click(save);

  expect(actions.setNote).toHaveBeenCalledExactlyOnceWith(7, 1, "back at 9");
});

test("removing a student acts at once and offers Undo, which puts them back with their mark and note", async () => {
  const user = setup({
    rollCall: rollCall({ students: [student(1, "Ali", { markId: SICK.id, note: "at the doctor" }), student(2, "Bora")] }),
  });
  const { sheet } = await openSheet(user, "Ali");

  await user.click(within(sheet).getByRole("button", { name: "Remove from roll call" }));

  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(actions.removeStudent).toHaveBeenCalledExactlyOnceWith(7, 1);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText("Ali Kaya removed from this roll call")).toBeTruthy();
  expect(actions.restoreStudent).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Undo" }));

  expect(actions.restoreStudent).toHaveBeenCalledExactlyOnceWith(7, { studentId: 1, markId: SICK.id, note: "at the doctor", prefilled: false });
  expect(await screen.findByText("Undone")).toBeTruthy();
});

test("a removal that fails says so, with no Undo", async () => {
  actions.removeStudent.mockResolvedValue({ error: { key: "errors.invalidSelection" } });
  const user = setup();
  const { sheet } = await openSheet(user, "Ali");

  await user.click(within(sheet).getByRole("button", { name: "Remove from roll call" }));

  expect(await screen.findByText("Invalid or missing selection.")).toBeTruthy();
  expect(screen.queryByText("Ali Kaya removed from this roll call")).toBeNull();
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

test("closing the sheet returns focus to the row's mark button", async () => {
  const user = setup();
  const { opener } = await openSheet(user, "Ali");

  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(opener);
});

test("the filter dialog's scopes are toggles; a Group scope picks from a select and submits it with the ticked students", async () => {
  actions.scopeStudentIds.mockResolvedValue({ ids: [4] });
  actions.updateRollCallStudents.mockResolvedValue({ ok: true });
  const user = setup();

  await user.click(screen.getByRole("button", { name: "Filter students" }));
  const dialog = await screen.findByRole("dialog", { name: "Filter students" });
  const scopes = within(dialog).getByRole("group", { name: "Students" });
  expect(within(scopes).getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
    ["Everyone", "true"],
    ["A Group", "false"],
    ["A Club", "false"],
    ["Expected at a Location now", "false"],
    ["Pick students", "false"],
  ]);
  expect(within(dialog).getByRole("status").textContent).toBe("3 students selected");

  await user.click(within(scopes).getByRole("button", { name: "A Group" }));
  expect(within(scopes).getByRole("button", { name: "A Group" }).getAttribute("aria-pressed")).toBe("true");
  const apply = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Apply" });
  expect(apply.disabled).toBe(true);
  const pick = within(dialog).getByRole("combobox", { name: "Group" });
  expect(pick.textContent).toBe("Choose…");

  await user.click(pick);
  await user.click(await screen.findByRole("option", { name: "Year 5" }));
  expect(actions.scopeStudentIds).toHaveBeenCalledExactlyOnceWith({ kind: "group", id: 20 });
  await waitFor(() => expect(within(dialog).getByRole("status").textContent).toBe("1 student selected"));

  await user.click(apply);
  await waitFor(() => expect(actions.updateRollCallStudents).toHaveBeenCalledOnce());
  expect(actions.updateRollCallStudents.mock.calls[0][0]).toBe(7);
  expect(sent(actions.updateRollCallStudents)).toEqual(["scope=group", "group=20", "students=4"]);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("a Roll call taker is not offered the Location scope", async () => {
  const user = setup({ staff: false });

  await user.click(screen.getByRole("button", { name: "Filter students" }));
  const dialog = await screen.findByRole("dialog", { name: "Filter students" });

  expect(within(dialog).queryByRole("button", { name: "Expected at a Location now" })).toBeNull();
});

test("pressing the chosen scope again applies it again", async () => {
  actions.scopeStudentIds.mockResolvedValue({ ids: [1, 2, 3, 4] });
  const user = setup();

  await user.click(screen.getByRole("button", { name: "Filter students" }));
  const dialog = await screen.findByRole("dialog", { name: "Filter students" });
  await user.click(within(dialog).getByRole("button", { name: "Everyone" }));

  expect(actions.scopeStudentIds).toHaveBeenCalledExactlyOnceWith({ kind: "everyone" });
  await waitFor(() => expect(within(dialog).getByRole("status").textContent).toBe("4 students selected"));
});

test("the date opens a dialog with a named day field; Cancel changes nothing and returns focus", async () => {
  const user = setup();
  const opener = screen.getByRole("button", { name: /02\/03\/2026/ });

  await user.click(opener);
  const dialog = await screen.findByRole("dialog", { name: "Change date" });
  const day = within(dialog).getByRole<HTMLInputElement>("textbox", { name: "Date" });
  expect(day.value).toBe("02/03/2026");
  await waitFor(() => expect(document.activeElement).toBe(day));
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(actions.setRollCallDate).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(opener);
});

test("an earlier day is saved", async () => {
  const user = setup();

  await user.click(screen.getByRole("button", { name: /02\/03\/2026/ }));
  const dialog = await screen.findByRole("dialog", { name: "Change date" });
  const day = within(dialog).getByRole("textbox", { name: "Date" });
  await user.clear(day);
  await user.type(day, "01/03/2026");
  await user.click(within(dialog).getByRole("button", { name: "Save" }));

  await waitFor(() => expect(actions.setRollCallDate).toHaveBeenCalledExactlyOnceWith(7, "2026-03-01"));
});

test("Add students opens a section whose ticked students are submitted, and keeps them while closed", async () => {
  actions.addStudents.mockResolvedValue({ ok: true });
  const user = setup();
  const trigger = screen.getByRole("button", { name: "Add students" });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");

  await user.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  await user.click(screen.getByRole("checkbox", { name: "Deniz Kaya" }));
  await user.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await user.click(trigger);
  expect(screen.getByRole("checkbox", { name: "Deniz Kaya" }).getAttribute("aria-checked")).toBe("true");

  await user.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(actions.addStudents).toHaveBeenCalledOnce());
  expect(sent(actions.addStudents)).toEqual(["students=4"]);
});

test("leaving an open Roll call still without a title (started before titles came first) asks nothing", async () => {
  const user = setup();
  const link = document.body.appendChild(Object.assign(document.createElement("a"), { href: "#elsewhere", textContent: "Elsewhere" }));

  await user.click(link);

  expect(screen.queryByRole("dialog")).toBeNull();
  expect(window.location.hash).toBe("#elsewhere");
  link.remove();
});

test("a row shows it is saving while its mark is on the way, and stops once saved", async () => {
  let saved: (res: null) => void = () => {};
  actions.setMark.mockReturnValue(new Promise((resolve) => (saved = resolve)));
  const user = setup();
  expect(row("Ali").getAttribute("aria-busy")).toBeNull();

  await user.click(screen.getByRole("button", { name: /^Ali Kaya: / }));

  expect(row("Ali").getAttribute("aria-busy")).toBe("true");
  expect(within(row("Ali")).getByTestId("saving")).toBeTruthy();
  expect(row("Bora").getAttribute("aria-busy")).toBeNull();
  await act(async () => saved(null));
  await waitFor(() => expect(row("Ali").getAttribute("aria-busy")).toBeNull());
  expect(within(row("Ali")).queryByTestId("saving")).toBeNull();
});

test("a row stops showing it is saving when its mark can't be saved", async () => {
  actions.setMark.mockResolvedValue({ error: { key: "errors.generic" } });
  const user = setup();

  await user.click(screen.getByRole("button", { name: /^Ali Kaya: / }));

  await waitFor(() => expect(row("Ali").getAttribute("aria-busy")).toBeNull());
});

const progressLine = () => screen.getByText(/ marked$/);

test("the progress line switches to a done state once every student is marked", async () => {
  actions.setMark.mockReturnValue(new Promise(() => {}));
  const user = setup();
  expect(progressLine().textContent).toBe("2 of 3 marked");
  expect(progressLine().dataset.done).toBeUndefined();

  await tapName(user, "Ali");

  expect(progressLine().textContent).toBe("All 3 marked");
  expect(progressLine().dataset.done).toBe("");
  expect(progressLine().querySelector("svg")).toBeTruthy();
});

test("Next unmarked focuses each unmarked student in turn, and is gone once none are left", async () => {
  actions.setMark.mockReturnValue(new Promise(() => {}));
  const user = setup({
    rollCall: rollCall({ students: [student(1, "Ali"), student(2, "Bora", { markId: PRESENT.id }), student(3, "Cem")] }),
  });
  const name = (n: string) => screen.getByRole("button", { name: new RegExp(`^${n} Kaya: `) });
  const next = () => screen.getByRole("button", { name: "Next unmarked" });

  await user.click(next());
  expect(document.activeElement).toBe(name("Ali"));
  await user.click(next());
  expect(document.activeElement).toBe(name("Cem"));
  await user.click(next());
  expect(document.activeElement).toBe(name("Ali"));

  await user.click(name("Ali"));
  await user.click(next());
  expect(document.activeElement).toBe(name("Cem"));
  await user.click(name("Cem"));

  expect(screen.queryByRole("button", { name: "Next unmarked" })).toBeNull();
});
