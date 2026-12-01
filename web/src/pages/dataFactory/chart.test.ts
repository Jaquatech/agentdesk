import { describe, expect, it } from "vitest";
import { passFloor, scale } from "./chart.ts";

describe("scale", () => {
  const dots = scale([{ cost: 0, pass: 70 }, { cost: 2, pass: 90 }], 400, 220, 40);
  it("puts the free model on the left axis and the dearest on the right edge", () => {
    expect(dots[0].x).toBe(40);
    expect(dots[1].x).toBe(360);
  });
  it("puts the higher pass rate higher up, between the axes", () => {
    expect(dots[0].y).toBe(180);
    expect(dots[1].y).toBeLessThan(dots[0].y);
    expect(dots[1].y).toBeCloseTo(40 + 140 * (1 - 20 / 30), 6);
  });
  it("asks for a left label only in the right third", () => {
    expect(dots.map((d) => d.labelLeft)).toEqual([false, true]);
  });
  it("gives no dots for fewer than two models", () => {
    expect(scale([{ cost: 1, pass: 80 }], 400, 220, 40)).toEqual([]);
    expect(scale([], 400, 220, 40)).toEqual([]);
  });
  it("copes with equal costs and a 100% pass rate", () => {
    const d = scale([{ cost: 0, pass: 100 }, { cost: 0, pass: 100 }], 400, 220, 40);
    expect(d.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });
});

describe("passFloor", () => {
  it("rounds the lowest pass rate down to ten", () => {
    expect(passFloor([{ cost: 0, pass: 73 }, { cost: 1, pass: 95 }])).toBe(70);
  });
});
