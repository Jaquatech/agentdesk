import type { Approval, Task } from "../../api.ts";

export type NeedsYouItem = { kind: "approval" | "attention" | "ready"; title: string; detail: string; id: number };
export type TaskLike = Pick<Task, "id" | "title" | "status"> & Partial<Pick<Task, "project_name" | "error" | "round">>;
export type ApprovalLike = Pick<Approval, "id" | "request"> & Partial<Pick<Approval, "agent" | "task">>;

/** "Good morning" before 12:00, "Good afternoon" before 18:00, else "Good evening". */
export function greeting(hour: number): string {
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

const ATTENTION = new Set(["needs_attention", "failed", "interrupted", "cancelled"]);

/** What waits for the user: approvals first, then stopped tasks, then approved tasks ready to merge. Proposed tasks are left out. */
export function needsYou(approvals: ApprovalLike[], tasks: TaskLike[]): NeedsYouItem[] {
  const out: NeedsYouItem[] = approvals.map((a) => ({
    kind: "approval", id: a.id, title: `${a.agent ?? "An agent"} wants to run a command`, detail: a.request,
  }));
  const seen = new Set<number>();
  const once = tasks.filter((t) => {
    if (seen.has(t.id)) return false;
    seen.add(t.id);
    return true;
  });
  for (const t of once) if (ATTENTION.has(t.status)) out.push({ kind: "attention", id: t.id, title: t.title, detail: (t.error || t.status.replace("_", " ")).split("\n")[0] });
  for (const t of once) if (t.status === "approved") out.push({ kind: "ready", id: t.id, title: t.title, detail: "Approved by the reviewer, ready to merge" });
  return out;
}

export type SprintSplit = { merged: number; building: number; attention: number; queued: number };

/** Counts of a sprint's tasks by what the user sees: merged, being built or reviewed, stopped, waiting. */
export function sprintSplit(tasks: Pick<Task, "status">[]): SprintSplit {
  const s: SprintSplit = { merged: 0, building: 0, attention: 0, queued: 0 };
  for (const t of tasks) {
    if (t.status === "merged") s.merged++;
    else if (["building", "verifying", "reviewing"].includes(t.status)) s.building++;
    else if (ATTENTION.has(t.status) || t.status === "approved") s.attention++;
    else if (t.status === "queued" || t.status === "proposed") s.queued++;
  }
  return s;
}

/** Share (0..1) of approved or merged tasks that passed review in the first round; null when there are none. */
export function firstPassRate(tasks: Pick<Task, "status" | "round">[]): number | null {
  const done = tasks.filter((t) => t.status === "approved" || t.status === "merged");
  if (!done.length) return null;
  return done.filter((t) => t.round === 0).length / done.length;
}
