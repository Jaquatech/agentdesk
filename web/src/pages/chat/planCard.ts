import { agentLabel } from "../../lib/agentLabel.ts";
import type { Agent, Task } from "../../api.ts";

export type PlanRow = { n: number; id: number; title: string; who?: string };

/** One numbered row per task, in the given order; `who` is the label of the task's worker when that agent is known. */
export function planRows(tasks: Pick<Task, "id" | "title" | "worker_id">[], agents: Pick<Agent, "id" | "name" | "role" | "context">[]): PlanRow[] {
  return tasks.map((t, i) => {
    const a = t.worker_id === null ? undefined : agents.find((x) => x.id === t.worker_id);
    return { n: i + 1, id: t.id, title: t.title, who: a ? agentLabel(a) : undefined };
  });
}

/** Button text: "Start 1 task", "Start 3 tasks". */
export function startLabel(count: number): string {
  return `Start ${count} task${count === 1 ? "" : "s"}`;
}
