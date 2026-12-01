import { hash, iso, pick } from "../geometry.ts";
import type { Item, Person, Pose } from "../types.ts";
import { rgba, shade, type Env } from "./gfx.ts";

const FULL = Math.PI * 2;

function peopleWith(env: Env, pose: Pose): Person[] {
  const out: Person[] = [];
  for (const p of env.people.values()) if (p.pose === pose) out.push(p);
  return out;
}

/** Furniture: a pure function of (item, world, time). */
export function drawItem(env: Env, it: Item): void {
  const { g, theme: T, t, L } = env;
  const ctx = g.ctx;
  const { x, y } = it;
  switch (it.id) {
    case "table": { // a pod: two desks, monitors both ways
      g.box(x + 0.05, y + 0.08, 0, 0.08, 0.08, 0.72, T.deskLeg); g.box(x + 1.87, y + 0.84, 0, 0.08, 0.08, 0.72, T.deskLeg);
      g.box(x + 0.05, y + 0.05, 0.72, 1.9, 0.9, 0.07, T.desk);
      g.poly([[x + 0.08, y + 0.5, 0.79], [x + 1.92, y + 0.5, 0.79], [x + 1.92, y + 0.5, 0.95], [x + 0.08, y + 0.5, 0.95]], rgba(T.trim, 0.7)); // privacy divider
      for (const d of L.desks) {
        if (!(d.monitor[0] >= x && d.monitor[0] < x + 2 && d.monitor[1] === y)) continue;
        const p = d.agentId != null ? env.people.get(d.agentId) : undefined;
        const state = p?.state;
        const on = !!p && p.state !== "idle" && p.pose === "desk";
        const mx = d.monitor[0] + 0.25, my = d.face === "S" ? y + 0.58 : y + 0.32;
        g.box(mx + 0.2, my, 0.79, 0.08, 0.06, 0.18, "#2a2a2a");
        const glow = d.face === "S" ? "#30343d" : on ? (state === "error" ? "#ff5a5a" : state === "running" ? "#46e39a" : "#7cc4ff") : "#1b2030";
        g.poly([[mx, my, 0.92], [mx + 0.5, my, 0.92], [mx + 0.5, my, 1.24], [mx, my, 1.24]], "#1a1a1a");
        g.poly([[mx + 0.03, my - 0.01, 0.95], [mx + 0.47, my - 0.01, 0.95], [mx + 0.47, my - 0.01, 1.21], [mx + 0.03, my - 0.01, 1.21]], glow);
        if (on && d.face === "N") {
          for (let l = 0; l < 3; l++) {
            const len = 0.32 * hash(l + Math.floor(t * 3) + d.x);
            g.poly([[mx + 0.07, my - 0.012, 1.15 - l * 0.06], [mx + 0.07 + len, my - 0.012, 1.15 - l * 0.06], [mx + 0.07 + len, my - 0.012, 1.13 - l * 0.06], [mx + 0.07, my - 0.012, 1.13 - l * 0.06]], "rgba(255,255,255,.55)");
          }
        }
        g.box(mx + 0.05, d.face === "S" ? y + 0.15 : y + 0.72, 0.79, 0.4, 0.12, 0.02, "#d9d9d9"); // keyboard
        if (hash(d.x * 3 + d.y) > 0.5) g.box(mx + 0.62, d.face === "S" ? y + 0.2 : y + 0.7, 0.79, 0.1, 0.1, 0.12, pick(["#e85d5d", "#f2f2f2", "#3f7fd0"], hash(d.y))); // mug
      }
      break;
    }
    case "chair": {
      const c = T.chair;
      g.box(x + 0.44, y + 0.44, 0, 0.12, 0.12, 0.38, "#444");
      g.box(x + 0.22, y + 0.25, 0.38, 0.56, 0.5, 0.08, c);
      if (it.face === "N") g.box(x + 0.22, y + 0.72, 0.46, 0.56, 0.08, 0.55, c);
      else g.box(x + 0.22, y + 0.2, 0.46, 0.56, 0.08, 0.55, c);
      break;
    }
    case "plant": case "bigplant": {
      const big = it.id === "bigplant";
      g.box(x + 0.3, y + 0.3, 0, 0.4, 0.4, 0.35, pick(["#c8b6a0", "#3d3d3d", "#e8e2d8", "#b0643c"], hash(x + y)));
      const sway = Math.sin(t * 1.3 + x) * 0.03;
      const n = big ? 7 : 5;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * FULL, r = big ? 0.32 : 0.22;
        g.ellipse(x + 0.5 + Math.cos(a) * r * 0.6 + sway, y + 0.5 + Math.sin(a) * r * 0.6, 0.55 + (big ? 0.9 : 0.4) * (0.6 + 0.4 * hash(i + x)), big ? 9 : 6, big ? 14 : 9, shade(T.plant, (hash(i + y) - 0.5) * 0.4));
      }
      break;
    }
    case "tree": {
      g.box(x + 0.42, y + 0.42, 0, 0.16, 0.16, 1.2, "#7a4f2a");
      for (let i = 0; i < 6; i++) g.ellipse(x + 0.5 + (hash(i + x) - 0.5) * 0.5, y + 0.5 + (hash(i + y) - 0.5) * 0.5, 1.5 + hash(i * 3) * 0.8, 16, 13, shade("#3f8f4a", (hash(i + 9) - 0.5) * 0.4));
      if (T.view === "ocean") for (let i = 0; i < 2; i++) g.dot(x + 0.4 + i * 0.2, y + 0.5, 1.7, 3, "#7a5a2a"); // coconuts
      break;
    }
    case "sofa": {
      const c = T.sofa;
      g.box(x + 0.05, y + 0.1, 0, 1.9, 0.8, 0.4, c);
      g.box(x + 0.05, y + 0.05, 0.4, 1.9, 0.22, 0.5, shade(c, -0.08));
      g.box(x + 0.0, y + 0.1, 0.4, 0.15, 0.8, 0.22, shade(c, -0.05)); g.box(x + 1.85, y + 0.1, 0.4, 0.15, 0.8, 0.22, shade(c, -0.05));
      g.box(x + 0.25, y + 0.3, 0.4, 0.4, 0.15, 0.3, T.accent); // cushion
      break;
    }
    case "ballchair": { // a 60s globe chair: white shell, coloured inside, on a pedestal
      g.box(x + 0.4, y + 0.4, 0, 0.2, 0.2, 0.15, "#ddd");
      const [sx, sy] = iso(x + 0.5, y + 0.5, 0.8);
      ctx.beginPath(); ctx.arc(sx, sy, 22, 0, 7); ctx.fillStyle = "#f7f7f7"; ctx.fill();
      ctx.beginPath(); ctx.ellipse(sx + 2, sy + 4, 15, 16, -0.4, 0, 7); ctx.fillStyle = "#d62828"; ctx.fill();
      ctx.beginPath(); ctx.ellipse(sx + 4, sy + 8, 10, 8, -0.4, 0, 7); ctx.fillStyle = "#a61e1e"; ctx.fill();
      ctx.beginPath(); ctx.arc(sx - 8, sy - 10, 4, 0, 7); ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.fill();
      break;
    }
    case "beanbag": {
      const c = pick(["#f59e0b", "#10b981", "#6366f1", "#ef4444"], hash(x * 2 + y));
      g.ellipse(x + 0.5, y + 0.5, 0.2, 18, 11, shade(c, -0.15)); g.ellipse(x + 0.5, y + 0.45, 0.35, 15, 10, c);
      break;
    }
    case "coffee": {
      g.box(x, y + 0.1, 0, 2, 0.8, 0.9, shade(T.desk, -0.15), { top: "#3a3a3a" });
      g.box(x + 0.3, y + 0.2, 0.9, 0.5, 0.45, 0.55, "#2d2d2d");
      g.box(x + 0.35, y + 0.6, 1.05, 0.1, 0.05, 0.05, "#ff9f43");
      g.box(x + 1.2, y + 0.25, 0.9, 0.12, 0.12, 0.14, "#fff"); g.box(x + 1.45, y + 0.3, 0.9, 0.12, 0.12, 0.14, T.accent);
      if (Math.sin(t * 2) > 0) for (let i = 0; i < 3; i++) g.dot(x + 0.55, y + 0.45, 1.6 + ((t * 0.6 + i * 0.3) % 0.9), 2.5, "rgba(255,255,255,.5)");
      break;
    }
    case "arcade": {
      g.box(x + 0.1, y + 0.15, 0, 0.8, 0.7, 1.7, "#5b2a86");
      g.poly([[x + 0.18, y + 0.86, 1.05], [x + 0.82, y + 0.86, 1.05], [x + 0.82, y + 0.86, 1.5], [x + 0.18, y + 0.86, 1.5]], "#0b0b1a");
      for (let i = 0; i < 4; i++) g.dot(x + 0.3 + i * 0.12, y + 0.86, 1.35 - ((t * 0.5 + i * 0.13) % 0.3), 1.6, ["#4ade80", "#f472b6", "#facc15", "#60a5fa"][i]);
      g.poly([[x + 0.12, y + 0.86, 1.55], [x + 0.88, y + 0.86, 1.55], [x + 0.88, y + 0.86, 1.68], [x + 0.12, y + 0.86, 1.68]], "#f472b6");
      g.box(x + 0.15, y + 0.85, 0.85, 0.7, 0.18, 0.06, "#3b1d5e");
      break;
    }
    case "taps": {
      g.box(x, y + 0.1, 0, 2, 0.8, 0.95, "#5a3a22", { top: "#2d2d2d" });
      g.box(x + 0.3, y + 0.3, 0.95, 0.15, 0.15, 0.5, "#c0c0c0"); g.box(x + 0.25, y + 0.25, 1.45, 0.25, 0.25, 0.08, "#d4a017");
      g.box(x + 1.2, y + 0.2, 0.95, 0.5, 0.5, 0.6, "#2f9e7a"); g.box(x + 1.3, y + 0.69, 1.2, 0.3, 0.02, 0.2, "#c9f2e3");
      break;
    }
    case "tv": {
      g.box(x + 0.1, y + 0.05, 0, 1.8, 0.3, 0.45, "#2b2b2b");
      g.poly([[x + 0.15, y + 0.15, 0.7], [x + 1.85, y + 0.15, 0.7], [x + 1.85, y + 0.15, 1.7], [x + 0.15, y + 0.15, 1.7]], "#111");
      const hue = Math.floor(t * 40) % 360;
      g.poly([[x + 0.2, y + 0.16, 0.75], [x + 1.8, y + 0.16, 0.75], [x + 1.8, y + 0.16, 1.65], [x + 0.2, y + 0.16, 1.65]], `hsl(${hue},60%,45%)`);
      break;
    }
    case "shelf": {
      g.box(x + 0.05, y + 0.1, 0, 1.9, 0.5, 1.9, shade(T.desk, -0.3));
      for (let s = 0; s < 4; s++) for (let b = 0; b < 8; b++) {
        const top = 0.45 + s * 0.45 - hash(b + s) * 0.1;
        g.poly([[x + 0.15 + b * 0.22, y + 0.6, 0.15 + s * 0.45], [x + 0.32 + b * 0.22, y + 0.6, 0.15 + s * 0.45], [x + 0.32 + b * 0.22, y + 0.6, top], [x + 0.15 + b * 0.22, y + 0.6, top]], pick(["#c0392b", "#2980b9", "#27ae60", "#f39c12", "#8e44ad", "#ecf0f1"], hash(b * 7 + s)));
      }
      break;
    }
    case "rug": g.poly([[x + 0.1, y + 0.1, 0.004], [x + it.w - 0.1, y + 0.1, 0.004], [x + it.w - 0.1, y + it.d - 0.1, 0.004], [x + 0.1, y + it.d - 0.1, 0.004]], T.rug, shade(T.rug, -0.2)); break;
    case "reception": {
      g.box(x, y + 0.2, 0, 2, 0.7, 1.0, shade(T.desk, -0.05), { top: shade(T.trim, 0.1) });
      g.poly([[x, y + 0.9, 0.3], [x + 2, y + 0.9, 0.3], [x + 2, y + 0.9, 0.42], [x, y + 0.9, 0.42]], T.accent);
      g.box(x + 0.4, y + 0.3, 1.0, 0.35, 0.25, 0.04, "#ddd"); g.box(x + 1.3, y + 0.35, 1.0, 0.15, 0.15, 0.35, T.plant);
      g.dot(x + 1.6, y + 0.5, 1.08, 3, "#d4af37"); // the bell
      break;
    }
    case "dining": {
      // the kitchen floor is always light, so the table is a mid wood in every style (a light desk colour vanished into it)
      g.box(x + 0.05, y + 0.1, 0.72, 2.9, 0.8, 0.07, "#6f4e2f", { top: "#9a7449" });
      g.box(x + 0.15, y + 0.4, 0, 0.1, 0.1, 0.72, "#4a3320"); g.box(x + 2.75, y + 0.4, 0, 0.1, 0.1, 0.72, "#4a3320");
      g.box(x + 1.3, y + 0.35, 0.79, 0.3, 0.3, 0.06, "#f5f5f5"); g.dot(x + 1.45, y + 0.5, 0.9, 4, "#e67e22"); // fruit bowl
      for (let i = 0; i < 3; i++) for (const yy of [y - 0.7, y + 1.3]) { g.box(x + 0.46 + i, yy + 0.16, 0, 0.08, 0.08, 0.42, "#777"); g.ellipse(x + 0.5 + i, yy + 0.2, 0.44, 9, 5, shade(T.chair, 0.1)); }
      break;
    }
    case "fridge": {
      g.box(x, y + 0.1, 0, 1.1, 0.8, 0.9, shade(T.desk, -0.1), { top: "#bfbfbf" });
      g.box(x + 1.2, y + 0.1, 0, 0.75, 0.75, 1.9, "#e5e7eb");
      g.box(x + 1.8, y + 0.85, 0.8, 0.05, 0.02, 0.6, "#9ca3af");
      g.box(x + 0.2, y + 0.3, 0.9, 0.35, 0.3, 0.2, "#d97706"); // pizza box
      break;
    }
    case "yoga": {
      const c = pick(["#a78bfa", "#34d399", "#f472b6", "#60a5fa"], hash(x * 5 + y));
      g.poly([[x + 0.2, y + 0.1, 0.01], [x + 0.8, y + 0.1, 0.01], [x + 0.8, y + 1.9, 0.01], [x + 0.2, y + 1.9, 0.01]], c, shade(c, -0.3));
      break;
    }
    case "bench": {
      g.box(x + 0.1, y + 0.2, 0, 0.12, 0.6, 0.4, "#6b4f2a"); g.box(x + 1.78, y + 0.2, 0, 0.12, 0.6, 0.4, "#6b4f2a");
      g.box(x + 0.05, y + 0.2, 0.4, 1.9, 0.6, 0.08, "#a0703f"); g.box(x + 0.05, y + 0.15, 0.48, 1.9, 0.08, 0.45, "#a0703f");
      break;
    }
    case "picnic": {
      g.box(x + 0.05, y + 0.15, 0.7, 1.9, 0.7, 0.07, "#b07b45");
      g.box(x + 0.05, y - 0.35, 0.4, 1.9, 0.3, 0.06, "#9a6a3a"); g.box(x + 0.05, y + 1.05, 0.4, 1.9, 0.3, 0.06, "#9a6a3a");
      g.box(x + 0.9, y + 0.4, 0, 0.1, 0.1, 0.7, "#6b4f2a");
      g.box(x + 0.7, y + 0.3, 0.77, 0.3, 0.3, 0.12, "#e74c3c"); // basket
      break;
    }
    case "flowers": {
      g.box(x + 0.05, y + 0.1, 0, 1.9, 0.8, 0.3, "#7a4f2a", { top: "#4a3220" });
      for (let i = 0; i < 10; i++) g.dot(x + 0.2 + hash(i + x) * 1.6, y + 0.2 + hash(i + y) * 0.6, 0.42, 3.2, pick(["#f43f5e", "#facc15", "#a855f7", "#fb923c", "#fff"], hash(i * 3)));
      break;
    }
    case "pond": {
      g.poly([[x + 0.1, y + 0.1, 0.02], [x + 1.9, y + 0.1, 0.02], [x + 1.9, y + 1.9, 0.02], [x + 0.1, y + 1.9, 0.02]], "#3b82b6", "#8a8a8a");
      for (let i = 0; i < 2; i++) { const a = t * 0.6 + i * 3; g.ellipse(x + 1 + Math.cos(a) * 0.5, y + 1 + Math.sin(a) * 0.5, 0.03, 5, 3, i ? "#fff" : "#f97316"); }
      g.ellipse(x + 0.5, y + 1.4, 0.03, 7, 4, "#3f8f4a");
      break;
    }
    case "hammock": {
      g.box(x + 0.05, y + 0.45, 0, 0.1, 0.1, 1.1, "#6b4f2a"); g.box(x + 1.85, y + 0.45, 0, 0.1, 0.1, 1.1, "#6b4f2a");
      g.poly([[x + 0.1, y + 0.35, 0.9], [x + 1.9, y + 0.35, 0.9], [x + 1.6, y + 0.65, 0.55], [x + 0.4, y + 0.65, 0.55]], "#f2c14e");
      break;
    }
    case "jacuzzi": {
      g.box(x + 0.05, y + 0.05, 0, 2.9, 2.9, 0.55, "#e8eef2", { top: "#f7fafc" });
      g.poly([[x + 0.3, y + 0.3, 0.5], [x + 2.7, y + 0.3, 0.5], [x + 2.7, y + 2.7, 0.5], [x + 0.3, y + 2.7, 0.5]], "#4cc3d9");
      for (let i = 0; i < 14; i++) { const ph = (t * 0.9 + hash(i) * 3) % 1; g.dot(x + 0.5 + hash(i + 1) * 2, y + 0.5 + hash(i + 2) * 2, 0.5 + ph * 0.15, 2 + ph * 2, `rgba(255,255,255,${0.8 - ph * 0.7})`); }
      break;
    }
    case "sauna": {
      g.box(x + 0.05, y + 0.05, 0, 2.9, 1.9, 2.1, "#b07b45", { top: "#8a5a2f" });
      for (let i = 1; i < 7; i++) g.poly([[x + 0.05, y + 1.95, i * 0.3], [x + 2.95, y + 1.95, i * 0.3], [x + 2.95, y + 1.95, i * 0.3 + 0.02], [x + 0.05, y + 1.95, i * 0.3 + 0.02]], "#8a5a2f");
      g.poly([[x + 1.1, y + 1.96, 0.05], [x + 1.9, y + 1.96, 0.05], [x + 1.9, y + 1.96, 1.8], [x + 1.1, y + 1.96, 1.8]], "rgba(255,200,140,.55)", "#6b4520");
      const inside = peopleWith(env, "hidden").some((p) => p.spot?.room === it.room);
      if (inside) for (let i = 0; i < 4; i++) g.dot(x + 1.5 + Math.sin(t + i) * 0.3, y + 1, 2.2 + ((t * 0.4 + i * 0.25) % 1), 4, "rgba(255,255,255,.45)");
      g.poly([[x + 0.3, y + 1.96, 1.85], [x + 1.0, y + 1.96, 1.85], [x + 1.0, y + 1.96, 2.02], [x + 0.3, y + 1.96, 2.02]], "#3a2412");
      break;
    }
    case "lounger": {
      g.box(x + 0.15, y + 0.1, 0.2, 0.7, 1.8, 0.1, "#f5f5f5");
      g.box(x + 0.15, y + 0.1, 0.3, 0.7, 0.45, 0.35, "#f5f5f5");
      g.poly([[x + 0.2, y + 0.6, 0.31], [x + 0.8, y + 0.6, 0.31], [x + 0.8, y + 1.85, 0.31], [x + 0.2, y + 1.85, 0.31]], T.accent);
      break;
    }
    case "towels": {
      g.box(x + 0.1, y + 0.1, 0, 0.8, 0.6, 1.2, "#c8a27a");
      for (let i = 0; i < 4; i++) g.box(x + 0.15, y + 0.2, 0.15 + i * 0.27, 0.7, 0.5, 0.18, ["#fff", "#a7f3d0", "#fde68a", "#fff"][i]);
      break;
    }
    case "pool": {
      g.box(x, y, -0.02, 5, 3, 0.1, "#e2d6bf");
      g.poly([[x + 0.25, y + 0.25, 0.08], [x + 4.75, y + 0.25, 0.08], [x + 4.75, y + 2.75, 0.08], [x + 0.25, y + 2.75, 0.08]], "#2fb4d6");
      for (let i = 0; i < 6; i++) {
        const ph = t * 0.8 + i, wy = y + 0.6 + 0.2 * Math.sin(ph);
        g.poly([[x + 0.6 + i * 0.7, wy, 0.081], [x + 0.9 + i * 0.7, wy, 0.081], [x + 0.9 + i * 0.7, wy + 0.06, 0.081], [x + 0.6 + i * 0.7, wy + 0.06, 0.081]], "rgba(255,255,255,.55)");
      }
      for (let i = 1; i < 3; i++) g.poly([[x + 0.25, y + i * 0.83 + 0.25, 0.082], [x + 4.75, y + i * 0.83 + 0.25, 0.082], [x + 4.75, y + i * 0.83 + 0.29, 0.082], [x + 0.25, y + i * 0.83 + 0.29, 0.082]], "rgba(255,255,255,.35)");
      g.box(x + 4.5, y + 1.2, 0.08, 0.06, 0.6, 0.9, "#c0c0c0"); // ladder
      break;
    }
    case "flamingo": { // pool float, bobbing
      const b = Math.sin(t * 1.5) * 0.02, fx = x + Math.sin(t * 0.2) * 0.8, fy = y + Math.cos(t * 0.17) * 0.4;
      g.ellipse(fx, fy, 0.12 + b, 14, 7, "#f472b6"); g.ellipse(fx, fy, 0.13 + b, 7, 3.5, "#2fb4d6");
      g.box(fx + 0.15, fy - 0.05, 0.13 + b, 0.08, 0.08, 0.5, "#f472b6"); g.dot(fx + 0.2, fy, 0.7 + b, 4, "#f472b6"); g.dot(fx + 0.28, fy + 0.02, 0.66 + b, 2, "#222");
      break;
    }
    case "umbrella": {
      g.box(x + 0.47, y + 0.47, 0, 0.06, 0.06, 1.7, "#ddd");
      const [sx, sy] = iso(x + 0.5, y + 0.5, 1.75);
      for (let i = 0; i < 8; i++) {
        ctx.beginPath(); ctx.moveTo(sx, sy - 6); ctx.ellipse(sx, sy, 30, 14, 0, (i / 8) * FULL, ((i + 1) / 8) * FULL); ctx.closePath();
        ctx.fillStyle = i % 2 ? "#fff" : T.accent; ctx.fill();
      }
      break;
    }
    case "treadmill": {
      g.box(x + 0.15, y + 0.2, 0, 0.7, 1.7, 0.2, "#2b2b2b");
      g.poly([[x + 0.2, y + 0.3, 0.205], [x + 0.8, y + 0.3, 0.205], [x + 0.8, y + 1.8, 0.205], [x + 0.2, y + 1.8, 0.205]], "#111");
      g.box(x + 0.15, y + 0.15, 0.2, 0.08, 0.08, 1.0, "#666"); g.box(x + 0.77, y + 0.15, 0.2, 0.08, 0.08, 1.0, "#666");
      g.box(x + 0.15, y + 0.1, 1.15, 0.7, 0.2, 0.15, "#444"); g.poly([[x + 0.3, y + 0.3, 1.31], [x + 0.65, y + 0.3, 1.31], [x + 0.65, y + 0.2, 1.31], [x + 0.3, y + 0.2, 1.31]], "#46e39a");
      break;
    }
    case "benchpress": {
      g.box(x + 0.3, y + 0.5, 0, 0.4, 1.3, 0.45, "#1f2937", { top: "#b91c1c" });
      g.box(x + 0.1, y + 0.3, 0, 0.08, 0.08, 1.1, "#666"); g.box(x + 0.82, y + 0.3, 0, 0.08, 0.08, 1.1, "#666");
      const lifting = peopleWith(env, "lift").some((p) => Math.abs(p.x - (x + 0.5)) < 0.6 && Math.abs(p.y - (y + 0.5)) < 0.6);
      const bz = lifting ? 0.85 + 0.25 * Math.abs(Math.sin(t * 2.5)) : 1.1;
      g.box(x - 0.2, y + 0.3, bz, 1.4, 0.06, 0.06, "#bbb");
      for (const ex of [-0.25, 1.1]) g.box(x + ex, y + 0.2, bz - 0.12, 0.12, 0.26, 0.3, "#111");
      break;
    }
    case "bike": {
      g.box(x + 0.4, y + 0.2, 0, 0.2, 0.6, 0.3, "#333"); g.ellipse(x + 0.5, y + 0.25, 0.4, 8, 10, "#e11d48"); g.box(x + 0.42, y + 0.6, 0.3, 0.16, 0.12, 0.5, "#444");
      g.box(x + 0.35, y + 0.55, 0.8, 0.3, 0.25, 0.06, "#111"); g.box(x + 0.45, y + 0.15, 0.3, 0.1, 0.1, 0.75, "#444");
      break;
    }
    case "punchbag": {
      const boxing = peopleWith(env, "box").some((p) => p.x >= x - 0.2 && p.x <= x + it.w + 0.2 && p.y >= y && p.y <= y + it.d + 1.2);
      const sw = Math.sin(t * 4) * (boxing ? 0.08 : 0.01);
      g.box(x + 0.47, y + 0.47, 2.0, 0.06, 0.06, 0.5, "#555"); g.box(x + 0.3 + sw, y + 0.3, 0.7, 0.4, 0.4, 1.3, "#b91c1c");
      break;
    }
    case "weights": {
      g.box(x + 0.1, y + 0.2, 0, 1.8, 0.5, 0.7, "#2b2b2b");
      for (let i = 0; i < 6; i++) g.box(x + 0.2 + i * 0.28, y + 0.3, 0.7, 0.18, 0.3, 0.12, "#555");
      break;
    }
    case "whiteboard": {
      g.box(x + 0.1, y + 0.4, 0, 0.06, 0.06, 1.0, "#777"); g.box(x + 1.84, y + 0.4, 0, 0.06, 0.06, 1.0, "#777");
      g.box(x + 0.05, y + 0.35, 1.0, 1.9, 0.08, 1.0, "#ffffff", { left: "#fafafa" });
      const cols = ["#fde68a", "#a7f3d0", "#fbcfe8", "#bfdbfe"];
      for (let i = 0; i < 6; i++) {
        const x0 = x + 0.2 + (i % 3) * 0.55, zt = 1.75 - Math.floor(i / 3) * 0.4;
        g.poly([[x0, y + 0.44, zt], [x0 + 0.4, y + 0.44, zt], [x0 + 0.4, y + 0.44, zt - 0.3], [x0, y + 0.44, zt - 0.3]], cols[i % 4]);
      }
      break;
    }
    case "signature": drawSignature(env, it); break;
  }
}

/** The lobby centrepiece of the theme. */
function drawSignature(env: Env, it: Item): void {
  const { g, theme: T, t } = env;
  const ctx = g.ctx;
  const { x, y } = it;
  switch (T.signature) {
    case "rocket": {
      g.box(x + 0.2, y + 0.2, 0, 1.6, 1.6, 0.25, "#374151");
      g.box(x + 0.65, y + 0.65, 0.25, 0.7, 0.7, 2.6, "#f3f4f6", { right: "#cbd5e1" });
      g.box(x + 0.65, y + 0.65, 1.4, 0.7, 0.7, 0.35, "#111827");
      const [sx, sy] = iso(x + 1, y + 1, 2.85);
      ctx.beginPath(); ctx.moveTo(sx - 20, sy + 10); ctx.lineTo(sx, sy - 40); ctx.lineTo(sx + 20, sy + 10); ctx.closePath(); ctx.fillStyle = "#ef4444"; ctx.fill();
      for (const [fx, fy] of [[0.5, 1.3], [1.3, 0.5]]) g.box(x + fx, y + fy, 0.25, 0.2, 0.2, 0.6, "#ef4444");
      g.dot(x + 1, y + 1.36, 2.1, 6, "#60a5fa");
      break;
    }
    case "robot-arm": {
      g.box(x + 0.6, y + 0.6, 0, 0.8, 0.8, 0.4, "#facc15");
      const a = Math.sin(t * 0.9) * 0.6;
      const [bx, by] = iso(x + 1, y + 1, 0.4), ex = bx + Math.sin(a) * 40, ey = by - 55, hx = ex + Math.cos(a * 1.5) * 35, hy = ey - 10 + Math.sin(t * 1.3) * 10;
      ctx.lineCap = "round"; ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.fillStyle = "#1f2937";
      for (const [px, py] of [[bx, by], [ex, ey], [hx, hy]]) { ctx.beginPath(); ctx.arc(px, py, 7, 0, 7); ctx.fill(); }
      ctx.strokeStyle = "#9ca3af"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + 10, hy - 8); ctx.moveTo(hx, hy); ctx.lineTo(hx + 12, hy + 5); ctx.stroke();
      break;
    }
    case "runway": {
      g.poly([[x, y + 0.6, 0.06], [x + 2, y + 0.6, 0.06], [x + 2, y + 1.4, 0.06], [x, y + 1.4, 0.06]], "#fff", "#f9a8d4");
      for (let i = 0; i < 5; i++) g.dot(x + 0.2 + i * 0.4, y + 0.62, 0.08, 2.5, `rgba(255,230,120,${0.5 + 0.5 * Math.sin(t * 3 + i)})`);
      g.box(x + 0.1, y + 0.1, 0, 0.06, 0.06, 1.6, "#ddd");
      const [sx, sy] = iso(x + 0.13, y + 0.13, 1.7);
      ctx.beginPath(); ctx.arc(sx, sy, 14, 0, 7); ctx.lineWidth = 4; ctx.strokeStyle = "#fff8e1"; ctx.stroke(); // ring light
      break;
    }
    case "camera": {
      g.box(x + 0.9, y + 0.9, 0, 0.1, 0.1, 1.1, "#222"); g.box(x + 0.6, y + 0.6, 0, 0.8, 0.8, 0.05, "#333");
      g.box(x + 0.7, y + 0.75, 1.1, 0.7, 0.4, 0.4, "#1f1f1f"); g.box(x + 1.4, y + 0.85, 1.15, 0.3, 0.2, 0.3, "#111");
      for (const [cx, cz] of [[0.85, 1.65], [1.25, 1.65]]) {
        const [sx, sy] = iso(x + cx, y + 0.95, cz);
        ctx.beginPath(); ctx.arc(sx, sy, 9, 0, 7); ctx.fillStyle = "#2b2b2b"; ctx.fill(); ctx.strokeStyle = "#555"; ctx.lineWidth = 2; ctx.stroke();
      }
      // clapperboard
      g.box(x + 0.1, y + 1.5, 0, 0.5, 0.06, 0.4, "#111");
      for (let i = 0; i < 4; i++) g.poly([[x + 0.12 + i * 0.12, y + 1.56, 0.42], [x + 0.18 + i * 0.12, y + 1.56, 0.42], [x + 0.22 + i * 0.12, y + 1.56, 0.5], [x + 0.16 + i * 0.12, y + 1.56, 0.5]], "#fff");
      break;
    }
    case "surfboards": {
      for (let i = 0; i < 3; i++) {
        const [sx, sy] = iso(x + 0.3 + i * 0.55, y + 0.3, 1.0);
        ctx.beginPath(); ctx.ellipse(sx, sy, 9, 38, 0.15, 0, 7); ctx.fillStyle = ["#f97316", "#14b8a6", "#facc15"][i]; ctx.fill(); ctx.fillRect(sx - 1, sy - 34, 2, 68);
      }
      g.box(x + 0.6, y + 1.2, 0, 0.8, 0.6, 0.3, "#8a5a2f"); g.dot(x + 1, y + 1.5, 0.45, 6, "#7a5a2a"); // coconut stand
      break;
    }
    case "garage-door": {
      g.box(x + 0.1, y + 0.1, 0, 1.8, 1.8, 0.2, "#4b5563");
      for (let i = 0; i < 3; i++) g.box(x + 0.4 + i * 0.1, y + 0.4 + i * 0.1, 0.2 + i * 0.12, 1, 1, 0.12, "#d97706", { top: "#f59e0b" }); // stacked pizza boxes
      g.box(x + 1.2, y + 0.3, 0.2, 0.5, 0.5, 1.4, "#111827");
      for (let i = 0; i < 5; i++) g.dot(x + 1.45, y + 0.81, 0.4 + i * 0.25, 1.8, Math.sin(t * 5 + i) > 0 ? "#22c55e" : "#14532d"); // home server
      break;
    }
    case "satellite": {
      g.box(x + 0.7, y + 0.7, 0, 0.6, 0.6, 0.6, "#94a3b8");
      const [sx, sy] = iso(x + 1, y + 1, 1.5);
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(Math.sin(t * 0.6) * 0.3);
      ctx.fillStyle = "#e5e7eb"; ctx.fillRect(-8, -8, 16, 16); ctx.fillStyle = "#1e3a8a"; ctx.fillRect(-44, -6, 32, 12); ctx.fillRect(12, -6, 32, 12);
      ctx.strokeStyle = "#93c5fd";
      for (let i = -40; i < 44; i += 8) { ctx.beginPath(); ctx.moveTo(i, -6); ctx.lineTo(i, 6); ctx.stroke(); }
      ctx.restore();
      break;
    }
    case "plant-wall": {
      for (let i = 0; i < 12; i++) g.ellipse(x + 0.2 + (i % 4) * 0.5, y + 0.15, 0.4 + Math.floor(i / 4) * 0.55, 10, 8, shade("#3f8f5a", (hash(i) - 0.5) * 0.5));
      g.box(x + 0.4, y + 0.9, 0, 1.2, 0.7, 0.4, "#9ca3af", { top: "#d1d5db" }); // concrete bench
      break;
    }
    case "sauna-sign": {
      g.box(x + 0.4, y + 0.4, 0, 1.2, 1.2, 0.5, "#8a5a2f", { top: "#b07b45" }); // log pile
      for (let i = 0; i < 6; i++) g.dot(x + 0.55 + (i % 3) * 0.4, y + 1.6, 0.12 + Math.floor(i / 3) * 0.2, 5, "#d2a679");
      g.box(x + 0.9, y + 0.9, 0.5, 0.2, 0.2, 0.8, "#6b4520"); g.box(x + 0.55, y + 0.95, 1.2, 0.9, 0.06, 0.4, "#f3efe7");
      break;
    }
  }
}
