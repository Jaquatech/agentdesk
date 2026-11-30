import type { Layout, Pt } from "./types.ts";

/** True when a wall stands on the edge between two neighbouring tiles. */
export function edgeBetween(L: Pick<Layout, "walls">, x: number, y: number, nx: number, ny: number): boolean {
  if (nx !== x) return L.walls.has(`v:${Math.max(x, nx)}:${y}`);
  return L.walls.has(`h:${x}:${Math.max(y, ny)}`);
}

const STEPS: Pt[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** BFS on tiles. Blocked tiles and seats can be entered only as the goal. Returns tile centres, or null. */
export function findPath(L: Layout, sx: number, sy: number, gx: number, gy: number): Pt[] | null {
  const W = L.W, H = L.H;
  sx = Math.max(0, Math.min(W - 1, Math.floor(sx)));
  sy = Math.max(0, Math.min(H - 1, Math.floor(sy)));
  const goal = gy * W + gx, start = sy * W + sx;
  if (goal === start) return [[gx + 0.5, gy + 0.5]];
  const prev = new Int32Array(W * H).fill(-1);
  prev[start] = start;
  const q = [start];
  for (let qi = 0; qi < q.length; qi++) {
    const k = q[qi], x = k % W, y = (k / W) | 0;
    for (const [dx, dy] of STEPS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nk = ny * W + nx;
      if (prev[nk] !== -1 || edgeBetween(L, x, y, nx, ny)) continue;
      if ((L.blocked[nk] || L.seatOnly[nk]) && nk !== goal) continue;
      prev[nk] = k;
      if (nk === goal) { q.length = 0; break; }
      q.push(nk);
    }
  }
  if (prev[goal] === -1) return null;
  const path: Pt[] = [];
  for (let k = goal; k !== start; k = prev[k]) path.push([(k % W) + 0.5, ((k / W) | 0) + 0.5]);
  return path.reverse();
}
