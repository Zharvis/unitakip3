import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  AppShell,
  SearchPaletteButton,
  ShellSessionSync,
  useNavSlotLayout,
  useShellSearch,
  type SearchGroupItem,
  type SearchIndex,
  type SearchStudent,
} from "@/components/app-shell";
import { roster } from "@/lib/roster";
import type { AdministrationCategory, ModuleManifest } from "@/lib/module-manifest";
import { Square } from "lucide-react";
import { usePageAction } from "@/components/page-actions";
import { tourStops } from "@/lib/onboarding-tour";

const push = vi.fn();
const { collapse, layout } = vi.hoisted(() => ({ collapse: vi.fn(), layout: { md: true, xl: true, path: "/board" } }));

vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => layout.path };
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
  { publicId: "s-kaan", firstName: "Kaan", lastName: "Arslan" },
  { publicId: "s-arda", firstName: "Arda", lastName: "Yıldız" },
  { publicId: "s-ayse", firstName: "Ayşe", lastName: "Kara" },
];

const ADMINISTRATION_CATEGORIES: AdministrationCategory[] = [
  { id: "general", label: "settings.general" },
  { id: "users", label: "admin.title", adminOnly: true },
];

const GROUPS: SearchGroupItem[] = [
  { publicId: "g-owls", name: "Owls", kind: "group" },
  { publicId: "c-chess", name: "Chess club", kind: "club" },
];

/** GET /api/search-index, as the palette fetches it when it opens. */
const fetchIndex = vi.fn<typeof fetch>();
const indexResponse = () => Response.json({ students: STUDENTS, groups: GROUPS } satisfies SearchIndex);

function Board({ onEnter }: { onEnter: () => void }) {
  const { registerSubmit } = useShellSearch();
  useEffect(() => registerSubmit(onEnter), [registerSubmit, onEnter]);
  return null;
}

function Action() {
  usePageAction({ key: "search", label: "Search students", icon: <Square />, order: 0, run: () => {} });
  return null;
}

// The Core never imports a Module (ADR 0004): these stand in for the real manifests.
const icon = <Square />;
const MODULES: ModuleManifest[] = [
  {
    id: "schedules",
    name: "nav.schedules",
    areaLabel: "nav.board",
    icon,
    prefixes: ["/board", "/exceptions", "/submissions", "/me/week"],
    sections: {
      staff: [
        { href: "/board", label: "nav.board", icon },
        { href: "/exceptions", label: "nav.exceptions", icon },
        { href: "/submissions", label: "nav.uniPlans", icon },
      ],
      student: [
        { href: "/me/week", label: "nav.myWeek", icon },
        { href: "/me/week/uni-plan", label: "nav.uniPlan", icon, nested: true },
      ],
    },
  },
  {
    id: "attendance",
    name: "attendance.name",
    areaLabel: "attendance.nav.rollCalls",
    icon,
    prefixes: ["/attendance", "/me/attendance"],
    sections: {
      staff: [
        { href: "/attendance", label: "attendance.nav.rollCalls", icon },
        { href: "/attendance/report", label: "attendance.nav.report", icon },
      ],
      student: [{ href: "/me/attendance", label: "attendance.nav.myAttendance", icon }],
    },
  },
  {
    id: "duties",
    name: "duties.name",
    areaLabel: "duties.name",
    icon,
    prefixes: ["/duties", "/me/duties"],
    sections: {
      staff: [
        { href: "/duties", label: "duties.nav.active", icon },
        { href: "/duties/draft", label: "duties.nav.draft", icon },
        { href: "/duties/archive", label: "duties.nav.archive", icon },
      ],
      student: [{ href: "/me/duties", label: "duties.nav.myDuties", icon }],
    },
    searchPages: [
      { href: "/duties", label: "duties.nav.dutyPlan" },
      { href: "/administration/duties#types", label: "duties.settings.types" },
    ],
  },
];

function shell({
  searchHref = "/elsewhere",
  onEnter,
  counts = {},
  isAdmin = false,
  pendingUsers = 0,
  unread = 0,
  facilityName,
  kind = "staff",
  bell = <span>bell slot</span>,
  account = <span>account slot</span>,
  withAction = false,
}: {
  kind?: "staff" | "student";
  bell?: React.ReactNode;
  account?: React.ReactNode;
  unread?: number;
  facilityName?: string | null;
  searchHref?: string;
  onEnter?: () => void;
  counts?: React.ComponentProps<typeof ShellSessionSync>["counts"];
  isAdmin?: boolean;
  pendingUsers?: number;
  withAction?: boolean;
} = {}) {
  return (
    <AppShell
      shell={kind}
      landing={kind === "staff" ? "/home" : "/me"}
      searchHref={kind === "staff" ? searchHref : undefined}
      modules={MODULES}
      roster={kind === "staff" ? roster : undefined}
      sessionBridge={
        <ShellSessionSync
          counts={counts}
          isAdmin={isAdmin}
          pendingUsers={pendingUsers}
          unread={unread}
          facilityName={facilityName}
          administration={ADMINISTRATION_CATEGORIES.filter((c) => isAdmin || !c.adminOnly)}
        />
      }
      bell={bell}
      account={account}
    >
      {onEnter && <Board onEnter={onEnter} />}
      {withAction && <Action />}
    </AppShell>
  );
}

/** The search is in the phone's Home header: tap its icon to open the field. */
async function setup(opts: Parameters<typeof shell>[0] = {}) {
  layout.path = "/home";
  layout.md = false;
  layout.xl = false;
  const { rerender } = render(shell(opts));
  const user = userEvent.setup();
  const open = async () => {
    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "Search" }));
    return screen.getByRole<HTMLInputElement>("combobox", { name: "Search" });
  };
  return { user, search: await open(), open, rerender };
}

const suggested = () => screen.queryAllByRole("option").map((o) => o.textContent);

beforeEach(() => {
  push.mockClear();
  collapse.mockClear();
  layout.md = true;
  layout.xl = true;
  layout.path = "/board";
  localStorage.clear();
  fetchIndex.mockReset();
  fetchIndex.mockImplementation(async () => indexResponse());
  vi.stubGlobal("fetch", fetchIndex);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("typing suggests the likely students, best first, and Enter opens the highlighted one", async () => {
  const { user, search } = await setup();

  await user.type(search, "ar");
  await waitFor(() => expect(suggested()).toEqual(["Arda Yıldız", "Kaan Arslan", "Ayşe Kara", "Archive", "Live board"]));

  await user.keyboard("{ArrowDown}{Enter}");
  expect(push).toHaveBeenCalledExactlyOnceWith("/students/s-kaan");
  await waitFor(() => expect(suggested()).toEqual([]));
});

test("Enter right after typing opens the first suggestion", async () => {
  const { user, search } = await setup();

  await user.type(search, "ays");
  await screen.findByRole("option", { name: "Ayşe Kara" });
  await user.keyboard("{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/students/s-ayse");
});

test("a click on a suggestion opens that student and leaves the typed text", async () => {
  const { user, search } = await setup();

  await user.type(search, "ar");
  await user.click(await screen.findByRole("option", { name: "Kaan Arslan" }));

  expect(push).toHaveBeenCalledExactlyOnceWith("/students/s-kaan");
  expect(search.value).toBe("ar");
});

test("after Tab filled a name in, Enter still opens that student", async () => {
  const { user, search } = await setup();

  await user.type(search, "ard");
  await screen.findByRole("option", { name: "Arda Yıldız" });
  await user.tab();
  await user.keyboard("{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/students/s-arda");
});

test("Tab fills the highlighted name in and keeps focus; once filled, Tab moves on", async () => {
  const { user, search } = await setup();

  await user.type(search, "ard");
  await screen.findByRole("option", { name: "Arda Yıldız" });
  await user.tab();
  expect(search.value).toBe("Arda Yıldız");
  expect(document.activeElement).toBe(search);

  await user.tab();
  expect(document.activeElement).not.toBe(search);
  expect(push).not.toHaveBeenCalled();
});

test("a page title is never completed into: Tab leaves what was typed and moves on", async () => {
  const { user, search } = await setup();

  await user.type(search, "liv");
  await screen.findByRole("option", { name: "Live board" });
  await user.tab();

  expect(search.value).toBe("liv");
  expect(document.activeElement).not.toBe(search);
  expect(push).not.toHaveBeenCalled();
});

test("the clear button empties the field and hands focus back to it", async () => {
  const { user, search } = await setup();
  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();

  await user.type(search, "zz");
  await user.click(screen.getByRole("button", { name: "Clear search" }));

  expect(search.value).toBe("");
  expect(document.activeElement).toBe(search);
});

test("on the search page, Enter with nothing suggested runs the page's own submit", async () => {
  const onEnter = vi.fn();
  const { user, search } = await setup({ searchHref: "/board", onEnter });

  await user.type(search, "zz{Enter}");

  expect(onEnter).toHaveBeenCalledTimes(1);
  expect(push).not.toHaveBeenCalled();
});

function QueryProbe() {
  const { query, setQuery } = useShellSearch();
  return (
    <>
      <output data-testid="query">{query}</output>
      <button onClick={() => setQuery("ayse")}>fill</button>
    </>
  );
}

test("the search text stays on the search page and is dropped on any other page", async () => {
  layout.path = "/home";
  const withProbe = () => (
    <AppShell shell="staff" landing="/home" searchHref="/board" modules={[]} bell={null} account={null}>
      <QueryProbe />
    </AppShell>
  );
  const { rerender } = render(withProbe());
  await userEvent.click(screen.getByRole("button", { name: "fill" }));
  expect(screen.getByTestId("query").textContent).toBe("ayse");

  layout.path = "/board";
  rerender(withProbe());
  expect(screen.getByTestId("query").textContent).toBe("ayse");

  layout.path = "/exceptions";
  rerender(withProbe());
  await waitFor(() => expect(screen.getByTestId("query").textContent).toBe(""));
});

// Which pages are found, and by which names, is searchEntries' (components/shell-search-entries.test.ts):
// these check the shell hands it the Modules' search pages and the session's Administration.
test("search finds a Module's other name for one of its pages", async () => {
  const { user, search } = await setup();

  await user.type(search, "duty plan");
  await user.click(await screen.findByRole("option", { name: "Duties" }));

  expect(push).toHaveBeenCalledExactlyOnceWith("/duties");
});

test("typing finds Groups and Clubs, grouped by kind, and Enter opens the highlighted one", async () => {
  const { user, search } = await setup();

  await user.type(search, "l");
  await waitFor(() =>
    expect(screen.getAllByRole("group").map((g) => g.textContent)).toEqual(
      expect.arrayContaining(["GroupsOwls", "ClubsChess club"]),
    ),
  );
  await user.clear(search);
  await user.type(search, "chess{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/clubs/c-chess");
});

test("an admin finds Users, one of the session's Administration categories", async () => {
  const { user, search } = await setup({ isAdmin: true });
  await user.type(search, "users{Enter}");
  expect(push).toHaveBeenCalledExactlyOnceWith("/administration/users");
});

test("a query nothing matches says so, and Enter still takes it to the search page", async () => {
  const { user, search } = await setup();

  await user.type(search, "zzz");
  expect(await screen.findByText("No results for “zzz”.")).toBeTruthy();
  await user.keyboard("{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/elsewhere");
});

test("an empty field suggests pages, and lists what was opened last above them", async () => {
  const first = await setup();
  expect(screen.getAllByRole("group").map((g) => g.firstChild?.textContent)).toEqual(["Suggested pages"]);
  expect(suggested()).toHaveLength(5);
  await first.user.type(first.search, "kaan");
  await first.user.click(await screen.findByRole("option", { name: "Kaan Arslan" }));
  cleanup();

  await setup();
  await waitFor(() =>
    expect(screen.getAllByRole("group").map((g) => g.firstChild?.textContent)).toEqual([
      "Recently opened",
      "Suggested pages",
    ]),
  );
  expect(suggested()[0]).toBe("Kaan Arslan");
});

test("Escape closes the results, then clears the field, then closes the palette", async () => {
  const { user, search } = await setup();

  await user.type(search, "ar");
  await screen.findAllByRole("option");
  await user.keyboard("{Escape}");
  await user.keyboard("{Escape}");
  expect(search.value).toBe("");
  expect(screen.getByRole("dialog")).toBeTruthy();

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

const LOADING = "Loading students, groups and clubs…";
const FAILED = "Couldn't load students, groups and clubs. Close and reopen search to try again.";

test("the Students and Groups load when the palette opens, not with the page; pages are found meanwhile", async () => {
  let answer: (res: Response) => void = () => {};
  fetchIndex.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  layout.path = "/home";
  layout.md = false;
  layout.xl = false;
  render(shell());
  expect(fetchIndex).not.toHaveBeenCalled();

  const user = userEvent.setup();
  await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "Search" }));
  expect(fetchIndex).toHaveBeenCalledExactlyOnceWith("/api/search-index", expect.objectContaining({ cache: "no-store" }));
  await user.type(screen.getByRole("combobox", { name: "Search" }), "ar");
  await waitFor(() => expect(suggested()).toEqual(["Archive", "Live board"]));
  expect(screen.getByText(LOADING)).toBeTruthy();

  answer(indexResponse());
  await waitFor(() => expect(suggested()).toEqual(["Arda Yıldız", "Kaan Arslan", "Ayşe Kara", "Archive", "Live board"]));
  expect(screen.queryByText(LOADING)).toBeNull();
  expect(fetchIndex).toHaveBeenCalledTimes(1);
});

/** Escape out of the palette: the results, then the text, then the palette. */
async function closePalette(user: ReturnType<typeof userEvent.setup>) {
  await user.keyboard("{Escape}{Escape}{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

test("opening the palette again reuses the index, until the server renders the shell anew", async () => {
  const { user, search, open, rerender } = await setup();
  await user.type(search, "kaan");
  await screen.findByRole("option", { name: "Kaan Arslan" });
  await closePalette(user);

  await user.type(await open(), "kaan");
  expect(await screen.findByRole("option", { name: "Kaan Arslan" })).toBeTruthy();
  expect(fetchIndex).toHaveBeenCalledTimes(1);
  await closePalette(user);

  // A Server Action or router.refresh() renders the shell's session again: the next open reloads.
  rerender(shell({ unread: 1 }));
  await open();
  expect(fetchIndex).toHaveBeenCalledTimes(2);
});

test("a failed load says so and keeps the pages; opening the palette again retries", async () => {
  fetchIndex.mockImplementation(async () => new Response(null, { status: 500 }));
  const { user, search, open } = await setup();

  await user.type(search, "ar");
  expect(await screen.findByText(FAILED)).toBeTruthy();
  expect(suggested()).toEqual(["Archive", "Live board"]);
  await closePalette(user);
  const failed = fetchIndex.mock.calls.length;

  fetchIndex.mockImplementation(async () => indexResponse());
  await user.type(await open(), "ar");
  await waitFor(() => expect(suggested()).toEqual(["Arda Yıldız", "Kaan Arslan", "Ayşe Kara", "Archive", "Live board"]));
  expect(screen.queryByText(FAILED)).toBeNull();
  expect(fetchIndex.mock.calls.length).toBeGreaterThan(failed);
});

test("pointing at the sidebar's search row starts the load before the palette opens", async () => {
  layout.md = true;
  layout.xl = true;
  render(shell());
  const user = userEvent.setup();
  const row = document.querySelector<HTMLElement>('[data-tour="search-row"]')!;

  await user.hover(row);
  expect(fetchIndex).toHaveBeenCalledTimes(1);
  await user.click(row);
  expect(await screen.findByRole("combobox", { name: "Search" })).toBeTruthy();
  expect(fetchIndex).toHaveBeenCalledTimes(1);
});

test("on a computer Ctrl+K and the sidebar's search row open the palette", async () => {
  layout.md = true;
  layout.xl = true;
  render(shell());
  const user = userEvent.setup();

  await user.keyboard("{Control>}k{/Control}");
  expect(await screen.findByRole("combobox", { name: "Search" })).toBeTruthy();
  // The first Escape closes the suggested pages, the next the palette.
  await user.keyboard("{Escape}{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  const row = document.querySelector<HTMLElement>('[data-tour="search-row"]')!;
  await user.click(row);
  expect(await screen.findByRole("combobox", { name: "Search" })).toBeTruthy();
});

test("the palette's trigger opens it from anywhere; a shell without search has none", async () => {
  layout.md = false;
  layout.xl = false;
  render(
    <AppShell shell="student" landing="/me" modules={[]} bell={null} account={null}>
      <SearchPaletteButton />
    </AppShell>,
  );
  expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
  cleanup();

  render(
    <AppShell shell="staff" landing="/home" searchHref="/board" modules={[]} bell={null} account={null}>
      <SearchPaletteButton className="from-home" />
    </AppShell>,
  );
  const user = userEvent.setup();
  await user.click(document.querySelector<HTMLElement>(".from-home")!);
  expect(await screen.findByRole("combobox", { name: "Search" })).toBeTruthy();
});

/** The docked sidebar of a computer, where the whole Navigation lives. */
function sidebar({ wide = true } = {}) {
  layout.md = true;
  layout.xl = wide;
  render(shell());
  return {
    user: userEvent.setup(),
    aside: screen.getByRole("complementary", { name: "Sections" }),
    rail: document.querySelector<HTMLElement>('[data-tour="nav-rail"]')!,
  };
}


test("on a computer the sidebar lists every area, and the page has no top bar and no app switcher", () => {
  const { aside } = sidebar();

  expect(within(aside).getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/home");
  expect(within(aside).getAllByRole("heading").map((h) => h.textContent)).toEqual(["Live board", "Roll calls", "Duties", "Roster"]);
  expect(screen.queryByRole("banner")).toBeNull();
  expect(document.querySelector('[data-tour="apps-top"]')).toBeNull();
});

test("every area's pages are always listed under its heading, its main page first, nothing to expand", () => {
  layout.path = "/exceptions";
  const { aside } = sidebar();

  const pagesOf = (area: string) => {
    const section = within(aside).getByRole("heading", { name: area }).closest("section")!;
    return within(section).getAllByRole("link").map((l) => [l.textContent?.trim(), l.getAttribute("href")]);
  };
  expect(pagesOf("Live board")).toEqual([
    ["Live board", "/board"],
    ["One-off entries", "/exceptions"],
    ["Uni plans", "/submissions"],
  ]);
  expect(pagesOf("Duties").map(([, href]) => href)).toEqual(["/duties", "/duties/draft", "/duties/archive"]);
  expect(within(aside).queryByRole("button", { name: /pages of/ })).toBeNull();
});

test("only the page itself is marked current", () => {
  layout.path = "/exceptions";
  const { aside } = sidebar();

  expect(within(aside).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent?.trim())).toEqual([
    "One-off entries",
  ]);
});

test("each page shows its own badge", async () => {
  layout.md = true;
  render(
    shell({
      counts: {
        schedules: { "/submissions": { n: 2, label: "2 to review" } },
        attendance: { "/attendance": { n: 1, label: "1 open" }, "/attendance/report": { n: 4, label: "4 more" } },
      },
    }),
  );
  const aside = screen.getByRole("complementary", { name: "Sections" });

  expect((await within(aside).findByRole("link", { name: /^Roll calls.*1.*1 open$/ })).getAttribute("href")).toBe("/attendance");
  expect(within(aside).getByRole("link", { name: /^Report.*4.*4 more$/ }).getAttribute("href")).toBe("/attendance/report");
  expect(within(aside).getByRole("link", { name: /^Uni plans.*2.*2 to review$/ }).getAttribute("href")).toBe("/submissions");
});

test("the rail's flyout lists an area's pages on keyboard focus", async () => {
  const { user, rail } = sidebar();

  await user.tab();
  within(rail).getByRole("link", { name: "Roll calls" }).focus();

  const flyout = (await screen.findByRole("link", { name: "Report" })).closest("ul")!;
  expect(within(flyout).getAllByRole("link").map((l) => l.textContent?.trim())).toEqual(["Roll calls", "Report"]);
});

test("the bell and the account menu sit at the bottom of the sidebar, once, with Administration for staff", () => {
  const { aside } = sidebar();

  expect(within(aside).getByText("bell slot")).toBeTruthy();
  expect(within(aside).getByText("account slot")).toBeTruthy();
  expect(screen.getAllByText("bell slot")).toHaveLength(1);
  expect(screen.getAllByText("account slot")).toHaveLength(1);
  expect(within(aside).getByRole("link", { name: "Administration" }).getAttribute("href")).toBe("/administration");
});

test("in the sidebar the account menu is a full-width row with the bell beside it; in the rail and on a phone, icons", () => {
  const Probe = ({ slot }: { slot: string }) => <span>{`${slot}: ${useNavSlotLayout()}`}</span>;
  layout.md = true;
  layout.xl = true;
  render(shell({ bell: <Probe slot="bell" />, account: <Probe slot="account" /> }));
  const aside = screen.getByRole("complementary", { name: "Sections" });
  expect(within(aside).getByText("bell: icon")).toBeTruthy();
  expect(within(aside).getByText("account: row")).toBeTruthy();

  cleanup();
  layout.md = false;
  layout.xl = false;
  layout.path = "/home";
  render(shell({ bell: <Probe slot="bell" />, account: <Probe slot="account" /> }));
  expect(screen.getByText("bell: icon")).toBeTruthy();
  expect(screen.getByText("account: icon")).toBeTruthy();
});

test("an admin sees the pending Users on Administration", async () => {
  layout.md = true;
  render(shell({ isAdmin: true, pendingUsers: 2 }));
  const aside = screen.getByRole("complementary", { name: "Sections" });

  const link = await within(aside).findByRole("link", { name: /^Administration.*2 users awaiting approval$/ });
  expect(link.getAttribute("href")).toBe("/administration");
});

test.each(["staff", "student"] as const)(
  "the desktop sidebar displays the signed-in %s shell's Facility name subtly",
  async (kind) => {
    layout.md = true;
    layout.xl = true;
    render(shell({ kind, facilityName: "Oak House" }));
    const aside = screen.getByRole("complementary", { name: "Sections" });
    expect(await within(aside).findByText("Oak House")).toBeTruthy();
  },
);

/** The phone's floating tab bar. */
function tabBar(opts: Parameters<typeof shell>[0] = {}) {
  layout.md = false;
  layout.xl = false;
  render(shell(opts));
  return document.querySelector<HTMLElement>('[data-tour="nav-phone"]')!;
}

test("on a phone, a staff member's bar has four named links and the account menu, on any page", () => {
  for (const path of ["/board", "/students/12", "/inbox", "/duties/archive"]) {
    cleanup();
    layout.path = path;
    const bar = tabBar();
    expect(within(bar).getAllByRole("link").map((l) => [l.getAttribute("aria-label"), l.getAttribute("href")]), path).toEqual([
      ["Home", "/home"],
      ["Live board", "/board"],
      ["Roll calls", "/attendance"],
      ["Students", "/students"],
    ]);
    expect(within(bar).getByText("account slot")).toBeTruthy();
    expect(within(bar).getAllByRole("link").every((l) => l.textContent === "")).toBe(true);
  }
});

test("on a phone, a Student account's bar is Home, My week, Duties, My attendance and the account menu", () => {
  layout.path = "/me/duties";
  const bar = tabBar({ kind: "student" });

  expect(within(bar).getAllByRole("link").map((l) => l.getAttribute("aria-label"))).toEqual(["Home", "My week", "Duties", "My attendance"]);
  expect(within(bar).getByText("account slot")).toBeTruthy();
});

test("the tab of the page's area is marked current", () => {
  layout.path = "/attendance/report";
  const bar = tabBar();

  expect(within(bar).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.getAttribute("aria-label"))).toEqual(["Roll calls"]);
});

test("on a phone, a staff member reaches Students in one tap, and its tab stays current on the Roster's pages", () => {
  for (const path of ["/students/12", "/groups/3"]) {
    cleanup();
    layout.path = path;
    const bar = tabBar();
    const current = within(bar).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => [l.getAttribute("aria-label"), l.getAttribute("href")]), path).toEqual([["Students", "/students"]]);
  }
});

test("a tab shows a dot when its area has a badge, and Home when anything is unread", async () => {
  layout.path = "/students";
  const bar = tabBar({ unread: 2, counts: { attendance: { "/attendance": { n: 1, label: "1 open" } } } });

  await waitFor(() => {
    const dotted = within(bar).getAllByRole("link").filter((l) => l.querySelector("[data-dot]"));
    expect(dotted.map((l) => l.getAttribute("aria-label"))).toEqual(["Home", "Roll calls"]);
  });
});

test("there is no 9-dot button or bottom sheet on a phone", async () => {
  const bar = tabBar();

  expect(document.querySelector('[data-tour="apps-dock"]')).toBeNull();
  await userEvent.setup().click(within(bar).getByRole("link", { name: "Students" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("on a phone, Home's header has the bell and search for staff; other pages have no header, but keep the bell mounted once", () => {
  layout.md = false;
  layout.xl = false;
  layout.path = "/home";
  render(shell());

  const top = screen.getByRole("banner");
  expect(within(top).getByText("bell slot")).toBeTruthy();
  expect(within(top).getByRole("button", { name: "Search" })).toBeTruthy();
  expect(screen.getAllByText("bell slot")).toHaveLength(1);

  cleanup();
  layout.path = "/board";
  render(shell());
  expect(screen.queryByRole("banner")).toBeNull();
  expect(screen.getAllByText("bell slot")).toHaveLength(1);
});

test("a Student account's Home header has the bell and no search", () => {
  layout.md = false;
  layout.xl = false;
  layout.path = "/me";
  render(shell({ kind: "student" }));

  const top = screen.getByRole("banner");
  expect(within(top).getByText("bell slot")).toBeTruthy();
  expect(within(top).queryByRole("button", { name: "Search" })).toBeNull();
});

test.each([
  { md: false, path: "/exceptions" },
  { md: true, path: "/exceptions" },
  { md: false, path: "/attendance/12" },
])("staff have no tab row: an area's pages link onward from the pages themselves ($path, md $md)", ({ md, path }) => {
  layout.md = md;
  layout.path = path;
  render(shell());
  expect(screen.queryByRole("navigation", { name: /^Pages of/ })).toBeNull();
});

test("a page's actions reach the floating button above the tab bar, on any page", async () => {
  layout.md = false;
  layout.path = "/home";
  render(shell({ onEnter: () => {}, withAction: true }));
  expect(await screen.findByRole("button", { name: "Search students" })).toBeTruthy();
});

test("My week has the Uni plan as a tab for a Student account on a computer too", () => {
  layout.path = "/me/week";
  render(shell({ kind: "student" }));

  const row = screen.getByRole("navigation", { name: "Pages of My week" });
  expect(within(row).getAllByRole("link").map((l) => [l.getAttribute("href"), l.getAttribute("aria-current")])).toEqual([
    ["/me/week", "page"],
    ["/me/week/uni-plan", null],
  ]);
});

test("below the wide layout, the menu button opens the sidebar as a drawer; its close button returns focus", async () => {
  const { user, rail } = sidebar({ wide: false });
  const menu = within(rail).getByRole("button", { name: "Menu" });
  expect(menu.getAttribute("aria-expanded")).toBe("false");

  await user.click(menu);
  const drawer = await screen.findByRole("dialog", { name: "Sections" });
  expect(menu.getAttribute("aria-expanded")).toBe("true");
  expect(within(drawer).getByText("account slot")).toBeTruthy();
  expect(collapse).not.toHaveBeenCalled();

  await user.click(within(drawer).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(menu);
});

test("in the wide layout, the menu button folds the docked sidebar instead of opening a drawer", async () => {
  const { user, aside } = sidebar();

  await user.click(within(aside).getByRole("button", { name: "Menu" }));

  expect(collapse).toHaveBeenCalledExactlyOnceWith(true);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each([
  { name: "a computer's sidebar", md: true, xl: true, path: "/board", kind: "staff", layout: "sidebar" },
  { name: "a computer's rail", md: true, xl: false, path: "/board", kind: "staff", layout: "rail" },
  { name: "a phone's Home", md: false, xl: false, path: "/home", kind: "staff", layout: "phone" },
  { name: "a Student account on a computer", md: true, xl: true, path: "/me", kind: "student", layout: "sidebar" },
  { name: "a Student account on a phone", md: false, xl: false, path: "/me", kind: "student", layout: "phone" },
] as const)("every onboarding tour step points at an element of $name", ({ md, xl, path, kind, layout: tourLayout }) => {
  layout.md = md;
  layout.xl = xl;
  layout.path = path;
  render(shell({ kind }));

  for (const { target } of tourStops(kind, tourLayout)) {
    expect(document.querySelector(`[data-tour="${target}"]`), target).not.toBeNull();
  }
});

/** A Guest's shell: no search; their Modules arrive with the session. */
function guestShell({ moduleAccess, path = "/guest/duties" }: { moduleAccess?: string[]; path?: string }) {
  layout.path = path;
  const guestSection = (href: string, label: ModuleManifest["name"]) => ({ href, label, icon });
  const modules = MODULES.map((m): ModuleManifest => {
    if (m.id === "duties") return { ...m, prefixes: ["/guest/duties"], sections: { ...m.sections, guest: [guestSection("/guest/duties", "duties.nav.myDuties")] } };
    if (m.id === "schedules") return { ...m, prefixes: ["/guest/schedules"], sections: { ...m.sections, guest: [guestSection("/guest/schedules", "nav.myWeek")] } };
    return m;
  });
  return (
    <AppShell
      shell="guest"
      landing="/"
      modules={modules}
      sessionBridge={
        moduleAccess && <ShellSessionSync counts={{}} isAdmin={false} moduleAccess={moduleAccess} pendingUsers={0} unread={0} facilityName="Oak House" />
      }
      bell={<span>bell slot</span>}
      account={<span>account slot</span>}
    >
      page
    </AppShell>
  );
}

test("a Guest's sidebar has only their Modules, the bell, the account menu and the Facility's name", async () => {
  layout.md = true;
  layout.xl = true;
  render(guestShell({ moduleAccess: ["duties"] }));

  const aside = screen.getByRole("complementary", { name: "Sections" });
  await within(aside).findByText("Oak House");
  expect(within(aside).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/", "/guest/duties"]);
  expect(within(aside).getByText("bell slot")).toBeTruthy();
  expect(within(aside).getByText("account slot")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
});

test("a Guest's tab bar on a phone has a tab per Module, the inbox and the account menu", async () => {
  layout.md = false;
  layout.xl = false;
  render(guestShell({ moduleAccess: ["duties", "schedules"] }));

  const bar = screen.getAllByRole("navigation", { name: "Sections" }).at(-1)!;
  await waitFor(() =>
    expect(within(bar).getAllByRole("link").map((l) => [l.getAttribute("aria-label"), l.getAttribute("aria-current")])).toEqual([
      ["My week", null],
      ["Duties", "page"],
      ["Inbox", null],
    ]),
  );
  expect(within(bar).getByText("account slot")).toBeTruthy();
  expect(screen.queryByRole("banner")).toBeNull();
});

test("a Guest's shell shows no Module until their access is known", () => {
  layout.md = false;
  layout.xl = false;
  render(guestShell({}));

  expect(screen.getByText("page")).toBeTruthy();
  expect([...document.querySelectorAll('a[href^="/guest"]')].map((a) => a.getAttribute("href"))).toEqual(["/guest/inbox"]);
  expect(screen.getByText("account slot")).toBeTruthy();
});
