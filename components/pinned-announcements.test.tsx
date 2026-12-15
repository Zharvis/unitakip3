import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { AnnouncementView } from "@/lib/announcements";
import { PinnedAnnouncements } from "@/components/pinned-announcements";
import { hydrationErrors } from "@/test/hydrate";

vi.mock("@/lib/i18n/client", () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, unknown>) => (values?.title ? `${key}:${values.title}` : key),
    f: { dateTime: (d: string) => d, isoDate: (d: string) => d },
  }),
}));
vi.mock("@/components/announcement-dialogs", () => ({
  EditAnnouncementDialog: ({ item }: { item: AnnouncementView }) => <p>editing {item.title}</p>,
  RemoveAnnouncementDialog: ({ item }: { item: AnnouncementView }) => <p>removing {item.title}</p>,
}));
vi.mock("@/components/announcement-form-fields", () => ({ AnnouncementAudienceBadge: () => null }));

const announcement = (id: number): AnnouncementView => ({
  id,
  title: `News ${id}`,
  body: "Body",
  audienceType: "all" as AnnouncementView["audienceType"],
  group: null,
  showUntil: null,
  authorName: "Ada",
  createdAt: "2026-01-01T10:00:00Z",
  updatedAt: "2026-01-01T10:00:00Z",
});

test("a student dismisses one announcement by its named button", async () => {
  const user = userEvent.setup();
  const onDismiss = vi.fn(async () => null);
  render(<PinnedAnnouncements announcements={[announcement(1), announcement(2)]} showAllAudienceBadges={false} onDismiss={onDismiss} />);

  await user.click(screen.getByRole("button", { name: "announcements.dismissNamed:News 2" }));

  await waitFor(() => expect(onDismiss).toHaveBeenCalledExactlyOnceWith(2));
  expect(screen.queryByRole("button", { name: "announcements.edit" })).toBeNull();
});

test.each([
  { button: "announcements.edit", opens: "editing News 1" },
  { button: "announcements.remove", opens: "removing News 1" },
])("staff: $button opens its dialog for that announcement", async ({ button, opens }) => {
  const user = userEvent.setup();
  const action = vi.fn(async () => null);
  render(<PinnedAnnouncements announcements={[announcement(1)]} showAllAudienceBadges onEdit={action} onDelete={action} />);

  await user.click(screen.getByRole("button", { name: button }));

  expect(screen.getByText(opens)).toBeTruthy();
});

test("the server's markup hydrates without a mismatch, hints on the posted and edited times included", async () => {
  const edited = { ...announcement(1), updatedAt: "2026-01-02T10:00:00Z" };

  expect(await hydrationErrors(<PinnedAnnouncements announcements={[edited]} showAllAudienceBadges={false} />)).toEqual([]);
});
