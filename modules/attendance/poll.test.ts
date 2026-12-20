import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { namesWorkingOn, needsFullRender, pollWhileVisible, readPollResponse, rollCallPollUrl, singleFlight } from "./poll";
import type { RollCall } from "./roll-calls";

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

  test("ticks at once on a visible page, then every interval while it stays visible", () => {
    const { doc } = page();
    const tick = vi.fn();
    pollWhileVisible(doc, tick, 10_000);

    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(9_999);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(tick).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(20_000);
    expect(tick).toHaveBeenCalledTimes(4);
  });

  test("never ticks while hidden, and catches up at once when shown again", () => {
    const { doc, show, hide } = page();
    const tick = vi.fn();
    pollWhileVisible(doc, tick, 10_000);
    tick.mockClear();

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
    tick.mockClear();

    stop();
    vi.advanceTimersByTime(30_000);
    hide();
    show();
    expect(tick).not.toHaveBeenCalled();
  });
});

describe("readPollResponse", () => {
  const rollCall = { id: 7, publicId: "abc123", status: "open" } as RollCall;
  const workingOn = [{ userId: "u1", name: "Ayşe" }];

  test("maps each answer to what the page does next", async () => {
    const answers = {
      ok: Response.json({ rollCall, workingOn }),
      // From a server still on the release before Working on.
      okWithoutWorkingOn: Response.json({ rollCall }),
      unauthorized: new Response(null, { status: 401 }),
      forbidden: new Response(null, { status: 403 }),
      notFound: new Response(null, { status: 404 }),
      serverError: new Response(null, { status: 500 }),
      notJson: new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }),
      noRollCall: Response.json({}),
    };
    const outcomes = Object.fromEntries(
      await Promise.all(Object.entries(answers).map(async ([name, res]) => [name, await readPollResponse(res)])),
    );

    expect(outcomes).toEqual({
      ok: { kind: "rollCall", rollCall, workingOn },
      okWithoutWorkingOn: { kind: "rollCall", rollCall, workingOn: [] },
      unauthorized: { kind: "gone" },
      forbidden: { kind: "gone" },
      notFound: { kind: "gone" },
      serverError: { kind: "skip" },
      notJson: { kind: "skip" },
      noRollCall: { kind: "skip" },
    });
  });
});

describe("rollCallPollUrl", () => {
  test("asks to count the caller as Working on a saved Roll call only under Edit", () => {
    expect([rollCallPollUrl("a b"), rollCallPollUrl("a b", { editing: true })]).toEqual([
      "/api/attendance/roll-calls/a%20b",
      "/api/attendance/roll-calls/a%20b?editing=1",
    ]);
  });
});

describe("namesWorkingOn", () => {
  const compare = new Intl.Collator("tr").compare;
  const person = (userId: string, name: string) => ({ userId, name });

  test.each([
    { when: "nobody", people: [], names: [] },
    { when: "one", people: [person("u1", "Ayşe")], names: ["Ayşe"] },
    {
      when: "several, by name",
      people: [person("u1", "Zeynep"), person("u2", "Çağla"), person("u3", "Ali")],
      names: ["Ali", "Çağla", "Zeynep"],
    },
    { when: "the same name twice, both", people: [person("u2", "Ali"), person("u1", "Ali")], names: ["Ali", "Ali"] },
    { when: "a nameless account, skipped", people: [person("u1", ""), person("u2", "Ali")], names: ["Ali"] },
    {
      when: "the same person on several Roll calls, once",
      people: [person("u1", "Ali"), person("u2", "Zeynep"), person("u1", "Ali")],
      names: ["Ali", "Zeynep"],
    },
  ])("$when", ({ people, names }) => {
    expect(namesWorkingOn(people, compare)).toEqual(names);
  });
});

describe("needsFullRender", () => {
  const known = { titleIds: new Set([10]), markIds: new Set([1, 2]) };
  const next = (more: Partial<RollCall> = {}) =>
    ({ status: "open", titleId: 10, students: [{ markId: 1 }, { markId: null }], ...more }) as RollCall;

  test.each([
    { when: "only rows changed", next: next(), full: false },
    { when: "untitled", next: next({ titleId: null }), full: false },
    { when: "the status changed", next: next({ status: "saved" }), full: true },
    { when: "a title the page doesn't know", next: next({ titleId: 11 }), full: true },
    { when: "a mark the page doesn't know", next: next({ students: [{ markId: 3 }] as RollCall["students"] }), full: true },
  ])("$when: $full", ({ next, full }) => {
    expect(needsFullRender({ status: "open" }, next, known)).toBe(full);
  });
});

describe("singleFlight", () => {
  /** A load the test finishes by hand. */
  function loads() {
    const calls: { signal: AbortSignal; finish: () => void; fail: () => void }[] = [];
    const load = vi.fn(
      (signal: AbortSignal) =>
        new Promise<void>((resolve, reject) => calls.push({ signal, finish: resolve, fail: () => reject(new Error("down")) })),
    );
    return { load, calls };
  }

  test("skips a run while one is in flight, and runs again once it settles, even after a failure", async () => {
    const { load, calls } = loads();
    const flight = singleFlight(load);

    flight.run();
    flight.run();
    expect(load).toHaveBeenCalledTimes(1);

    calls[0].fail();
    await vi.waitFor(() => {
      flight.run();
      expect(load).toHaveBeenCalledTimes(2);
    });
  });

  test("stop aborts the run in flight and lets the next one start", () => {
    const { load, calls } = loads();
    const flight = singleFlight(load);

    flight.run();
    flight.stop();
    expect(calls[0].signal.aborted).toBe(true);

    flight.run();
    expect(load).toHaveBeenCalledTimes(2);
    expect(calls[1].signal.aborted).toBe(false);
  });
});
