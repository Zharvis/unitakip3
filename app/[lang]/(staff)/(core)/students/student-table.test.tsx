import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { StudentTable, type StudentRow } from "./student-table";

const sent: [string, FormDataEntryValue][][] = [];
const { bulkUpdateStudents } = vi.hoisted(() => ({
  bulkUpdateStudents: vi.fn<(prev: ActionState, form: FormData) => Promise<ActionState>>(),
}));
vi.mock("./actions", () => ({ bulkUpdateStudents }));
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
