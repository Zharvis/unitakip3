import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import {
  AppShell,
  SearchPaletteButton,
  ShellSessionSync,
  useNavSlotLayout,
  useShellSearch,
  type SearchGroupItem,
  type SearchStudent,
} from "@/components/app-shell";
import { roster } from "@/lib/roster";
import type { AdministrationCategory, ModuleManifest } from "@/lib/module-manifest";
import { Square } from "lucide-react";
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
  { id: 1, publicId: "s-kaan", name: "Kaan Arslan" },
  { id: 2, publicId: "s-arda", name: "Arda Yıldız" },
  { id: 3, publicId: "s-ayse", name: "Ayşe Kara" },
];

const ADMINISTRATION_CATEGORIES: AdministrationCategory[] = [
  { id: "general", label: "settings.general" },
  { id: "users", label: "admin.title", adminOnly: true },
  { id: "history", label: "history.title" },
];

const GROUPS: SearchGroupItem[] = [
  { publicId: "g-owls", name: "Owls", kind: "group" },
  { publicId: "c-chess", name: "Chess club", kind: "club" },
];

function Board({ onEnter }: { onEnter: () => void }) {
  const { registerSubmit } = useShellSearch();
  useEffect(() => registerSubmit(onEnter), [registerSubmit, onEnter]);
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
  kind = "staff",
  bell = <span>bell slot</span>,
  account = <span>account slot</span>,
}: {
  kind?: "staff" | "student";
  bell?: React.ReactNode;
  account?: React.ReactNode;
  unread?: number;
  searchHref?: string;
  onEnter?: () => void;
  counts?: React.ComponentProps<typeof ShellSessionSync>["counts"];
  isAdmin?: boolean;
  pendingUsers?: number;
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
          students={STUDENTS}
          groups={GROUPS}
          administration={ADMINISTRATION_CATEGORIES.filter((c) => isAdmin || !c.adminOnly)}
        />
      }
      bell={bell}
      account={account}
      footer={<a href="#legal">Privacy</a>}
    >
      {onEnter && <Board onEnter={onEnter} />}
    </AppShell>
  );
}

/** The search is in the phone's Home header: tap its icon to open the field. */
async function setup(opts: Parameters<typeof shell>[0] = {}) {
  layout.path = "/home";
  layout.md = false;
  layout.xl = false;
  render(shell(opts));
  const user = userEvent.setup();
  await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "Search" }));
  const search = screen.getByRole<HTMLInputElement>("combobox", { name: "Search" });
  return { user, search };
}

const suggested = () => screen.queryAllByRole("option").map((o) => o.textContent);

beforeEach(() => {
  push.mockClear();
  collapse.mockClear();
  layout.md = true;
  layout.xl = true;
  layout.path = "/board";
  localStorage.clear();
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

test("Escape closes the suggestions first, then clears the field", async () => {
  const { user, search } = await setup();

  await user.type(search, "ar");
  await screen.findAllByRole("option");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(suggested()).toEqual([]));
  expect(search.value).toBe("ar");

  await user.keyboard("{Escape}");
  expect(search.value).toBe("");
});

test("the clear button empties the field and hands focus back to it", async () => {
  const { user, search } = await setup();
  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();

  await user.type(search, "zz");
  await user.click(screen.getByRole("button", { name: "Clear search" }));

  expect(search.value).toBe("");
  expect(document.activeElement).toBe(search);
});

test("Enter with nothing suggested takes the query to the search page", async () => {
  const { user, search } = await setup();

  await user.type(search, "zz{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/elsewhere");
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
    <AppShell shell="staff" landing="/home" searchHref="/board" modules={[]} bell={null} account={null} footer={null}>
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

test.each([
  ["a Module's place inside Administration", "duty types", "Duty types", "/administration/duties#types"],
  ["a Module's other name for one of its pages", "duty plan", "Duties", "/duties"],
])("search finds %s", async (_name, typed, result, href) => {
  const { user, search } = await setup();

  await user.type(search, typed);
  await user.click(await screen.findByRole("option", { name: result }));

  expect(push).toHaveBeenCalledExactlyOnceWith(href);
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

test("a Group opens its page", async () => {
  const { user, search } = await setup();

  await user.type(search, "owl");
  await user.click(await screen.findByRole("option", { name: "Owls" }));

  expect(push).toHaveBeenCalledExactlyOnceWith("/groups/g-owls");
});

test("pages are found on their labels", async () => {
  const { user, search } = await setup();

  await user.type(search, "arch{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/duties/archive");
});

test("Administration's categories are pages, and Users only for an admin", async () => {
  const admin = await setup({ isAdmin: true });
  await admin.user.type(admin.search, "console{Enter}");
  expect(push).toHaveBeenLastCalledWith("/administration/users");
  cleanup();

  const other = await setup();
  await other.user.type(other.search, "console");
  expect(suggested()).toEqual([]);
  await other.user.clear(other.search);
  await other.user.type(other.search, "histor{Enter}");
  expect(push).toHaveBeenLastCalledWith("/administration/history");
}, 15_000);

test("Settings, every User's own page, is a page", async () => {
  const { user, search } = await setup();

  await user.type(search, "settings{Enter}");

  expect(push).toHaveBeenCalledExactlyOnceWith("/settings");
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

test("on a computer Ctrl+K and the sidebar's search row open the palette", async () => {
  layout.md = true;
  layout.xl = true;
  render(shell());
  const user = userEvent.setup();

  await user.keyboard("{Control>}k{/Control}");
  expect(await screen.findByRole("combobox", { name: "Search" })).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  const row = document.querySelector<HTMLElement>('[data-tour="search-row"]')!;
  await user.click(row);
  expect(await screen.findByRole("combobox", { name: "Search" })).toBeTruthy();
});

test("the palette's trigger opens it from anywhere; a shell without search has none", async () => {
  layout.md = false;
  layout.xl = false;
  render(
    <AppShell shell="student" landing="/me" modules={[]} bell={null} account={null} footer={null}>
      <SearchPaletteButton />
    </AppShell>,
  );
  expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
  cleanup();

  render(
    <AppShell shell="staff" landing="/home" searchHref="/board" modules={[]} bell={null} account={null} footer={null}>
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
  expect(within(aside).getAllByRole("button", { name: /^(Show|Hide) the pages of / }).map((b) => b.getAttribute("aria-label"))).toEqual([
    "Hide the pages of Live board",
    "Show the pages of Roll calls",
    "Show the pages of Duties",
    "Show the pages of Roster",
  ]);
  expect(screen.queryByRole("banner")).toBeNull();
  expect(document.querySelector('[data-tour="apps-top"]')).toBeNull();
  expect(screen.queryByRole("banner")).toBeNull();
});

test("the current area is expanded with its page highlighted; the others start collapsed", () => {
  layout.path = "/exceptions";
  const { aside } = sidebar();

  const current = within(aside).getByRole("link", { name: "One-off entries" });
  expect(current.getAttribute("aria-current")).toBe("page");
  expect(within(aside).getByRole("link", { name: "Uni plans" }).getAttribute("aria-current")).toBeNull();
  expect(within(aside).getByRole("link", { name: "Live board" }).getAttribute("aria-current")).toBeNull();
  expect(within(aside).queryByRole("link", { name: "Report" })).toBeNull();
  expect(within(aside).queryByRole("link", { name: "Archive" })).toBeNull();
});

test("an area's main page is the area itself, not a page listed under it", () => {
  layout.path = "/board";
  const { aside } = sidebar();

  const [area, ...again] = within(aside).getAllByRole("link", { name: "Live board" });
  expect(again).toEqual([]);
  expect(area.getAttribute("href")).toBe("/board");
  expect(area.getAttribute("aria-current")).toBe("page");
  expect(within(aside).getByRole("link", { name: "One-off entries" })).toBeTruthy();
});

test("an area opens and closes, and the other areas keep their state across a reload", async () => {
  const { user, aside } = sidebar();

  await user.click(within(aside).getByRole("button", { name: "Show the pages of Roll calls" }));
  expect(within(aside).getByRole("link", { name: "Report" })).toBeTruthy();

  cleanup();
  const again = sidebar();
  expect(within(again.aside).getByRole("link", { name: "Report" })).toBeTruthy();

  await again.user.click(within(again.aside).getByRole("button", { name: "Hide the pages of Roll calls" }));
  expect(within(again.aside).queryByRole("link", { name: "Report" })).toBeNull();
  cleanup();
  expect(within(sidebar().aside).queryByRole("link", { name: "Report" })).toBeNull();
});

test("the current area can't be collapsed", async () => {
  const { user, aside } = sidebar();
  const toggle = within(aside).getByRole("button", { name: "Hide the pages of Live board" });

  await user.click(toggle);

  expect(within(aside).getByRole("link", { name: "Uni plans" })).toBeTruthy();
});

test("clicking an area goes to its main page and expands it", async () => {
  const { user, aside } = sidebar();
  const area = within(aside).getByRole("link", { name: "Duties" });
  expect(area.getAttribute("href")).toBe("/duties");

  await user.click(area);

  expect(within(aside).getByRole("link", { name: "Draft" }).getAttribute("href")).toBe("/duties/draft");
});

test("a collapsed area shows the sum of its pages' badges", async () => {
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

  // Roll calls is collapsed, so its badge is the sum; Live board is open and shows its pages' own.
  expect((await within(aside).findByRole("link", { name: /^Roll calls.*5.*1 open · 4 more$/ })).getAttribute("href")).toBe("/attendance");
  expect(within(aside).getByRole("link", { name: /^Uni plans.*2.*2 to review$/ }).getAttribute("href")).toBe("/submissions");
});

test("the rail's flyout lists an area's pages on keyboard focus", async () => {
  const { user, rail } = sidebar();

  await user.tab();
  within(rail).getByRole("link", { name: "Roll calls" }).focus();

  const flyout = (await screen.findByRole("link", { name: "Report" })).closest("ul")!;
  expect(within(flyout).getAllByRole("link").map((l) => l.textContent)).not.toContain("Roll calls");
});

test("the bell and the account menu sit at the bottom of the sidebar, once, with Administration for staff", () => {
  const { aside } = sidebar();

  expect(within(aside).getByText("bell slot")).toBeTruthy();
  expect(within(aside).getByText("account slot")).toBeTruthy();
  expect(screen.getAllByText("bell slot")).toHaveLength(1);
  expect(screen.getAllByText("account slot")).toHaveLength(1);
  expect(within(aside).getByRole("link", { name: "Administration" }).getAttribute("href")).toBe("/administration");
});

test("in the sidebar the bell and the account menu are full-width rows; in the rail and on a phone, icons", () => {
  const Probe = ({ slot }: { slot: string }) => <span>{`${slot}: ${useNavSlotLayout()}`}</span>;
  layout.md = true;
  layout.xl = true;
  render(shell({ bell: <Probe slot="bell" />, account: <Probe slot="account" /> }));
  const aside = screen.getByRole("complementary", { name: "Sections" });
  expect(within(aside).getByText("bell: row")).toBeTruthy();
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

/** The phone's floating tab bar. */
function tabBar(opts: Parameters<typeof shell>[0] = {}) {
  layout.md = false;
  layout.xl = false;
  render(shell(opts));
  return document.querySelector<HTMLElement>('[data-tour="nav-phone"]')!;
}

test("on a phone, a staff member's bar has four named links and the account menu, on any page", () => {
  for (const path of ["/board", "/students/12", "/inbox", "/duties"]) {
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

test("on a phone, an area's pages are a row of tabs at the top, the page itself current", () => {
  layout.md = false;
  layout.xl = false;
  layout.path = "/exceptions";
  render(shell());

  const row = screen.getByRole("navigation", { name: "Pages of Live board" });
  expect(within(row).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("aria-current")])).toEqual([
    ["Live board", null],
    ["One-off entries", "page"],
    ["Uni plans", null],
  ]);
});

test("a computer shows no tab row for staff, and no row below an area's pages", () => {
  layout.path = "/exceptions";
  render(shell());
  expect(screen.queryByRole("navigation", { name: /^Pages of/ })).toBeNull();
  cleanup();

  layout.md = false;
  layout.path = "/attendance/12";
  render(shell());
  expect(screen.queryByRole("navigation", { name: /^Pages of/ })).toBeNull();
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
  expect(within(drawer).getByRole("link", { name: "Privacy" })).toBeTruthy();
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
