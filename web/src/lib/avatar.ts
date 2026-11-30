/** Shirt, hair and skin colours for an agent: the same palettes and hash as the office (research/redesign/office-engine). */
export type Look = { shirt: string; hair: string; skin: string };

const SHIRTS = ["#3f7fd0", "#d0573f", "#4f9a5a", "#c98b2e", "#8a5bc8", "#2f8f8a", "#c84f8a", "#e2e8f0", "#1f2937", "#f472b6"];
const HAIR = ["#2b1d14", "#5a3a22", "#a0662f", "#d9b26a", "#1a1a1a", "#7b2e1f", "#c9c9c9", "#e97b4f"];
const SKIN = ["#f3d3b6", "#e8b994", "#c98e65", "#8d5a3b", "#5c3a26", "#f6dcc5"];

function hashStr(s: string): number {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return Math.abs(h);
}

/** `appearance` is the agent's JSON text; a valid colour string in it overrides that part of the look. */
export function avatarLook(name: string, id: number, appearance?: string): Look {
  const h = hashStr(name + id);
  const look: Look = { shirt: SHIRTS[h % 10], hair: HAIR[(h >> 4) % 8], skin: SKIN[(h >> 8) % 6] };
  if (!appearance) return look;
  try {
    const o = JSON.parse(appearance) as Record<string, unknown> | null;
    for (const k of ["shirt", "hair", "skin"] as const) {
      const v = o?.[k];
      if (typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v)) look[k] = v;
    }
  } catch { /* keep the hash look */ }
  return look;
}
