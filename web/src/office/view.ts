import { GLASS_H, WALL_H, hashStr, iso, pick } from "./geometry.ts";
import { ACTIVITY, ROOM_TYPES } from "./catalog.ts";
import { buildLayout } from "./layout.ts";
import { findPath } from "./path.ts";
import type { Config, Corridor, Layout, Mascot, OfficeAgent, PlacedRoom, Person, PersonState, PlanStep, RoomTab, SelectedPerson, Tag, Target } from "./types.ts";
import { Gfx, type Env } from "./draw/gfx.ts";
import { drawItem } from "./draw/items.ts";
import { drawMascot } from "./draw/mascots.ts";
import { drawPerson, drawTag } from "./draw/people.ts";
import { dimOutside, drawBackWalls, drawBackdrop, drawDoor, drawFloors, drawRoomLabels, drawWall } from "./draw/room.ts";

const LOOKS = {
  shirts: ["#3f7fd0", "#d0573f", "#4f9a5a", "#c98b2e", "#8a5bc8", "#2f8f8a", "#c84f8a", "#e2e8f0", "#1f2937", "#f472b6"],
  hair: ["#2b1d14", "#5a3a22", "#a0662f", "#d9b26a", "#1a1a1a", "#7b2e1f", "#c9c9c9", "#e97b4f"],
  skin: ["#f3d3b6", "#e8b994", "#c98e65", "#8d5a3b", "#5c3a26", "#f6dcc5"],
};

const DEMO_STATES: PersonState[] = ["thinking", "reading", "typing", "typing", "running", "reviewing", "idle", "idle", "idle"];
const DEMO_TASKS = ["Add dark mode toggle", "Fix login redirect", "Write API tests", "Refactor billing module", "Ship onboarding tour", "Speed up search", "Review PR #42", "Update docs"];

export interface OfficeViewOptions {
  config?: Config;
  agents?: OfficeAgent[];
  onSelect?: (p: SelectedPerson | null) => void;
  onRooms?: (rooms: RoomTab[]) => void;
  /** Agents change state by themselves; for the landing page and the designer. */
  demo?: boolean;
  /** Room names on the doors. */
  labels?: boolean;
  /** Name pills and bubbles above people. */
  tags?: boolean;
  /** Paths snap to their end instead of walking. Defaults to the system setting. */
  reduceMotion?: boolean;
}

interface Cam { x: number; y: number; s: number }
interface Sprite { k: number; draw: () => void }

const MAX_FRAME = 0.1; // seconds; a background tab does not make everyone teleport

/** The office: simulation, camera and input around the pure layout. */
export class OfficeView {
  private readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private readonly g: Gfx;
  private env!: Env;
  private readonly people = new Map<number, Person>();
  private mascots: Mascot[] = [];
  private agents: OfficeAgent[];
  private config: Config = { theme: "nordic", rooms: [] };
  private L!: Layout;
  private selected: number | null = null;
  private t = 0;
  private cam: Cam = { x: 0, y: 0, s: 1 };
  private camTarget: Cam | null = null;
  private focusId: string | null = null;
  private readonly labels: boolean;
  private readonly tags: boolean;
  private readonly demo: boolean;
  private reduceMotion: boolean;
  private readonly onSelect: (p: SelectedPerson | null) => void;
  private readonly onRooms: (rooms: RoomTab[]) => void;
  private cw = 800;
  private ch = 500;
  private dpr = 1;
  private sized = false;
  private ver = 0;
  private statics: Sprite[] = [];
  private floorCanvas: HTMLCanvasElement | null = null;
  private floorKey = "";
  private demoT = 0;
  private raf: number | null = null;
  private ro: ResizeObserver | null = null;
  private readonly onClick = (e: MouseEvent) => this.click(e);
  private readonly onHover = (e: MouseEvent) => { this.canvas.style.cursor = this.hit(e) ? "pointer" : "default"; };

  constructor(canvas: HTMLCanvasElement, opts: OfficeViewOptions = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas 2d context is not available");
    this.ctx = ctx;
    this.g = new Gfx(ctx);
    this.onSelect = opts.onSelect ?? (() => {});
    this.onRooms = opts.onRooms ?? (() => {});
    this.labels = opts.labels ?? true;
    this.tags = opts.tags ?? true;
    this.demo = !!opts.demo;
    this.reduceMotion = opts.reduceMotion ?? (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    this.agents = [];
    this.setConfig(opts.config ?? this.config);
    if (opts.agents?.length) this.setAgents(opts.agents);
    if (typeof ResizeObserver === "function") { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas); }
    canvas.addEventListener("click", this.onClick);
    canvas.addEventListener("mousemove", this.onHover);
    this.resize();
  }

  // -------------------------------------------------------------- public API

  /** Theme, company, logo, mascot and rooms. */
  setConfig(config: Config): void {
    this.config = config;
    this.rebuild();
    for (const p of this.people.values()) {
      p.desk = this.L.desks.find((d) => d.agentId === p.id) ?? null;
      this.resetMovement(p);
      this.placeAt(p, ...this.randomFree());
    }
    this.mascots = config.mascot === false ? [] : [this.makeMascot()];
    this.onRooms(this.rooms());
    this.focus(this.focusId, true);
  }

  /** The room tab bar. */
  rooms(): RoomTab[] {
    return this.L.rooms.map((r) => ({ id: r.id, name: r.name, type: r.type, icon: ROOM_TYPES[r.type].icon }));
  }

  setAgents(list: OfficeAgent[]): void {
    const ids = new Set(list.map((a) => a.id));
    const teamsChanged = list.length !== this.agents.length || list.some((a) => {
      const o = this.agents.find((x) => x.id === a.id);
      return !o || String(o.team) !== String(a.team);
    });
    this.agents = list;
    if (teamsChanged) { this.rebuild(); this.onRooms(this.rooms()); }
    for (const id of [...this.people.keys()]) if (!ids.has(id)) this.people.delete(id);
    for (const a of list) {
      let p = this.people.get(a.id);
      if (!p) {
        const h = hashStr(a.name + a.id);
        p = {
          id: a.id, name: a.name, role: a.role, state: a.state, task: a.task, x: 0, y: 0, path: null, plan: [], spot: null, target: null,
          act: null, stay: undefined, until: 0, dir: "S", pose: "stand", bubble: null, carry: null, desk: null,
          look: {
            shirt: a.look?.shirt ?? LOOKS.shirts[h % 10], hair: a.look?.hair ?? LOOKS.hair[(h >> 4) % 8],
            skin: a.look?.skin ?? LOOKS.skin[(h >> 8) % 6], style: a.look?.style ?? (h >> 12) % 5,
          },
        };
        this.people.set(a.id, p);
        this.placeAt(p, ...this.randomFree());
      }
      p.name = a.name;
      p.role = a.role;
      this.applyState(p, a.state ?? "idle", a.task ?? "");
      if (teamsChanged || !p.desk) p.desk = this.L.desks.find((d) => d.agentId === a.id) ?? null;
    }
    if (teamsChanged) for (const p of this.people.values()) this.resetMovement(p);
  }

  /** From SSE "agent" events. Task is kept when not given. */
  setState(id: number, state: PersonState, task?: string): void {
    const p = this.people.get(id);
    if (p) this.applyState(p, state, task);
  }

  /** Paths snap to their end (reduced motion). Time still runs. */
  setReduceMotion(on: boolean): void {
    this.reduceMotion = on;
    if (on && this.camTarget) this.cam = { ...this.camTarget };
  }

  /** Select a person from outside (the card's close button), or none. */
  select(id: number | null): void {
    this.selected = id !== null && this.people.has(id) ? id : null;
  }

  /** Zoom to a room, or the whole office with null. */
  focus(roomId: string | null, instant = false): void {
    this.focusId = roomId !== null && this.L.rooms.some((r) => r.id === roomId) ? roomId : null;
    this.camTarget = this.fitFor(this.focusId);
    if (instant || this.reduceMotion) this.cam = { ...this.camTarget };
  }

  start(): void {
    if (this.raf !== null) return;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(MAX_FRAME, (now - last) / 1000);
      last = now;
      this.tick(dt, this.reduceMotion);
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
  }

  destroy(): void {
    this.stop();
    this.ro?.disconnect();
    this.canvas.removeEventListener("click", this.onClick);
    this.canvas.removeEventListener("mousemove", this.onHover);
  }

  // -------------------------------------------------------------- layout

  private rebuild(): void {
    this.L = buildLayout(this.config, this.agents);
    this.ver++;
    this.env = { g: this.g, t: this.t, theme: this.L.theme, L: this.L, people: this.people };
    this.statics = this.buildStatics();
  }

  /** Furniture, walls and doors never move: sort them once per layout. */
  private buildStatics(): Sprite[] {
    const L = this.L;
    const out: Sprite[] = [];
    for (const it of L.items) {
      if (it.flat) { out.push({ k: -1e6 + it.x + it.y, draw: () => drawItem(this.env, it) }); continue; }
      out.push({ k: it.x + it.w / 2 + it.y + it.d / 2 + (it.id === "chair" && it.face === "N" ? 0.15 : 0), draw: () => drawItem(this.env, it) });
    }
    for (const key of L.walls) {
      const [kind, a, b] = key.split(":");
      const x = +a, y = +b;
      if (kind === "h" && y === 0) continue;
      if (kind === "v" && x === 0) continue;
      const exterior = (kind === "h" && y === L.H) || (kind === "v" && x === L.W);
      out.push({ k: kind === "h" ? x + 0.5 + y + 0.02 : x + y + 0.5 + 0.02, draw: () => drawWall(this.env, kind, x, y, exterior) });
    }
    for (const d of L.doors) out.push({ k: d.kind === "h" ? d.from + 1 + d.line + 0.03 : d.line + d.from + 1 + 0.03, draw: () => drawDoor(this.env, d) });
    return out.sort((a, b) => a.k - b.k);
  }

  // -------------------------------------------------------------- simulation

  private randomFree(roomFilter?: (r: PlacedRoom | Corridor) => boolean): [number, number] {
    const L = this.L;
    for (let i = 0; i < 400; i++) {
      const x = Math.floor(Math.random() * L.W), y = Math.floor(Math.random() * L.H), k = y * L.W + x;
      const r = L.tileRoom[k];
      if (!r || L.blocked[k] || L.seatOnly[k]) continue;
      if (roomFilter && !roomFilter(r)) continue;
      return [x, y];
    }
    return [1, 1];
  }

  private placeAt(p: { x: number; y: number }, x: number, y: number): void {
    p.x = x + 0.5;
    p.y = y + 0.5;
  }

  private resetMovement(p: Person): void {
    p.path = null; p.spot = null; p.plan = []; p.until = 0;
  }

  private applyState(p: Person, state: PersonState, task?: string): void {
    const wasWorking = p.state !== "idle";
    p.state = state;
    if (task != null) p.task = task;
    if ((state !== "idle") !== wasWorking) { p.until = 0; p.plan = []; p.path = null; }
  }

  /** A lunch rush every 2.5 minutes, 35 s long. */
  private lunchTime(): boolean {
    return this.t % 150 > 115;
  }

  private tick(dt: number, snap: boolean): void {
    this.t += dt;
    if (this.demo) this.demoStep(dt);
    const taken = new Set<string>();
    for (const p of this.people.values()) if (p.spot?.key) taken.add(p.spot.key);
    for (const p of this.people.values()) {
      const working = p.state !== "idle";
      if (working && p.desk) {
        if (!p.spot || p.spot.key !== `desk:${p.id}`) this.goTo(p, { key: `desk:${p.id}`, x: p.desk.x, y: p.desk.y, pose: "desk", face: p.desk.face, tags: [] }, null);
      } else if (!p.path && this.t > p.until) {
        this.nextActivity(p, taken);
      }
      if (snap && p.path && p.path.length) {
        const last = p.path[p.path.length - 1];
        p.x = last[0];
        p.y = last[1];
        p.path = null;
        this.arrive(p);
      }
      this.walk(p, dt);
      if (p.bubble && this.t > p.bubble.until) p.bubble = null;
    }
    for (const m of this.mascots) this.moveMascot(m, dt);
    if (this.camTarget) {
      const k = this.reduceMotion ? 1 : 1 - Math.pow(0.0015, dt);
      this.cam.x += (this.camTarget.x - this.cam.x) * k;
      this.cam.y += (this.camTarget.y - this.cam.y) * k;
      this.cam.s += (this.camTarget.s - this.cam.s) * k;
    }
  }

  private nextActivity(p: Person, taken: Set<string>): void {
    const step: PlanStep | undefined = p.plan.shift();
    if (step) { this.goTo(p, step.spot, step.act); return; }
    const L = this.L;
    const lunch = this.lunchTime();
    const free = (s: Target) => !!s.key && !taken.has(s.key) && s.key !== p.spot?.key;
    const r = Math.random();
    // fetch-then-sit chains: coffee and lunch are carried to a place where they are allowed
    const want: Tag | "wander" | null = lunch ? (r < 0.8 ? "get-food" : "get-coffee") : r < 0.22 ? "get-coffee" : r < 0.3 ? "get-drink" : r < 0.4 ? "wander" : null;
    if (want && want !== "wander") {
      const fetch = L.spots.filter((s) => s.tags.includes(want) && free(s));
      const sitTag = ACTIVITY[want].next;
      const seats = sitTag ? L.spots.filter((s) => s.tags.includes(sitTag) && free(s)) : [];
      if (sitTag && fetch.length && seats.length) {
        const f = pick(fetch, Math.random()), s = pick(seats, Math.random());
        p.plan = [{ spot: s, act: sitTag }];
        this.goTo(p, f, want);
        return;
      }
    }
    if (want === "wander" || !L.spots.length) {
      const [x, y] = this.randomFree((room) => room.type !== "team" || room.id === p.desk?.room);
      this.goTo(p, { key: null, x, y, pose: "stand", face: "S", tags: [] }, null, 3 + Math.random() * 5);
      return;
    }
    const options = L.spots.filter((s) => free(s) && !s.tags.some((t) => t.startsWith("get-")));
    if (!options.length) { p.until = this.t + 3; return; }
    const s = pick(options, Math.random());
    const act = s.tags[0] ?? "chill";
    this.goTo(p, s, act);
  }

  private goTo(p: Person, spot: Target, act: Tag | null, stay?: number): void {
    const path = findPath(this.L, p.x, p.y, spot.x, spot.y);
    p.target = spot;
    p.act = act;
    p.stay = stay;
    p.spot = spot.key ? spot : null;
    if (!path) { this.placeAt(p, spot.x, spot.y); this.arrive(p); return; }
    p.path = path;
  }

  private arrive(p: Person): void {
    const s = p.target;
    p.pose = s?.pose ?? "stand";
    p.dir = s?.face ?? p.dir;
    const a = p.act ? ACTIVITY[p.act] : null;
    if (a) {
      if (a.carry) p.carry = a.carry;
      else if (p.act !== "coffee" && p.act !== "lunch" && p.act !== "chill") p.carry = null;
      if (s?.pose === "hidden" || s?.pose === "swim" || s?.pose === "soak") p.carry = null;
      p.until = this.t + a.dur[0] + Math.random() * (a.dur[1] - a.dur[0]);
      if (Math.random() < 0.55) p.bubble = { text: pick(a.say, Math.random()), emoji: a.emoji, until: this.t + 3.2 };
    } else if (s?.pose === "desk") {
      p.carry = null;
      p.until = Infinity;
    } else {
      p.until = this.t + (p.stay ?? 6);
    }
    if (!a && s?.pose !== "desk") p.carry = null;
  }

  private walk(p: Person, dt: number): void {
    if (!p.path) return;
    const speed = 2.3;
    let left = speed * dt;
    p.pose = "walk";
    while (left > 0 && p.path.length) {
      const [tx, ty] = p.path[0];
      const dx = tx - p.x, dy = ty - p.y, dist = Math.hypot(dx, dy);
      if (Math.abs(dx) > Math.abs(dy)) p.dir = dx > 0 ? "E" : "W";
      else if (dist > 0.001) p.dir = dy > 0 ? "S" : "N";
      if (dist <= left) { p.x = tx; p.y = ty; p.path.shift(); left -= dist; }
      else { p.x += (dx / dist) * left; p.y += (dy / dist) * left; left = 0; }
    }
    if (!p.path.length) { p.path = null; this.arrive(p); }
  }

  private demoStep(dt: number): void {
    this.demoT -= dt;
    if (this.demoT > 0) return;
    this.demoT = 2.5 + Math.random() * 3;
    const list = [...this.people.values()];
    if (!list.length) return;
    const p = pick(list, Math.random());
    this.applyState(p, pick(DEMO_STATES, Math.random()), pick(DEMO_TASKS, Math.random()));
  }

  private makeMascot(): Mascot {
    const [x, y] = this.randomFree((r) => r.type !== "team");
    return { kind: this.L.theme.mascot, x: x + 0.5, y: y + 0.5, path: null, until: 0, dir: "S" };
  }

  private moveMascot(m: Mascot, dt: number): void {
    if (!m.path && this.t > m.until) {
      const [x, y] = this.randomFree((r) => r.type !== "team" || Math.random() < 0.2);
      m.path = findPath(this.L, m.x, m.y, x, y);
      if (!m.path) m.until = this.t + 2;
    }
    if (!m.path) return;
    let left = 1.4 * dt;
    while (left > 0 && m.path.length) {
      const [tx, ty] = m.path[0];
      const dx = tx - m.x, dy = ty - m.y, dist = Math.hypot(dx, dy);
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) m.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "E" : "W") : (dy > 0 ? "S" : "N");
      if (dist <= left) { m.x = tx; m.y = ty; m.path.shift(); left -= dist; } else { m.x += (dx / dist) * left; m.y += (dy / dist) * left; left = 0; }
    }
    if (!m.path.length) { m.path = null; m.until = this.t + 2 + Math.random() * 5; }
  }

  // -------------------------------------------------------------- camera & input

  private resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.cw = Math.max(1, r.width);
    this.ch = Math.max(1, r.height);
    this.canvas.width = Math.round(this.cw * dpr);
    this.canvas.height = Math.round(this.ch * dpr);
    this.dpr = dpr;
    this.camTarget = this.fitFor(this.focusId);
    if (!this.sized) { this.cam = { ...this.camTarget }; this.sized = true; }
  }

  private fitFor(roomId: string | null): Cam {
    const L = this.L;
    const r = roomId ? L.rooms.find((x) => x.id === roomId) : undefined;
    const x0 = r ? r.x : 0, y0 = r ? r.y : 0, x1 = r ? r.x + r.w : L.W, y1 = r ? r.y + r.d : L.H;
    const pts = ([[x0, y0, r ? GLASS_H : WALL_H + 0.4], [x1, y0, WALL_H], [x0, y1, WALL_H], [x1, y1, 0], [x0, y0, 0], [x1, y0, 0], [x0, y1, 0]] as const).map(([x, y, z]) => iso(x, y, z));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    const pad = r ? 0.86 : 0.94;
    let s = Math.min(this.cw / bw, this.ch / bh) * pad;
    if (r) s = Math.min(s, 2.0);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, s };
  }

  private toScreen(x: number, y: number, z = 0): [number, number] {
    const [ix, iy] = iso(x, y, z);
    return [(ix - this.cam.x) * this.cam.s + this.cw / 2, (iy - this.cam.y) * this.cam.s + this.ch / 2];
  }

  private hit(e: MouseEvent): Person | null {
    const r = this.canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    let best: Person | null = null, bd = 1e9;
    for (const p of this.people.values()) {
      if (p.pose === "hidden") continue;
      const [sx, sy] = this.toScreen(p.x, p.y, 0.7);
      const d = Math.hypot(sx - mx, sy - my);
      if (d < 26 * this.cam.s && d < bd) { best = p; bd = d; }
    }
    return best;
  }

  private click(e: MouseEvent): void {
    const p = this.hit(e);
    this.selected = p ? p.id : null;
    this.onSelect(p ? { id: p.id, name: p.name, state: p.state, task: p.task } : null);
  }

  // -------------------------------------------------------------- drawing

  private draw(): void {
    const { ctx, L, env } = this;
    const T = L.theme;
    env.t = this.t;
    env.theme = T;
    env.L = L;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const bg = ctx.createLinearGradient(0, 0, 0, this.ch);
    bg.addColorStop(0, T.bg[0]);
    bg.addColorStop(1, T.bg[1]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.cw, this.ch);
    drawBackdrop(ctx, T, this.t, this.toScreen(L.W / 2, L.H / 2, 0), this.cw, this.ch);
    const s = this.cam.s;
    ctx.setTransform(this.dpr * s, 0, 0, this.dpr * s, this.dpr * (this.cw / 2 - this.cam.x * s), this.dpr * (this.ch / 2 - this.cam.y * s));

    this.drawFloorsCached();
    drawBackWalls(env);

    // furniture and walls are sorted once; people and the mascot are merged in by depth
    const moving: Sprite[] = [];
    for (const p of this.people.values()) {
      if (p.pose === "hidden") continue;
      let k = p.x + p.y + (p.pose === "desk" && p.dir === "S" ? -0.2 : 0.05);
      if (!p.path && p.spot?.onItem && p.spot.itemKey !== undefined) k = Math.max(k, p.spot.itemKey + 0.01);
      moving.push({ k, draw: () => drawPerson(env, p, this.selected === p.id) });
    }
    for (const m of this.mascots) moving.push({ k: m.x + m.y + 0.05, draw: () => drawMascot(env, m) });
    moving.sort((a, b) => a.k - b.k);
    const fixed = this.statics;
    let i = 0, j = 0;
    while (i < fixed.length || j < moving.length) {
      if (j >= moving.length || (i < fixed.length && fixed[i].k <= moving[j].k)) fixed[i++].draw();
      else moving[j++].draw();
    }

    // overlays
    if (this.focusId) dimOutside(ctx, L.rooms.find((r) => r.id === this.focusId));
    if (this.labels) drawRoomLabels(ctx, L.rooms, this.focusId, s);
    if (this.tags) for (const p of this.people.values()) drawTag(env, p, this.selected === p.id, s);
  }

  /** Floors are ~1,000 polygons and never change while the camera rests: draw them once into an offscreen canvas. */
  private drawFloorsCached(): void {
    const c = this.cam, t = this.camTarget;
    const resting = t !== null && Math.abs(c.s - t.s) < 1e-4 && Math.abs(c.x - t.x) < 0.05 && Math.abs(c.y - t.y) < 0.05;
    if (!resting || typeof document === "undefined") { drawFloors(this.env); return; }
    const key = [c.x.toFixed(2), c.y.toFixed(2), c.s.toFixed(4), this.canvas.width, this.canvas.height, this.L.W, this.L.H, this.L.theme.label, this.ver].join();
    if (this.floorKey !== key) {
      this.floorCanvas ??= document.createElement("canvas");
      const off = this.floorCanvas;
      off.width = this.canvas.width;
      off.height = this.canvas.height;
      const offCtx = off.getContext("2d");
      if (!offCtx) { drawFloors(this.env); return; }
      const main = this.ctx;
      offCtx.setTransform(main.getTransform());
      this.g.ctx = offCtx;
      drawFloors(this.env);
      this.g.ctx = main;
      this.floorKey = key;
    }
    const ctx = this.ctx, m = ctx.getTransform();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.floorCanvas!, 0, 0);
    ctx.setTransform(m);
  }
}
