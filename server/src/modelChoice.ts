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
 * Picks a model. Candidates are the provider's chat models the guide rates "good" or "best" for this work (the "limited"
 * ones only when nothing is good). They are ordered weakest to strongest by the sum of their ratings, then by price.
 * easy = the cheapest candidate; normal = the guide's starter pick (else the cheapest rated "best"); hard = one step
 * above normal. Each `step` moves one more up, never past the strongest.
 */
export function chooseModel(db: DB, o: { kind: string; models: string[]; work: Work; difficulty?: Difficulty; step?: number }): Choice | null {
  const all = new Set(o.models);
  type C = { model: string; rating: number; start: boolean; strength: number; price: number };
  const rows: C[] = [];
  for (const model of all) {
    if (/-\d{8}$/.test(model) && all.has(model.replace(/-\d{8}$/, ""))) continue;
    const r = classify(model, o.kind);
    if (!r || r.chat === false) continue;
    const strength = Object.values(r.ratings).reduce<number>((s, x) => s + x, 0);
    const price = r.free ? 0 : findPrice(db, model)?.price_out ?? findPrice(db, r.example)?.price_out ?? 0;
    rows.push({ model, rating: r.ratings[o.work], start: r.start.includes(o.work), strength, price });
  }
  if (!rows.length) return null;
  const good = rows.filter((c) => c.rating >= 2);
  const pool = (good.length ? good : rows.filter((c) => c.rating >= 1)).sort((a, b) => a.strength - b.strength || a.price - b.price || a.model.localeCompare(b.model));
  if (!pool.length) return null;
  const difficulty = o.difficulty ?? "normal";
  const starter = pool.findIndex((c) => c.start);
  const best = pool.findIndex((c) => c.rating === 3);
  const normal = starter >= 0 ? starter : best >= 0 ? best : Math.floor((pool.length - 1) / 2);
  const base = difficulty === "easy" ? 0 : difficulty === "hard" ? Math.min(pool.length - 1, nextStronger(pool, normal)) : normal;
  let at = base;
  for (let s = 0; s < (o.step ?? 0); s++) at = nextStronger(pool, at);
  const pick = pool[Math.min(at, pool.length - 1)];
  const why = [`${o.work === "planning" || o.work === "review" ? o.work : `${difficulty} ${label(o.work)}`}`];
  if (o.step && at !== base) why.push(`moved up after ${o.step * ROUNDS_PER_STEP} failed review round${o.step * ROUNDS_PER_STEP === 1 ? "" : "s"}`);
  return { model: pick.model, reason: why.join(", ") };
}

/** The next candidate that is stronger (a higher rating sum), or the same index at the top. */
function nextStronger(pool: { strength: number; price: number }[], at: number) {
  for (let i = at + 1; i < pool.length; i++) if (pool[i].strength > pool[at].strength || pool[i].price > pool[at].price) return i;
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
