import { expect, test } from "vitest";
import { dialValue } from "@/lib/clock-dial";

// Points are offsets from the dial's centre in screen pixels (y grows downward), on a 120px face.
const R = 120;

test.each([
  { at: "top, outer ring", dx: 0, dy: -100, hour: 12 },
  { at: "right, outer ring", dx: 100, dy: 0, hour: 3 },
  { at: "bottom, outer ring", dx: 0, dy: 100, hour: 6 },
  { at: "just left of top, outer ring", dx: -17, dy: -98, hour: 12 },
  { at: "top, inner ring", dx: 0, dy: -50, hour: 0 },
  { at: "left, inner ring", dx: -50, dy: 0, hour: 21 },
  { at: "just left of top, inner ring", dx: -8, dy: -50, hour: 0 },
  { at: "the very centre", dx: 0, dy: 0, hour: 0 },
])("on the hour face, $at is $hour", ({ dx, dy, hour }) => {
  expect(dialValue("hour", dx, dy, R)).toBe(hour);
});

test.each([
  { at: "top", dx: 0, dy: -100, minute: 0 },
  { at: "right", dx: 100, dy: 0, minute: 15 },
  { at: "bottom", dx: 0, dy: 100, minute: 30 },
  { at: "a little left of top", dx: -10, dy: -100, minute: 59 },
  { at: "a hair left of top", dx: -2, dy: -100, minute: 0 },
  { at: "top, near the centre", dx: 0, dy: -30, minute: 0 },
])("on the minute face, $at is $minute", ({ dx, dy, minute }) => {
  expect(dialValue("minute", dx, dy, R)).toBe(minute);
});
