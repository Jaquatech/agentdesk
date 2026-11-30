/** Tile geometry and small pure helpers shared by layout and drawing. */

export const TW = 64, TH = 32, ZU = 38; // tile width/height in px at scale 1, px per z unit
export const WALL_H = 2.7;               // exterior back walls
export const GLASS_H = 2.15;             // interior walls: low solid base + glass above
export const SOLID_H = 0.42;
export const DOOR = 2;                   // door width in tiles

/** x runs down-right on screen, y runs down-left, z is up. */
export function iso(x: number, y: number, z = 0): [number, number] {
  return [((x - y) * TW) / 2, ((x + y) * TH) / 2 - z * ZU];
}

/** Deterministic pseudo random number in 0..1. */
export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function hashStr(s: string): number {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return Math.abs(h);
}

export function pick<T>(arr: readonly T[], r: number): T {
  return arr[Math.floor(r * arr.length) % arr.length];
}
