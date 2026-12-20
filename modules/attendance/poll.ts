// Polling only while a page is in view (#106): a Roll call page fetches its Roll call as it loads
// and again on an interval, makes no requests while the tab is hidden, and catches up as soon as it
// is shown again.
// A tick reads only the Roll call, as JSON (`rollCallPollUrl`, answered by ./poll-server.ts), not
// the whole page and its shell; the page renders again (router.refresh) only when the answer says
// it must (`gone`, or `needsFullRender`). See roll-call-view.tsx:
//
//   const flight = singleFlight(async (signal) => {
//     const outcome = await readPollResponse(await fetch(rollCallPollUrl(publicId), { signal }));
//     if (!signal.aborted) onPolled(outcome);
//   });
//   const stop = pollWhileVisible(document, flight.run, ROLL_CALL_REFRESH_MS);
//   return () => { stop(); flight.stop(); };
import type { RollCall } from "./roll-calls";

/** How often an open Roll call page fetches its rows again. */
export const ROLL_CALL_REFRESH_MS = 10_000;

type VisibleDocument = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

/**
 * Calls `tick` at once if `doc` is visible (so the page is current on load, and its viewer shows
 * as Working on it straight away), then every `ms` while it stays visible. Hiding stops the timer;
 * showing again ticks at once and restarts it. Returns a function that stops it all.
 */
export function pollWhileVisible(doc: VisibleDocument, tick: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  const stopTimer = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const startTimer = () => {
    stopTimer();
    timer = setInterval(tick, ms);
  };
  const onChange = () => {
    if (doc.visibilityState === "visible") {
      tick();
      startTimer();
    } else {
      stopTimer();
    }
  };

  if (doc.visibilityState === "visible") onChange();
  doc.addEventListener("visibilitychange", onChange);
  return () => {
    stopTimer();
    doc.removeEventListener("visibilitychange", onChange);
  };
}

/** Someone Working on a Roll call (docs/CONTEXT.md), as a poll names them. */
export type WorkingOn = { userId: string; name: string };

/** The poll endpoint's 200 body: the Roll call, and the others Working on it (never the caller). */
export type PolledRollCall = { rollCall: RollCall; workingOn: WorkingOn[] };

/**
 * Where a Roll call page polls its Roll call (app/api/(attendance)/attendance/roll-calls/[id]).
 * `editing`: the page is correcting a saved Roll call under Edit, so the poll counts the caller as
 * Working on it (an open one always counts; a saved one read without Edit doesn't).
 */
export const rollCallPollUrl = (publicId: string, { editing = false }: { editing?: boolean } = {}) =>
  `/api/attendance/roll-calls/${encodeURIComponent(publicId)}${editing ? "?editing=1" : ""}`;

/**
 * What a poll's answer means for the page: the Roll call as it is now; `gone` when the caller may
 * no longer read it (signed out, no longer a Roll call taker, deleted, or hidden by RLS, as one moved
 * to an earlier day is from a taker), which a full render turns into the page's own redirect or
 * not-found; `skip` for anything else (a server error, an answer that isn't the Roll call), to try
 * again on the next tick.
 */
export type PollOutcome =
  | { kind: "rollCall"; rollCall: RollCall; workingOn: WorkingOn[] }
  | { kind: "gone" }
  | { kind: "skip" };

export async function readPollResponse(res: Response): Promise<PollOutcome> {
  if (res.status === 401 || res.status === 403 || res.status === 404) return { kind: "gone" };
  if (!res.ok || res.redirected || !res.headers.get("content-type")?.includes("application/json")) return { kind: "skip" };
  const body = (await res.json()) as Partial<PolledRollCall>;
  // `workingOn` is missing from a server still on the release before Working on.
  return body.rollCall ? { kind: "rollCall", rollCall: body.rollCall, workingOn: body.workingOn ?? [] } : { kind: "skip" };
}

/**
 * The names to show for the others Working on a Roll call (or on any of several: each person
 * once), in `compare` order (the locale's `f.compare`), for joining with `f.list`. An account
 * without a name is left out.
 */
export function namesWorkingOn(people: readonly WorkingOn[], compare: (a: string, b: string) => number): string[] {
  return [...new Map(people.map((p) => [p.userId, p.name.trim()])).values()]
    .filter((name) => name !== "")
    .sort(compare);
}

/**
 * Whether a polled Roll call needs the whole page rendered again rather than only its rows: its
 * status changed (saving decides what the page offers, and whether a taker may still read it), or
 * it names a title or mark the page's lists don't hold yet (added since the page was rendered).
 */
export function needsFullRender(
  current: Pick<RollCall, "status">,
  next: Pick<RollCall, "status" | "titleId" | "students">,
  known: { titleIds: ReadonlySet<number>; markIds: ReadonlySet<number> },
): boolean {
  if (next.status !== current.status) return true;
  if (next.titleId !== null && !known.titleIds.has(next.titleId)) return true;
  return next.students.some((s) => s.markId !== null && !known.markIds.has(s.markId));
}

/**
 * Runs `load` at most once at a time: `run` while one is still in flight does nothing (that tick
 * is skipped). `stop` aborts the one in flight through its signal; failures, aborts included, are
 * swallowed (the next tick tries again).
 */
export function singleFlight(load: (signal: AbortSignal) => Promise<void>): { run: () => void; stop: () => void } {
  let inFlight: AbortController | null = null;
  return {
    run() {
      if (inFlight) return;
      const controller = new AbortController();
      inFlight = controller;
      load(controller.signal)
        .catch(() => {})
        .finally(() => {
          if (inFlight === controller) inFlight = null;
        });
    },
    stop() {
      inFlight?.abort();
      inFlight = null;
    },
  };
}
