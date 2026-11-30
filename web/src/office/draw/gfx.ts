import { iso } from "../geometry.ts";
import type { Layout, Person, Theme } from "../types.ts";

export type Ctx = CanvasRenderingContext2D;

/** Everything a draw function needs: the context, the clock, and the world. Draw functions are pure in (env, time). */
export interface Env {
  g: Gfx;
  t: number;
  theme: Theme;
  L: Layout;
  people: ReadonlyMap<number, Person>;
}
/** A point in tile space; z is height and defaults to 0. */
export type P3 = readonly [number, number, number?];

export function hexToRgb(h: string): [number, number, number] {
  if (h[0] !== "#") {
    const m = h.match(/\d+(\.\d+)?/g) ?? ["0", "0", "0"];
    return [+m[0], +m[1], +m[2]];
  }
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Darker (amt < 0) or lighter (amt > 0), amt in -1..1. */
export function shade(h: string, amt: number): string {
  const [r, g, b] = hexToRgb(h);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

export function rgba(h: string, a: number): string {
  const [r, g, b] = hexToRgb(h);
  return `rgba(${r},${g},${b},${a})`;
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function initials(s: string): string {
  return String(s).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

export function convexHull(points: [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

export interface BoxOpts {
  top?: string;
  left?: string;
  right?: string;
  edge?: string;
}

/**
 * Tile-space drawing on one canvas context. The context can be swapped (the floor cache draws into an
 * offscreen canvas), so draw functions always read `g.ctx` and never keep it.
 */
export class Gfx {
  constructor(public ctx: Ctx) {}

  poly(pts: readonly P3[], fill?: string | null, stroke?: string | null): void {
    const ctx = this.ctx;
    ctx.beginPath();
    pts.forEach(([x, y, z], i) => { const [sx, sy] = iso(x, y, z ?? 0); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }

  box(x: number, y: number, z: number, w: number, d: number, h: number, color: string, opts: BoxOpts = {}): void {
    const top = opts.top ?? shade(color, 0.12), left = opts.left ?? shade(color, -0.12), right = opts.right ?? shade(color, -0.28);
    this.poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], left);
    this.poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], right);
    this.poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], top, opts.edge);
  }

  dot(x: number, y: number, z: number, r: number, fill: string): void {
    const [sx, sy] = iso(x, y, z);
    this.ctx.beginPath();
    this.ctx.arc(sx, sy, r, 0, Math.PI * 2);
    this.ctx.fillStyle = fill;
    this.ctx.fill();
  }

  ellipse(x: number, y: number, z: number, rx: number, ry: number, fill: string): void {
    const [sx, sy] = iso(x, y, z);
    this.ctx.beginPath();
    this.ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
    this.ctx.fillStyle = fill;
    this.ctx.fill();
  }
}
