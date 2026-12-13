import { Square } from "lucide-react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { shellNav, type ModuleManifest } from "./module-manifest";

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
