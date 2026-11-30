/** Pure helpers for the Reports tab. The types mirror `server/src/dataFactory/report.ts`. */

export interface ReportModel {
  run_model_id: number; provider_name: string; model: string; family: string;
  answers: number; errors: number; missing: number; tokens_in: number; tokens_out: number; cost_usd: number; cost_unknown: number;
  avg_ms: number | null; p95_ms: number | null;
  judged: number; judge_errors: number; passed: number; avg_score: number | null; pass_rate: number | null;
  voted: number; good: number; good_rate: number | null;
  compared: number; agree: number; agreement: number | null; self_preference: boolean;
}

export interface ReportCase {
  run_model_id: number; provider_name: string; model: string; case_key: string; tags: string[];
  input: string; expected: string | null; answer: string;
  status: "ok" | "error" | "missing"; error: string;
  tokens_in: number; tokens_out: number; cost_usd: number | null; ms: number | null;
  judge: null | { status: "ok" | "error"; score: number | null; pass: boolean | null; reason: string; error: string };
  vote: null | { verdict: "good" | "bad"; note: string };
  agrees: boolean | null;
}

export interface RunReport {
  schema_version: 1;
  generated_at: string;
  run: {
    id: number; name: string; status: string; stop_reason: string; created_at: string; started_at: string | null; ended_at: string | null;
    system_prompt: string; max_tokens: number; cap_usd: number | null; est_low: number | null; est_high: number | null; cost_usd: number;
  };
  dataset: { id: number; name: string; version: number; sha256: string; case_count: number };
  judge: null | {
    id: number; provider_name: string; model: string; family: string; status: string; stop_reason: string; rubric: string; cost_usd: number; created_at: string;
  };
  models: ReportModel[];
  cases: ReportCase[];
}

export interface JudgeRunInfo { id: number; provider_name: string; model: string; status: string; created_at: string }
export interface ReportResponse { report: RunReport; markdown: string; judge_runs: JudgeRunInfo[] }

/** Wraps text in a backtick fence one longer than the longest backtick run inside it (at least three). */
export function fenced(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((m) => m.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}markdown\n${text}\n${fence}`;
}

export function percent(n: number | null): string {
  return n === null || !Number.isFinite(n) ? "-" : `${Math.round(n * 100)}%`;
}

export function seconds(ms: number | null): string {
  return ms === null || !Number.isFinite(ms) ? "-" : `${(ms / 1000).toFixed(1)} s`;
}

/** The three problem lists of a report. A failed case voted good is in `failed` and in `disagreements`. */
export function problems(cases: ReportCase[]): { failed: ReportCase[]; errors: ReportCase[]; disagreements: ReportCase[] } {
  return {
    failed: cases.filter((c) => c.judge?.status === "ok" && c.judge.pass === false),
    errors: cases.filter((c) => c.status === "error"),
    disagreements: cases.filter((c) => c.agrees === false),
  };
}

/** Answers that are ok and have no vote. */
export function unvoted(report: RunReport): number {
  return report.cases.filter((c) => c.status === "ok" && c.vote === null).length;
}

export function reportUrl(runId: number, ext: string, judgeId: number | null, all: boolean): string {
  return `/api/eval-runs/${runId}/report.${ext}?${judgeId !== null ? `judge=${judgeId}&` : ""}all=${all ? 1 : 0}`;
}

export interface Recommendation { sentence: string; numbers: { model: string; pass_rate: number; cost_usd: number }[] }

const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const GAP = 0.1;
const TAG_GAP = 0.2;

/** Pass rate of one model on the cases carrying a tag, or null without judged cases. */
function tagRate(cases: ReportCase[], runModelId: number, tag: string): number | null {
  const own = cases.filter((c) => c.run_model_id === runModelId && c.tags.includes(tag) && c.judge?.status === "ok" && c.judge.pass !== null);
  return own.length === 0 ? null : own.filter((c) => c.judge?.pass === true).length / own.length;
}

/**
 * What to use, from the judged models of one report: the cheapest model within 10 points of the best pass rate, the others with
 * their numbers, and a tag where the two best models differ by 20 points or more and the other one wins. Null with fewer than two
 * judged models.
 */
export function recommend(report: RunReport): Recommendation | null {
  const ranked = report.models.filter((m) => m.pass_rate !== null && m.judged > 0).sort((a, b) => (b.pass_rate ?? 0) - (a.pass_rate ?? 0));
  if (ranked.length < 2) return null;
  const best = ranked[0];
  const pick = ranked
    .filter((m) => (m.pass_rate ?? 0) >= (best.pass_rate ?? 0) - GAP - 1e-9)
    .sort((a, b) => a.cost_usd - b.cost_usd || (b.pass_rate ?? 0) - (a.pass_rate ?? 0))[0];
  let sentence = `Use ${pick.model}: ${percent(pick.pass_rate)} pass at ${usd(pick.cost_usd)}`;
  for (const m of ranked.filter((r) => r !== pick).slice(0, 2)) sentence += `, ${m.model} ${percent(m.pass_rate)} at ${usd(m.cost_usd)}`;
  const [first, second] = ranked;
  const tags = [...new Set(report.cases.flatMap((c) => c.tags))].sort();
  let found: { model: string; tag: string; gap: number } | null = null;
  for (const tag of tags) {
    const a = tagRate(report.cases, first.run_model_id, tag);
    const b = tagRate(report.cases, second.run_model_id, tag);
    if (a === null || b === null || Math.abs(a - b) < TAG_GAP - 1e-9) continue;
    const winner = a > b ? first : second;
    if (winner !== pick && (!found || Math.abs(a - b) > found.gap)) found = { model: winner.model, tag, gap: Math.abs(a - b) };
  }
  if (found) sentence += `, ${found.model} when a case is tagged ${found.tag}`;
  return { sentence, numbers: ranked.map((m) => ({ model: m.model, pass_rate: m.pass_rate ?? 0, cost_usd: m.cost_usd })) };
}

/** The two figures of the page header from the judged models of one report; null when nothing is judged. */
export function headlineFacts(report: RunReport | null): { bestPass: string; bestValue: string | null } | null {
  const judged = (report?.models ?? []).filter((m) => m.pass_rate !== null && m.judged > 0);
  if (judged.length === 0) return null;
  const top = judged.reduce((a, b) => ((b.pass_rate ?? 0) > (a.pass_rate ?? 0) ? b : a));
  const free = judged.filter((m) => m.cost_usd === 0 && (m.pass_rate ?? 0) >= 0.8).sort((a, b) => (b.pass_rate ?? 0) - (a.pass_rate ?? 0))[0];
  const paid = judged.filter((m) => m.cost_usd > 0).sort((a, b) => (b.pass_rate ?? 0) / b.cost_usd - (a.pass_rate ?? 0) / a.cost_usd)[0];
  const value = free ?? paid;
  return { bestPass: percent(top.pass_rate), bestValue: value ? value.model : null };
}
