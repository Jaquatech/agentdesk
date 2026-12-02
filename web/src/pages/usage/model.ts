/** Pure helpers for the Spend & limits page. */

/** Where a sprint is heading at its current pace, in dollars rounded to cents; null when there is nothing to base it on. */
export function projectSprint(spent: number, daysElapsed: number, daysTotal: number): number | null {
  if (daysElapsed < 1 || daysTotal <= 0) return null;
  return Math.round((spent / daysElapsed) * daysTotal * 100) / 100;
}

type LimitBar = { spent: number; limit: number; over: boolean; warn: boolean };
/** bar is null when the project has no daily limit of its own: the server then sends no bar. */
export type LimitLine = { key: string; label: string; bar: LimitBar | null };

/** The bars of the Limits card, in order. With a project chosen its own day bar comes first (a line without a bar when no limit is set), then all projects. */
export function limitLines(b: { day: LimitBar; project_day?: LimitBar | null; sprint: LimitBar | null; sprint_info: { number: number } | null }, projectChosen: boolean): LimitLine[] {
  const lines: LimitLine[] = [];
  if (projectChosen) lines.push({ key: "project", label: "This project today", bar: b.project_day ?? null });
  lines.push({ key: "day", label: projectChosen ? "All projects today" : "Today", bar: b.day });
  if (b.sprint && b.sprint_info) lines.push({ key: "sprint", label: `Sprint ${b.sprint_info.number}`, bar: b.sprint });
  return lines;
}

/** Plain empty or number text from the form: empty = null (not set), else a non-negative number. */
export function limitValue(text: unknown): number | null {
  const s = String(text ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const WORDS: Record<string, string> = {
  build: "building", review: "reviews", plan: "planning", chat: "chat", eval: "Data factory", rollup: "summaries",
};

/** "build,review" as plain words. Unknown kinds stay as they are; repeats are shown once. */
export function kindWords(kinds: string): string {
  const out = (kinds ?? "").split(",").map((k) => k.trim()).filter(Boolean).map((k) => WORDS[k] ?? k);
  return [...new Set(out)].join(", ");
}
