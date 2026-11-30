import { useCallback, useEffect, useRef, useState } from "react";
import { get, useLiveEvents, type Agent, type Task } from "../api.ts";
import { Page } from "../components/page.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { TaskDetail, TaskPanel } from "./TaskPanel.tsx";
import { Board } from "./tasks/Board.tsx";

/** The tabs below the board: tasks that left it. The other tab names of an old link open the board. */
const HISTORY = ["done", "released", "archive"] as const;

export function TasksBoard({ group, task }: { group?: string; task?: number }) {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [open, setOpen] = useState<number | null>(task ?? null);
  const known = useRef<Task[]>([]);
  useEffect(() => { known.current = tasks; });
  useEffect(() => { get<Agent[]>("/api/agents").then(setAgents); }, []);
  const load = useCallback(() => get<Task[]>("/api/tasks").then(setTasks), []);
  useEffect(() => { load(); }, [load]);
  useLiveEvents((ev) => {
    if (ev.type === "scrum") { load(); return; }
    if (ev.type !== "task") return;
    if (!known.current.some((t) => t.id === ev.task.id)) { load(); return; }
    setTasks((list) => list.map((t) => (t.id === ev.task.id ? { ...t, ...ev.task } : t)));
  });

  const name = (id: number | null) => agents.find((a) => a.id === id)?.name ?? "–";
  const current = tasks.find((t) => t.id === open);
  return (
    <Page title="Running tasks" purpose="Every task is one branch: a developer builds it, your checks run, a reviewer approves it, then you merge. Cards move by themselves." width="full">
      <Board tasks={tasks} agents={agents} onOpen={setOpen} onChanged={load} />
      <section aria-labelledby="task-history" className="flex flex-col gap-2">
        <h2 id="task-history" className="text-sm font-medium">History</h2>
        <div className="h-[32rem] overflow-hidden rounded-lg border">
          <TaskPanel agents={agents} groups={[...HISTORY]} initialGroup={group} />
        </div>
      </section>
      <Sheet open={current !== undefined} onOpenChange={(o) => { if (!o) setOpen(null); }}>
        <SheetContent className="data-[side=right]:sm:max-w-2xl">
          <SheetTitle className="sr-only">Task details</SheetTitle>
          <SheetDescription className="sr-only">What the agents did on this task, its checks and the actions you can take.</SheetDescription>
          {current && <TaskDetail key={current.id} task={current} name={name} workers={agents.filter((a) => a.role === "worker" && a.enabled)} onAction={load} />}
        </SheetContent>
      </Sheet>
    </Page>
  );
}
