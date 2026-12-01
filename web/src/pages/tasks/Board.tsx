import { useState } from "react";
import { ExternalLink, GitMerge, Play, RotateCcw, ScrollText } from "lucide-react";
import { post, parseJson, type Agent, type Task } from "../../api.ts";
import { money } from "../../components/ui.tsx";
import { AgentAvatar } from "../../components/AgentAvatar.tsx";
import { specialty } from "../../lib/agentLabel.ts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { COLUMNS, columnFor, stepState, type BoardTask, type Column, type Step } from "./columns.ts";

const STEP_NAMES = ["Build", "Checks", "Review", "Merge"];
const STEP_WORD: Record<Step, string> = { on: "reached", off: "not reached", fail: "stopped here" };

/** Four bars: build, checks, review, merge. Coral where it stopped. */
function StepBar({ task }: { task: BoardTask }) {
  const steps = stepState(task);
  return (
    <div role="img" aria-label={steps.map((s, i) => `${STEP_NAMES[i]} ${STEP_WORD[s]}`).join(", ")} className="flex gap-1">
      {steps.map((s, i) => <div key={STEP_NAMES[i]} className={cn("h-1 flex-1 rounded-full bg-border", s === "on" && "bg-success", s === "fail" && "bg-destructive")} />)}
    </div>
  );
}

/** "Starts after <titles>" for a queued task whose earlier tasks are not merged yet. */
export function startsAfter(task: Task, all: Task[]): string {
  const ids = parseJson<number[]>(task.after_ids, []);
  const open = ids.filter((id) => all.find((t) => t.id === id)?.status !== "merged");
  if (task.status !== "queued" || open.length === 0) return "";
  return `Starts after ${open.map((id) => all.find((t) => t.id === id)?.title ?? `task #${id}`).join(", ")}`;
}

function BoardCard({ task, all, agents, onOpen, onChanged }: { task: Task; all: Task[]; agents: Agent[]; onOpen: (id: number) => void; onChanged: () => void }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const column = columnFor(task);
  const agent = agents.find((a) => a.id === (column === "review" ? task.reviewer_id ?? task.worker_id : task.worker_id));
  const kind = agent?.role === "worker" ? specialty(agent.context) : "";
  const act = async (action: string) => {
    setBusy(action); setError("");
    try { await post(`/api/tasks/${task.id}/${action}`, {}); onChanged(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(""); }
  };
  const waiting = startsAfter(task, all);
  return (
    <Card className="gap-2 p-3">
      <button type="button" onClick={() => onOpen(task.id)} className="text-left font-medium hover:underline">{task.title}</button>
      <StepBar task={task} />
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {agent && <AgentAvatar agent={agent} size={20} />}
        <span className="min-w-0 truncate">{agent ? `${agent.name}${kind ? ` · ${kind}` : ""}` : "no agent yet"}</span>
        <span className="ml-auto shrink-0">{money(task.cost_usd)}</span>
      </div>
      {task.round > 0 && <div className="text-xs text-muted-foreground">round {task.round + 1}</div>}
      {waiting && <div className="text-xs text-muted-foreground">{waiting}</div>}
      {(column === "attention" || column === "ready") && (
        <div className="flex flex-wrap gap-2">
          {column === "ready" && <Button size="sm" disabled={!!busy} onClick={() => act("merge")}><GitMerge data-icon="inline-start" /> {busy === "merge" ? "Merging…" : "Merge"}</Button>}
          {column === "ready" && (task.pr_url
            ? <Button size="sm" variant="outline" asChild><a href={task.pr_url} target="_blank" rel="noreferrer"><ExternalLink data-icon="inline-start" /> See diff</a></Button>
            : <Button size="sm" variant="outline" onClick={() => onOpen(task.id)}>Details</Button>)}
          {column === "attention" && (task.status === "proposed"
            ? <Button size="sm" disabled={!!busy} onClick={() => act("start")}><Play data-icon="inline-start" /> Run</Button>
            : <Button size="sm" disabled={!!busy} onClick={() => act("retry")}><RotateCcw data-icon="inline-start" /> Retry</Button>)}
          {column === "attention" && <Button size="sm" variant="outline" onClick={() => onOpen(task.id)}><ScrollText data-icon="inline-start" /> Open log</Button>}
        </div>
      )}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </Card>
  );
}

/** Six columns derived from the task state; a card moves by itself when the task's status changes. */
export function Board({ tasks, agents, onOpen, onChanged }: { tasks: Task[]; agents: Agent[]; onOpen: (id: number) => void; onChanged: () => void }) {
  const byColumn = new Map<Column, Task[]>(COLUMNS.map((c) => [c.id, []]));
  for (const t of tasks) {
    const c = columnFor(t);
    if (c) byColumn.get(c)?.push(t);
  }
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
      {COLUMNS.map((c) => {
        const list = (byColumn.get(c.id) ?? []).sort((a, b) => b.id - a.id);
        return (
          <section key={c.id} aria-labelledby={`col-${c.id}`} className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card/60 p-2 dark:border-transparent dark:bg-muted/40">
            <div className="px-1">
              <div className="flex items-center gap-2">
                <h2 id={`col-${c.id}`} className="text-sm font-medium">{c.title}</h2>
                <span className="text-xs text-muted-foreground">{list.length}</span>
              </div>
              <p className="text-xs text-muted-foreground">{c.why}</p>
            </div>
            {list.map((t) => <BoardCard key={t.id} task={t} all={tasks} agents={agents} onOpen={onOpen} onChanged={onChanged} />)}
            {list.length === 0 && <p className="px-1 py-2 text-xs text-muted-foreground">Nothing here.</p>}
          </section>
        );
      })}
    </div>
  );
}
