import { expect, test } from "vitest";
import type { ActionState } from "./action";
import { callAction } from "./call-action";

test.each<[string, () => Promise<ActionState>, ActionState]>([
  ["passes an answer through", () => Promise.resolve({ ok: true }), { ok: true }],
  ["passes an error answer through", () => Promise.resolve({ error: { key: "errors.generic" } }), { error: { key: "errors.generic" } }],
  ["turns a call that got no answer into errors.unsaved", () => Promise.reject(new TypeError("Failed to fetch")), { error: { key: "errors.unsaved" } }],
])("callAction %s", async (_, call, expected) => {
  expect(await callAction(call)).toEqual(expected);
});

test("callAction lets Next.js navigation errors through", async () => {
  const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/home;307;" });
  await expect(callAction(() => Promise.reject(redirect))).rejects.toBe(redirect);
});
