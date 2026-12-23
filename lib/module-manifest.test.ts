import type { MessageKey } from "@/lib/i18n/core";
import { Square } from "lucide-react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { guestLanding, shellNav, supportsGuests, type ModuleManifest } from "./module-manifest";

const icon = createElement(Square);

// A Module the Core knows nothing about: a nested page under a section that is not My week.
const demo: ModuleManifest = {
  id: "demo",
  name: "nav.schedules",
  icon,
  prefixes: ["/me/plan", "/me/planner"],
  sections: {
    staff: [],
    student: [
      { href: "/me/planner", label: "nav.board", icon },
      { href: "/me/plan", label: "nav.myWeek", icon },
      { href: "/me/plan/extra", label: "nav.uniPlan", icon, nested: true },
    ],
  },
};

const currentAreas = (path: string) =>
  shellNav([demo], { shell: "student", path }).navigation.areas.filter((a) => a.current).map((a) => a.href);

describe("a Student account's nested pages", () => {
  it.each([
    ["/me/plan", ["/me/plan"]],
    ["/me/plan/extra", ["/me/plan"]],
    ["/me/planner", ["/me/planner"]],
  ])("keep the entry they sit under current: %s highlights %j", (path, current) => {
    expect(currentAreas(path)).toEqual(current);
  });

  it("are not entries of their own", () => {
    const { areas } = shellNav([demo], { shell: "student", path: "/me" }).navigation;

    expect(areas.map((a) => a.href)).toEqual(["/me", "/me/planner", "/me/plan"]);
  });
});

describe("supportsGuests", () => {
  const section = { href: "/guest/demo", label: "nav.board", icon } as const;

  it("is true exactly for a Module that declares sections for the Guest shell", () => {
    const declared = { none: undefined, empty: [], one: [section] };
    expect(
      Object.fromEntries(
        Object.entries(declared).map(([name, guest]) => [name, supportsGuests({ sections: { ...demo.sections, guest } })]),
      ),
    ).toEqual({ none: false, empty: false, one: true });
  });
});

describe("a Guest's Navigation", () => {
  const guestModule = (id: string, pages: readonly [string, MessageKey][]): ModuleManifest => ({
    id,
    name: "nav.schedules",
    icon,
    prefixes: [`/${id}`, `/guest/${id}`],
    sections: {
      staff: [{ href: `/${id}`, label: "nav.exceptions", icon }],
      student: [],
      guest: pages.map(([page, label]) => ({ href: `/guest/${id}${page}`, label, icon })),
    },
  });
  const laundry = guestModule("laundry", [["", "nav.board"]]);
  const rooms = guestModule("rooms", [["", "nav.myWeek"], ["/past", "nav.uniPlan"]]);
  const guestNav = (path: string, moduleAccess?: string[], unread?: number) =>
    shellNav([demo, laundry, rooms], { shell: "guest", path, moduleAccess, unread });

  it("is only the Modules they have access to, in registry order, a Module with one page as a plain link", () => {
    const { navigation, areaTabs } = guestNav("/guest/rooms/past", ["rooms", "laundry", "demo"]);

    expect(navigation.areas.map((a) => [a.href, a.label, a.current, a.pages.map((p) => [p.href, p.current])])).toEqual([
      ["/guest/laundry", "nav.board", false, []],
      ["/guest/rooms", "nav.myWeek", true, [["/guest/rooms", false], ["/guest/rooms/past", true]]],
    ]);
    expect(navigation.bottom.administration).toBeNull();
    expect(areaTabs).toBeNull();
  });

  it("has a tab per Module, the inbox and the account menu on a phone, and no Home", () => {
    const tabs = (path: string, unread?: number) =>
      guestNav(path, ["laundry", "rooms"], unread).tabBar.map((t) => [t.href, t.label, t.current, t.dot]);

    expect(tabs("/guest/rooms/past")).toEqual([
      ["/guest/laundry", "nav.board", false, false],
      ["/guest/rooms", "nav.myWeek", true, false],
      ["/guest/inbox", "inbox.title", false, false],
      [null, "nav.account", false, false],
    ]);
    expect(tabs("/guest/inbox", 2)[2]).toEqual(["/guest/inbox", "inbox.title", true, true]);
  });

  it("shows no Module without access, also before the access is known", () => {
    expect(guestNav("/guest/rooms", ["laundry"]).navigation.areas.map((a) => a.href)).toEqual(["/guest/laundry"]);
    expect(guestNav("/guest/rooms").navigation.areas).toEqual([]);
  });

  it("opens on the first page of the first Module they have access to, in registry order", () => {
    const landing = (access: string[]) => guestLanding([demo, laundry, rooms], access);

    expect(landing(["rooms", "laundry"])).toBe("/guest/laundry");
    expect(landing(["rooms"])).toBe("/guest/rooms");
    expect(landing(["demo"])).toBeNull();
    expect(landing([])).toBeNull();
  });
});
