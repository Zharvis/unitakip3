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
  { id: 10, name: "Morning", retiredAt: null },
  { id: 11, name: "Evening", retiredAt: null },
  { id: 12, name: "Old", retiredAt: "2026-01-01T00:00:00Z" },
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
/** Showing the page polls at once (pollWhileVisible), without waiting for the interval. */
const poll = () => act(() => document.dispatchEvent(new Event("visibilitychange")));

const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name} Kaya: `) }).closest("li")!;
const sent = (mock: ReturnType<typeof vi.fn>) => {
  const form = mock.mock.calls[0].at(-1) as FormData;
  return [...form.entries()].map(([key, value]) => `${key}=${String(value)}`);
};

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset().mockResolvedValue(null);
  router.push.mockReset();
  router.refresh.mockReset();
  vi.stubGlobal("fetch", fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 500 })));
});

afterEach(() => vi.unstubAllGlobals());

const pressedOn = (name: string) =>
  within(row(name))
    .queryAllByRole("button", { pressed: true })
    .map((b) => b.getAttribute("aria-label"));

test("polling shows other takers' marks and students in place, without rendering the page again", async () => {
  setup();
  expect(screen.getByRole("checkbox", { name: "Deniz Kaya", hidden: true })).toBeTruthy();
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

  await poll();

  await waitFor(() => expect(pressedOn("Ali")).toEqual(["Absent"]));
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/attendance/roll-calls/rc-7", expect.objectContaining({ cache: "no-store" }));
  expect(row("Deniz")).toBeTruthy();
  expect(screen.queryByRole("checkbox", { name: "Deniz Kaya", hidden: true })).toBeNull();
  expect(router.refresh).not.toHaveBeenCalled();
});

test("a poll never undoes a mark still being saved", async () => {
  let saved: (res: null) => void = () => {};
  actions.setMark.mockReturnValue(new Promise((resolve) => (saved = resolve)));
  const user = setup();
  await user.click(within(row("Ali")).getByRole("button", { name: "Present" }));
  fetchMock.mockResolvedValue(
    answer(rollCall({ students: [student(1, "Ali"), student(2, "Bora", { markId: ABSENT.id }), student(3, "Cem", { markId: SICK.id })] })),
  );

  await poll();

  await waitFor(() => expect(pressedOn("Bora")).toEqual(["Absent"]));
  expect(pressedOn("Ali")).toEqual(["Present"]);
  // React entangles later transitions with a pending one: let it finish.
  await act(async () => saved(null));
});

test("an answer to a poll sent before the page was rendered again is dropped", async () => {
  let respond: (res: Response) => void = () => {};
  fetchMock.mockReturnValue(new Promise((resolve) => (respond = resolve)));
  const view = render(<RollCallView {...props()} />);
  await poll();
  const newer = rollCall({ students: [student(1, "Ali", { markId: PRESENT.id }), student(2, "Bora"), student(3, "Cem")] });
  view.rerender(<RollCallView {...props({ rollCall: newer })} />);

  await act(async () => respond(answer(rollCall({ students: [student(1, "Ali", { markId: ABSENT.id })] }))));

  expect(pressedOn("Ali")).toEqual(["Present"]);
  expect(router.refresh).not.toHaveBeenCalled();
});

test.each([
  { when: "the Roll call is gone (or no longer readable)", res: () => new Response(null, { status: 404 }), refreshed: 1 },
  { when: "someone saved it", res: () => answer(rollCall({ status: "saved", savedAt: "2026-03-02T09:00:00Z" })), refreshed: 1 },
  { when: "the server fails", res: () => new Response(null, { status: 500 }), refreshed: 0 },
])("the page renders again only when it must: $when", async ({ res, refreshed }) => {
  setup();
  fetchMock.mockImplementation(async () => res());

  await poll();

  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  await act(async () => {});
  expect(router.refresh).toHaveBeenCalledTimes(refreshed);
  expect(row("Ali")).toBeTruthy();
});

// A mismatch renders the page again on load, and a mark tapped meanwhile is lost.
test.each([
  { who: "staff on an open Roll call (the date is a button with a hint)", more: {} },
  { who: "a Roll call taker", more: { staff: false } },
  { who: "staff on a saved Roll call", more: { rollCall: rollCall({ titleId: 10, status: "saved", savedAt: "2026-03-02T09:00:00Z" }) } },
  { who: "a read-only reader", more: { readOnly: true } },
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

test("titles another Roll call used today are marked as such, stay selectable, and can replace a preselected one", async () => {
  const user = setup({ rollCall: rollCall({ titleId: 10 }), titlesUsedToday: [11] });
  const title = screen.getByRole("combobox", { name: "Title" });
  expect(title.textContent).toBe("Morning");

  await user.click(title);
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Morning", "EveningUsed today"]);
  await user.click(screen.getByRole("option", { name: /Evening/ }));

  expect(actions.setRollCallTitle).toHaveBeenCalledExactlyOnceWith(7, 11);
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
  expect(screen.queryByRole("button", { name: "Present" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Delete roll call" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Filter students" })).toBeNull();
  expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getAllByRole("button", { name: "Present" })).toHaveLength(3);
  expect(screen.getByRole("combobox", { name: "Title" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Delete roll call" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("button", { name: "Present" })).toBeNull();
  expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
});

test("correcting a saved Roll call keeps the changes until they are reviewed and confirmed", async () => {
  actions.saveRollCallEdits.mockResolvedValue({ ok: true });
  const user = setup({ rollCall: savedRollCall() });
  await user.click(screen.getByRole("button", { name: "Edit" }));

  await user.click(within(row("Ali")).getByRole("button", { name: "Absent" }));
  await user.click(within(row("Bora")).getByRole("button", { name: "Absent" }));
  expect(actions.setMark).not.toHaveBeenCalled();
  expect(pressedOn("Ali")).toEqual(["Absent"]);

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
  await user.click(within(row("Ali")).getByRole("button", { name: "Absent" }));

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(within(screen.getByRole("dialog", { name: "Discard unsaved changes?" })).getByRole("button", { name: "Keep editing" }));
  expect(pressedOn("Ali")).toEqual(["Absent"]);

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("button", { name: "Discard changes" }));
  expect(screen.queryByRole("button", { name: "Present" })).toBeNull();
  expect(actions.saveRollCallEdits).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Edit" }));
  expect(pressedOn("Ali")).toEqual([]);
});

test("a save someone else got to first names their students and offers to reload instead", async () => {
  actions.saveRollCallEdits.mockResolvedValue({ ok: false, conflicts: [{ rollCallId: 7, studentId: 2 }] });
  const user = setup({ rollCall: savedRollCall() });
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await user.click(within(row("Ali")).getByRole("button", { name: "Absent" }));
  await user.click(within(row("Bora")).getByRole("button", { name: "Absent" }));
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

test("a Roll call taker reading a saved Roll call gets no Edit", () => {
  setup({ rollCall: savedRollCall(), staff: false, readOnly: true });

  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Present" })).toBeNull();
});

test("each row's pinned marks are toggles that show the row's mark", () => {
  setup();
  const pressed = (name: string) =>
    within(row(name))
      .queryAllByRole("button", { pressed: true })
      .map((b) => b.getAttribute("aria-label"));

  expect(pressed("Ali")).toEqual([]);
  expect(pressed("Bora")).toEqual(["Present"]);
  expect(pressed("Cem")).toEqual([]);
  // The other-marks button opens the picker; it names the other mark the row holds.
  expect(within(row("Cem")).getByRole("button", { name: "Other marks: Sick. Tap to pick another." })).toBeTruthy();
  expect(within(row("Ali")).getByRole("button", { name: "Other marks: tap to pick one." })).toBeTruthy();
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
  { on: "Ali", press: "Present", markId: PRESENT.id },
  { on: "Ali", press: "Absent", markId: ABSENT.id },
  { on: "Bora", press: "Present", markId: null },
  { on: "Bora", press: "Absent", markId: ABSENT.id },
])("pressing $press on $on's row sets mark $markId", async ({ on, press, markId }) => {
  const user = setup();
  const studentId = { Ali: 1, Bora: 2, Cem: 3 }[on]!;

  await user.click(within(row(on)).getByRole("button", { name: press }));

  expect(actions.setMark).toHaveBeenCalledExactlyOnceWith(7, studentId, markId);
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

test("the other-marks button opens a picker of every active other mark; one tap sets it and closes", async () => {
  const OLD = { id: 5, key: null, name: "Old mark", code: "o", color: "#555555", retiredAt: "2026-01-01T00:00:00Z" } as const;
  const user = setup({ marks: [...marks, OLD] });

  await user.click(within(row("Ali")).getByRole("button", { name: "Other marks: tap to pick one." }));
  const picker = await screen.findByRole("dialog", { name: "Other marks for Ali Kaya" });
  const tiles = within(picker).getAllByRole("button", { pressed: false });
  expect(tiles).toEqual([within(picker).getByRole("button", { name: "Late" }), within(picker).getByRole("button", { name: "Sick" })]);
  expect(within(picker).getByRole<HTMLButtonElement>("button", { name: "Clear mark" }).disabled).toBe(true);

  await user.click(within(picker).getByRole("button", { name: "Sick" }));

  expect(actions.setMark).toHaveBeenCalledExactlyOnceWith(7, 1, SICK.id);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("the picker shows the row's other mark pressed and can clear it", async () => {
  const user = setup();

  await user.click(within(row("Cem")).getByRole("button", { name: "Other marks: Sick. Tap to pick another." }));
  const picker = await screen.findByRole("dialog", { name: "Other marks for Cem Kaya" });
  expect(within(picker).getByRole("button", { name: "Sick" }).getAttribute("aria-pressed")).toBe("true");

  await user.click(within(picker).getByRole("button", { name: "Clear mark" }));

  expect(actions.setMark).toHaveBeenCalledExactlyOnceWith(7, 3, null);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("a mark that can't reach the server says so and keeps the Roll call on screen", async () => {
  const user = setup();
  actions.setMark.mockRejectedValueOnce(new TypeError("Failed to fetch"));

  await user.click(within(row("Ali")).getByRole("button", { name: "Present" }));

  expect(await screen.findByText("Not saved. Check your connection and try again.")).toBeTruthy();
  // The mark wasn't saved, so it isn't shown as given; the other rows stay as they were.
  await waitFor(() => expect(pressedOn("Ali")).toEqual([]));
  expect(pressedOn("Bora")).toEqual(["Present"]);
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

test("a Roll call taker gets no delete and no date change", () => {
  setup({ staff: false });

  expect(screen.queryByRole("button", { name: "Delete roll call" })).toBeNull();
  expect(screen.queryByRole("button", { name: /02\/03\/2026/ })).toBeNull();
});

test("a read-only Roll call has no controls", () => {
  setup({ readOnly: true });

  expect(screen.queryAllByRole("button")).toEqual([]);
  expect(screen.queryByRole("combobox")).toBeNull();
});

test("a saved Roll call can be copied", async () => {
  const user = setup({ rollCall: rollCall({ titleId: 10, status: "saved", savedAt: "2026-03-02T09:00:00Z" }) });

  await user.click(screen.getByRole("button", { name: "Copy" }));

  expect(actions.copyRollCall).toHaveBeenCalledExactlyOnceWith(7);
});

async function openSheet(user: ReturnType<typeof userEvent.setup>, name: string) {
  const opener = within(row(name)).getByRole("button", { name: `Note and details: ${name} Kaya` });
  await user.click(opener);
  return { opener, sheet: await screen.findByRole("dialog", { name: `${name} Kaya` }) };
}

test.each([
  { press: "Absent", markId: ABSENT.id },
  { press: "Present", markId: null },
  { press: "Clear mark", markId: null },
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

test("closing the sheet returns focus to the row's note button", async () => {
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

test.each([
  { answer: "Pick a title", pushed: [], focus: "title" },
  { answer: "Leave anyway", pushed: [["/students"]], focus: null },
])("leaving an untitled Roll call asks first: $answer", async ({ answer, pushed, focus }) => {
  const user = setup();
  const link = document.body.appendChild(Object.assign(document.createElement("a"), { href: "/students", textContent: "Students" }));

  await user.click(link);
  const dialog = await screen.findByRole("dialog", { name: "No title selected" });
  await user.click(within(dialog).getByRole("button", { name: answer }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(router.push.mock.calls).toEqual(pushed);
  if (focus) await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Title" })));
  link.remove();
});

test("discarding from the leave question deletes the Roll call and goes where the link led", async () => {
  const user = setup();
  const link = document.body.appendChild(Object.assign(document.createElement("a"), { href: "/students", textContent: "Students" }));

  await user.click(link);
  const dialog = await screen.findByRole("dialog", { name: "No title selected" });
  await user.click(within(dialog).getByRole("button", { name: "Discard roll call" }));

  await waitFor(() => expect(actions.deleteRollCall).toHaveBeenCalledExactlyOnceWith(7, "/students"));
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

  await user.click(within(row("Ali")).getByRole("button", { name: "Present" }));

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

test("a read-only Roll call has no Next unmarked", () => {
  setup({ readOnly: true });
  expect(screen.queryByRole("button", { name: "Next unmarked" })).toBeNull();
});
