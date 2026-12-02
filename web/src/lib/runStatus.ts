import { utcMillis } from "./localTime.ts";

/** One step of a run's transcript. `t` is milliseconds since the run's engine started. */
export type Entry = {
  t: number; kind: "instructions" | "prompt" | "thinking" | "model" | "tool" | "note" | "error";
  text?: string; tool?: string; input?: unknown; output?: string; isError?: boolean; ms?: number;
  tokens?: { in: number; out: number; cacheRead?: number };
};

export const FINISH = new Set(["finish", "submit_plan", "submit_review", "submit_notes"]);
export const RUN_LABEL: Record<string, string> = {
  build: "Build", review: "Review", checks: "Checks", plan: "Plan", notes: "Notes",
  backlog: "Product manager", refine: "Refinement", security: "Security review",
};

/** What the activity list calls a tool step. */
export function describe(e: Entry): string {
  const i = (e.input ?? {}) as Record<string, unknown>;
  const file = String(i.path ?? i.file_path ?? "").split(/[\\/]/).slice(-3).join("/");
  switch (e.tool) {
    case "read_file": case "Read": return `Read ${file}`;
    case "write_file": case "Write": return `Write ${file}`;
    case "edit_file": case "Edit": case "MultiEdit": return `Edit ${file}`;
    case "list_files": case "LS": return `List ${file || "."}${i.glob ? ` ${i.glob}` : ""}`;
    case "Glob": return `Find ${i.pattern ?? ""}`;
    case "search": case "Grep": return `Search "${i.pattern ?? ""}"`;
    case "run_command": case "Bash": return `$ ${i.command ?? ""}`;
    case "command": return `$ ${typeof e.input === "string" ? e.input : ""}`;
    default: return FINISH.has(e.tool ?? "") ? "Finished" : e.tool ?? "tool";
  }
}

/** "less than a minute", "1 min", "1 h 5 min". */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${Math.floor(minutes / 60)} h`;
}

/** The newest model answer that has text (an empty one, such as a pure tool call turn, is skipped). */
export function latestMessage(entries: Entry[]): string | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.kind === "model" && e.text?.trim()) return e.text.trim();
  }
  return null;
}

/** The newest tool call, named as the activity list names it. Results and the final "finish" call do not count. */
export function latestTool(entries: Entry[]): string | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.kind === "tool" && e.tool !== "result" && !FINISH.has(e.tool ?? "")) return describe(e);
  }
  return null;
}

export const STARTING_TEXT = "Starting, waiting for the model";

/** What a running run is doing now, from its newest step (instructions and prompt do not count). */
export function activityText(entries: Entry[]): string {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.kind === "instructions" || e.kind === "prompt") continue;
    if (e.kind === "thinking") return "Thinking";
    if (e.kind === "tool") {
      if (e.tool === "result" || !FINISH.has(e.tool ?? "")) return "Working";
      continue;
    }
    if (e.kind === "model" && e.text?.trim()) return "Writing an answer";
  }
  return entries.some((e) => e.kind === "tool") ? "Working" : STARTING_TEXT;
}

/** Fetched transcript plus the steps that arrived live meanwhile, without doubling any (a live step is newer than the last fetched one). */
export function mergeEntries(fetched: Entry[], live: Entry[]): Entry[] {
  const last = fetched.at(-1)?.t ?? -1;
  return [...fetched, ...live.filter((e) => e.t > last)];
}

/** Milliseconds since the newest entry happened, or null without entries. `startedAt` is the run's stored UTC start. */
export function updatedAgo(entries: Entry[], startedAt: string, now: number): number | null {
  if (!entries.length) return null;
  const newest = Math.max(...entries.map((e) => e.t));
  return Math.max(0, now - (utcMillis(startedAt) + newest));
}

/** Clock time (HH:MM) of a step: the run's start plus `t`. Empty when the start is unknown. */
export function clockTime(startedAt: string, t: number): string {
  const start = utcMillis(startedAt);
  return start ? new Date(start + t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
}

/** A run's start: the time only when it started today, date and time otherwise. */
export function startLabel(startedAt: string, now: number): string {
  const start = utcMillis(startedAt);
  if (!start) return "";
  const d = new Date(start);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString()} ${time}`;
}

type RunLike = { id: number; kind: string; round: number };

/** "Build" or, when a round has more than one run of that kind, "Build, attempt 2" (oldest = 1). */
export function runLabels(runs: RunLike[]): Map<number, string> {
  const count = new Map<string, number>();
  for (const r of runs) count.set(`${r.round}:${r.kind}`, (count.get(`${r.round}:${r.kind}`) ?? 0) + 1);
  const seen = new Map<string, number>();
  const out = new Map<number, string>();
  for (const r of [...runs].sort((a, b) => a.id - b.id)) {
    const key = `${r.round}:${r.kind}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    const label = RUN_LABEL[r.kind] ?? r.kind;
    out.set(r.id, (count.get(key) ?? 0) > 1 ? `${label}, attempt ${n}` : label);
  }
  return out;
}

export type StatusRun = RunLike & { status: string; started_at: string; agent_id: number | null };
export type Phase = { text: string; since: number };

export type RunStatus = {
  phase: { text: string; for: string } | null;
  run: { agent: string; label: string; started: string; message: string | null; activity: string; tool: string | null; updated: string | null } | null;
  /** True when neither a phase nor a running run exists and it has stayed so for 10 seconds. */
  stalled: boolean;
};

export const STALL_MS = 10_000;

/**
 * What the "Latest status" box shows. Null when there is nothing to say yet: no phase, no running run, and not yet
 * quiet long enough to call it stalled. `quietSince` is when neither was seen first (null while one is).
 */
export function runStatus(o: {
  phase: Phase | null; runs: StatusRun[]; entries: Entry[]; now: number; quietSince: number | null; agentName: (id: number | null) => string;
}): RunStatus | null {
  const running = o.runs.filter((r) => r.status === "running").at(-1);
  const stalled = !o.phase && !running && o.quietSince !== null && o.now - o.quietSince >= STALL_MS;
  if (!o.phase && !running && !stalled) return null;
  return {
    phase: o.phase ? { text: o.phase.text, for: formatDuration(o.now - o.phase.since) } : null,
    run: running ? {
      agent: o.agentName(running.agent_id),
      label: runLabels(o.runs).get(running.id) ?? running.kind,
      started: startLabel(running.started_at, o.now),
      message: latestMessage(o.entries),
      activity: activityText(o.entries),
      tool: latestTool(o.entries),
      updated: (() => { const ms = updatedAgo(o.entries, running.started_at, o.now); return ms === null ? null : formatDuration(ms); })(),
    } : null,
    stalled,
  };
}
