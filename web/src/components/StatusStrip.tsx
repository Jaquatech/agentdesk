import { useEffect, useState } from "react";
import { get, useLiveEvents, type Activity, type Agent, type AgentState } from "../api.ts";
import { AgentAvatar } from "./AgentAvatar.tsx";
import { cn } from "@/lib/utils";

type StripAgent = Pick<Agent, "id" | "name" | "appearance" | "enabled">;
type Budget = { day: { spent: number; limit: number } };

const STATE_LABEL: Record<AgentState, string> = {
  idle: "on a break", thinking: "thinking", reading: "reading code", typing: "writing code",
  running: "running a command", reviewing: "reviewing", waiting: "waiting for checks", error: "hit a problem",
};

/** Live strip under the header bar: who is working on what, and today's spend. */
export function StatusStrip() {
  const [agents, setAgents] = useState<StripAgent[]>([]);
  const [activity, setActivity] = useState<Map<number, Activity>>(new Map());
  const [budget, setBudget] = useState<Budget | null>(null);

  useEffect(() => {
    get<{ agents: StripAgent[]; activity: Activity[] }>("/api/office").then((d) => {
      setAgents(d.agents);
      setActivity((m) => (m.size ? m : new Map(d.activity.map((a) => [a.agentId, a]))));
    }).catch(() => {});
  }, []);
  const loadBudget = () => { get<Budget>("/api/budget").then(setBudget).catch(() => {}); };
  useEffect(() => { loadBudget(); const t = setInterval(loadBudget, 60_000); return () => clearInterval(t); }, []);
  useLiveEvents((ev) => {
    if (ev.type === "agent") setActivity((m) => new Map(m).set(ev.agentId, ev));
    if (ev.type === "hello") setActivity(new Map(ev.activity.map((a) => [a.agentId, a])));
    if (ev.type === "task") loadBudget();
  });

  const active = agents.filter((a) => a.enabled);
  const stateOf = (id: number): AgentState => activity.get(id)?.state ?? "idle";
  const busy = active.filter((a) => stateOf(a.id) !== "idle");
  const onBreak = active.length - busy.length;
  const day = budget?.day;
  const pct = day && day.limit > 0 ? Math.min(100, (day.spent / day.limit) * 100) : 0;

  return (
    <div className="flex shrink-0 items-center gap-4 border-b bg-card/60 px-4 py-1.5 text-xs">
      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
        <span aria-hidden="true" className={cn("size-2 rounded-full", busy.length ? "bg-[var(--live)] motion-safe:animate-pulse" : "bg-muted-foreground/50")} />
        <span>{busy.length} working · {onBreak} on a break</span>
      </div>
      <ul className="m-0 flex min-w-0 flex-1 list-none items-center gap-2 overflow-x-auto p-0">
        {busy.map((a) => {
          const act = activity.get(a.id)!;
          const text = (
            <>
              <AgentAvatar agent={a} size={20} state={act.state} />
              <span className="font-medium">{a.name}</span>
              <span className="text-muted-foreground">{STATE_LABEL[act.state]}{act.detail ? `: ${act.detail}` : ""}</span>
            </>
          );
          const chip = "flex max-w-72 items-center gap-1.5 rounded-full border bg-background px-2 py-0.5 whitespace-nowrap";
          return (
            <li key={a.id} className="shrink-0">
              {act.taskId
                ? <a href={`#/tasks?task=${act.taskId}`} className={cn(chip, "no-underline hover:bg-accent")}>{text}</a>
                : <span className={chip}>{text}</span>}
            </li>
          );
        })}
      </ul>
      {day && (
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <span>Today ${day.spent.toFixed(2)}{day.limit > 0 ? ` of $${day.limit}` : ""}</span>
          {day.limit > 0 && (
            <div role="meter" aria-label="Today's spend against the daily limit" aria-valuemin={0} aria-valuemax={day.limit} aria-valuenow={Math.min(day.spent, day.limit)} className="h-1.5 w-20 overflow-hidden rounded-full bg-input dark:bg-muted">
              <div className={cn("h-full rounded-full", pct >= 80 ? "bg-destructive" : "bg-[var(--live)]")} style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
