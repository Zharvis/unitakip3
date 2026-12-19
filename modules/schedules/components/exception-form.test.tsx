import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import type { ActiveStudent } from "@/lib/students";
import { AddExceptionButton } from "@/modules/schedules/components/exception-dialog";
import { EditableException, ExceptionForm } from "@/modules/schedules/components/exception-form";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const sent: Record<string, FormDataEntryValue>[] = [];
const save = vi.fn(async (_: ActionState, form: FormData): Promise<ActionState> => {
  sent.push(Object.fromEntries(form));
  return { ok: true };
});
vi.mock("@/app/[lang]/(staff)/(schedules)/exceptions/actions", () => ({
  addException: (prev: ActionState, form: FormData) => save(prev, form),
  editException: (prev: ActionState, form: FormData) => save(prev, form),
  deleteException: (prev: ActionState, form: FormData) => save(prev, form),
}));

beforeEach(() => {
  sent.length = 0;
  save.mockClear();
});

const locations = [
  { id: 4, name: "Facility" },
  { id: 7, name: "Doctor" },
];
const times = { startsAt: "2026-03-02T08:00", endsAt: "2026-03-02T10:30" };

test.each<[string, number | undefined, string | null, string]>([
  ["the first location when none is given", undefined, null, "4"],
  ["the given location", 7, null, "7"],
  ["a location picked from the list", 4, "Doctor", "7"],
])("the exception form submits its fields, with %s", async (_, locationId, pick, submitted) => {
  const user = userEvent.setup();
  render(<ExceptionForm action={save} locations={locations} initial={{ ...times, locationId }} hidden={{ student_id: 9 }} />);

  const location = screen.getByRole("combobox", { name: "Location" });
  expect(location.textContent).toBe(locationId === 7 ? "Doctor" : "Facility");
  if (pick) {
    await user.click(location);
    await user.click(await screen.findByRole("option", { name: pick }));
  }
  await user.type(screen.getByRole("textbox", { name: "Title" }), "Dentist");
  await user.type(screen.getByRole("textbox", { name: "Note" }), "back by noon");
  await user.click(screen.getByRole("button", { name: "Add" }));

  await waitFor(() => expect(sent.length).toBe(1));
  expect(sent[0]).toEqual({
    student_id: "9",
    starts_at: "2026-03-02T08:00",
    ends_at: "2026-03-02T10:30",
    location_id: submitted,
    title: "Dentist",
    note: "back by noon",
  });
});

test("the from and to fields are each a named group of a date and a time", () => {
  render(<ExceptionForm action={save} locations={locations} initial={times} />);

  const from = within(screen.getByRole("group", { name: "From" }));
  expect(from.getByRole<HTMLInputElement>("textbox", { name: "From date" }).value).toBe("02/03/2026");
  const time = from.getByRole("group", { name: "From time" });
  expect(within(time).getAllByRole<HTMLInputElement>("spinbutton").map((s) => s.value)).toEqual(["08", "00"]);
  const to = within(screen.getByRole("group", { name: "To" }));
  expect(to.getByRole("textbox", { name: "To date" })).toBeTruthy();
  expect(to.getByRole("group", { name: "To time" })).toBeTruthy();
});

test("Cancel calls back without saving", async () => {
  const user = userEvent.setup();
  const onCancel = vi.fn();
  render(<ExceptionForm action={save} locations={locations} initial={times} submit="save" onCancel={onCancel} />);

  await user.click(screen.getByRole("button", { name: "Cancel" }));

  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
});

test("a listed Exception opens its form with its values on Edit, and Cancel shows it as listed again", async () => {
  const user = userEvent.setup();
  render(
    <EditableException
      locations={locations}
      exception={{ id: 3, startsAt: "2026-03-02T08:00:00Z", endsAt: "2026-03-02T09:00:00Z", title: "Dentist", note: null, location: { id: 7 } }}
    >
      <span>listed</span>
    </EditableException>,
  );
  expect(screen.getByRole("button", { name: "Remove entry" })).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Edit entry" }));

  expect(screen.queryByText("listed")).toBeNull();
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Title" }).value).toBe("Dentist");
  expect(screen.getByRole("combobox", { name: "Location" }).textContent).toBe("Doctor");

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByText("listed")).toBeTruthy();
});

const student = (id: number, firstName: string, lastName: string) => ({ id, firstName, lastName }) as ActiveStudent;

test("the overview's dialog asks for the student first: required, by name, and submitted by id", async () => {
  const user = userEvent.setup();
  render(
    <AddExceptionButton
      target={{ kind: "pick", students: [student(2, "Zoe", "Young"), student(5, "Ada", "Berg")] }}
      locations={locations}
      initial={() => times}
    />,
  );

  await user.click(screen.getByRole("button", { name: "Add one-off entry" }));
  const dialog = await screen.findByRole("dialog");
  const picker = within(dialog).getByRole("combobox", { name: "Student" });
  await waitFor(() => expect(document.activeElement).toBe(picker));
  expect(dialog.querySelector<HTMLTextAreaElement | HTMLInputElement>("[name=student_id]")?.required).toBe(true);

  await user.click(picker);
  const options = await screen.findAllByRole("option");
  expect(options.map((o) => o.textContent)).toEqual(["Ada Berg", "Zoe Young"]);
  await user.click(options[0]);
  await user.type(within(dialog).getByRole("textbox", { name: "Title" }), "Dentist");
  await user.click(within(dialog).getByRole("button", { name: "Add" }));

  await waitFor(() => expect(sent.length).toBe(1));
  expect(sent[0]).toMatchObject({ student_id: "5", location_id: "4", title: "Dentist", starts_at: "2026-03-02T08:00" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("for one Student the dialog is named for them and sends their id", async () => {
  const user = userEvent.setup();
  render(<AddExceptionButton target={{ kind: "student", studentId: 9, name: "Ada Berg" }} locations={locations} initial={times} />);

  await user.click(screen.getByRole("button", { name: "Add one-off entry" }));
  const dialog = await screen.findByRole("dialog", { name: /Ada Berg/ });
  expect(within(dialog).queryByRole("combobox", { name: "Student" })).toBeNull();
  await user.type(within(dialog).getByRole("textbox", { name: "Title" }), "Dentist");
  await user.click(within(dialog).getByRole("button", { name: "Add" }));

  await waitFor(() => expect(sent.length).toBe(1));
  expect(sent[0]).toMatchObject({ student_id: "9" });
});

test("without starting times the dialog starts at the moment it opens, not at a fixed hour", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    // 20:37 in Berlin: the evening, long after the old fixed 09:00.
    vi.setSystemTime(new Date("2026-12-18T19:37:00Z"));
    const user = userEvent.setup();
    render(<AddExceptionButton target={{ kind: "student", studentId: 9, name: "Ada Berg" }} locations={locations} />);

    await user.click(screen.getByRole("button", { name: "Add one-off entry" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Title" }), "Dentist");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));

    await waitFor(() => expect(sent.length).toBe(1));
    expect(sent[0]).toMatchObject({ starts_at: "2026-12-18T20:30", ends_at: "2026-12-18T21:30" });
  } finally {
    vi.useRealTimers();
  }
});
