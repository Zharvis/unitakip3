import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import type { GroupPlanArchive } from "@/modules/schedules/group-plan";
import { ActivateArchiveControl } from "./activate-archive-control";
import { ArchiveManageControls } from "./archive-manage-controls";
import { ArchivePlanControl } from "./archive-plan-control";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});
vi.mock("@/modules/schedules/components/archived-plans", () => ({ ArchivedPlansCard: () => null }));

type Call = { action: string; id: number; form: Record<string, FormDataEntryValue> };
const calls: Call[] = [];
const results: Record<string, ActionState> = {};
const act = (action: string) => async (id: number, _: ActionState, form: FormData): Promise<ActionState> => {
  calls.push({ action, id, form: Object.fromEntries(form) });
  return results[action] ?? { ok: true };
};
vi.mock("./plan-actions", () => ({
  archiveGroupPlan: (id: number, p: ActionState, f: FormData) => act("archive")(id, p, f),
  renameArchivedPlan: (id: number, p: ActionState, f: FormData) => act("rename")(id, p, f),
  deleteArchivedPlan: (id: number, p: ActionState, f: FormData) => act("delete")(id, p, f),
  activateArchivedPlan: (id: number, p: ActionState, f: FormData) => act("activate")(id, p, f),
}));

beforeEach(() => {
  calls.length = 0;
  for (const key of Object.keys(results)) delete results[key];
});

const archive = { id: 8, name: "Winter", archived_at: "2026-03-01T10:00:00Z", entry_count: 2, entries: [] } as unknown as GroupPlanArchive;

test("Rename opens an inline form on the plan's name with focus in it, and saving sends the new name and closes it", async () => {
  const user = userEvent.setup();
  render(<ArchiveManageControls archive={archive} />);
  const rename = screen.getByRole("button", { name: "Rename" });
  expect(rename.getAttribute("aria-expanded")).toBe("false");

  await user.click(rename);

  expect(rename.getAttribute("aria-expanded")).toBe("true");
  const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Name (optional)" });
  expect(name.value).toBe("Winter");
  expect(document.activeElement).toBe(name);
  expect(document.getElementById(name.getAttribute("aria-describedby")!)?.textContent).toBe(
    "Leave empty to use the archive date instead.",
  );
  expect(document.getElementById(rename.getAttribute("aria-controls")!)?.contains(name)).toBe(true);

  await user.clear(name);
  await user.type(name, "Exam week{Enter}");

  await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  expect(calls).toEqual([{ action: "rename", id: 8, form: { name: "Exam week" } }]);
  await waitFor(() => expect(document.activeElement).toBe(rename));
});

test.each<[string, (user: UserEvent) => Promise<void>]>([
  ["Escape", (user) => user.keyboard("{Escape}")],
  ["Cancel", (user) => user.click(screen.getByRole("button", { name: "Cancel" }))],
])("%s closes the rename form without saving and returns focus to Rename", async (_, dismiss) => {
  const user = userEvent.setup();
  render(<ArchiveManageControls archive={archive} />);
  const rename = screen.getByRole("button", { name: "Rename" });
  await user.click(rename);
  await user.type(screen.getByRole("textbox", { name: "Name (optional)" }), "x");

  await dismiss(user);

  expect(screen.queryByRole("textbox")).toBeNull();
  expect(calls).toEqual([]);
  await waitFor(() => expect(document.activeElement).toBe(rename));
});

test.each<[string, string, Call[]]>([
  ["Cancel", "Cancel", []],
  ["Delete permanently", "Delete permanently", [{ action: "delete", id: 8, form: {} }]],
])("Delete asks in a dialog that starts on Cancel; answered with %s", async (_, answer, expected) => {
  const user = userEvent.setup();
  render(<ArchiveManageControls archive={archive} />);
  const del = screen.getByRole("button", { name: "Delete" });

  await user.click(del);
  const dialog = await screen.findByRole("dialog", { name: "Delete archived plan" });
  expect(dialog.textContent).toContain("Permanently delete “Winter”");
  await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" })));

  await user.click(within(dialog).getByRole("button", { name: answer }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls).toEqual(expected);
  expect(document.activeElement).toBe(del);
});

test("Activate onto an empty active plan submits at once", async () => {
  const user = userEvent.setup();
  render(<ActivateArchiveControl archive={archive} hasActiveEntries={false} />);

  await user.click(screen.getByRole("button", { name: "Activate" }));

  await waitFor(() => expect(calls).toEqual([{ action: "activate", id: 8, form: {} }]));
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("Activate onto a plan with entries asks inline for the outgoing plan's name, then replaces it", async () => {
  const user = userEvent.setup();
  render(<ActivateArchiveControl archive={archive} hasActiveEntries />);
  const activate = screen.getByRole("button", { name: "Activate" });

  await user.click(activate);

  expect(activate.getAttribute("aria-expanded")).toBe("true");
  const name = screen.getByRole("textbox", { name: "Name for current active plan (optional)" });
  expect(document.activeElement).toBe(name);
  expect(calls).toEqual([]);

  await user.type(name, "Autumn");
  await user.click(screen.getByRole("button", { name: "Archive current & activate" }));

  await waitFor(() => expect(calls).toEqual([{ action: "activate", id: 8, form: { replace_active: "on", outgoing_name: "Autumn" } }]));
  await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
});

test("an immediate activation the server refuses (the active plan has entries now) opens the inline confirmation with the reason", async () => {
  const user = userEvent.setup();
  results.activate = { error: { key: "errors.activePlanHasEntries" } };
  render(<ActivateArchiveControl archive={archive} hasActiveEntries={false} />);

  await user.click(screen.getByRole("button", { name: "Activate" }));

  const name = await screen.findByRole("textbox", { name: "Name for current active plan (optional)" });
  await waitFor(() => expect(document.activeElement).toBe(name));
  expect(screen.getByRole("alert").textContent).not.toBe("");
  expect(screen.getByRole("button", { name: "Activate" }).getAttribute("aria-expanded")).toBe("true");
});

test("Archive plan opens a dialog with focus on the optional name, and sends it", async () => {
  const user = userEvent.setup();
  render(<ArchivePlanControl groupId={3} />);
  const open = screen.getByRole("button", { name: "Archive plan" });

  await user.click(open);
  const dialog = await screen.findByRole("dialog", { name: "Archive active plan" });
  const name = within(dialog).getByRole("textbox", { name: "Name (optional)" });
  await waitFor(() => expect(document.activeElement).toBe(name));

  await user.type(name, "Winter");
  await user.click(within(dialog).getByRole("button", { name: "Archive plan" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls).toEqual([{ action: "archive", id: 3, form: { name: "Winter" } }]);
  expect(document.activeElement).toBe(open);
});
