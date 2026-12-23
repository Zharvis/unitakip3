import { render as renderInPage, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import type { AnnouncementGroupRef, AnnouncementView } from "@/lib/announcements";
import { EditAnnouncementDialog, RemoveAnnouncementDialog } from "@/components/announcement-dialogs";
import { NewAnnouncementButton } from "@/components/new-announcement-button";
import { ToastHost } from "@/components/toast-host";

/** The inbox holds a ToastHost around its announcement controls, for their messages. */
const render = (ui: React.ReactElement) => renderInPage(<ToastHost>{ui}</ToastHost>);

vi.mock("@/lib/i18n/client", () => {
  const t = Object.assign((key: string) => key, {
    message: (m: { key: string }) => m.key,
  });
  return { useI18n: () => ({ t, f: { compare: (a: string, b: string) => a.localeCompare(b) } }) };
});
vi.mock("@/components/announcement-show-until-field", () => ({
  AnnouncementShowUntilField: ({ defaultValue = "" }: { defaultValue?: string }) => (
    <input type="hidden" name="show_until" value={defaultValue} />
  ),
}));
vi.mock("@/lib/notifications", () => ({ notifyNotificationsChanged: vi.fn() }));

const groups: AnnouncementGroupRef[] = [
  { id: 2, name: "Year 6", color: null, kind: "group" },
  { id: 1, name: "Year 5", color: null, kind: "group" },
  { id: 9, name: "Chess", color: null, kind: "club" },
];

function recorder(result: ActionState = { ok: true }) {
  const sent: Record<string, FormDataEntryValue>[] = [];
  const action = vi.fn(async (_: ActionState, form: FormData) => {
    sent.push(Object.fromEntries(form));
    return result;
  });
  return { action, sent };
}

async function compose(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "announcements.new" }));
  await screen.findByRole("dialog", { name: "announcements.composeTitle" });
  const title = screen.getByRole("textbox", { name: "announcements.titleLabel" });
  await waitFor(() => expect(document.activeElement).toBe(title));
  await user.keyboard("Trip");
  await user.type(screen.getByRole("textbox", { name: "announcements.bodyLabel" }), "Friday.");
}

test("a new announcement goes to everyone unless another audience is chosen", async () => {
  const user = userEvent.setup();
  const { action, sent } = recorder();
  render(<NewAnnouncementButton groups={groups} onCreate={action} />);

  await compose(user);
  expect(screen.getByRole("combobox", { name: "announcements.audienceLabel" }).textContent).toBe("announcements.audience.everyone");
  expect(screen.queryByRole("combobox", { name: "announcements.groupLabel" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "announcements.post" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent).toEqual([{ title: "Trip", body: "Friday.", audience_type: "everyone", show_until: "" }]);
  expect(await screen.findByText("announcements.posted")).toBeTruthy();
});

test("the Group audience asks for a group, listed by kind and name, and sends its id", async () => {
  const user = userEvent.setup();
  const { action, sent } = recorder();
  render(<NewAnnouncementButton groups={groups} onCreate={action} />);

  await compose(user);
  await user.click(screen.getByRole("combobox", { name: "announcements.audienceLabel" }));
  await user.click(await screen.findByRole("option", { name: "announcements.audience.group" }));

  const group = await screen.findByRole("combobox", { name: "announcements.groupLabel" });
  expect(group.textContent).toBe("announcements.pickGroup");
  expect(group.getAttribute("aria-required")).toBe("true");
  await user.click(group);
  const options = await screen.findAllByRole("option");
  expect(options.map((o) => o.textContent)).toEqual(["Year 5", "Year 6", "Chess"]);
  expect(screen.getAllByRole("group").length).toBe(2);
  await user.click(screen.getByRole("option", { name: "Chess" }));
  await user.click(screen.getByRole("button", { name: "announcements.post" }));

  await waitFor(() => expect(sent).toEqual([{ title: "Trip", body: "Friday.", audience_type: "group", group_id: "9", show_until: "" }]));
});

test("only the Everyone audience is described as leaving out Guests", async () => {
  const user = userEvent.setup();
  render(<NewAnnouncementButton groups={groups} onCreate={recorder().action} />);
  const audience = (description: string) =>
    screen.findByRole("combobox", { name: "announcements.audienceLabel", description });

  await compose(user);
  await user.click(await audience("announcements.everyoneHint"));
  await user.click(await screen.findByRole("option", { name: "announcements.audience.all_students" }));

  await audience("");
  expect(screen.queryByText("announcements.everyoneHint")).toBeNull();
});

test("the Group audience without groups can't be posted, and Cancel sends nothing", async () => {
  const user = userEvent.setup();
  const { action } = recorder();
  render(<NewAnnouncementButton groups={[]} onCreate={action} />);

  await compose(user);
  await user.click(screen.getByRole("combobox", { name: "announcements.audienceLabel" }));
  await user.click(await screen.findByRole("option", { name: "announcements.audience.group" }));

  expect(await screen.findByText("announcements.noGroups")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "announcements.post" }).disabled).toBe(true);

  await user.click(screen.getByRole("button", { name: "common.cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(action).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "announcements.new" }));
});

const item: AnnouncementView = {
  id: 4,
  title: "Trip",
  body: "Friday.",
  audienceType: "everyone",
  group: null,
  showUntil: "2026-12-31",
  authorName: null,
  createdAt: "2026-12-01T08:00:00Z",
  updatedAt: "2026-12-01T08:00:00Z",
} as AnnouncementView;

test("the edit dialog starts from the announcement and saves its fields under its id", async () => {
  const user = userEvent.setup();
  const { action, sent } = recorder();
  const onClose = vi.fn();
  render(<EditAnnouncementDialog item={item} onEdit={action} onClose={onClose} />);

  await screen.findByRole("dialog", { name: "announcements.editTitle" });
  const title = screen.getByRole<HTMLInputElement>("textbox", { name: "announcements.titleLabel" });
  expect(title.value).toBe("Trip");
  await user.clear(title);
  await user.type(title, "Museum trip");
  await user.click(screen.getByRole("button", { name: "common.save" }));

  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(sent).toEqual([{ id: "4", title: "Museum trip", body: "Friday.", show_until: "2026-12-31" }]);
  expect(await screen.findByText("announcements.saved")).toBeTruthy();
});

test.each<[string, string, number]>([
  ["Cancel, which has the focus", "common.cancel", 0],
  ["the removing button", "announcements.removeAction", 1],
])("the remove dialog answered with %s", async (_, name, removed) => {
  const user = userEvent.setup();
  const { action, sent } = recorder();
  const onClose = vi.fn();
  render(<RemoveAnnouncementDialog item={item} onDelete={action} onClose={onClose} />);

  await screen.findByRole("dialog", { name: "announcements.removeTitle" });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "common.cancel" })));
  await user.click(screen.getByRole("button", { name }));

  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(sent).toEqual(removed ? [{ id: "4" }] : []);
  // Only a removal says so.
  await waitFor(() => expect(screen.queryAllByText("announcements.removed")).toHaveLength(removed));
});
