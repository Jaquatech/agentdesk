import { iso } from "../geometry.ts";
import type { Mascot } from "../types.ts";
import { roundRect, type Env } from "./gfx.ts";

/** The theme mascot: a small animal or robot that wanders the rooms. All drawn in code. */
export function drawMascot(env: Env, m: Mascot): void {
  const { t } = env;
  const ctx = env.g.ctx;
  const [sx, sy0] = iso(m.x, m.y, 0);
  const hop = m.path ? Math.abs(Math.sin(t * 8)) * 4 : Math.abs(Math.sin(t * 2)) * 1;
  const sy = sy0 - hop;
  const flip = m.dir === "W" || m.dir === "N" ? -1 : 1;
  ctx.beginPath(); ctx.ellipse(sx, sy0, 10, 4, 0, 0, 7); ctx.fillStyle = "rgba(0,0,0,.18)"; ctx.fill();
  ctx.save(); ctx.translate(sx, sy); ctx.scale(flip, 1);
  const C = (x: number, y: number, r: number, f: string) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = f; ctx.fill(); };
  const E = (x: number, y: number, rx: number, ry: number, f: string) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.fillStyle = f; ctx.fill(); };
  const eyes = (x: number, y: number, s = 1.6) => { C(x - 3, y, s, "#111"); C(x + 3, y, s, "#111"); };
  switch (m.kind) {
    case "reindeer":
      E(0, -10, 10, 7, "#8a5a3a"); C(9, -18, 6, "#8a5a3a"); C(14, -17, 2.2, "#e11d48"); eyes(9, -20, 1.2);
      ctx.strokeStyle = "#d9c7a6"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(7, -23); ctx.lineTo(4, -32); ctx.lineTo(0, -34); ctx.moveTo(5, -28); ctx.lineTo(9, -33); ctx.stroke();
      ctx.fillStyle = "#5a3a22"; for (const lx of [-6, -2, 3, 7]) ctx.fillRect(lx, -5, 2.4, 6);
      break;
    case "alien":
      E(0, -10, 8, 10, "#4ade80"); C(0, -24, 9, "#4ade80"); E(-3, -25, 3, 4, "#111"); E(4, -25, 3, 4, "#111");
      ctx.strokeStyle = "#4ade80"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -32); ctx.lineTo(3, -40); ctx.stroke();
      C(3, -41, 2.5, Math.sin(t * 4) > 0 ? "#facc15" : "#fde68a");
      break;
    case "gecko":
      E(0, -4, 12, 4, "#22c55e"); C(12, -5, 5, "#16a34a"); C(13, -7, 1.3, "#111");
      ctx.strokeStyle = "#22c55e"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-12, -4); ctx.quadraticCurveTo(-20, -4 + Math.sin(t * 5) * 4, -24, -8); ctx.stroke();
      for (const [lx, ly] of [[-6, 0], [6, 0]]) { ctx.fillStyle = "#15803d"; ctx.fillRect(lx, ly - 2, 3, 4); }
      break;
    case "vacuum-cat":
      E(0, -3, 13, 5, "#1f2937"); E(0, -5, 13, 5, "#374151"); C(8, -6, 1.5, Math.sin(t * 3) > 0 ? "#22c55e" : "#16a34a");
      E(-1, -13, 8, 6, "#f59e0b"); C(5, -19, 5, "#f59e0b");
      ctx.fillStyle = "#f59e0b"; ctx.beginPath(); ctx.moveTo(2, -23); ctx.lineTo(3, -28); ctx.lineTo(6, -23); ctx.moveTo(6, -23); ctx.lineTo(9, -27); ctx.lineTo(9, -21); ctx.fill();
      C(7, -19, 1, "#111");
      ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-8, -12); ctx.quadraticCurveTo(-14, -18, -11, -24); ctx.stroke();
      break;
    case "dog":
      E(0, -10, 11, 7, "#d4a373"); C(10, -16, 6, "#d4a373"); E(15, -14, 3.5, 2.5, "#f5e6d3"); C(17, -15, 1.3, "#111"); C(10, -18, 1.3, "#111"); E(7, -22, 2.5, 4, "#a0703f");
      ctx.fillStyle = "#a0703f"; for (const lx of [-7, -3, 3, 7]) ctx.fillRect(lx, -5, 2.6, 5);
      ctx.strokeStyle = "#d4a373"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-11, -12); ctx.lineTo(-15, -18 + Math.sin(t * 12) * 3); ctx.stroke();
      break;
    case "astro-pup":
      E(0, -10, 10, 7, "#f5f5f5"); C(9, -18, 8, "rgba(190,230,255,.55)"); C(9, -18, 5.5, "#d4a373"); C(11, -19, 1.2, "#111");
      ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(9, -18, 8, 0, 7); ctx.stroke();
      ctx.fillStyle = "#ef4444"; ctx.fillRect(-4, -15, 6, 4);
      ctx.fillStyle = "#e5e7eb"; for (const lx of [-6, -2, 3, 7]) ctx.fillRect(lx, -5, 2.6, 5);
      break;
    case "bot":
      ctx.fillStyle = "#94a3b8"; roundRect(ctx, -8, -24, 16, 16, 4); ctx.fill();
      ctx.fillStyle = "#0f172a"; ctx.fillRect(-6, -21, 12, 6); C(-3, -18, 1.5, "#38bdf8"); C(3, -18, 1.5, "#38bdf8");
      ctx.fillStyle = "#64748b"; ctx.fillRect(-6, -8, 12, 5); E(-5, -2, 3, 3, "#1f2937"); E(5, -2, 3, 3, "#1f2937");
      ctx.strokeStyle = "#facc15"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(0, -30); ctx.stroke();
      C(0, -31, 2, Math.sin(t * 6) > 0 ? "#ef4444" : "#7f1d1d");
      break;
    case "flamingo":
      ctx.strokeStyle = "#f472b6"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-1, 0); ctx.lineTo(-1, -14); ctx.moveTo(2, 0); ctx.lineTo(2, -8 + Math.sin(t * 3) * 2); ctx.stroke();
      E(0, -18, 9, 6, "#f472b6");
      ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(6, -20); ctx.quadraticCurveTo(10, -30, 6, -34); ctx.stroke();
      C(7, -35, 3.5, "#f472b6");
      ctx.fillStyle = "#111"; ctx.beginPath(); ctx.moveTo(9, -35); ctx.lineTo(13, -33); ctx.lineTo(9, -33); ctx.fill();
      C(7, -36, 0.9, "#111");
      break;
    case "popcorn":
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(-9, -24); ctx.lineTo(9, -24); ctx.lineTo(6, -2); ctx.lineTo(-6, -2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#dc2626";
      for (const sx2 of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(sx2 - 1.5, -24); ctx.lineTo(sx2 + 1.5, -24); ctx.lineTo(sx2 * 0.66 + 1, -2); ctx.lineTo(sx2 * 0.66 - 1, -2); ctx.fill(); }
      for (let i = 0; i < 6; i++) C(-8 + i * 3.2, -26 - (i % 2) * 3, 3.5, "#fef3c7");
      eyes(0, -14, 1.4);
      ctx.fillStyle = "#111"; for (const lx of [-4, 2]) ctx.fillRect(lx, -2, 2, 4);
      break;
  }
  ctx.restore();
}
