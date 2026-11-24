import { expect, test } from "vitest";
import { parseStatus } from "./roll-calls";

test("a Roll call's stored status reads as open or saved", () => {
  expect(parseStatus("open")).toBe("open");
  expect(parseStatus("saved")).toBe("saved");
});

test("anything else is a bug in the read, not a status", () => {
  expect(() => parseStatus("closed")).toThrow();
  expect(() => parseStatus(null)).toThrow();
});
