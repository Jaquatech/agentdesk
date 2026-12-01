import { useState } from "react";
import { Play } from "lucide-react";
import { parseJson, post, type Agent, type Task } from "../../api.ts";
import { StatusBadge, money } from "../../components/ui.tsx";
import { AgentAvatar } from "../../components/AgentAvatar.tsx";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { planRows, startLabel } from "./planCard.ts";

/** The planner's proposal: numbered rows you can approve at a glance, then Start (or Open running tasks) and the cost. */
export function PlanCard({ tasks, allTasks, agents, messageId, onEdit, openTasks }: {
  tasks: Task[]; allTasks: Task[]; agents: Agent[]; messageId: number; onEdit: (t: Task) => void; openTasks: () => void;
}) {
  const proposed = tasks.filter((t) => t.status === "proposed");
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { await post(`/api/messages/${messageId}/run`); } finally { setBusy(false); } };
  const total = tasks.reduce((s, t) => s + t.cost_usd, 0);
  const rows = planRows(tasks, agents);
  return (
    <Card className="w-full gap-0 py-0">
      {tasks.map((t, i) => {
        const row = rows[i];
        const w = agents.find((a) => a.id === t.worker_id);
        const after = parseJson<number[]>(t.after_ids ?? "[]", []).map((id) => allTasks.find((o) => o.id === id)?.title ?? `task #${id}`);
        return (
          <div key={t.id} className="flex items-start gap-2.5 border-b px-3 py-2">
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm bg-muted text-xs tabular-nums text-muted-foreground" aria-hidden>{row.n}</span>
            {w ? <AgentAvatar agent={w} size={22} /> : null}
            <div className="min-w-0 flex-1">
              <b>{row.title}</b>
              <div className="font-mono text-xs text-muted-foreground">{parseJson<string[]>(t.paths, []).join(" ") || "any path"}</div>
              {after.length ? <div className="text-xs text-muted-foreground">Starts after {after.join(", ")} {after.length === 1 ? "is" : "are"} merged</div> : null}
            </div>
            <span className="shrink-0 rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">{row.who ?? "any developer"}</span>
            <StatusBadge status={t.status} />
            {t.status === "proposed" && <Button variant="outline" size="sm" onClick={() => onEdit(t)}>Edit</Button>}
          </div>
        );
      })}
      <div className="flex items-center gap-2 rounded-b-xl bg-muted px-3 py-2">
        <span className="text-xs text-muted-foreground">{tasks.length} task{tasks.length === 1 ? "" : "s"}{total ? ` · ${money(total)}` : ""}</span>
        <div className="ml-auto">
          {proposed.length > 0
            ? <Button size="sm" onClick={run} disabled={busy}><Play data-icon="inline-start" /> {startLabel(proposed.length)}</Button>
            : <Button variant="outline" size="sm" onClick={openTasks}>Open running tasks</Button>}
        </div>
      </div>
    </Card>
  );
}
