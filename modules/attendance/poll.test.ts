import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { pollWhileVisible } from "./poll";

/** A document whose visibility the test flips. */
function page(initial: DocumentVisibilityState = "visible") {
  const target = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
  target.visibilityState = initial;
  return {
    doc: target,
    show: () => {
      target.visibilityState = "visible";
      target.dispatchEvent(new Event("visibilitychange"));
    },
    hide: () => {
      target.visibilityState = "hidden";
      target.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

describe("pollWhileVisible", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("ticks every interval while the page is visible", () => {
    const { doc } = page();
    const tick = vi.fn();
    pollWhileVisible(doc, tick, 10_000);

    vi.advanceTimersByTime(9_999);
    expect(tick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(20_000);
    expect(tick).toHaveBeenCalledTimes(3);
  });

  test("never ticks while hidden, and catches up at once when shown again", () => {
    const { doc, show, hide } = page();
    const tick = vi.fn();
    pollWhileVisible(doc, tick, 10_000);

    hide();
    vi.advanceTimersByTime(60_000);
    expect(tick).not.toHaveBeenCalled();

    show();
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  test("a page opened hidden waits until it is shown", () => {
    const { doc, show } = page("hidden");
    const tick = vi.fn();
    pollWhileVisible(doc, tick, 10_000);

    vi.advanceTimersByTime(30_000);
    expect(tick).not.toHaveBeenCalled();
    show();
    expect(tick).toHaveBeenCalledTimes(1);
  });

  test("showing twice doesn't start a second timer", () => {
    const { doc, show } = page();
    const tick = vi.fn();
    pollWhileVisible(doc, tick, 10_000);

    show();
    tick.mockClear();
    vi.advanceTimersByTime(10_000);
    expect(tick).toHaveBeenCalledTimes(1);
  });

  test("stopping ends the ticks and stops listening", () => {
    const { doc, show, hide } = page();
    const tick = vi.fn();
    const stop = pollWhileVisible(doc, tick, 10_000);

    stop();
    vi.advanceTimersByTime(30_000);
    hide();
    show();
    expect(tick).not.toHaveBeenCalled();
  });
});
