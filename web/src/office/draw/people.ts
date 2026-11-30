import { iso } from "../geometry.ts";
import { STATE_EMOJI, STATE_WORDS } from "../catalog.ts";
import type { Person, PersonLook } from "../types.ts";
import { roundRect, shade, type Ctx, type Env } from "./gfx.ts";

/** One character: pose from the simulation, look from the agent's appearance. */
export function drawPerson(env: Env, p: Person, selected: boolean): void {
  const { g, t, theme } = env;
  const ctx = g.ctx;
  const L = p.look;
  const pose = p.path ? "walk" : p.pose;
  const [sx, sy] = iso(p.x, p.y, 0);
  const back = p.dir === "N" || p.dir === "W";
  const flip = p.dir === "W" || p.dir === "S" ? -1 : 1;
  let lift = 0, bob = 0;
  if (pose === "walk") bob = Math.abs(Math.sin(t * 9 + p.id)) * 2;
  if (pose === "run") { bob = Math.abs(Math.sin(t * 12 + p.id)) * 3; lift = 8; }
  if (pose === "cycle") lift = 16;

  // shadow
  ctx.beginPath(); ctx.ellipse(sx, sy, 11, 5, 0, 0, 7); ctx.fillStyle = "rgba(0,0,0,.18)"; ctx.fill();
  if (selected) { ctx.beginPath(); ctx.ellipse(sx, sy, 16, 8, 0, 0, 7); ctx.strokeStyle = theme.accent; ctx.lineWidth = 2.5; ctx.stroke(); }

  if (pose === "swim") {
    const w = Math.sin(t * 3 + p.id) * 3;
    ctx.beginPath(); ctx.ellipse(sx + w, sy - 2, 14, 6, 0, 0, 7); ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.lineWidth = 2; ctx.stroke();
    drawHead(ctx, t, sx + w, sy - 9, L, back, p.id);
    return;
  }
  if (pose === "soak") {
    ctx.beginPath(); ctx.ellipse(sx, sy - 10, 9, 6, 0, 0, 7); ctx.fillStyle = L.skin; ctx.fill();
    drawHead(ctx, t, sx, sy - 22, L, back, p.id);
    ctx.beginPath(); ctx.ellipse(sx, sy - 6, 13, 5, 0, 0, 7); ctx.fillStyle = "rgba(76,195,217,.85)"; ctx.fill();
    return;
  }
  if (pose === "lie" || pose === "yoga" || pose === "lift") {
    const z = pose === "yoga" ? 0.05 : 0.5;
    const [hx, hy] = iso(p.x, p.y - 0.35, z), [fx, fy] = iso(p.x, p.y + 0.45, z);
    ctx.lineCap = "round"; ctx.strokeStyle = L.shirt; ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo((hx + fx) / 2, (hy + fy) / 2); ctx.stroke();
    ctx.strokeStyle = "#2f3b4a"; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo((hx + fx) / 2, (hy + fy) / 2); ctx.lineTo(fx, fy); ctx.stroke();
    if (pose === "yoga") {
      const up = Math.sin(t * 1.2 + p.id) > 0;
      ctx.strokeStyle = L.skin; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo((hx + fx) / 2, (hy + fy) / 2 - 2); ctx.lineTo((hx + fx) / 2 + (up ? 6 : -4), (hy + fy) / 2 - (up ? 22 : 12)); ctx.stroke();
    }
    drawHead(ctx, t, hx, hy - 6, L, false, p.id, 0.95);
    return;
  }

  const legY = sy - lift;
  const seated = pose === "sit" || pose === "desk" || pose === "sit-low";
  const torsoTop = pose === "sit" || pose === "desk" ? sy - 34 : pose === "sit-low" ? sy - 24 : legY - 40 - bob;
  // legs
  ctx.fillStyle = "#2f3b4a";
  if (pose === "walk" || pose === "run") {
    const sw = Math.sin(t * (pose === "run" ? 14 : 9) + p.id) * 4;
    ctx.fillRect(sx - 6 + sw * 0.5, legY - 16 - bob, 5, 16); ctx.fillRect(sx + 1 - sw * 0.5, legY - 16 - bob, 5, 16);
  } else if (seated) {
    ctx.fillRect(sx - 6, torsoTop + 22, 12, 6);
  } else if (pose === "cycle") {
    const c = Math.sin(t * 8) * 3; ctx.fillRect(sx - 5, legY - 14 + c, 4, 12); ctx.fillRect(sx + 1, legY - 14 - c, 4, 12);
  } else {
    ctx.fillRect(sx - 6, legY - 16, 5, 16); ctx.fillRect(sx + 1, legY - 16, 5, 16);
  }
  // shoes
  if (!seated) { ctx.fillStyle = "#1a1a1a"; ctx.fillRect(sx - 7, legY - 2 - bob, 6, 3); ctx.fillRect(sx + 1, legY - 2 - bob, 6, 3); }
  // torso
  const top = pose === "walk" || pose === "stand" || pose === "run" || pose === "box" || pose === "cycle" ? legY - 40 - bob : torsoTop;
  roundRect(ctx, sx - 9, top, 18, 24, 6); ctx.fillStyle = L.shirt; ctx.fill();
  ctx.fillStyle = shade(L.shirt, -0.18); ctx.fillRect(sx - 9, top + 18, 18, 4);
  // role badge colour on the shirt
  if (!back) { ctx.fillStyle = p.role === "planner" ? "#facc15" : p.role === "reviewer" ? "#a78bfa" : "#5eead4"; ctx.fillRect(sx + 2 * flip, top + 6, 3, 3); }
  // arms
  ctx.strokeStyle = L.shirt; ctx.lineWidth = 5; ctx.lineCap = "round";
  const typing = pose === "desk" && p.state !== "idle";
  const swing = pose === "walk" ? Math.sin(t * 9 + p.id) * 5 : pose === "box" ? Math.sin(t * 10) * 8 : typing ? Math.sin(t * 18 + p.id) * 1.5 : 0;
  ctx.beginPath(); ctx.moveTo(sx - 9, top + 6); ctx.lineTo(sx - 12 + swing, top + (typing ? 14 : 20)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx + 9, top + 6); ctx.lineTo(sx + 12 - swing, top + (typing ? 14 : 20)); ctx.stroke();
  // carried item
  if (p.carry && pose !== "desk") { ctx.font = "12px serif"; ctx.textAlign = "center"; ctx.fillText(p.carry, sx + 14 * flip, top + 22); }
  drawHead(ctx, t, sx, top - 9, L, back, p.id);
}

function drawHead(ctx: Ctx, t: number, x: number, y: number, L: PersonLook, back: boolean, id: number, s = 1): void {
  ctx.beginPath(); ctx.arc(x, y, 10 * s, 0, 7); ctx.fillStyle = L.skin; ctx.fill();
  ctx.fillStyle = L.hair;
  const st = L.style;
  ctx.beginPath();
  if (back) { ctx.arc(x, y - 1, 10.5 * s, 0, 7); ctx.fill(); return; }
  ctx.arc(x, y - 2, 10.5 * s, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
  if (st === 1) { ctx.fillRect(x - 10 * s, y - 3, 4 * s, 12 * s); ctx.fillRect(x + 6 * s, y - 3, 4 * s, 12 * s); } // long hair
  if (st === 2) { ctx.beginPath(); ctx.arc(x + 6 * s, y - 10 * s, 4.5 * s, 0, 7); ctx.fill(); } // bun
  if (st === 3) { ctx.beginPath(); ctx.arc(x, y - 6 * s, 11 * s, Math.PI, 0); ctx.fill(); } // afro top
  if (st === 4) { ctx.fillStyle = "#1f2937"; ctx.fillRect(x - 11 * s, y - 6 * s, 22 * s, 3 * s); ctx.fillRect(x - 7 * s, y - 12 * s, 14 * s, 7 * s); } // cap
  // eyes (blink)
  const blink = Math.sin(t * 0.8 + id * 1.7) > 0.985;
  ctx.fillStyle = "#1a1a1a";
  if (blink) { ctx.fillRect(x - 5 * s, y + 1, 3, 1); ctx.fillRect(x + 2 * s, y + 1, 3, 1); }
  else { ctx.fillRect(x - 4.5 * s, y, 2.2, 2.6); ctx.fillRect(x + 2.5 * s, y, 2.2, 2.6); }
  ctx.fillStyle = "rgba(230,120,110,.45)"; ctx.fillRect(x - 7 * s, y + 4, 3, 2); ctx.fillRect(x + 4 * s, y + 4, 3, 2);
}

/** Name pill and state bubble. Both keep a readable size when the camera is zoomed out. */
export function drawTag(env: Env, p: Person, selected: boolean, zoom: number): void {
  if (p.pose === "hidden") return;
  const ctx = env.g.ctx;
  const z = p.pose === "swim" || p.pose === "soak" ? 0.6 : p.pose === "lie" || p.pose === "yoga" ? 0.9 : 1.75;
  const [sx, sy] = iso(p.x, p.y, z);
  const s = 1 / Math.max(0.65, zoom);
  // name
  ctx.font = `600 ${11 * s}px "Instrument Sans", system-ui, sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const nw = ctx.measureText(p.name).width + 12 * s;
  const ny = iso(p.x, p.y, 0)[1] + 12 * s;
  roundRect(ctx, sx - nw / 2, ny - 8 * s, nw, 16 * s, 8 * s);
  ctx.fillStyle = selected ? env.theme.accent : "rgba(15,20,30,.72)"; ctx.fill();
  ctx.fillStyle = "#fff"; ctx.fillText(p.name, sx, ny + 0.5);
  // state bubble
  let text: string | null = null;
  if (p.state !== "idle" && p.pose === "desk") text = `${STATE_EMOJI[p.state]} ${selected && p.task ? p.task : STATE_WORDS[p.state]}`;
  else if (p.bubble) text = `${p.bubble.emoji} ${p.bubble.text}`;
  else if (selected) text = `${p.carry ?? "🙂"} ${STATE_WORDS[p.state]}`;
  if (!text) return;
  ctx.font = `500 ${11 * s}px "Instrument Sans", system-ui, sans-serif`;
  const bw = Math.min(220 * s, ctx.measureText(text).width + 16 * s), by = sy - 18 * s;
  roundRect(ctx, sx - bw / 2, by - 11 * s, bw, 20 * s, 10 * s);
  ctx.fillStyle = p.state === "error" ? "#fee2e2" : "#ffffff"; ctx.fill();
  ctx.beginPath(); ctx.moveTo(sx - 4 * s, by + 9 * s); ctx.lineTo(sx, by + 15 * s); ctx.lineTo(sx + 4 * s, by + 9 * s); ctx.fill();
  ctx.fillStyle = "#111827";
  ctx.save(); ctx.beginPath(); ctx.rect(sx - bw / 2 + 4, by - 11 * s, bw - 8, 20 * s); ctx.clip();
  ctx.fillText(text, sx, by); ctx.restore();
}
