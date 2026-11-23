/** A drag down this far (px) dismisses a sheet at any speed. */
const DISMISS_DISTANCE = 80;
/** A flick down at least this fast (px/ms) dismisses it early… */
const FLICK_SPEED = 0.5;
/** …once it has gone this far (px), so a tap's wobble never counts. */
const FLICK_DISTANCE = 24;

/** Whether a touch that moved `dy` px down (negative: up) in `ms` should dismiss a bottom sheet. */
export function swipeDismisses({ dy, ms }: { dy: number; ms: number }) {
  if (dy >= DISMISS_DISTANCE) return true;
  return dy >= FLICK_DISTANCE && dy / Math.max(ms, 1) >= FLICK_SPEED;
}
