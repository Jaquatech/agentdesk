import { useEffect, useState } from "react";
import { get, type Project } from "../api.ts";
import { Page } from "../components/page.tsx";
import { cn } from "@/lib/utils";
import { DatasetsPanel, type DatasetPick } from "./dataFactory/DatasetsPanel.tsx";
import { ImportPanel, type ImportStatus } from "./dataFactory/ImportPanel.tsx";
import { JudgePanel } from "./dataFactory/JudgePanel.tsx";
import { ModelsPanel } from "./dataFactory/ModelsPanel.tsx";
import { ReviewPanel } from "./dataFactory/ReviewPanel.tsx";
import { ReportsPanel } from "./dataFactory/ReportsPanel.tsx";
import { RunsPanel } from "./dataFactory/RunsPanel.tsx";
import { RulesPanel } from "./dataFactory/RulesPanel.tsx";
import { headlineFacts, type RunReport } from "./dataFactory/report.ts";
import { SECTIONS, sectionFromTab, type SectionId } from "./dataFactory/sections.ts";
import { stepStatus, type FlowData, type Tone } from "./dataFactory/status.ts";
import { formatUsd } from "./dataFactory/runs.ts";

type RunRow = { id: number; status: string; cost_usd: number; created_at: string };
type Loaded = { flow: FlowData; report: RunReport | null; spent: number };

const ENDED = new Set(["done", "stopped", "failed", "interrupted"]);
const EMPTY: Loaded = { flow: { datasets: [], models: 0, runs: [], judged: false, votes: null }, report: null, spent: 0 };

/** Everything the stepper and the header facts need, from endpoints the tabs already use. A failed call leaves the line empty. */
async function loadFlow(projectId: number): Promise<Loaded> {
  const [datasets, models, runs] = await Promise.all([
    get<{ approved_at: string | null }[]>(`/api/projects/${projectId}/datasets`),
    get<{ for_test: number }[]>(`/api/projects/${projectId}/models`),
    get<RunRow[]>(`/api/projects/${projectId}/runs`),
  ]);
  const newest = runs.find((r) => ENDED.has(r.status));
  let report: RunReport | null = null;
  let votes: FlowData["votes"] = null;
  if (newest) {
    const [rep, sum] = await Promise.all([
      get<{ report: RunReport }>(`/api/eval-runs/${newest.id}/report?all=0`).catch(() => null),
      get<{ voted: number; answers: number }>(`/api/eval-runs/${newest.id}/review-summary`).catch(() => null),
    ]);
    report = rep?.report ?? null;
    votes = sum ? { voted: sum.voted, total: sum.answers } : null;
  }
  const month = new Date().toISOString().slice(0, 7);
  const spent = runs.filter((r) => r.created_at.startsWith(month)).reduce((n, r) => n + (r.cost_usd ?? 0), 0);
  return {
    flow: { datasets, models: models.filter((m) => m.for_test === 1).length, runs, judged: report?.judge != null, votes },
    report, spent,
  };
}

const DOT: Record<Tone, string> = { neutral: "bg-muted-foreground/50", attention: "bg-warning", live: "bg-live" };

/** The Data factory of one project: the loop as a stepper, each step a list and a wide view. */
export function DataFactoryPage({ projectId, tab, run }: { projectId: number; tab?: string; run?: number }) {
  // undefined = loading, null = no such project.
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  useEffect(() => {
    get<Project[]>("/api/projects").then((list) => setProject(list.find((p) => p.id === projectId) ?? null));
  }, [projectId]);

  if (project === undefined) return null;
  if (project === null) return <Page title="Data factory"><p className="text-sm text-muted-foreground">No such project.</p></Page>;
  if ((project as Project & { data_factory?: number }).data_factory !== 1) {
    return <Page title={project.name}><p className="text-sm text-muted-foreground">The Data factory is off for this project.</p></Page>;
  }
  return <Factory project={project} tab={tab} run={run} />;
}

function Factory({ project, tab, run }: { project: Project; tab?: string; run?: number }) {
  // Open dataset and version and the line after an import live here, so they survive a tab switch.
  const [pick, setPick] = useState<DatasetPick>({ datasetId: null, versionId: null });
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [loaded, setLoaded] = useState<Loaded>(EMPTY);

  const current = sectionFromTab(tab);
  // Reloaded when the step changes, so the lines follow what the user just did.
  useEffect(() => {
    let live = true;
    loadFlow(project.id).then((l) => { if (live) setLoaded(l); }).catch(() => {});
    return () => { live = false; };
  }, [project.id, current, run]);

  const goTab = (id: SectionId) => { window.location.hash = `#/data-factory/${project.id}?tab=${id}`; };
  const lines = stepStatus(loaded.flow);
  const heads = headlineFacts(loaded.report);
  const facts = heads
    ? [
      { value: heads.bestPass, label: "best pass rate" },
      ...(heads.bestValue ? [{ value: heads.bestValue, label: "best value" }] : []),
      { value: formatUsd(loaded.spent), label: "spent on tests this month" },
    ]
    : [{ value: project.name, label: "project" }];
  const section = SECTIONS.find((s) => s.id === current)!;

  const link = (s: (typeof SECTIONS)[number]) => {
    const on = s.id === current;
    const st = lines[s.id];
    return (
      <li key={s.id} className={cn("min-w-0 flex-1", s.step === undefined && "flex-none")}>
        <a
          href={`#/data-factory/${project.id}?tab=${s.id}`}
          aria-current={on ? (s.step === undefined ? "page" : "step") : undefined}
          className={cn(
            "flex h-full min-w-0 flex-col gap-0.5 rounded-md border px-3 py-2 text-sm outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50",
            on && "border-primary bg-accent",
          )}
        >
          <span className="flex items-center gap-2 font-medium">
            {s.step !== undefined && <span aria-hidden className="text-xs text-muted-foreground">{s.step}</span>}
            <span className="truncate">{s.label}</span>
          </span>
          {st.text !== "" && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[st.tone])} />
              <span className="truncate">{st.text}</span>
            </span>
          )}
        </a>
      </li>
    );
  };

  return (
    <Page
      title="Data factory"
      purpose="Find out which model answers your questions best: test cases in, every model answers, a judge scores, you vote, and the report tells you what to use."
      facts={facts}
      bleed
    >
      <div className="shrink-0 border-b px-4 py-3">
        <nav aria-label="Data factory steps">
          <ol className="flex flex-wrap items-stretch gap-2">
            {SECTIONS.filter((s) => s.step !== undefined).map(link)}
            {SECTIONS.filter((s) => s.step === undefined).map(link)}
          </ol>
        </nav>
        <p className="mt-2 text-sm text-muted-foreground">{section.description}</p>
      </div>
      {current === "import" ? (
        <ImportPanel
          projectId={project.id}
          onImported={(datasetId, versionId, s) => { setPick({ datasetId, versionId }); setStatus(s); goTab("datasets"); }}
        />
      ) : current === "datasets" ? (
        <DatasetsPanel projectId={project.id} pick={pick} onPick={setPick} status={status} onStatusDone={() => setStatus(null)} />
      ) : current === "rules" ? (
        <RulesPanel projectId={project.id} />
      ) : current === "models" ? (
        <ModelsPanel projectId={project.id} />
      ) : current === "judge" ? (
        <JudgePanel projectId={project.id} />
      ) : current === "runs" ? (
        <RunsPanel projectId={project.id} run={run} />
      ) : current === "review" ? (
        <ReviewPanel projectId={project.id} />
      ) : (
        <ReportsPanel projectId={project.id} run={run} />
      )}
    </Page>
  );
}
