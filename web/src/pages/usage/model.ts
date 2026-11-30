/** Pure helpers for the Spend & limits page. */

/** Where a sprint is heading at its current pace, in dollars rounded to cents; null when there is nothing to base it on. */
export function projectSprint(spent: number, daysElapsed: number, daysTotal: number): number | null {
  if (daysElapsed < 1 || daysTotal <= 0) return null;
  return Math.round((spent / daysElapsed) * daysTotal * 100) / 100;
}

const WORDS: Record<string, string> = {
  build: "building", review: "reviews", plan: "planning", chat: "chat", eval: "Data factory", rollup: "summaries",
};

/** "build,review" as plain words. Unknown kinds stay as they are; repeats are shown once. */
export function kindWords(kinds: string): string {
  const out = (kinds ?? "").split(",").map((k) => k.trim()).filter(Boolean).map((k) => WORDS[k] ?? k);
  return [...new Set(out)].join(", ");
}
