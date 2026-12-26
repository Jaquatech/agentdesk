/**
 * God mode helpers. The planner may set a project's verify commands when it has none; those commands run without a
 * person approving them, so only a plain call of a known test, build or lint runner is accepted: no shell operators,
 * no redirects, no variables, at most four commands.
 */
const RUNNERS: RegExp[] = [
  /^node --test( [\w./*-]+)*$/,
  /^(npm|pnpm|yarn|bun) (test|run [\w:.-]+)$/,
  /^npx (vitest run|vitest|jest|tsc|eslint|prettier --check)( [\w./=:-]+)*$/,
  /^(python3?|py) -m (pytest|unittest)( [\w./=:-]+)*$/,
  /^pytest( [\w./=:-]+)*$/,
  /^go (test|vet|build) [\w./-]+$/,
  /^cargo (test|build|clippy)( [\w-]+)*$/,
  /^dotnet (test|build)( [\w./-]+)*$/,
  /^deno (test|lint|check)( [\w./-]+)*$/,
  /^make (test|check|lint)$/,
];

export const MAX_PLANNED_VERIFY = 4;

/** The planner's proposed verify commands that are safe to run unattended, in order, without duplicates. */
export function plannedVerify(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const line = String(item ?? "").trim().replace(/\s+/g, " ");
    if (!line || line.length > 200 || out.includes(line)) continue;
    if (/[;&|<>`$\\\n'"]/.test(line)) continue;
    if (RUNNERS.some((r) => r.test(line))) out.push(line);
    if (out.length === MAX_PLANNED_VERIFY) break;
  }
  return out;
}

/** Extra allowed commands for God mode developers: test runners the default list lacks (they never ask, so a missing one fails the task). */
export const GOD_WORKER_EXTRA = ["Bash(node --test:*)", "Bash(npx jest:*)", "Bash(go test:*)", "Bash(cargo test:*)", "Bash(deno test:*)"];
