import { DOOR, GLASS_H, SOLID_H, TH, TW, WALL_H, ZU, hash, hashStr, iso } from "../geometry.ts";
import { ROOM_TYPES } from "../catalog.ts";
import type { Corridor, Door, PlacedRoom, Theme, WindowView } from "../types.ts";
import { convexHull, initials, rgba, roundRect, shade, type Ctx, type Env, type Gfx } from "./gfx.ts";

const TEAM_COLORS = ["#3f7fd0", "#d0573f", "#4f9a5a", "#c98b2e", "#8a5bc8", "#2f8f8a", "#c84f8a"];

export function teamColor(r: { id: string }): string {
  return TEAM_COLORS[hashStr(r.id) % 7];
}

/** Soft spotlight behind the building and a few theme particles in the void. Screen space. */
export function drawBackdrop(ctx: Ctx, T: Theme, t: number, center: [number, number], cw: number, ch: number): void {
  const [cx, cy] = center;
  const rad = Math.max(cw, ch) * 0.7;
  const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, rad);
  g.addColorStop(0, rgba(T.accent, 0.22));
  g.addColorStop(1, rgba(T.accent, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, cw, ch);
  if (T.view === "space" || T.view === "aurora" || T.view === "launchpad") {
    for (let i = 0; i < 90; i++) {
      const x = hash(i) * cw, y = hash(i + 99) * ch, tw = 0.5 + 0.5 * Math.sin(t * 2 + i);
      ctx.fillStyle = `rgba(255,255,255,${0.25 + 0.5 * tw * hash(i + 7)})`;
      ctx.fillRect(x, y, 1.6, 1.6);
    }
  }
}

export function floorColor(T: Theme, room: PlacedRoom | Corridor, x: number, y: number): string {
  const chk = (x + y) % 2 === 0;
  const kind = room.type === "corridor" ? "corridor" : ROOM_TYPES[room.type].floor;
  switch (kind) {
    case "grass": return shade("#5fa45a", (hash(x * 13 + y * 7) - 0.5) * 0.16);
    case "spa": return chk ? "#d7ece9" : "#cbe3df";
    case "pooldeck": return chk ? "#e9dcc3" : "#e1d2b6";
    case "gym": return chk ? "#3b3f46" : "#363a41";
    case "kitchen": return chk ? "#f1ece4" : "#e2d9cc";
    case "lounge": return shade(T.floor, chk ? 0.04 : -0.02);
    case "lobby": return T.checker ? (chk ? T.floor : T.floorB) : shade(T.floor, chk ? 0.08 : 0.02);
    case "corridor": return shade(T.corridor, chk ? 0.03 : 0);
    default: return chk ? T.floor : T.floorB;
  }
}

/** Slab, tiles, hazard stripes and team carpets. About 1,000 polygons: the view caches this while the camera rests. */
export function drawFloors({ g, theme: T, L }: Env): void {
  g.box(0, 0, -0.35, L.W, L.H, 0.35, shade(T.trim, -0.3));
  for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
    const r = L.tileRoom[y * L.W + x];
    if (!r) continue;
    g.poly([[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]], floorColor(T, r, x, y));
  }
  if (T.hazard) {
    for (const c of L.corridors) for (let x = 0; x < c.w; x++) {
      g.poly([[x, c.y, 0.001], [x + 0.5, c.y, 0.001], [x + 0.5, c.y + 0.12, 0.001], [x, c.y + 0.12, 0.001]], x % 2 ? "#111" : "#facc15");
    }
  }
  for (const r of L.rooms) if (r.type === "team") {
    g.poly([[r.x + 0.25, r.y + 0.25, 0.002], [r.x + r.w - 0.25, r.y + 0.25, 0.002], [r.x + r.w - 0.25, r.y + r.d - 0.25, 0.002], [r.x + 0.25, r.y + r.d - 0.25, 0.002]], rgba(teamColor(r), 0.14));
  }
}

/** The two full-height back walls with windows, the sign and the theme extras. */
export function drawBackWalls(env: Env): void {
  const { g, theme: T, L } = env;
  const t = 0.18;
  // y=0 wall (runs to the right) and x=0 wall (runs to the left)
  g.box(0, -t, 0, L.W, t, WALL_H, T.wall, { left: T.wall, top: shade(T.trim, 0.1) });
  g.box(-t, -t, 0, t, L.H + t, WALL_H, T.wallSide, { right: T.wallSide, top: shade(T.trim, 0.1) });
  // skirting
  g.poly([[0, 0, 0], [L.W, 0, 0], [L.W, 0, 0.12], [0, 0, 0.12]], shade(T.trim, -0.1));
  g.poly([[0, 0, 0], [0, L.H, 0], [0, L.H, 0.12], [0, 0, 0.12]], shade(T.trim, -0.2));
  // windows along both walls, skipping the lobby logo area and room seams
  const lobby = L.rooms.find((r) => r.type === "lobby");
  const logoX0 = lobby ? lobby.x + 1 : 0, logoX1 = lobby ? lobby.x + Math.min(lobby.w - 1, 7) : 0;
  for (let x = 1; x < L.W - 1; x += 3) {
    if (x + 2 > logoX0 && x < logoX1) continue;
    windowX(env, x + 0.2, x + 2.0);
  }
  for (let y = 1; y < L.H - 1; y += 3) windowY(env, y + 0.2, y + 2.0);
  // posters / room decor on back walls
  for (const r of L.rooms) {
    if (r.y === 0 && r.type === "gym") wallMirror(g, r.x + 1, r.x + 3, 0.5, 2.1);
  }
  if (lobby) drawLogo(env, lobby);
  drawSignatureWall(env);
}

function wallMirror(g: Gfx, x0: number, x1: number, z0: number, z1: number): void {
  g.poly([[x0, 0.01, z0], [x1, 0.01, z0], [x1, 0.01, z1], [x0, 0.01, z1]], "#9fd3ff", "rgba(0,0,0,.25)");
  g.poly([[x0 + 0.3, 0.012, z1 - 0.2], [x0 + 0.8, 0.012, z1 - 0.2], [x0 + 0.4, 0.012, z0 + 0.2], [x0 + 0.1, 0.012, z0 + 0.2]], "rgba(255,255,255,.35)");
}

const SKIES: Record<WindowView, [string, string]> = {
  aurora: ["#0e2340", "#1d3b5e"], space: ["#05030d", "#120a2a"], ocean: ["#7fd3f0", "#bfeaf7"], city: ["#8fb8e0", "#cfe3f5"],
  street: ["#f0b27a", "#f7d7a8"], launchpad: ["#0b1d33", "#20446e"], factory: ["#7a8590", "#a9b3bc"], boulevard: ["#f4b6cf", "#fde2ea"], hills: ["#f08a4b", "#fbd38d"],
};

type Plane = (u: number, v: number) => [number, number, number];

function windowX({ g, theme: T, t }: Env, x0: number, x1: number): void { // on the y=0 plane
  const z0 = 0.9, z1 = 2.25, y = 0.015;
  const [a, b] = SKIES[T.view];
  g.poly([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], a);
  windowView(g, T.view, t, (u, v) => [x0 + (x1 - x0) * u, y, z0 + (z1 - z0) * v], b);
  g.poly([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], null, shade(T.trim, -0.2));
  const xm = (x0 + x1) / 2;
  g.poly([[xm - 0.03, y, z0], [xm + 0.03, y, z0], [xm + 0.03, y, z1], [xm - 0.03, y, z1]], shade(T.trim, -0.1));
  g.poly([[x0 - 0.05, y, z0 - 0.08], [x1 + 0.05, y, z0 - 0.08], [x1 + 0.05, y + 0.12, z0 - 0.02], [x0 - 0.05, y + 0.12, z0 - 0.02]], shade(T.wall, -0.15));
}

function windowY({ g, theme: T, t }: Env, y0: number, y1: number): void { // on the x=0 plane
  const z0 = 0.9, z1 = 2.25, x = 0.015;
  const [a, b] = SKIES[T.view];
  g.poly([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], a);
  windowView(g, T.view, t, (u, v) => [x, y0 + (y1 - y0) * u, z0 + (z1 - z0) * v], b);
  g.poly([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], null, shade(T.trim, -0.2));
  const ym = (y0 + y1) / 2;
  g.poly([[x, ym - 0.03, z0], [x, ym + 0.03, z0], [x, ym + 0.03, z1], [x, ym - 0.03, z1]], shade(T.trim, -0.1));
}

/** Paints the view through a window. P(u, v) maps 0..1 window coords to world. */
function windowView(g: Gfx, view: WindowView, t: number, P: Plane, light: string): void {
  const ctx = g.ctx;
  const fillPath = (pts: [number, number][], fill: string) => {
    ctx.beginPath();
    pts.forEach(([sx, sy], i) => { if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const toScreen = (p: [number, number, number]) => iso(p[0], p[1], p[2]);
  const quad = (u0: number, v0: number, u1: number, v1: number, fill: string) => fillPath([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)].map(toScreen), fill);
  const tri = (u0: number, u1: number, v0: number, v1: number, fill: string) => fillPath([P(u0, v0), P(u1, v0), P((u0 + u1) / 2, v1)].map(toScreen), fill);
  const circle = (u: number, v: number, r: number, fill: string) => {
    const [sx, sy] = toScreen(P(u, v));
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, 7);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  quad(0, 0.55, 1, 1, light);
  switch (view) {
    case "aurora":
      quad(0, 0.55, 1, 0.8, rgba("#38f5a0", 0.25 + 0.15 * Math.sin(t)));
      for (let i = 0; i < 4; i++) tri(i * 0.25, i * 0.25 + 0.3, 0, 0.45, "#1f4d3a");
      quad(0, 0, 1, 0.08, "#e8f1f7");
      break;
    case "space":
      for (let i = 0; i < 8; i++) circle(hash(i + 1), 0.1 + hash(i + 5) * 0.85, 0.9, "#fff");
      circle(0.7, 0.65, 6, "#e8a76b");
      break;
    case "ocean":
      quad(0, 0, 1, 0.42, "#1f8fb5");
      quad(0, 0.42, 1, 0.46, "rgba(255,255,255,.6)");
      circle(0.75, 0.75, 5, "#ffd36b");
      break;
    case "city":
      for (let i = 0; i < 6; i++) quad(i / 6, 0, i / 6 + 0.13, 0.25 + hash(i + 3) * 0.5, i % 2 ? "#5d7590" : "#4a6079");
      break;
    case "street":
      quad(0, 0, 1, 0.2, "#6b6b6b");
      tri(0.1, 0.5, 0.2, 0.55, "#8a4a3a"); tri(0.55, 0.95, 0.2, 0.6, "#a35a45");
      circle(0.8, 0.85, 5, "#ffe08a");
      break;
    case "launchpad":
      quad(0, 0, 1, 0.18, "#2b3646");
      quad(0.42, 0.18, 0.58, 0.75, "#e5e7eb"); tri(0.42, 0.58, 0.75, 0.92, "#ef4444");
      break;
    case "factory":
      quad(0.05, 0, 0.35, 0.6, "#5b636b"); quad(0.1, 0.6, 0.18, 0.9, "#4b535b");
      quad(0.5, 0, 0.95, 0.45, "#6b737b");
      circle(0.14, 0.95 + 0.03 * Math.sin(t), 4, "rgba(220,220,220,.7)");
      break;
    case "boulevard":
      for (let i = 0; i < 4; i++) quad(i * 0.25 + 0.03, 0, i * 0.25 + 0.2, 0.55, "#f7e7d0");
      quad(0, 0.0, 1, 0.08, "#c4a484");
      break;
    case "hills":
      tri(-0.2, 0.6, 0, 0.5, "#8a5a3a"); tri(0.3, 1.2, 0, 0.42, "#7a4a2a");
      quad(0.15 + 0.1 * Math.sin(t * 0.7), 0.6, 0.18 + 0.1 * Math.sin(t * 0.7), 1, "rgba(255,255,200,.35)");
      break;
  }
}

const signImages = new Map<string, HTMLImageElement>();

/** The uploaded sign picture once the browser has decoded it; starts loading on first ask, null until then. */
function signImage(src: string | undefined): HTMLImageElement | null {
  if (!src) return null;
  let img = signImages.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    signImages.set(src, img);
    if (signImages.size > 4) signImages.delete(signImages.keys().next().value as string);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** The company sign: an extruded, lit slab on the lobby's back wall. */
function drawLogo({ g, theme: T, L, t }: Env, lobby: PlacedRoom): void {
  const ctx = g.ctx;
  const x0 = lobby.x + 1.3, x1 = lobby.x + Math.min(lobby.w - 1.3, 7.2);
  const z0 = 1.05, z1 = 2.35;
  const color = L.logo.color && L.logo.color !== "auto" ? L.logo.color : T.accent;
  const text = L.company;
  // wall plane transform: u along x (wall), v down; one unit = one tile / one z unit
  const [ox, oy] = iso(x0, 0.02, z1);
  const ux = TW / 2, uy = TH / 2, vx = 0, vy = ZU;
  const depth = [-TW / 2 * 0.14, TH / 2 * 0.14]; // toward the viewer (+y)
  const w = x1 - x0, h = z1 - z0;
  ctx.save();
  // glow on the wall
  ctx.transform(ux, uy, vx, vy, ox, oy);
  const pulse = 0.75 + 0.25 * Math.sin(t * 1.6);
  const rg = ctx.createRadialGradient(w / 2, h / 2, 0.1, w / 2, h / 2, w * 0.75);
  rg.addColorStop(0, rgba(color, 0.45 * pulse));
  rg.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = rg;
  ctx.fillRect(-0.6, -0.6, w + 1.2, h + 1.2);
  ctx.restore();
  // back plate (darker), then front plate offset toward viewer
  const plate = (dx: number, dy: number, fill: string, stroke?: string) => {
    ctx.save();
    ctx.translate(dx, dy);
    ctx.transform(ux, uy, vx, vy, ox, oy);
    roundRect(ctx, 0, 0, w, h, 0.22);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) { ctx.lineWidth = 0.03; ctx.strokeStyle = stroke; ctx.stroke(); }
    ctx.restore();
  };
  for (let i = 0; i <= 6; i++) plate((depth[0] * i) / 6, (depth[1] * i) / 6, shade(color, -0.55 + i * 0.02));
  plate(depth[0], depth[1], shade(color, -0.35), shade(color, 0.3));
  // face with text
  ctx.save();
  ctx.translate(depth[0], depth[1]);
  ctx.transform(ux, uy, vx, vy, ox, oy);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, shade(color, -0.1));
  grad.addColorStop(1, shade(color, -0.42));
  roundRect(ctx, 0.06, 0.06, w - 0.12, h - 0.12, 0.18);
  ctx.fillStyle = grad;
  ctx.fill();
  // emblem
  const er = h * 0.32, ex = 0.22 + er, ey = h / 2;
  ctx.shadowColor = rgba(T.lights, 0.9);
  ctx.shadowBlur = 0.35 * pulse;
  ctx.beginPath();
  ctx.arc(ex, ey, er, 0, 7);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.fillStyle = shade(color, -0.2);
  const glyph = L.logo.glyph ?? "bolt";
  const pic = signImage(L.logo.image);
  if (pic) {
    // the uploaded picture, fitted inside the white disc
    const iw = pic.naturalWidth || 1, ih = pic.naturalHeight || 1;
    const f = (er * 1.7) / Math.max(iw, ih);
    ctx.save();
    ctx.shadowColor = "transparent";
    ctx.beginPath();
    ctx.arc(ex, ey, er, 0, 7);
    ctx.clip();
    ctx.drawImage(pic, ex - (iw * f) / 2, ey - (ih * f) / 2, iw * f, ih * f);
    ctx.restore();
  } else if (glyph === "bolt") {
    ctx.beginPath();
    ctx.moveTo(ex + er * 0.15, ey - er * 0.75); ctx.lineTo(ex - er * 0.4, ey + er * 0.1); ctx.lineTo(ex, ey + er * 0.1);
    ctx.lineTo(ex - er * 0.15, ey + er * 0.75); ctx.lineTo(ex + er * 0.45, ey - er * 0.1); ctx.lineTo(ex + er * 0.05, ey - er * 0.1);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.font = `800 ${er}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials(text), ex, ey + er * 0.05);
  }
  // name
  ctx.shadowColor = rgba(T.lights, 1);
  ctx.shadowBlur = 0.5 * pulse;
  ctx.fillStyle = "#ffffff";
  const fs = Math.min(h * 0.42, (w - ex - er - 0.5) / Math.max(4, text.length) * 1.9);
  ctx.font = `800 ${fs}px "Bricolage Grotesque", system-ui, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, ex + er + 0.22, ey + fs * 0.05);
  ctx.restore();
  // two spotlights above the sign
  for (const fx of [0.2, 0.8]) {
    const lx = x0 + w * fx;
    g.box(lx - 0.06, 0.02, z1 + 0.15, 0.12, 0.3, 0.1, "#222");
    const [sx, sy] = iso(lx, 0.3, z1 + 0.12);
    const cone = ctx.createLinearGradient(sx, sy, sx, sy + 60);
    cone.addColorStop(0, rgba(T.lights, 0.35 * pulse));
    cone.addColorStop(1, rgba(T.lights, 0));
    ctx.beginPath();
    ctx.moveTo(sx - 3, sy); ctx.lineTo(sx + 3, sy); ctx.lineTo(sx + 26, sy + 60); ctx.lineTo(sx - 26, sy + 60);
    ctx.closePath();
    ctx.fillStyle = cone;
    ctx.fill();
  }
}

/** Theme extras painted on the left back wall: a mission clock or a neon sign. */
function drawSignatureWall({ g, theme: T, L, t }: Env): void {
  const ctx = g.ctx;
  const y = Math.min(L.H - 3, 4);
  if (T.view === "launchpad") {
    g.poly([[0.02, y, 1.6], [0.02, y + 2.4, 1.6], [0.02, y + 2.4, 2.2], [0.02, y, 2.2]], "#111827");
    const [sx, sy] = iso(0.02, y + 1.2, 1.9);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.transform(1, -0.5, 0, 1, 0, 0);
    ctx.fillStyle = "#ef4444";
    ctx.font = "700 14px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const s = Math.floor(t) % 60;
    ctx.fillText(`T-00:${String(59 - s).padStart(2, "0")}`, 0, 0);
    ctx.restore();
  }
  if (T.view === "hills" || T.view === "boulevard") {
    const [sx, sy] = iso(0.02, y + 1.2, 1.8);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.transform(1, -0.5, 0, 1, 0, 0);
    ctx.shadowColor = T.accent;
    ctx.shadowBlur = 12;
    ctx.fillStyle = shade(T.accent, 0.5);
    ctx.font = "italic 800 18px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText(T.view === "hills" ? "Action!" : "Strike a pose", 0, 0);
    ctx.restore();
  }
}

/** One tile of interior wall: a low solid base with glass above (exterior walls are low and solid). */
export function drawWall({ g, theme: T }: Env, kind: string, x: number, y: number, exterior: boolean): void {
  const t = 0.1;
  const solid = exterior ? 0.32 : SOLID_H;
  const base = shade(T.wall, -0.05);
  if (kind === "h") {
    g.box(x, y - t / 2, 0, 1, t, solid, base, { top: shade(T.trim, 0.1) });
    if (!exterior) {
      g.poly([[x, y, solid], [x + 1, y, solid], [x + 1, y, GLASS_H], [x, y, GLASS_H]], rgba(T.glass, 0.16));
      g.poly([[x, y, GLASS_H - 0.04], [x + 1, y, GLASS_H - 0.04], [x + 1, y, GLASS_H], [x, y, GLASS_H]], shade(T.trim, -0.1));
      if (x % 3 === 0) g.poly([[x + 0.25, y, solid + 0.2], [x + 0.45, y, solid + 0.2], [x + 0.75, y, GLASS_H - 0.3], [x + 0.55, y, GLASS_H - 0.3]], "rgba(255,255,255,.18)");
    }
  } else {
    g.box(x - t / 2, y, 0, t, 1, solid, base, { top: shade(T.trim, 0.1) });
    if (!exterior) {
      g.poly([[x, y, solid], [x, y + 1, solid], [x, y + 1, GLASS_H], [x, y, GLASS_H]], rgba(T.glass, 0.16));
      g.poly([[x, y, GLASS_H - 0.04], [x, y + 1, GLASS_H - 0.04], [x, y + 1, GLASS_H], [x, y, GLASS_H]], shade(T.trim, -0.1));
    }
  }
}

/** Doors are drawn open, the leaf flat against the wall beside the opening, so nothing ever blocks the way. */
export function drawDoor({ g, theme: T }: Env, d: Door): void {
  const frame = shade(T.trim, -0.15), leaf = shade(T.trim, 0.25);
  const H = 2.05;
  if (d.kind === "h") {
    const y = d.line;
    g.box(d.from - 0.06, y - 0.06, 0, 0.12, 0.12, GLASS_H, frame);
    g.box(d.to - 0.06, y - 0.06, 0, 0.12, 0.12, GLASS_H, frame);
    g.box(d.from, y - 0.05, H, DOOR, 0.1, GLASS_H - H, frame);
    g.poly([[d.to + 0.05, y + 0.1, 0.02], [d.to + 0.95, y + 0.1, 0.02], [d.to + 0.95, y + 0.1, H - 0.05], [d.to + 0.05, y + 0.1, H - 0.05]], rgba(leaf, 0.85), frame);
    g.dot(d.to + 0.85, y + 0.12, 1.0, 1.6, "#d4af37");
    g.poly([[d.from, y - 0.1, 0.003], [d.to, y - 0.1, 0.003], [d.to, y + 0.1, 0.003], [d.from, y + 0.1, 0.003]], rgba(T.trim, 0.5));
  } else {
    const x = d.line;
    g.box(x - 0.06, d.from - 0.06, 0, 0.12, 0.12, GLASS_H, frame);
    g.box(x - 0.06, d.to - 0.06, 0, 0.12, 0.12, GLASS_H, frame);
    g.box(x - 0.05, d.from, H, 0.1, DOOR, GLASS_H - H, frame);
    g.poly([[x + 0.1, d.to + 0.05, 0.02], [x + 0.1, d.to + 0.95, 0.02], [x + 0.1, d.to + 0.95, H - 0.05], [x + 0.1, d.to + 0.05, H - 0.05]], rgba(leaf, 0.85), frame);
    g.dot(x + 0.12, d.to + 0.85, 1.0, 1.6, "#d4af37");
    g.poly([[x - 0.1, d.from, 0.003], [x + 0.1, d.from, 0.003], [x + 0.1, d.to, 0.003], [x - 0.1, d.to, 0.003]], rgba(T.trim, 0.5));
  }
}

/** Darkens everything but the focused room (floor plus its walls), so the room reads as a stage. */
export function dimOutside(ctx: Ctx, r: PlacedRoom | undefined): void {
  if (!r) return;
  const pts: [number, number][] = [];
  for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.d], [r.x, r.y + r.d]]) {
    for (const z of [0, x === r.x && y === r.y ? WALL_H : GLASS_H]) pts.push(iso(x, y, z));
  }
  const hull = convexHull(pts);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-1e5, -1e5, 2e5, 2e5);
  hull.forEach(([x, y], i) => { if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.closePath();
  ctx.fillStyle = "rgba(6,8,14,.55)";
  ctx.fill("evenodd");
  ctx.restore();
}

/** Room names on the door. Size keeps a readable minimum at any zoom. */
export function drawRoomLabels(ctx: Ctx, rooms: readonly PlacedRoom[], focusId: string | null, zoom: number): void {
  const s = 1 / Math.max(0.6, zoom);
  for (const r of rooms) {
    if (focusId && focusId !== r.id) continue;
    const [sx, sy] = iso(r.x + 0.3, r.y + 0.3, GLASS_H + 0.25);
    const label = `${ROOM_TYPES[r.type].icon} ${r.name}`;
    ctx.font = `700 ${12.5 * s}px "Bricolage Grotesque", system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const w = ctx.measureText(label).width + 18 * s;
    roundRect(ctx, sx, sy - 11 * s, w, 22 * s, 11 * s);
    ctx.fillStyle = "rgba(12,16,26,.78)";
    ctx.fill();
    if (r.type === "team") { ctx.beginPath(); ctx.arc(sx + w - 2 * s, sy - 9 * s, 3.5 * s, 0, 7); ctx.fillStyle = teamColor(r); ctx.fill(); }
    ctx.fillStyle = "#fff";
    ctx.fillText(label, sx + 9 * s, sy + 0.5);
  }
}
