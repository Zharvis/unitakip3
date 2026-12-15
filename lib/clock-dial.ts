export type DialFace = "hour" | "minute";

// The hour face's inner ring (00, 13–23) sits at 4rem and the outer ring (1–12) at 6.25rem of a
// 7.5rem face: a point nearer the centre than halfway between them is on the inner ring.
const INNER_RING = (4 + 6.25) / 2 / 7.5;

/** The hour or minute under a point `dx`, `dy` pixels from the centre of a dial of `radius` pixels. */
export function dialValue(face: DialFace, dx: number, dy: number, radius: number): number {
  // `0 - dy`, not `-dy`: atan2(0, -0) is π, which would put the centre at six o'clock.
  const turn = (Math.atan2(dx, 0 - dy) / (2 * Math.PI) + 1) % 1;
  if (face === "minute") return Math.round(turn * 60) % 60;
  const hour = Math.round(turn * 12) % 12;
  const inner = Math.hypot(dx, dy) < radius * INNER_RING;
  if (inner) return hour === 0 ? 0 : hour + 12;
  return hour === 0 ? 12 : hour;
}
