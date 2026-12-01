import type { Task } from "../../api.ts";
import { utcMillis } from "../../lib/localTime.ts";

export type Column = "queued" | "building" | "checks" | "review" | "attention" | "ready";
export type Step = "on" | "off" | "fail";

/** What the board needs from a task. `feedback` is the stored fix text of the last round (not in the `Task` type). */
export type BoardTask = Pick<Task, "status" | "worktree"> & Partial<Pick<Task, "error" | "commit_sha" | "verdict" | "review">> & { feedback?: string };

export const STEP_NAMES = ["Build", "Checks", "Review", "Merge"];

/** Newest change first (`updated_at`, then id): the order of the History tabs. Stored times are UTC without a zone. */
export function newestFirst<T extends { id: number; updated_at: string }>(tasks: T[]): T[] {
  return [...tasks].sort((a, b) => utcMillis(b.updated_at) - utcMillis(a.updated_at) || b.id - a.id);
}

export const COLUMNS: { id: Column; title: string; why: string }[] = [
  { id: "queued", title: "Queued", why: "Waits for a free developer." },
  { id: "building", title: "Building", why: "A developer is writing the code." },
  { id: "checks", title: "Checks", why: "Your verify commands are running." },
  { id: "review", title: "Review", why: "The reviewer reads the diff." },
  { id: "attention", title: "Needs you", why: "Stopped or waiting for a decision." },
  { id: "ready", title: "Ready to merge", why: "Approved. Press Merge." },
];

/**
 * Task status (see `Orchestrator` and `TASK_GROUPS` in server/src/routes.ts) → board column:
 *   queued → queued          building → building       verifying → checks (also the re-check after another merge)
 *   reviewing → review       approved → ready
 *   proposed, needs_attention, failed, interrupted → attention
 *   cancelled with a worktree → attention (it can still be retried or discarded); cancelled without one is archived
 *   merged → not on the board (History)
 */
export function columnFor(task: Pick<BoardTask, "status" | "worktree">): Column | null {
  switch (task.status) {
    case "queued": return "queued";
    case "building": return "building";
    case "verifying": return "checks";
    case "reviewing": return "review";
    case "approved": return "ready";
    case "proposed": case "needs_attention": case "failed": case "interrupted": return "attention";
    case "cancelled": return task.worktree ? "attention" : null;
    default: return null;
  }
}

/** Build, checks, review, merge. `on` = reached, `fail` = where it stopped, `off` = not reached. */
export function stepState(task: BoardTask): [Step, Step, Step, Step] {
  switch (task.status) {
    case "building": return ["on", "off", "off", "off"];
    case "verifying": return ["on", "on", "off", "off"];
    case "reviewing": case "approved": return ["on", "on", "on", "off"];
    case "merged": return ["on", "on", "on", "on"];
    case "needs_attention": case "failed": {
      // The pipeline stores the cause: a failed check leaves "## Verify failed" as the fix text, a review that still
      // wants changes after the last round leaves the review feedback.
      if (task.feedback?.startsWith("## Verify failed") || task.error?.startsWith("A check cannot pass")) return ["on", "fail", "off", "off"];
      if (task.feedback?.startsWith("## Review") || task.error?.startsWith("Reviewer still asks") || task.error?.startsWith("Review by ")) return ["on", "on", "fail", "off"];
      return ["fail", "off", "off", "off"];
    }
    // Stopped by the user or a restart: before a commit it stopped while building, after one it stopped at the checks.
    case "interrupted": case "cancelled": return task.commit_sha ? ["on", "fail", "off", "off"] : ["fail", "off", "off", "off"];
    default: return ["off", "off", "off", "off"];
  }
}
