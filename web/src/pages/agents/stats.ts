export type StatTask = { worker_id: number | null; reviewer_id: number | null; status: string; round: number };

/** Fewer reviewed tasks than this and a percentage says nothing. */
export const MIN_TASKS_FOR_SHARE = 3;

/** Share (0–1) of reviewed tasks approved in review round 1; null with fewer than three. `round` is 0 for the first round. */
export function firstRoundShare(tasks: Pick<StatTask, "status" | "round">[]): number | null {
  const reviewed = tasks.filter((t) => t.status === "approved" || t.status === "merged");
  if (reviewed.length < MIN_TASKS_FOR_SHARE) return null;
  return reviewed.filter((t) => t.round === 0).length / reviewed.length;
}

/** What the roster card shows for one agent, from the tasks this app ran. Developers are counted by worker, reviewers by reviewer. */
export function agentStats(tasks: StatTask[], agent: { id: number; role: string }) {
  const mine = tasks.filter((t) => agent.role === "worker" ? t.worker_id === agent.id : agent.role === "reviewer" && t.reviewer_id === agent.id);
  return { done: mine.filter((t) => t.status === "merged").length, share: agent.role === "worker" ? firstRoundShare(mine) : null };
}

/** The local calendar day as the usage routes group it (YYYY-MM-DD). */
export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
