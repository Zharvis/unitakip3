import { describe, expect, it } from "vitest";
import { inOrder, needsAttention, type AttentionItem } from "@/lib/staff-home";

const item = (id: string, count: number): AttentionItem => ({ id, label: `${id}: ${count}`, href: `/${id}`, count });

describe("needsAttention", () => {
  it.each([
    { name: "keeps only what is waiting", modules: [item("rollCalls", 2), item("submissions", 0)], pending: 0, isAdmin: false, ids: ["rollCalls"] },
    { name: "is empty when nothing waits, so the row hides", modules: [item("rollCalls", 0)], pending: 0, isAdmin: true, ids: [] },
    { name: "adds pending Users for admins, after the Modules' items", modules: [item("rollCalls", 1)], pending: 3, isAdmin: true, ids: ["rollCalls", "pendingUsers"] },
    { name: "leaves pending Users out for other staff", modules: [item("rollCalls", 1)], pending: 3, isAdmin: false, ids: ["rollCalls"] },
  ])("$name", ({ modules, pending, isAdmin, ids }) => {
    const row = needsAttention(modules, { pendingUsers: { count: pending, label: "users" }, isAdmin });
    expect(row.map((i) => i.id)).toEqual(ids);
    expect(row.find((i) => i.id === "pendingUsers")?.href).toBe(ids.includes("pendingUsers") ? "/administration/users" : undefined);
  });
});

describe("inOrder", () => {
  it("sorts parts by order across Modules", () => {
    expect(inOrder([{ order: 30 }, { order: 10 }, { order: 20 }])).toEqual([{ order: 10 }, { order: 20 }, { order: 30 }]);
  });
});
