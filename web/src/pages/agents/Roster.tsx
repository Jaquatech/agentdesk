import { useEffect, useState } from "react";
import { get, useLiveEvents, type Activity, type Agent, type Task, type Team } from "../../api.ts";
import { money } from "../../components/ui.tsx";
import { AgentAvatar } from "../../components/AgentAvatar.tsx";
import { roleName, specialty } from "../../lib/agentLabel.ts";
import { Badge } from "@/components/ui/badge";
import { agentStats, localDay, type StatTask } from "./stats.ts";

/** Everything the cards need besides the agents: this app's tasks, today's cost per agent name, and what each agent is doing now. */
export function useRosterData() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [costToday, setCostToday] = useState<Record<string, number>>({});
  const [activity, setActivity] = useState<Record<number, Activity>>({});
  useEffect(() => {
    get<Task[]>("/api/tasks").then(setTasks).catch(() => {});
    get<{ agent: string | null; cost_usd: number | null }[]>(`/api/usage/runs?day=${localDay()}`).then((runs) => {
      const sum: Record<string, number> = {};
      for (const r of runs) if (r.agent) sum[r.agent] = (sum[r.agent] ?? 0) + (r.cost_usd ?? 0);
      setCostToday(sum);
    }).catch(() => {});
  }, []);
  useLiveEvents((e) => {
    if (e.type === "hello") setActivity(Object.fromEntries(e.activity.map((a) => [a.agentId, a])));
    else if (e.type === "agent") setActivity((m) => ({ ...m, [e.agentId]: e }));
  });
  return { tasks, costToday, activity };
}

type RosterData = ReturnType<typeof useRosterData>;

function stateText(a: Activity | undefined, tasks: Task[]): string {
  if (!a || a.state === "idle") return "Idle";
  const title = tasks.find((t) => t.id === a.taskId)?.title;
  return `${a.state[0].toUpperCase()}${a.state.slice(1)}${title ? `: ${title}` : a.detail ? `: ${a.detail}` : ""}`;
}

function RosterCard({ agent, teams, data, onOpen }: { agent: Agent; teams: Team[]; data: RosterData; onOpen: () => void }) {
  const kind = agent.role === "worker" ? specialty(agent.context) : "";
  const stats = agentStats(data.tasks as StatTask[], agent);
  const activity = data.activity[agent.id];
  const teamNames = teams.filter((t) => agent.team_ids?.includes(t.id)).map((t) => t.name);
  const numbers = [
    { key: "cost", label: "Cost today", value: money(data.costToday[agent.name] ?? 0) },
    { key: "share", label: <>Approved in <span className="whitespace-nowrap">round 1</span></>, value: stats.share === null ? "—" : `${Math.round(stats.share * 100)}%` },
    { key: "done", label: "Tasks done", value: String(stats.done) },
  ];
  return (
    <button type="button" onClick={onOpen} className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-left text-card-foreground hover:bg-muted" style={{ opacity: agent.enabled ? 1 : 0.6 }}>
      <div className="flex items-center gap-3">
        <AgentAvatar agent={agent} size={64} state={activity?.state} />
        <div className="min-w-0">
          <div className="flex items-center gap-2"><b className="truncate">{agent.name}</b>{!agent.enabled && <Badge variant="secondary">off</Badge>}</div>
          <Badge variant="outline">{roleName(agent.role)}{kind ? ` · ${kind}` : ""}</Badge>
        </div>
      </div>
      <div className="text-xs text-muted-foreground">
        <span className="font-mono">{agent.model === "auto" ? "automatic model" : agent.model || "provider default"}</span> · {agent.provider_name ?? "no provider"}{teamNames.length ? ` · ${teamNames.join(", ")}` : ""}
      </div>
      <div className="min-h-4 truncate text-sm">{stateText(activity, data.tasks)}</div>
      <dl className="grid grid-cols-3 gap-2 border-t pt-3">
        {numbers.map((n) => (
          <div key={n.key} className="flex flex-col-reverse justify-end">
            <dt className="text-xs text-muted-foreground">{n.label}</dt>
            <dd className="text-base font-medium">{n.value}</dd>
          </div>
        ))}
      </dl>
    </button>
  );
}

export function RosterGrid({ agents, teams, data, onOpen }: { agents: Agent[]; teams: Team[]; data: RosterData; onOpen: (a: Agent) => void }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
      {agents.map((a) => <RosterCard key={a.id} agent={a} teams={teams} data={data} onOpen={() => onOpen(a)} />)}
    </div>
  );
}
