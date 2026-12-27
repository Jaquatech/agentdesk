import type { DB } from "./db.ts";
import type { Vault } from "./crypto.ts";
import { classify, ROLE_WORK, type Role, type Work } from "./modelGuide.ts";
import { findPrice } from "./pricing.ts";
import { testProvider, type ProviderRow } from "./providers/index.ts";

/**
 * Automatic models: an agent whose model is "auto" gets one chosen per call from its provider's models, using the
 * model guide's ratings for the kind of work, the task's difficulty and how many review rounds it has failed.
 */
export const AUTO_MODEL = "auto";
export type Difficulty = "easy" | "normal" | "hard";
export const DIFFICULTIES: Difficulty[] = ["easy", "normal", "hard"];
export const TASK_WORK: Work[] = ROLE_WORK.worker;

export const isAutoModel = (model: string | null | undefined) => (model ?? "").trim().toLowerCase() === AUTO_MODEL;

/** Review rounds a model gets before the task moves one step up: 2 means the third build runs on a stronger model. */
export const ROUNDS_PER_STEP = 2;

export type Choice = { model: string; reason: string };

/**
 * A project's level (God mode asks for it): proto works one step cheaper, serious one step stronger. Planning is not
 * shifted, but a proto or normal project's follow-up plans (once something is merged) run one step below the strongest.
 */
export type Level = "proto" | "normal" | "serious";
export const LEVELS: Level[] = ["proto", "normal", "serious"];
const LEVEL_SHIFT: Record<Level, number> = { proto: -1, normal: 0, serious: 1 };

/** Effort levels a provider can list per model (Antigravity: gemini-4-neon-low … -xhigh). */
const EFFORT = /-(low|medium|high|xhigh)$/i;

/**
 * Picks a model. Candidates are the provider's chat models the guide rates "good" or "best" for this work (the "limited"
 * ones only when nothing is good). They are ordered weakest to strongest by the sum of their ratings, then by price.
 * Planning gets the strongest, or one step below it for a follow-up plan (`followUp`). Otherwise easy = the cheapest candidate; normal = the guide's starter pick (else the
 * cheapest rated "best"); hard = one step above normal. The project level moves that one step down (proto) or up
 * (serious), and each `step` (failed review rounds) one more up, never past the strongest. A model listed in effort levels
 * runs on -medium for easy work, -xhigh once moved up after failed rounds, else -high.
 */
export function chooseModel(db: DB, o: { kind: string; models: string[]; work: Work; difficulty?: Difficulty; step?: number; level?: Level; followUp?: boolean }): Choice | null {
  const all = new Set(o.models);
  type C = { model: string; variants: string[]; rating: number; start: boolean; strength: number; price: number };
  const byBase = new Map<string, C>();
  for (const model of all) {
    if (/-\d{8}$/.test(model) && all.has(model.replace(/-\d{8}$/, ""))) continue;
    const r = classify(model, o.kind);
    if (!r || r.chat === false) continue;
    const base = model.replace(EFFORT, "");
    const known = byBase.get(base);
    if (known) { known.variants.push(model); continue; }
    const strength = Object.values(r.ratings).reduce<number>((s, x) => s + x, 0);
    const price = r.free ? 0 : findPrice(db, model)?.price_out ?? findPrice(db, base)?.price_out ?? findPrice(db, r.example)?.price_out ?? 0;
    byBase.set(base, { model: base, variants: [model], rating: r.ratings[o.work], start: r.start.includes(o.work), strength, price });
  }
  // The Antigravity CLI also lists Claude models; its agents stay on Gemini (Claude has its own provider types).
  const offered = [...byBase.values()];
  const own = o.kind === "antigravity-cli" ? offered.filter((c) => /gemini/i.test(c.model)) : offered;
  const rows = own.length ? own : offered;
  if (!rows.length) return null;
  const good = rows.filter((c) => c.rating >= 2);
  const pool = (good.length ? good : rows.filter((c) => c.rating >= 1)).sort((a, b) => a.strength - b.strength || a.price - b.price || a.model.localeCompare(b.model));
  if (!pool.length) return null;
  const difficulty = o.difficulty ?? "normal";
  const planning = o.work === "planning";
  const starter = pool.findIndex((c) => c.start);
  const best = pool.findIndex((c) => c.rating === 3);
  const normal = starter >= 0 ? starter : best >= 0 ? best : Math.floor((pool.length - 1) / 2);
  const followUp = planning && !!o.followUp;
  let base = planning ? (followUp ? nextWeaker(pool, pool.length - 1) : pool.length - 1) : difficulty === "easy" ? 0 : difficulty === "hard" ? nextStronger(pool, normal) : normal;
  const shift = planning ? 0 : LEVEL_SHIFT[o.level ?? "normal"];
  for (let s = 0; s < Math.abs(shift); s++) base = shift > 0 ? nextStronger(pool, base) : nextWeaker(pool, base);
  let at = base;
  for (let s = 0; s < (o.step ?? 0); s++) at = nextStronger(pool, at);
  const pick = pool[at];
  const movedUp = !!o.step && at !== base;
  const want = movedUp ? ["xhigh", "high", "medium"] : difficulty === "easy" && !planning ? ["medium", "low", "high"] : ["high", "medium", "xhigh"];
  const variant = pick.variants.length === 1 && !EFFORT.test(pick.variants[0]) ? pick.variants[0]
    : want.map((e) => pick.variants.find((v) => v.toLowerCase().endsWith(`-${e}`))).find(Boolean) ?? pick.variants.find((v) => !EFFORT.test(v)) ?? pick.variants[0];
  const why = [followUp ? `follow-up planning, ${o.level ?? "normal"} project` : planning ? "planning: the strongest" : o.work === "review" ? "review" : `${difficulty} ${label(o.work)}`];
  if (shift && o.level) why.push(`${o.level} project`);
  if (movedUp) why.push(`moved up after ${o.step! * ROUNDS_PER_STEP} failed review round${o.step! * ROUNDS_PER_STEP === 1 ? "" : "s"}`);
  return { model: variant, reason: why.join(", ") };
}

/** The next candidate that is stronger (a higher rating sum or price), or the same index at the top. */
function nextStronger(pool: { strength: number; price: number }[], at: number) {
  for (let i = at + 1; i < pool.length; i++) if (pool[i].strength > pool[at].strength || pool[i].price > pool[at].price) return i;
  return at;
}
function nextWeaker(pool: { strength: number; price: number }[], at: number) {
  for (let i = at - 1; i >= 0; i--) if (pool[i].strength < pool[at].strength || pool[i].price < pool[at].price) return i;
  return at;
}

const label = (w: Work) => ({ backend: "code", ui: "UI", small: "small edit", docs: "docs", planning: "planning", review: "review" })[w];

/** The kind of work for a role's call that is not a build: planning for planners, review for reviewers. */
export const roleWork = (role: Role): Work => role === "planner" ? "planning" : role === "reviewer" ? "review" : "backend";

// The models each provider offers, asked once an hour. Claude CLI takes the aliases.
const listed = new Map<number, { at: number; models: string[] }>();
const HOUR = 3_600_000;

export async function providerModels(db: DB, vault: Vault, providerId: number): Promise<string[]> {
  const p = db.prepare("SELECT * FROM providers WHERE id = ?").get(providerId) as ProviderRow | undefined;
  if (!p) return [];
  if (p.kind === "claude-cli") return ["haiku", "sonnet", "opus"];
  const hit = listed.get(p.id);
  if (hit && Date.now() - hit.at < HOUR) return hit.models;
  let models: string[] = [];
  try { models = (await testProvider(db, vault, p)).models ?? []; } catch { /* the provider's default stays the only choice */ }
  if (p.default_model && !models.includes(p.default_model)) models.push(p.default_model);
  listed.set(p.id, { at: Date.now(), models });
  return models;
}

/** For tests. */
export function forgetProviderModels() { listed.clear(); }
