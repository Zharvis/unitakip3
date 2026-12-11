import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { AppShell, ShellSessionSync, useShellSearch, type SearchStudent } from "@/components/app-shell";

const push = vi.fn();
const { collapse, layout } = vi.hoisted(() => ({ collapse: vi.fn(), layout: { md: true, xl: true } }));

vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => "/board" };
});
vi.mock("@/lib/device", async (original) => {
  const device = await original<typeof import("@/lib/device")>();
  const matches = (query: string) => (query === device.BREAKPOINT.xl ? layout.xl : layout.md);
  return {
    ...device,
    matchesMedia: matches,
    useMediaQuery: matches,
    storedBoolean: () => ({ write: collapse }),
    useStoredBoolean: () => false,
  };
});

const STUDENTS: SearchStudent[] = [
  { id: 1, publicId: "s-kaan", name: "Kaan Arslan" },
  { id: 2, publicId: "s-arda", name: "Arda Yıldız" },
  { id: 3, publicId: "s-ayse", name: "Ayşe Kara" },
];

function Board({ onEnter }: { onEnter: () => void }) {
  const { registerSubmit } = useShellSearch();
  useEffect(() => registerSubmit(onEnter), [registerSubmit, onEnter]);
  return null;
}

function setup({ searchHref = "/elsewhere", onEnter }: { searchHref?: string; onEnter?: () => void } = {}) {
  render(
    <AppShell
      shell="staff"
      landing="/board"
      searchHref={searchHref}
      modules={[]}
      sessionBridge={<ShellSessionSync counts={{}} isAdmin={false} pendingUsers={0} unread={0} students={STUDENTS} />}
      bell={null}
      account={null}
      footer={<a href="#legal">Privacy</a>}
    >
      {onEnter && <Board onEnter={onEnter} />}
    </AppShell>,
  );
  const search = screen.getByRole<HTMLInputElement>("combobox", { name: "Search student" });
  return { user: userEvent.setup(), search };
}

const suggested = () => screen.queryAllByRole("option").map((o) => o.textContent);

beforeEach(() => {
  push.mockClear();
  collapse.mockClear();
  layout.md = true;
  layout.xl = true;
});

test("typing suggests the likely students, best first, and Enter opens the highlighted one", async () => {
  const { user, search } = setup();

  await user.type(search, "ar");
  await waitFor(() => expect(suggested()).toEqual(["Arda Yıldız", "Kaan Arslan", "Ayşe Kara"]));

  await user.keyboard("{ArrowDown}{Enter}");
  expect(push).toHaveBeenCalledExactlyOnceWith("/students/s-kaan");
  await waitFor(() => expect(suggested()).toEqual([]));
});

test("Enter right after typing opens the first suggestion", async () => {
  const { user, search } = setup();

  await user.type(search, "ays");
  await screen.findByRole("option", { name: "Ayşe Kara" });
  await user.keyboard("{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/students/s-ayse");
});

test("a click on a suggestion opens that student and leaves the typed text", async () => {
  const { user, search } = setup();

  await user.type(search, "ar");
  await user.click(await screen.findByRole("option", { name: "Kaan Arslan" }));

  expect(push).toHaveBeenCalledExactlyOnceWith("/students/s-kaan");
  expect(search.value).toBe("ar");
});

test("after Tab filled a name in, Enter still opens that student", async () => {
  const { user, search } = setup();

  await user.type(search, "ard");
  await screen.findByRole("option", { name: "Arda Yıldız" });
  await user.tab();
  await user.keyboard("{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/students/s-arda");
});

test("Tab fills the highlighted name in and keeps focus; once filled, Tab moves on", async () => {
  const { user, search } = setup();

  await user.type(search, "ard");
  await screen.findByRole("option", { name: "Arda Yıldız" });
  await user.tab();
  expect(search.value).toBe("Arda Yıldız");
  expect(document.activeElement).toBe(search);

  await user.tab();
  expect(document.activeElement).not.toBe(search);
  expect(push).not.toHaveBeenCalled();
});

test("Escape closes the suggestions first, then clears the field", async () => {
  const { user, search } = setup();

  await user.type(search, "ar");
  await screen.findAllByRole("option");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(suggested()).toEqual([]));
  expect(search.value).toBe("ar");

  await user.keyboard("{Escape}");
  expect(search.value).toBe("");
});

test("the clear button empties the field and hands focus back to it", async () => {
  const { user, search } = setup();
  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();

  await user.type(search, "zz");
  await user.click(screen.getByRole("button", { name: "Clear search" }));

  expect(search.value).toBe("");
  expect(document.activeElement).toBe(search);
});

test("Enter with nothing suggested takes the query to the search page", async () => {
  const { user, search } = setup();

  await user.type(search, "zz{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/elsewhere");
});

test("on the search page, Enter with nothing suggested runs the page's own submit", async () => {
  const onEnter = vi.fn();
  const { user, search } = setup({ searchHref: "/board", onEnter });

  await user.type(search, "zz{Enter}");

  expect(onEnter).toHaveBeenCalledTimes(1);
  expect(push).not.toHaveBeenCalled();
});

test("the app switcher opens a named popover of apps; Escape closes it and returns focus", async () => {
  const { user } = setup();
  const opener = document.querySelector<HTMLElement>('[data-tour="apps-top"] button')!;
  expect(opener.getAttribute("aria-label")).toBe("Sections");

  await user.click(opener);
  const popover = await screen.findByRole("dialog", { name: "Sections" });
  expect(within(popover).getByRole("link", { name: "History" }).getAttribute("href")).toBe("/history");

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(opener);
});

test("on a phone, the dock's switcher opens a bottom sheet with the apps and the legal links", async () => {
  layout.md = false;
  layout.xl = false;
  const { user } = setup();
  const opener = document.querySelector<HTMLElement>('[data-tour="apps-dock"]')!;
  expect(opener.getAttribute("aria-label")).toBe("Sections");

  await user.click(opener);
  const sheet = await screen.findByRole("dialog", { name: "Sections" });
  expect(within(sheet).getByRole("link", { name: "History" })).toBeTruthy();
  expect(within(sheet).getByRole("link", { name: "Privacy" })).toBeTruthy();

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(opener);
});

test("below the wide layout, the menu button opens the sidebar as a drawer; its close button returns focus", async () => {
  layout.xl = false;
  const { user } = setup();
  const menu = screen.getByRole("button", { name: "Menu" });
  expect(menu.getAttribute("aria-expanded")).toBe("false");

  await user.click(menu);
  const drawer = await screen.findByRole("dialog", { name: "Sections" });
  expect(menu.getAttribute("aria-expanded")).toBe("true");
  expect(within(drawer).getByRole("link", { name: "Privacy" })).toBeTruthy();
  expect(collapse).not.toHaveBeenCalled();

  await user.click(within(drawer).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(menu);
});

test("in the wide layout, the menu button folds the docked sidebar instead of opening a drawer", async () => {
  const { user } = setup();

  await user.click(screen.getByRole("button", { name: "Menu" }));

  expect(collapse).toHaveBeenCalledExactlyOnceWith(true);
  expect(screen.queryByRole("dialog")).toBeNull();
});
