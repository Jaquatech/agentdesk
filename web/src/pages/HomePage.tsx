import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, CircleDashed, FolderGit2, GitMerge, MessageSquarePlus } from "lucide-react";
import { get, post, useLiveEvents, type Agent, type Approval, type Project, type Task } from "../api.ts";
import { PageHeader } from "../components/PageHeader.tsx";
import { Office } from "../office/Office.tsx";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { firstPassRate, greeting, needsYou, sprintSplit, type NeedsYouItem } from "./home/model.ts";

type Budget = { day: { spent: number; limit: number; over: boolean }; sprint_info: { number: number; name: string } | null };
type Usage = { totals: { cost_usd: number; runs: number } };
type Overview = { sprints: { id: number; number: number; name: string; goal: string; status: string }[]; tasks: (Pick<Task, "id" | "status" | "sprint_id">)[] };
type Groups = Record<"active" | "attention" | "done" | "released", Task[]>;

const WEEK_MS = 7 * 24 * 3600 * 1000;
const stamp = (s: string) => Date.parse(`${s.replace(" ", "T")}Z`);
const money = (n: number) => `$${n.toFixed(2)}`;

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4"><CardTitle><h2 className="text-sm font-medium">{title}</h2></CardTitle></CardHeader>
      <CardContent className="px-4">{children}</CardContent>
    </Card>
  );
}

export function HomePage({ projects, username, onNewChat }: { projects: Project[]; username: string; onNewChat: (id: number) => void }) {
  const [groups, setGroups] = useState<Groups | null>(null);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [now] = useState(() => Date.now());
  const [states, setStates] = useState<Map<number, string>>(new Map());
  const [enabled, setEnabled] = useState<Set<number>>(new Set());
  const [overview, setOverview] = useState<Overview | null>(null);
  const [setup, setSetup] = useState<{ providers: number; agents: number } | null>(null);

  const load = useCallback(() => {
    Promise.all((["active", "attention", "done", "released"] as const).map((g) => get<Task[]>(`/api/tasks?group=${g}`)))
      .then(([active, attention, done, released]) => setGroups({ active, attention, done, released })).catch(() => {});
    get<Approval[]>("/api/approvals?pending=1").then(setApprovals).catch(() => {});
    get<Usage>("/api/usage?days=1").then(setUsage).catch(() => {});
    get<Budget>("/api/budget").then(setBudget).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    get<{ agents: Pick<Agent, "id" | "enabled">[]; activity: { agentId: number; state: string }[] }>("/api/office")
      .then((d) => { setEnabled(new Set(d.agents.filter((a) => a.enabled).map((a) => a.id))); setStates(new Map(d.activity.map((a) => [a.agentId, a.state]))); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (projects.length) return;
    Promise.all([get<{ providers: unknown[] }>("/api/providers"), get<Agent[]>("/api/agents")])
      .then(([p, a]) => setSetup({ providers: p.providers.length, agents: a.length })).catch(() => {});
  }, [projects.length]);
  useLiveEvents((ev) => {
    if (ev.type === "task") load();
    if (ev.type === "approval") setApprovals((list) => ev.approval.status === "pending" ? [ev.approval, ...list.filter((a) => a.id !== ev.approval.id)] : list.filter((a) => a.id !== ev.approval.id));
    if (ev.type === "hello") setStates(new Map(ev.activity.map((a) => [a.agentId, a.state])));
    if (ev.type === "agent") setStates((m) => new Map(m).set(ev.agentId, ev.state));
  });

  const working = [...states].filter(([id, state]) => state !== "idle" && enabled.has(id)).length;
  const all = useMemo(() => groups ? [...groups.active, ...groups.attention, ...groups.done, ...groups.released] : [], [groups]);
  // The last used project: the one whose task changed most recently, else the first.
  const lastProject = useMemo(() => {
    const latest = [...all].sort((a, b) => stamp(b.updated_at) - stamp(a.updated_at))[0];
    return projects.find((p) => p.id === latest?.project_id) ?? projects[0];
  }, [all, projects]);
  const projectId = lastProject?.id;
  const isScrum = lastProject?.process === "scrum";
  useEffect(() => {
    if (!projectId || !isScrum) return;
    get<Overview>(`/api/projects/${projectId}/scrum`).then(setOverview).catch(() => setOverview(null));
  }, [projectId, isScrum, groups]);

  const merged = groups ? [...groups.done, ...groups.released] : [];
  const mergedWeek = merged.filter((t) => now - stamp(t.updated_at) < WEEK_MS).length;
  const rate = firstPassRate(all);
  const facts = [
    { value: String(working), label: "agents working" },
    { value: String(mergedWeek), label: "merged in 7 days" },
    ...(rate === null ? [] : [{ value: `${Math.round(rate * 100)}%`, label: "approved in round 1" }]),
  ];
  const items = needsYou(approvals, groups?.attention ?? []);
  const shown = isScrum ? overview : null;
  const sprint = shown?.sprints.find((s) => s.status === "active") ?? shown?.sprints.find((s) => s.status === "done");
  const split = sprintSplit(sprint && shown ? shown.tasks.filter((t) => t.sprint_id === sprint.id) : []);
  const total = split.merged + split.building + split.attention + split.queued;
  const recent = [...merged, ...(groups?.attention.filter((t) => t.status === "approved") ?? [])].sort((a, b) => stamp(b.updated_at) - stamp(a.updated_at)).slice(0, 4);
  const hasProject = projects.length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={`${greeting(new Date(now).getHours())}, ${username}`}
        purpose="Your team at work, what needs you, and what it costs today."
        facts={facts}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="flex flex-col gap-4 p-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="h-[min(62vh,640px)] min-h-72 overflow-hidden rounded-xl border"><Office /></div>
            <div className="flex flex-col gap-4">
              {hasProject ? <NeedsYou items={items} onChanged={load} /> : <FirstRun setup={setup} />}
              <Box title="Spend today">
                <div className="text-2xl font-semibold">{money(usage?.totals.cost_usd ?? budget?.day.spent ?? 0)}</div>
                <p className="text-sm text-muted-foreground">
                  {usage?.totals.runs ?? 0} calls today{budget && budget.day.limit > 0 ? ` · limit ${money(budget.day.limit)} a day` : " · no daily limit"}
                </p>
                {budget && budget.day.limit > 0 && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
                    <div className={`h-full ${budget.day.over ? "bg-destructive" : "bg-primary"}`} style={{ width: `${Math.min(100, (budget.day.spent / budget.day.limit) * 100)}%` }} />
                  </div>
                )}
              </Box>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <Box title={sprint ? `Sprint ${sprint.number}` : "Active sprint"}>
              {sprint && total > 0 ? (
                <>
                  <p className="mb-2 truncate text-sm text-muted-foreground">{sprint.goal || sprint.name}</p>
                  <div className="flex h-2 overflow-hidden rounded-full bg-border" aria-hidden="true">
                    <div className="bg-success" style={{ width: `${(split.merged / total) * 100}%` }} />
                    <div className="bg-primary" style={{ width: `${(split.building / total) * 100}%` }} />
                    <div className="bg-warning" style={{ width: `${(split.attention / total) * 100}%` }} />
                  </div>
                  <p className="mt-2 text-sm">{split.merged} merged · {split.building} building · {split.attention} need you · {split.queued} queued</p>
                  <a className="text-sm" href={`#/scrum/${projectId}?tab=current&sprint=${sprint.id}`}>Open sprint</a>
                </>
              ) : <p className="text-sm text-muted-foreground">No sprint is running.</p>}
            </Box>
            <Box title="Just happened">
              {recent.length ? (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
                  {recent.map((t) => (
                    <li key={t.id} className="flex min-w-0 gap-2">
                      <span className="text-muted-foreground">{t.status === "approved" ? "Approved" : "Merged"}</span>
                      <a className="truncate" href={`#/tasks?group=${t.status === "approved" ? "attention" : "done"}&task=${t.id}`}>{t.title}</a>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Nothing merged yet.</p>}
            </Box>
            <Box title="Start something">
              {hasProject && lastProject ? (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-sm text-muted-foreground">Chat with the planner about <b>{lastProject.name}</b>. Nothing is built until you approve it.</p>
                  <Button onClick={() => onNewChat(lastProject.id)}><MessageSquarePlus data-icon="inline-start" /> Start a chat</Button>
                </div>
              ) : (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-sm text-muted-foreground">Add a project first: a local folder or a repository.</p>
                  <Button asChild><a href="#/projects/new"><FolderGit2 data-icon="inline-start" /> Add a project</a></Button>
                </div>
              )}
            </Box>
          </div>
        </div>
      </div>
    </div>
  );
}

function NeedsYou({ items, onChanged }: { items: NeedsYouItem[]; onChanged: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");
  const run = async (key: number, url: string, body: unknown = {}) => {
    setBusy(key); setError("");
    try { await post(url, body); onChanged(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  };
  return (
    <Box title="Needs you">
      {items.length === 0 ? <p className="text-sm text-muted-foreground">Nothing needs you. Your team is on it.</p> : (
        <ul className="m-0 flex max-h-72 list-none flex-col gap-3 overflow-auto p-0">
          {items.map((i) => {
            const key = `${i.kind}-${i.id}`;
            return (
              <li key={key} className="flex flex-col gap-1.5 border-b pb-3 text-sm last:border-b-0 last:pb-0">
                <div className="font-medium">{i.title}</div>
                <div className={i.kind === "approval" ? "font-mono text-xs break-all text-muted-foreground" : "truncate text-xs text-muted-foreground"}>{i.detail}</div>
                <div className="flex flex-wrap gap-1.5">
                  {i.kind === "approval" && <>
                    <Button size="sm" disabled={busy === i.id} onClick={() => run(i.id, `/api/approvals/${i.id}`, { allow: true })}>Allow once</Button>
                    <Button size="sm" variant="outline" disabled={busy === i.id} onClick={() => run(i.id, `/api/approvals/${i.id}`, { allow: false })}>Deny</Button>
                  </>}
                  {i.kind === "ready" && <Button size="sm" disabled={busy === i.id} onClick={() => run(i.id, `/api/tasks/${i.id}/merge`)}><GitMerge data-icon="inline-start" /> Merge</Button>}
                  {i.kind !== "approval" && <Button size="sm" variant="outline" asChild><a href={`#/tasks?group=attention&task=${i.id}`}>Open task</a></Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </Box>
  );
}

function FirstRun({ setup }: { setup: { providers: number; agents: number } | null }) {
  const steps = [
    { label: "Add a model key", href: "#/providers", done: !!setup && setup.providers > 0 },
    { label: "Hire agents", href: "#/agents", done: !!setup && setup.agents > 0 },
    { label: "Add a project", href: "#/projects/new", done: false },
    { label: "Start a chat", href: "#/projects/new", done: false },
  ];
  return (
    <Box title="First steps">
      <ol className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            {s.done ? <Check className="size-4 text-success" aria-hidden="true" /> : <CircleDashed className="size-4 text-muted-foreground" aria-hidden="true" />}
            <a href={s.href}>{s.label}</a>
            {s.done && <span className="sr-only"> (done)</span>}
          </li>
        ))}
      </ol>
    </Box>
  );
}
