import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { InboxView } from "@/components/inbox-view";

const actions = vi.hoisted(() => ({ markAllRead: vi.fn(), markRead: vi.fn(), markUnread: vi.fn(), markSeen: vi.fn() }));

vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/i18n/client", () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, unknown>) => (values?.n === undefined ? key : `${key}:${values.n}`),
    f: { dateTime: (d: string) => d },
  }),
}));
vi.mock("@/app/[lang]/inbox-actions", () => ({
  markAllReadAction: actions.markAllRead,
  markReadAction: actions.markRead,
  markUnreadAction: actions.markUnread,
  markAnnouncementsSeenAction: actions.markSeen,
}));

const NOW = "2026-01-01T10:05:00Z";

const item = (id: number, over: { isRead?: boolean; isSettled?: boolean; isAnnouncement?: boolean; createdAt?: string }) => ({
  id,
  title: `Item ${id}`,
  link: `/somewhere/${id}`,
  createdAt: "2026-01-01T10:00:00Z",
  isRead: false,
  isSettled: false,
  isAnnouncement: false,
  ...over,
});

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset().mockResolvedValue(undefined);
});

const view = (unreadTotal: number, items = [item(1, {}), item(2, { isRead: true }), item(3, { isSettled: true })]) =>
  render(<InboxView basePath="/inbox" filter="all" page={1} hasNext={false} unreadTotal={unreadTotal} items={items} now={NOW} />);

test("each open item has one named toggle; a handled item has none", () => {
  view(1);

  const rows = screen.getAllByRole("listitem").map((row) => row.querySelector("button")?.getAttribute("aria-label") ?? null);
  expect(rows).toEqual(["inbox.markRead", "inbox.markUnread", null]);
});

test.each([
  { name: "inbox.markRead", action: "markRead" as const, id: 1 },
  { name: "inbox.markUnread", action: "markUnread" as const, id: 2 },
])("$name runs its action for that item", async ({ name, action, id }) => {
  const user = userEvent.setup();
  view(1);

  await user.click(screen.getByRole("button", { name }));

  await waitFor(() => expect(actions[action]).toHaveBeenCalledExactlyOnceWith(id));
});

test.each([
  { unreadTotal: 2, disabled: false, calls: 1 },
  { unreadTotal: 0, disabled: true, calls: 0 },
])("Mark all read with $unreadTotal unread: disabled=$disabled", async ({ unreadTotal, disabled, calls }) => {
  const user = userEvent.setup();
  view(unreadTotal);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "inbox.markAllRead" });
  expect(button.disabled).toBe(disabled);

  await user.click(button);

  await waitFor(() => expect(actions.markAllRead).toHaveBeenCalledTimes(calls));
});

test("a failed action shows its error", async () => {
  const user = userEvent.setup();
  actions.markAllRead.mockResolvedValue({ error: { key: "errors.generic" } });
  view(2);

  await user.click(screen.getByRole("button", { name: "inbox.markAllRead" }));

  await screen.findByText("errors.generic");
});

test("a handled item says so, unless it is an announcement's", () => {
  view(0, [item(1, { isSettled: true }), item(2, { isSettled: true, isAnnouncement: true })]);

  expect(screen.getAllByRole("listitem").map((row) => row.textContent?.includes("inbox.handled"))).toEqual([true, false]);
});

test("each item says how long ago it came", () => {
  view(0, [item(1, { createdAt: new Date(Date.now() - 5 * 60_000 - 40_000).toISOString() })]);

  expect(screen.getByRole("listitem").querySelector("time")?.textContent).toBe("common.ago.minutes:5");
});

test.each([
  { seen: [7, 8], unreadTotal: 1, calls: [[[7, 8]]] },
  { seen: [7], unreadTotal: 0, calls: [] },
  { seen: [], unreadTotal: 3, calls: [] },
])("the pinned announcements $seen count as read when anything is unread ($unreadTotal)", async ({ seen, unreadTotal, calls }) => {
  render(
    <InboxView basePath="/inbox" filter="all" page={1} hasNext={false} unreadTotal={unreadTotal} items={[]} now={NOW} seenAnnouncements={seen} />,
  );

  await waitFor(() => expect(actions.markSeen.mock.calls).toEqual(calls));
});
