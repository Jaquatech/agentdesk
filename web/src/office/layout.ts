import { DOOR, hash } from "./geometry.ts";
import { ITEMS, ROOM_TYPES } from "./catalog.ts";
import { THEMES, isThemeId } from "./themes.ts";
import { edgeBetween } from "./path.ts";
import type { Config, Corridor, Desk, Door, Item, ItemDef, ItemId, Layout, PlacedRoom, RoomConfig, Spot } from "./types.ts";

// The old office settings page still imports its switch list from here.
export { FEATURE_LABELS } from "./settings.ts";
export { edgeBetween } from "./path.ts";

/** What the layout needs to know about an agent. */
export interface LayoutAgent {
  id: number;
  role: string;
  team: number | string | null;
}

const CORR = 2; // corridor width in tiles
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function makeRoom(cfg: RoomConfig, i: number): PlacedRoom {
  return {
    ...cfg,
    id: cfg.id ?? `${cfg.type}-${i}`,
    name: cfg.name ?? ROOM_TYPES[cfg.type].label,
    x: 0, y: 0, w: 0, d: 0, row: 0, col: 0, podsX: 1, podsY: 1, keep: new Set(),
  };
}

const rank = (role: string) => (role === "planner" ? 0 : role === "worker" ? 1 : 2);

/**
 * Packs rooms into rows with corridors between them, so the office is roughly square (an iso diamond fills a 16:9 screen).
 * Returns pure data: tiles, walls (edge set), doors, items, seats and spots. Testable without a canvas.
 */
export function buildLayout(config: Config, agents: readonly LayoutAgent[] = []): Layout {
  const theme = isThemeId(config.theme) ? THEMES[config.theme] : THEMES.nordic;
  const rooms = config.rooms.map(makeRoom);
  if (!rooms.some((r) => r.type === "lobby")) rooms.unshift(makeRoom({ id: "lobby", type: "lobby", name: "Lobby" }, 0));
  // lobby first: it touches the back walls, where the logo hangs
  rooms.sort((a, b) => (a.type === "lobby" ? -1 : b.type === "lobby" ? 1 : 0));

  // team membership and hot desks
  const byTeam = new Map<string, LayoutAgent[]>();
  for (const a of agents) {
    const room = rooms.find((r) => r.type === "team" && a.team != null && String(r.team) === String(a.team));
    const key = room ? room.id : "__hot";
    const list = byTeam.get(key);
    if (list) list.push(a); else byTeam.set(key, [a]);
  }
  const hot = byTeam.get("__hot");
  if (hot) {
    rooms.splice(1, 0, makeRoom({ id: "hot", type: "team", name: config.hotDeskName ?? "Hot desks" }, 0));
    byTeam.set("hot", hot);
  }

  // room sizes
  for (const r of rooms) {
    const t = ROOM_TYPES[r.type];
    if (r.type === "team") {
      const n = Math.max(1, (byTeam.get(r.id) ?? []).length);
      const pods = Math.ceil(n / 4);
      r.podsX = Math.min(pods, pods > 4 ? 3 : 2);
      r.podsY = Math.ceil(pods / r.podsX);
      r.w = Math.max(t.w, 1 + r.podsX * 3 + 2);
      r.d = Math.max(t.d, 1 + r.podsY * 4);
    } else {
      const big = r.size === "large" ? 2 : r.size === "small" ? -2 : 0;
      r.w = Math.max(7, t.w + big);
      r.d = Math.max(6, t.d + Math.sign(big));
    }
  }

  // try 1..4 rows; keep the arrangement closest to square
  let best: { score: number; rows: PlacedRoom[][]; W: number; H: number } | null = null;
  const total = rooms.reduce((s, r) => s + r.w, 0);
  for (let n = 1; n <= Math.min(4, rooms.length); n++) {
    const target = total / n;
    const rows: PlacedRoom[][] = [];
    let cur: PlacedRoom[] = [], width = 0;
    for (const r of rooms) {
      if (cur.length && width + r.w > target * 1.12 && rows.length < n - 1) { rows.push(cur); cur = []; width = 0; }
      cur.push(r); width += r.w;
    }
    rows.push(cur);
    const W = Math.max(...rows.map((row) => row.reduce((s, r) => s + r.w, 0)));
    const H = rows.reduce((s, row) => s + Math.max(...row.map((r) => r.d)), 0) + CORR * (rows.length - 1);
    const score = Math.abs(Math.log(W / H)) + (W * H) / 4000;
    if (!best || score < best.score) best = { score, rows, W, H };
  }
  if (!best) throw new Error("office layout needs at least one room");
  const { rows, W, H } = best;

  // place rooms, stretch to equal row widths and depths
  const placed: PlacedRoom[] = [], corridors: Corridor[] = [];
  let y = 0;
  rows.forEach((row, ri) => {
    const depth = Math.max(...row.map((r) => r.d));
    let x = 0;
    const width = row.reduce((s, r) => s + r.w, 0);
    const spare = W - width;
    row.forEach((r, i) => {
      const extra = Math.floor(spare / row.length) + (i === row.length - 1 ? spare % row.length : 0);
      Object.assign(r, { x, y, w: r.w + extra, d: depth, row: ri, col: i });
      x += r.w;
      placed.push(r);
    });
    y += depth;
    if (ri < rows.length - 1) { corridors.push({ id: `corr-${ri}`, type: "corridor", x: 0, y, w: W, d: CORR, row: ri }); y += CORR; }
  });

  // tiles -> room
  const tileRoom: Layout["tileRoom"] = new Array(W * H).fill(null);
  for (const r of [...placed, ...corridors]) for (let ty = r.y; ty < r.y + r.d; ty++) for (let tx = r.x; tx < r.x + r.w; tx++) tileRoom[ty * W + tx] = r;

  // walls on edges: "h:x:y" between (x,y-1)-(x,y); "v:x:y" between (x-1,y)-(x,y)
  const walls = new Set<string>();
  const addH = (x0: number, x1: number, yy: number) => { for (let x = x0; x < x1; x++) walls.add(`h:${x}:${yy}`); };
  const addV = (y0: number, y1: number, xx: number) => { for (let yy = y0; yy < y1; yy++) walls.add(`v:${xx}:${yy}`); };
  for (const r of placed) { addH(r.x, r.x + r.w, r.y); addH(r.x, r.x + r.w, r.y + r.d); addV(r.y, r.y + r.d, r.x); addV(r.y, r.y + r.d, r.x + r.w); }
  for (const c of corridors) { addV(c.y, c.y + c.d, 0); addV(c.y, c.y + c.d, W); }

  // doors: neighbours in a row, and every room to the corridor(s) it touches
  const doors: Door[] = [];
  const cut = (kind: "h" | "v", a: number, other: string, at: number, room: PlacedRoom) => {
    for (let i = 0; i < DOOR; i++) walls.delete(kind === "h" ? `h:${at + i}:${a}` : `v:${a}:${at + i}`);
    doors.push({ kind, line: a, from: at, to: at + DOOR, room: room.id, other });
  };
  for (const row of rows) for (let i = 0; i < row.length - 1; i++) {
    const a = row[i], b = row[i + 1];
    cut("v", a.x + a.w, b.id, a.y + Math.max(1, Math.floor(a.d / 2) - 1), a);
  }
  for (const r of placed) {
    const below = corridors.find((c) => c.y === r.y + r.d);
    const above = corridors.find((c) => c.y + c.d === r.y);
    if (below) cut("h", r.y + r.d, below.id, r.x + Math.min(2, r.w - DOOR - 1), r);
    if (above) cut("h", r.y, above.id, r.x + Math.max(1, r.w - DOOR - 2), r);
  }

  const L: Layout = {
    W, H, theme, rooms: placed, corridors, walls, doors, tileRoom,
    items: [], blocked: new Uint8Array(W * H), seatOnly: new Uint8Array(W * H), spots: [], desks: [],
    company: config.company ?? "AgentDesk", logo: config.logo ?? {}, config,
  };

  // furniture
  for (const r of placed) {
    const keep = new Set<string>();
    for (const d of doors) {
      if (d.kind === "v" && (d.line === r.x || d.line === r.x + r.w)) {
        for (let i = d.from; i < d.to; i++) {
          keep.add(`${d.line === r.x ? r.x : r.x + r.w - 1},${i}`);
          keep.add(`${d.line === r.x ? r.x + 1 : r.x + r.w - 2},${i}`);
        }
      }
      if (d.kind === "h" && (d.line === r.y || d.line === r.y + r.d) && d.from >= r.x && d.from < r.x + r.w) {
        for (let i = d.from; i < d.to; i++) {
          keep.add(`${i},${d.line === r.y ? r.y : r.y + r.d - 1}`);
          keep.add(`${i},${d.line === r.y ? r.y + 1 : r.y + r.d - 2}`);
        }
      }
    }
    r.keep = keep;
    if (r.type === "team") placeTeam(L, r, byTeam.get(r.id) ?? []);
    for (const id of r.items ?? ROOM_TYPES[r.type].items) placeItem(L, r, id);
  }
  return L;
}

/** Pods of two desks facing two desks: chairs row, desk row (2 tiles), chairs row, aisle. Max 4 per table. */
export function placeTeam(L: Layout, r: PlacedRoom, members: readonly LayoutAgent[]): void {
  const order = [...members].sort((a, b) => rank(a.role) - rank(b.role) || a.id - b.id);
  let k = 0;
  for (let j = 0; j < r.podsY; j++) for (let i = 0; i < r.podsX; i++) {
    const x0 = r.x + 1 + i * 3, y0 = r.y + 1 + j * 4;
    L.items.push({ id: "table", x: x0, y: y0 + 1, w: 2, d: 1, room: r.id });
    for (let tx = 0; tx < 2; tx++) L.blocked[(y0 + 1) * L.W + x0 + tx] = 1;
    const seats: [number, number, "N" | "S"][] = [[x0, y0, "S"], [x0 + 1, y0, "S"], [x0, y0 + 2, "N"], [x0 + 1, y0 + 2, "N"]];
    for (const [sx, sy, face] of seats) {
      const agent = order[k++] ?? null;
      const desk: Desk = { x: sx, y: sy, face, agentId: agent?.id ?? null, room: r.id, monitor: [sx, face === "S" ? sy + 1 : sy - 1] };
      L.desks.push(desk);
      L.items.push({ id: "chair", x: sx, y: sy, w: 1, d: 1, face, room: r.id, desk });
      L.seatOnly[sy * L.W + sx] = 1;
    }
  }
}

/** Scored search for a spot for one item; the first candidate that keeps the room connected wins. */
export function placeItem(L: Layout, r: PlacedRoom, id: ItemId): void {
  const def = ITEMS[id];
  if (!def) return;
  if (id === "flamingo") {
    const pool = L.items.find((it) => it.id === "pool" && it.room === r.id);
    if (pool) L.items.push({ id, x: pool.x + 1.2, y: pool.y + 0.8, w: 0, d: 0, room: r.id, decor: true });
    return;
  }
  const cands: { tx: number; ty: number; score: number }[] = [];
  for (let ty = r.y; ty <= r.y + r.d - def.d; ty++) for (let tx = r.x; tx <= r.x + r.w - def.w; tx++) {
    const back = ty === r.y, left = tx === r.x, right = tx + def.w === r.x + r.w, front = ty + def.d === r.y + r.d;
    let score = hash(tx * 7.3 + ty * 3.1 + id.length) * 0.5;
    if (def.wall === "back") score += back ? 0 : left ? 3 : 8;
    else if (def.wall === "corner") score += (back || front) && (left || right) ? 0 : back || left || right || front ? 4 : 9;
    else if (def.wall === "any") score += back || left || right || front ? 0 : 4;
    else if (def.flat) score += back || left ? 3 : 0;
    else score += back || front || left || right ? 2 : 0;
    cands.push({ tx, ty, score });
  }
  cands.sort((a, b) => a.score - b.score);
  for (const c of cands) if (tryPlace(L, r, id, def, c.tx, c.ty)) return;
}

function tryPlace(L: Layout, r: PlacedRoom, id: ItemId, def: ItemDef, x: number, y: number): boolean {
  const tiles: number[] = [];
  for (let j = 0; j < def.d; j++) for (let i = 0; i < def.w; i++) {
    const tx = x + i, ty = y + j, k = ty * L.W + tx;
    if (L.blocked[k] || L.seatOnly[k] || r.keep.has(`${tx},${ty}`)) return false;
    if (def.flat && L.items.some((it) => it.flatTiles?.has(k))) return false;
    tiles.push(k);
  }
  // spots (seats on the item, or use-tiles next to it) must be free tiles in this room
  const spots: Spot[] = [];
  for (const [sx, sy, pose, tags, face] of [...(def.seats ?? []), ...(def.use ?? [])]) {
    const tx = x + sx, ty = y + sy, k = ty * L.W + tx;
    if (tx < r.x || ty < r.y || tx >= r.x + r.w || ty >= r.y + r.d) return false;
    const onItem = sx >= 0 && sy >= 0 && sx < def.w && sy < def.d;
    if (!onItem && (L.blocked[k] || L.seatOnly[k])) return false;
    spots.push({
      key: `${id}@${tx},${ty}`, x: tx, y: ty, pose, tags, face: face ?? (sy >= def.d ? "N" : "S"),
      room: r.id, item: id, onItem, itemKey: x + def.w / 2 + y + def.d / 2,
    });
  }
  if (def.block) for (const k of tiles) L.blocked[k] = 1;
  const seatTiles: number[] = [];
  for (const s of spots) { const k = s.y * L.W + s.x; if (!s.onItem) { L.seatOnly[k] = 1; seatTiles.push(k); } }
  if (!roomConnected(L, r, spots)) { // undo
    if (def.block) for (const k of tiles) L.blocked[k] = 0;
    for (const k of seatTiles) L.seatOnly[k] = 0;
    return false;
  }
  const item: Item = { id, x, y, w: def.w, d: def.d, room: r.id, flat: !!def.flat };
  if (def.flat) item.flatTiles = new Set(tiles);
  L.items.push(item);
  L.spots.push(...spots);
  return true;
}

/** Every free tile, door tile and spot of the room is reachable from the first free tile. */
export function roomConnected(L: Layout, r: PlacedRoom, extra: readonly Spot[] = []): boolean {
  const inRoom = (x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.d;
  const free = (x: number, y: number) => inRoom(x, y) && !L.blocked[y * L.W + x] && !L.seatOnly[y * L.W + x];
  let start: [number, number] | null = null, need = 0;
  for (let y = r.y; y < r.y + r.d; y++) for (let x = r.x; x < r.x + r.w; x++) if (free(x, y)) { need++; if (!start) start = [x, y]; }
  if (!start) return false;
  const seen = new Set<string>([start.join()]);
  const q: [number, number][] = [start];
  let got = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const [x, y] = q[qi];
    got++;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (!seen.has(key) && free(nx, ny) && !edgeBetween(L, x, y, nx, ny)) { seen.add(key); q.push([nx, ny]); }
    }
  }
  if (got !== need) return false;
  // every seat/use spot has a free neighbour that was reached
  for (const s of [...L.spots.filter((s) => s.room === r.id), ...extra]) {
    const ok = NEIGHBOURS.some(([dx, dy]) => seen.has(`${s.x + dx},${s.y + dy}`)) || seen.has(`${s.x},${s.y}`);
    if (!ok) return false;
  }
  return true;
}
