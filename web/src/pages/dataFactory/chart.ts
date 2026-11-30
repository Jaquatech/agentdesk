/** Pure geometry for the quality-against-cost chart of a report. */

export interface ChartModel { cost: number; pass: number }
export interface ChartDot { x: number; y: number; labelLeft: boolean }

/** Lowest value of the pass-rate axis (percent): the lowest pass rate rounded down to ten, at most 90 so the axis has a height. */
export function passFloor(models: ChartModel[]): number {
  if (models.length === 0) return 0;
  return Math.min(90, Math.floor(Math.min(...models.map((m) => m.pass)) / 10) * 10);
}

/**
 * Dot positions in an SVG of `width` x `height` with `pad` on every side: cost 0 to the highest cost runs left to right, the pass rate
 * from `passFloor` to 100 runs bottom to top. A dot in the right third of the plot asks for its label on the left. Fewer than two
 * models give no dots.
 */
export function scale(models: ChartModel[], width: number, height: number, pad: number): ChartDot[] {
  if (models.length < 2) return [];
  const innerW = Math.max(0, width - 2 * pad);
  const innerH = Math.max(0, height - 2 * pad);
  const maxCost = Math.max(...models.map((m) => m.cost));
  const lo = passFloor(models);
  return models.map((m) => {
    const x = pad + (maxCost > 0 ? (m.cost / maxCost) * innerW : 0);
    const y = pad + innerH - ((Math.min(100, Math.max(lo, m.pass)) - lo) / (100 - lo)) * innerH;
    return { x, y, labelLeft: x > pad + (innerW * 2) / 3 };
  });
}
