import { describe, expect, it } from "vitest";
import { inOrder, loadedPart } from "@/lib/home-part";
import { inPageOrder } from "@/lib/student-home";

describe("inOrder", () => {
  it("sorts parts by order across Modules, equal orders keeping their Module order", () => {
    expect(inOrder([{ order: 30, id: "a" }, { order: 10, id: "b" }, { order: 30, id: "c" }, { order: 20, id: "d" }]).map((p) => p.id)).toEqual([
      "b",
      "d",
      "a",
      "c",
    ]);
  });
});

describe("inPageOrder", () => {
  it("lists the main column's parts, then the side column's, each by order", () => {
    const parts = [
      { column: "side", order: 10, id: "s1" },
      { column: "main", order: 20, id: "m2" },
      { column: "main", order: 10, id: "m1" },
      { column: "side", order: 5, id: "s0" },
    ] as const;

    expect(inPageOrder(parts).map((p) => p.id)).toEqual(["m1", "m2", "s0", "s1"]);
  });
});

describe("loadedPart", () => {
  it("hands the loaded data to the view, and loads nothing when the data is null", async () => {
    const Part = ({ data }: { data: number; ctx: string }) => `${data}`;
    const load = loadedPart({ load: async (ctx: string) => (ctx === "none" ? null : ctx.length), Part });

    expect(await load("none")).toBeNull();
    const loaded = await load("four");
    expect(loaded?.data).toBe(4);
    expect(loaded?.view).toMatchObject({ type: Part, props: { data: 4, ctx: "four" } });
  });
});
