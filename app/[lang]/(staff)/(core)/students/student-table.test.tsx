import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import type { BulkResult } from "./actions";
import { StudentTable, type StudentRow } from "./student-table";

const sent: [string, FormDataEntryValue][][] = [];
const { bulkUpdateStudents, restoreGroupMembers } = vi.hoisted(() => ({
  bulkUpdateStudents: vi.fn<(prev: ActionState, form: FormData) => Promise<BulkResult>>(),
  restoreGroupMembers: vi.fn<(groupId: number, studentIds: number[]) => Promise<ActionState>>(),
}));
vi.mock("./actions", () => ({ bulkUpdateStudents, restoreGroupMembers }));
vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const GROUPS = [
  { id: 1, publicId: "g-1", name: "Year 5", color: null, kind: "group" as const },
  { id: 2, publicId: "c-1", name: "Chess", color: null, kind: "club" as const },
];
const row = (id: number, name: string): StudentRow => ({ id, publicId: `s-${id}`, name, isActive: true, groups: [], badges: [] });
const ROWS = [row(1, "Ada Kaya"), row(2, "Bora Demir"), row(3, "Cem Arslan")];

function setup({ isAdmin = false } = {}) {
  render(
    <StudentTable
      sections={[{ group: null, students: ROWS }]}
      groups={GROUPS}
      groupPublicId={null}
      attention={null}
      attentionCounts={{ noGroup: 0, noAccount: 0 }}
      isAdmin={isAdmin}
    />,
  );
  // The stacked list for phones and the table are both in the page; CSS shows one of them.
  return { user: userEvent.setup(), table: within(screen.getByRole("table")) };
}

beforeEach(() => {
  sent.length = 0;
  bulkUpdateStudents.mockReset();
  restoreGroupMembers.mockReset();
  restoreGroupMembers.mockResolvedValue({ ok: true });
  bulkUpdateStudents.mockImplementation(async (_, form) => {
    sent.push([...form]);
    return { ok: true };
  });
});

test("select-all is mixed while some students are picked, and picks or clears everyone", async () => {
  const { user, table } = setup();
  const all = table.getByRole("checkbox", { name: "Select all students" });
  expect(all.getAttribute("aria-checked")).toBe("false");

  await user.click(table.getByRole("checkbox", { name: "Select Bora Demir" }));
  expect(all.getAttribute("aria-checked")).toBe("mixed");
  expect(screen.getByText("1 selected")).toBeTruthy();

  await user.click(all);
  expect(all.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText("3 selected")).toBeTruthy();

  await user.click(all);
  expect(all.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByRole("combobox", { name: "Group or club" })).toBeNull();
});

test.each([
  { button: "Add to group", pick: "Chess", op: "add_group", group: "2" },
  { button: "Remove from group", pick: "Year 5", op: "remove_group", group: "1" },
])("$button sends the picked students, the chosen Group and the operation", async ({ button, pick, op, group }) => {
  const { user, table } = setup();
  await user.click(table.getByRole("checkbox", { name: "Select Ada Kaya" }));
  await user.click(table.getByRole("checkbox", { name: "Select Cem Arslan" }));

  const picker = screen.getByRole("combobox", { name: "Group or club" });
  expect(picker.textContent).toBe("Choose a group or club…");
  await user.click(picker);
  await user.click(await screen.findByRole("option", { name: pick }));
  await user.click(screen.getByRole("button", { name: button }));

  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual([
    ["student_id", "1"],
    ["student_id", "3"],
    ["group_id", group],
    ["op", op],
  ]);
});

test("removing students from a Group says so in a toast whose Undo puts them back", async () => {
  const { user, table } = setup();
  bulkUpdateStudents.mockResolvedValueOnce({
    ok: true,
    undo: { groupId: 1, studentIds: [1, 3], notice: { key: "students.selection.removedFromGroup", values: { count: 2, group: "Year 5" } } },
  });
  await user.click(table.getByRole("checkbox", { name: "Select Ada Kaya" }));
  await user.click(table.getByRole("checkbox", { name: "Select Cem Arslan" }));
  await user.click(screen.getByRole("combobox", { name: "Group or club" }));
  await user.click(await screen.findByRole("option", { name: "Year 5" }));
  await user.click(screen.getByRole("button", { name: "Remove from group" }));

  expect(await screen.findByText("Removed 2 students from Year 5.")).toBeTruthy();
  expect(restoreGroupMembers).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Undo" }));
  expect(restoreGroupMembers).toHaveBeenCalledExactlyOnceWith(1, [1, 3]);
  expect(await screen.findByText("Undone")).toBeTruthy();
});

test.each([
  { isAdmin: true, shown: true },
  { isAdmin: false, shown: false },
])("marking students active or inactive is for admins: isAdmin $isAdmin", async ({ isAdmin, shown }) => {
  const { user, table } = setup({ isAdmin });
  await user.click(table.getByRole("checkbox", { name: "Select Ada Kaya" }));

  expect(screen.queryByRole("button", { name: "Mark inactive" }) !== null).toBe(shown);
});

test("Clear selection unpicks everyone", async () => {
  const { user, table } = setup();
  await user.click(table.getByRole("checkbox", { name: "Select Ada Kaya" }));

  await user.click(screen.getByRole("button", { name: "Clear selection" }));

  expect(table.getByRole("checkbox", { name: "Select Ada Kaya" }).getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByRole("button", { name: "Clear selection" })).toBeNull();
});

const names = (table: ReturnType<typeof within>) =>
  table.getAllByRole("rowheader").map((cell: HTMLElement) => within(cell).getByRole("link").textContent);

test("the search field narrows the list by full name as you type, ignoring case", async () => {
  const { user, table } = setup();

  await user.type(screen.getByRole("searchbox", { name: "Search students" }), "bora dem");
  expect(names(table)).toEqual(["Bora Demir"]);

  await user.clear(screen.getByRole("searchbox", { name: "Search students" }));
  await user.type(screen.getByRole("searchbox", { name: "Search students" }), "zzz");
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.getByText("No students match “zzz”.")).toBeTruthy();
});

test("select-all picks only the students the search shows", async () => {
  const { user, table } = setup();
  await user.type(screen.getByRole("searchbox", { name: "Search students" }), "a");
  await user.type(screen.getByRole("searchbox", { name: "Search students" }), "rs");

  await user.click(table.getByRole("checkbox", { name: "Select all students" }));
  expect(screen.getByText("1 selected")).toBeTruthy();
});

test("the name column sorts by name, ascending first, then descending", async () => {
  const { user, table } = setup();
  const header = table.getByRole("columnheader", { name: /Name/ });
  expect(header.getAttribute("aria-sort")).toBe("ascending");
  expect(names(table)).toEqual(["Ada Kaya", "Bora Demir", "Cem Arslan"]);

  await user.click(within(header).getByRole("button", { name: "Sort by name" }));
  expect(header.getAttribute("aria-sort")).toBe("descending");
  expect(names(table)).toEqual(["Cem Arslan", "Bora Demir", "Ada Kaya"]);

  await user.click(within(header).getByRole("button", { name: "Sort by name" }));
  expect(names(table)).toEqual(["Ada Kaya", "Bora Demir", "Cem Arslan"]);
});

test.each([
  { inactive: false, shown: false },
  { inactive: true, shown: true },
])("the status column shows only when inactive students are listed: $inactive", ({ inactive, shown }) => {
  const rows = inactive ? [...ROWS, { ...row(4, "Deniz Ak"), isActive: false }] : ROWS;
  render(
    <StudentTable
      sections={[{ group: null, students: rows }]}
      groups={GROUPS}
      groupPublicId={null}
      attention={null}
      attentionCounts={{ noGroup: 0, noAccount: 0 }}
      isAdmin={false}
    />,
  );
  const table = within(screen.getByRole("table"));
  expect(table.queryByRole("columnheader", { name: "Status" }) !== null).toBe(shown);
});
