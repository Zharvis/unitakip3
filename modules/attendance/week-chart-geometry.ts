// The geometry of staff Home's week chart: runs of counted days and their smooth curves. Pure, so it
// is tested without a DOM. Monotone interpolation never overshoots its points, so a curve between
// two rates never leaves 0-100%.

export type ChartPoint = { x: number; y: number };

/** The runs of consecutive non-null values, each value with its index; a null breaks a run. */
export function runs(values: readonly (number | null)[]): { index: number; value: number }[][] {
  const out: { index: number; value: number }[][] = [];
  let current: { index: number; value: number }[] = [];
  values.forEach((value, index) => {
    if (value === null) {
      if (current.length) out.push(current);
      current = [];
    } else {
      current.push({ index, value });
    }
  });
  if (current.length) out.push(current);
  return out;
}

const r = (n: number) => Math.round(n * 100) / 100;

/** Fritsch-Carlson tangents for points sorted by x. */
function tangents(points: readonly ChartPoint[]): number[] {
  const n = points.length;
  const slopes = points.slice(1).map((p, i) => (p.y - points[i].y) / (p.x - points[i].x));
  const m = points.map((_, i) => {
    if (i === 0) return slopes[0];
    if (i === n - 1) return slopes[n - 2];
    return slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
  });
  slopes.forEach((d, k) => {
    if (d === 0) {
      m[k] = 0;
      m[k + 1] = 0;
      return;
    }
    const a = m[k] / d;
    const b = m[k + 1] / d;
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[k] = t * a * d;
      m[k + 1] = t * b * d;
    }
  });
  return m;
}

/** The smooth line through `points` (at least two, sorted by x) as an SVG path. */
export function linePath(points: readonly ChartPoint[]): string {
  const [first, ...rest] = points;
  if (rest.length === 0) return `M${r(first.x)},${r(first.y)}`;
  const m = tangents(points);
  let d = `M${r(first.x)},${r(first.y)}`;
  rest.forEach((p, i) => {
    const prev = points[i];
    const h = (p.x - prev.x) / 3;
    d += `C${r(prev.x + h)},${r(prev.y + m[i] * h)} ${r(p.x - h)},${r(p.y - m[i + 1] * h)} ${r(p.x)},${r(p.y)}`;
  });
  return d;
}

/** The area under `linePath(points)` down to `baseline`, closed. */
export function areaPath(points: readonly ChartPoint[], baseline: number): string {
  const first = points[0];
  const last = points[points.length - 1];
  return `${linePath(points)}L${r(last.x)},${r(baseline)}L${r(first.x)},${r(baseline)}Z`;
}
