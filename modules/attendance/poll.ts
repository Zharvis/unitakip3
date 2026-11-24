// Polling only while a page is in view (#106): a Roll call page refreshes its rows on an interval,
// makes no requests while the tab is hidden, and catches up as soon as it is shown again.
//
//   useEffect(() => pollWhileVisible(document, () => router.refresh(), ROLL_CALL_REFRESH_MS), [router]);

/** How often an open Roll call page fetches its rows again. */
export const ROLL_CALL_REFRESH_MS = 10_000;

type VisibleDocument = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

/**
 * Calls `tick` every `ms` while `doc` is visible. Hiding stops the timer; showing again ticks at
 * once and restarts it. Returns a function that stops it all.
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

  if (doc.visibilityState === "visible") startTimer();
  doc.addEventListener("visibilitychange", onChange);
  return () => {
    stopTimer();
    doc.removeEventListener("visibilitychange", onChange);
  };
}
