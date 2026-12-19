import { describe, expect, it } from "vitest";
import { shellNav } from "@/lib/module-manifest";
import { manifest } from "./manifest";
import { planHref } from "./plans-model";

const currentPages = (path: string) =>
  shellNav([manifest], { shell: "staff", path })
    .navigation.areas.flatMap((a) => a.pages)
    .filter((p) => p.current)
    .map((p) => p.href);

describe("the Duties menu", () => {
  it.each([
    ["the active plan", planHref({ status: "active", publicId: "a1" }), ["/duties"]],
    ["the draft", planHref({ status: "draft", publicId: "d1" }), ["/duties/draft"]],
    ["a Scheduled plan", planHref({ status: "planned", publicId: "s1" }), ["/duties/draft"]],
    ["a Scheduled plan's editor", `${planHref({ status: "planned", publicId: "s1" })}/edit`, ["/duties/draft"]],
    ["an archived plan", planHref({ status: "archived", publicId: "p1" }), ["/duties/archive"]],
    ["an archived plan's editor", `${planHref({ status: "archived", publicId: "p1" })}/edit`, ["/duties/archive"]],
  ])("highlights the entry of %s", (_, path, current) => {
    expect(currentPages(path)).toEqual(current);
  });
});
