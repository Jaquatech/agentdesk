import { useCallback, Fragment, useEffect, useMemo, useState } from "react";
import { Download, Plus, RefreshCw } from "lucide-react";
import { get, put, post, del, useLoad, type Provider } from "../api.ts";
import { Field, FooterGap, Modal, ToneBadge } from "../components/ui.tsx";
import { Choice, NoFillInput } from "../components/inputs.tsx";
import { suggestModelIds, usableProviders } from "./dataFactory/models.ts";
import { Checkbox } from "@/components/ui/checkbox";
import { Page, Section } from "../components/page.tsx";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { kindWords, limitLines, projectSprint } from "./usage/model.ts";

type Tokens = { tokens_in: number; cache_read: number; cache_write: number; tokens_out: number };
type Agg = Tokens & { cost_usd: number; runs: number; unpriced: number };
type Usage = {
  totals: Agg;
  daily: (Agg & { day: string })[];
  byAgent: (Agg & { name: string; role: string })[];
  byModel: (Agg & { model: string; engine: string; kinds: string })[];
  byProject: (Agg & { name: string })[];
  byKind: (Agg & { kind: string })[];
};
type RunRow = Tokens & {
  id: number; started_at: string; kind: string; round: number; model: string; engine: string; status: string;
  turns: number | null; seconds: number | null; cost_usd: number | null; agent: string; role: string; task: string | null; chat: string | null; project: string | null;
};
type Price = { model: string; price_in: number; price_out: number; cache_read: number; cache_write: number; long_threshold: number; long_multiplier: number; note: string };

const PERIODS = [{ days: 7, label: "7 days" }, { days: 30, label: "30 days" }, { days: 90, label: "90 days" }, { days: 0, label: "All" }];

export const fmtTokens = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(Math.round(n));
export const fmtUsd = (v: number | null | undefined) => v === null || v === undefined ? "–" : v === 0 ? "$0" : v < 0.01 ? `$${v.toFixed(4)}` : v < 100 ? `$${v.toFixed(2)}` : `$${Math.round(v).toLocaleString()}`;
const totalTokens = (t: Tokens) => t.tokens_in + t.cache_read + t.cache_write + t.tokens_out;

/** "all" sends no group. The other values are the groups `server/src/usage.ts` knows. */
const GROUPS = [
  { value: "all", label: "All work" },
  { value: "tasks", label: "Coding tasks" },
  { value: "planning", label: "Planning and chat" },
  { value: "factory", label: "Data factory (all)" },
  { value: "eval", label: "Data factory runs" },
  { value: "judge", label: "Data factory judging" },
];

export function UsagePage() {
  const [days, setDays] = useState(30);
  const [group, setGroup] = useState("all");
  const [usage, setUsage] = useState<Usage | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [project, setProject] = useState("all");
  const projects = useLoad<{ id: number; name: string }[]>("/api/projects");
  const projectOptions = [{ value: "all", label: "All projects" }, ...(projects.data ?? []).map((p) => ({ value: String(p.id), label: p.name }))];
  const groupQuery = `${group === "all" ? "" : `&group=${group}`}${project === "all" ? "" : `&project=${project}`}`;
  const load = useCallback(() => get<Usage>(`/api/usage?days=${days}${groupQuery}`).then(setUsage), [days, groupQuery]);
  useEffect(() => { load(); }, [load]);

  const t = usage?.totals;
  const prompt = t ? t.tokens_in + t.cache_read + t.cache_write : 0;
  return (
    <Page title="Spend & limits" purpose="What your team costs, per day, per sprint and per model. Limits stop new model calls before they are crossed." width="wide" actions={
      <>
        <Choice label="Project" size="sm" className="w-48" value={project} onValueChange={(v) => { setProject(v); setOpenDay(null); }} options={projectOptions} />
        <Choice label="Kind of work" size="sm" className="w-48" value={group} onValueChange={(v) => { setGroup(v); setOpenDay(null); }} options={GROUPS} />
        <Tabs value={String(days)} onValueChange={(v) => { setDays(Number(v)); setOpenDay(null); }}>
          <TabsList>
            {PERIODS.map((p) => <TabsTrigger key={p.days} value={String(p.days)}>{p.label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
        <Button variant="outline" size="sm" asChild><a href={`/api/usage/export.csv?days=${days}${groupQuery}`}><Download data-icon="inline-start" /> CSV</a></Button>
      </>
    }>
      <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
        <WeekChart />
        <LimitsCard project={project} />
      </div>
      {t && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="Cost" value={fmtUsd(t.cost_usd)} sub={t.unpriced ? `${t.unpriced} call${t.unpriced === 1 ? "" : "s"} without a price` : "all calls priced"} warn={!!t.unpriced} />
          <Tile label="Calls" value={String(t.runs)} sub={usage!.byKind.map((k) => `${k.runs} ${k.kind}`).join(" · ") || "–"} />
          <Tile label="Input tokens" value={fmtTokens(prompt)} sub={prompt ? `${Math.round((t.cache_read / prompt) * 100)}% read from cache` : "–"} />
          <Tile label="Output tokens" value={fmtTokens(t.tokens_out)} sub={`${fmtTokens(t.cache_write)} written to cache`} />
        </div>
      )}
      {usage && <DailyChart daily={usage.daily} days={days} onPick={setOpenDay} picked={openDay} />}

      {usage && (
        <>
          <ModelTable rows={usage.byModel} total={t!.cost_usd} />
          <div className="grid gap-3 lg:grid-cols-2">
            <Breakdown title="By agent" rows={usage.byAgent.map((r) => ({ key: r.name, label: r.name, sub: r.role, ...r }))} total={t!.cost_usd} />
            <Breakdown title="By project" rows={usage.byProject.map((r) => ({ key: r.name, label: r.name, ...r }))} total={t!.cost_usd} />
          </div>
        </>
      )}

      <Section title="Daily log" hint="Click a day to see every call.">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead><TableHead className="text-right">Calls</TableHead><TableHead className="text-right">Input</TableHead>
                <TableHead className="text-right">Cache read</TableHead><TableHead className="text-right">Output</TableHead><TableHead className="text-right">Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usage && usage.daily.length === 0 && <TableRow><TableCell colSpan={6} className="text-muted-foreground">{emptyLog(group !== "all", project !== "all")}</TableCell></TableRow>}
              {usage && [...usage.daily].reverse().map((d) => (
                <Fragment key={d.day}>
                  <TableRow className={cn("cursor-pointer", openDay === d.day && "bg-accent")} onClick={() => setOpenDay(openDay === d.day ? null : d.day)}>
                    <TableCell>{fmtDay(d.day)}</TableCell>
                    <TableCell className="text-right tabular-nums">{d.runs}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtTokens(d.tokens_in + d.cache_write)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtTokens(d.cache_read)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtTokens(d.tokens_out)}</TableCell>
                    <TableCell className="text-right tabular-nums"><b>{fmtUsd(d.cost_usd)}</b>{d.unpriced ? <ToneBadge tone="wait" title="Calls without a model price">+?</ToneBadge> : null}</TableCell>
                  </TableRow>
                  {openDay === d.day && (
                    <TableRow className="hover:bg-transparent"><TableCell colSpan={6} className="bg-muted p-0"><DayRuns day={d.day} groupQuery={groupQuery} /></TableCell></TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </Card>
      </Section>
      <PriceTable onChanged={load} />
    </Page>
  );
}

function emptyLog(kind: boolean, project: boolean) {
  if (kind && project) return "No calls for this selection in this period.";
  if (project) return "No calls for this project in this period.";
  return kind ? "No calls of this kind in this period." : "No agent calls in this period.";
}

function Tile({ label, value, sub, warn }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-xs font-normal text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        <div className={cn("truncate text-xs text-muted-foreground", warn && "text-warning")}>{sub}</div>
      </CardContent>
    </Card>
  );
}

function DailyChart({ daily, days, onPick, picked }: { daily: Usage["daily"]; days: number; onPick: (d: string) => void; picked: string | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const series = useMemo(() => fillDays(daily, days), [daily, days]);
  const W = 960, H = 200, padL = 52, padR = 8, padT = 10, padB = 24;
  const max = niceMax(Math.max(0, ...series.map((d) => d.cost_usd)));
  const step = (W - padL - padR) / Math.max(1, series.length);
  const barW = Math.max(2, Math.min(28, step - 2));
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const labelEvery = Math.ceil(series.length / 10);
  const h = hover !== null ? series[hover] : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cost per day</CardTitle>
        <p className="text-xs text-muted-foreground">USD · local dates</p>
      </CardHeader>
      <CardContent>
        {series.every((d) => !d.runs) ? <p className="py-8 text-center text-sm text-muted-foreground">No calls in this period yet.</p> : (
          <div className="relative" role="group" aria-label="Cost per day: select a day to see its calls" onMouseLeave={() => setHover(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="group" aria-label="Cost per day">
              {[0, 0.5, 1].map((f) => (
                <g key={f}>
                  <line x1={padL} x2={W - padR} y1={y(max * f)} y2={y(max * f)} className="stroke-border" />
                  <text x={padL - 6} y={y(max * f)} className="fill-muted-foreground text-[11px]" textAnchor="end" dominantBaseline="middle">{fmtUsd(max * f)}</text>
                </g>
              ))}
              {series.map((d, i) => {
                const x = padL + i * step + (step - barW) / 2;
                const top = y(d.cost_usd);
                const hgt = Math.max(d.runs ? 1.5 : 0, H - padB - top);
                const r = Math.min(4, barW / 2, hgt);
                return (
                  <g key={d.day}>
                    {hgt > 0 && (
                      <path className={cn("fill-primary", picked === d.day && "fill-warm", hover === i && "brightness-110")}
                        d={`M${x},${H - padB} V${H - padB - hgt + r} Q${x},${H - padB - hgt} ${x + r},${H - padB - hgt} H${x + barW - r} Q${x + barW},${H - padB - hgt} ${x + barW},${H - padB - hgt + r} V${H - padB} Z`} />
                    )}
                    <rect x={padL + i * step} y={padT} width={step} height={H - padT - padB} fill="transparent"
                      onMouseEnter={() => setHover(i)} onClick={() => d.runs && onPick(d.day)} style={{ cursor: d.runs ? "pointer" : "default" }}
                      {...(d.runs ? { tabIndex: 0, role: "button", "aria-label": `${fmtDay(d.day)}, ${fmtUsd(d.cost_usd)}, ${d.runs} call${d.runs === 1 ? "" : "s"}`, onFocus: () => setHover(i), onBlur: () => setHover(null), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(d.day); } } } : {})} />
                    {i % labelEvery === 0 && <text x={padL + i * step + step / 2} y={H - 6} className="fill-muted-foreground text-[11px]" textAnchor="middle">{shortDay(d.day)}</text>}
                  </g>
                );
              })}
              <line x1={padL} x2={W - padR} y1={H - padB} y2={H - padB} className="stroke-muted-foreground/60" />
            </svg>
            {h && (
              <div className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md" style={{ left: `${((padL + hover! * step + step / 2) / W) * 100}%` }}>
                <b>{fmtDay(h.day)}</b>
                <div className="tabular-nums">{fmtUsd(h.cost_usd)} · {h.runs} call{h.runs === 1 ? "" : "s"}</div>
                <div className="text-muted-foreground tabular-nums">{fmtTokens(h.tokens_in + h.cache_write)} in · {fmtTokens(h.cache_read)} cached · {fmtTokens(h.tokens_out)} out</div>
                {h.unpriced > 0 && <div className="text-muted-foreground">{h.unpriced} without a price</div>}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type Bar = { spent: number; limit: number; over: boolean; warn: boolean };
type Budget = { day: Bar; project_day?: Bar | null; sprint: Bar | null; sprint_info: { id: number; number: number; name: string } | null };
type SprintDates = { id: number; status: string; started_at: string | null };

/** A sprint has no planned length in the data, so the projection assumes two working weeks. */
const SPRINT_DAYS = 10;

/** The last seven days against the daily limit. Always all kinds of work, because the limit counts all of them. */
function WeekChart() {
  const week = useLoad<Usage>("/api/usage?days=7");
  const budget = useLoad<Budget>("/api/budget");
  const series = useMemo(() => (week.data ? fillDays(week.data.daily, 7) : []), [week.data]);
  const limit = budget.data?.day.limit ?? 0;
  const W = 480, H = 200, padL = 8, padR = 8, padT = 22, padB = 24;
  const max = niceMax(Math.max(limit, ...series.map((d) => d.cost_usd)));
  const step = (W - padL - padR) / Math.max(1, series.length);
  const barW = Math.min(40, step - 8);
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const today = ymd(new Date());
  return (
    <Card>
      <CardHeader>
        <CardTitle>Last 7 days</CardTitle>
        <p className="text-xs text-muted-foreground">USD per day, all projects and kinds of work{limit ? " · dashed line is the daily limit" : ""}</p>
      </CardHeader>
      <CardContent>
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img"
          aria-label={`Cost per day for the last 7 days: ${series.map((d) => `${fmtDay(d.day)} ${fmtUsd(d.cost_usd)}`).join(", ")}${limit ? `. Daily limit ${fmtUsd(limit)}` : ""}`}>
          <line x1={padL} x2={W - padR} y1={H - padB} y2={H - padB} className="stroke-muted-foreground/60" />
          {series.map((d, i) => {
            const x = padL + i * step + (step - barW) / 2;
            const hgt = Math.max(d.runs ? 1.5 : 0, H - padB - y(d.cost_usd));
            const isToday = d.day === today;
            return (
              <g key={d.day}>
                {hgt > 0 && <rect x={x} y={H - padB - hgt} width={barW} height={hgt} rx={3} className={isToday ? "fill-warm" : "fill-primary"} />}
                <text x={x + barW / 2} y={H - padB - hgt - 4} textAnchor="middle" className={cn("fill-foreground text-[11px]", isToday && "font-semibold")}>{fmtUsd(d.cost_usd)}</text>
                <text x={x + barW / 2} y={H - 6} textAnchor="middle" className={cn("fill-muted-foreground text-[11px]", isToday && "fill-foreground font-semibold")}>{isToday ? "Today" : new Date(d.day + "T12:00:00").toLocaleDateString(undefined, { weekday: "short" })}</text>
              </g>
            );
          })}
          {limit > 0 && (
            <g>
              <line x1={padL} x2={W - padR} y1={y(limit)} y2={y(limit)} strokeDasharray="5 4" className="stroke-destructive" strokeWidth={1.5} />
              <text x={W - padR} y={y(limit) - 4} textAnchor="end" className="fill-destructive text-[11px]">daily limit {fmtUsd(limit)}</text>
            </g>
          )}
        </svg>
      </CardContent>
    </Card>
  );
}

function Meter({ label, bar }: { label: string; bar: Bar }) {
  const pct = bar.limit > 0 ? Math.min(100, (bar.spent / bar.limit) * 100) : 0;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="tabular-nums">{bar.limit > 0 ? `${fmtUsd(bar.spent)} of ${fmtUsd(bar.limit)}` : `${fmtUsd(bar.spent)}, no limit set`}</span>
      </div>
      {bar.limit > 0 && (
        <div role="meter" aria-label={`${label} spend`} aria-valuemin={0} aria-valuemax={bar.limit} aria-valuenow={Math.min(bar.spent, bar.limit)}
          aria-valuetext={`${fmtUsd(bar.spent)} of ${fmtUsd(bar.limit)}${bar.over ? ", limit reached" : bar.warn ? ", near the limit" : ""}`}
          className="h-2 overflow-hidden rounded-full bg-input dark:bg-muted">
          <div className={cn("h-full rounded-full", bar.over ? "bg-destructive" : bar.warn ? "bg-warning" : "bg-primary")} style={{ width: `${pct}%` }} />
        </div>
      )}
      {(bar.over || bar.warn) && <span className="text-xs text-muted-foreground">{bar.over ? "Limit reached. Work is paused." : "Near the limit."}</span>}
    </div>
  );
}

function LimitsCard({ project }: { project: string }) {
  const chosen = project !== "all";
  const budget = useLoad<Budget>(chosen ? `/api/budget?project=${project}` : "/api/budget");
  const [elapsedDays, setElapsedDays] = useState<number | null>(null);
  const info = budget.data?.sprint_info ?? null;
  useEffect(() => {
    if (!info) return;
    let live = true;
    (async () => {
      const projects = await get<{ id: number; process: string }[]>("/api/projects");
      for (const p of projects.filter((x) => x.process === "scrum")) {
        const o = await get<{ sprints: SprintDates[] }>(`/api/projects/${p.id}/scrum`);
        const s = o.sprints.find((x) => x.id === info.id);
        if (s) {
          const days = s.status === "active" && s.started_at ? Math.floor((Date.now() - new Date(s.started_at.replace(" ", "T") + "Z").getTime()) / 86_400_000) : null;
          if (live) setElapsedDays(days);
          return;
        }
      }
    })().catch(() => {});
    return () => { live = false; };
  }, [info]);
  const b = budget.data;
  const landing = b?.sprint && info && elapsedDays !== null ? projectSprint(b.sprint.spent, elapsedDays, SPRINT_DAYS) : null;
  return (
    <Card>
      <CardHeader><CardTitle>Limits</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!b && <p className="text-sm text-muted-foreground">Loading…</p>}
        {b && limitLines(b, chosen).map((l) => l.bar
          ? <Meter key={l.key} label={l.label} bar={l.bar} />
          : (
            <div key={l.key} className="flex items-baseline justify-between gap-2 text-sm">
              <span>{l.label}</span>
              <span className="text-muted-foreground">no limit set</span>
            </div>
          ))}
        {b && !b.sprint && <p className="text-sm text-muted-foreground">No active sprint.</p>}
        {landing !== null && info && <p className="text-sm">At this pace Sprint {info.number} lands at about {fmtUsd(landing)}.</p>}
        <p className="text-xs text-muted-foreground">{chosen ? "The all-projects limit counts every project." : "Limits count all projects."}</p>
        <a href="#/settings" className="text-xs">Change limits in Settings</a>
        {chosen && <a href={`#/projects/${project}`} className="text-xs">Change this project's limits</a>}
      </CardContent>
    </Card>
  );
}

function ModelTable({ rows, total }: { rows: Usage["byModel"]; total: number }) {
  return (
    <Card className="py-0">
      <div className="px-4 pt-3 pb-1 text-sm font-medium">By model</div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Model</TableHead><TableHead>Used for</TableHead><TableHead className="text-right">Calls</TableHead>
            <TableHead className="text-right">Tokens</TableHead><TableHead className="w-48 text-right">Cost</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && <TableRow><TableCell colSpan={5} className="text-muted-foreground">Nothing yet.</TableCell></TableRow>}
          {rows.map((r) => {
            const share = total > 0 ? (r.cost_usd / total) * 100 : 0;
            return (
              <TableRow key={r.model + r.engine}>
                <TableCell><span className="font-mono">{r.model}</span> <span className="text-xs text-muted-foreground">{r.engine === "claude-cli" ? "Claude Code" : r.engine === "antigravity-cli" ? "Antigravity" : r.engine}</span></TableCell>
                <TableCell className="text-muted-foreground">{kindWords(r.kinds)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.runs}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtTokens(totalTokens(r))}</TableCell>
                <TableCell className="text-right">
                  <div className="font-medium tabular-nums">{fmtUsd(r.cost_usd)}{r.unpriced ? <ToneBadge tone="wait" title="Calls without a model price">+?</ToneBadge> : null}{total > 0 && <span className="ml-1 text-xs font-normal text-muted-foreground">{Math.round(share)}%</span>}</div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-input dark:bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${share > 0 ? Math.max(1, share) : 0}%` }} /></div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}

function Breakdown({ title, rows, total }: { title: string; total: number; rows: (Agg & { key: string; label: string; sub?: string })[] }) {
  return (
    <Card className="gap-0 py-0">
      <div className="px-4 pt-3 pb-1 text-sm font-medium">{title}</div>
      {rows.length === 0 && <p className="px-4 pb-3 text-xs text-muted-foreground">Nothing yet.</p>}
      {rows.map((r) => (
        <div key={r.key} className="grid grid-cols-[1fr_auto_auto] items-baseline gap-x-2 px-4 py-1.5 text-sm">
          <div className="flex min-w-0 gap-1"><span className="truncate">{r.label}</span>{r.sub && <span className="text-xs text-muted-foreground">{r.sub}</span>}</div>
          <div className="text-xs text-muted-foreground tabular-nums">{r.runs} · {fmtTokens(totalTokens(r))}</div>
          <div className="text-right font-medium tabular-nums">{fmtUsd(r.cost_usd)}{r.unpriced ? <ToneBadge tone="wait" title="Calls without a model price">+?</ToneBadge> : null}</div>
          <div className="col-span-full h-0.5 overflow-hidden rounded-full bg-input dark:bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${total > 0 ? Math.max(1, (r.cost_usd / total) * 100) : 0}%` }} /></div>
        </div>
      ))}
    </Card>
  );
}

function DayRuns({ day, groupQuery }: { day: string; groupQuery: string }) {
  const [rows, setRows] = useState<RunRow[] | null>(null);
  useEffect(() => { get<RunRow[]>(`/api/usage/runs?day=${day}${groupQuery}`).then(setRows); }, [day, groupQuery]);
  if (!rows) return <p className="px-4 py-2 text-xs text-muted-foreground">Loading…</p>;
  return (
    <div className="flex flex-col py-1">
      {rows.map((r) => (
        <div key={r.id} className="grid grid-cols-[3.5rem_1fr_4.5rem] items-center gap-2 px-4 py-1 text-xs sm:grid-cols-[3.5rem_11rem_1fr_10rem_9rem_4.5rem]">
          <span className="font-mono text-muted-foreground">{timeOf(r.started_at)}</span>
          <span><b>{r.agent ?? "–"}</b> <ToneBadge>{r.kind}{r.round ? ` ${r.round + 1}` : ""}</ToneBadge></span>
          <span className="hidden truncate sm:inline">{r.task ?? r.chat ?? r.project ?? ""}</span>
          <span className="hidden truncate font-mono text-muted-foreground sm:inline">{r.model}</span>
          <span className="hidden text-muted-foreground tabular-nums sm:inline">{fmtTokens(r.tokens_in + r.cache_write)} / {fmtTokens(r.cache_read)} / {fmtTokens(r.tokens_out)}</span>
          <span className="text-right tabular-nums">{fmtUsd(r.cost_usd)}</span>
        </div>
      ))}
    </div>
  );
}

function PriceTable({ onChanged }: { onChanged: () => void }) {
  const [prices, setPrices] = useState<Price[]>([]);
  const [editing, setEditing] = useState<(Price & { original?: string }) | null>(null);
  const [msg, setMsg] = useState("");
  const load = () => get<Price[]>("/api/model-prices").then(setPrices);
  useEffect(() => { load(); }, []);
  const reprice = async () => {
    if (!confirm("Recalculate the cost of past calls with the current prices? Claude Code CLI calls keep the cost the CLI reported.")) return;
    const r = await post<{ repriced: number }>("/api/usage/reprice");
    setMsg(`${r.repriced} calls repriced.`);
    onChanged();
  };
  return (
    <>
      <Section title="Model prices" hint="USD per million tokens. Each call is priced with the model the agent used, so agents on the same key are billed at their own model's rate. Claude Code CLI calls use the cost the CLI reports."
        action={<>
          <Button variant="outline" size="sm" onClick={reprice}><RefreshCw data-icon="inline-start" /> Apply to past calls</Button>
          <Button variant="outline" size="sm" onClick={() => setEditing({ model: "", price_in: 0, price_out: 0, cache_read: 0, cache_write: 0, long_threshold: 0, long_multiplier: 1, note: "" })}><Plus data-icon="inline-start" /> Add model</Button>
        </>}>
        {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Model</TableHead><TableHead className="text-right">Input</TableHead><TableHead className="text-right">Output</TableHead>
                <TableHead className="text-right">Cache read</TableHead><TableHead className="text-right">Cache write</TableHead><TableHead className="text-right">Long prompts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {prices.map((p) => (
                <TableRow key={p.model} title={p.note} className="cursor-pointer" onClick={() => setEditing({ ...p, original: p.model })}>
                  <TableCell className="font-mono">{p.model}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.price_in}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.price_out}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.cache_read}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.cache_write}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{p.long_threshold ? `over ${fmtTokens(p.long_threshold)}: ×${p.long_multiplier}` : "–"}</TableCell>
                </TableRow>
              ))}
              {prices.length === 0 && <TableRow><TableCell colSpan={6} className="text-muted-foreground">No prices. Calls show their tokens but no cost.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </Card>
      </Section>
      {editing && <PriceForm p={editing} prices={prices} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

const RATE_KEYS = ["price_in", "price_out", "cache_read", "cache_write"] as const;

function PriceForm({ p, prices, onClose, onSaved }: { p: Price & { original?: string }; prices: Price[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(p);
  const [error, setError] = useState("");
  const providers = useLoad<{ providers: Provider[] }>("/api/providers");
  const usable = p.original ? [] : usableProviders(providers.data);
  const [providerId, setProviderId] = useState("");
  const [typed, setTyped] = useState(false);
  const provider = usable.find((x) => String(x.id) === providerId) ?? usable[0];
  const modelValue = typed || !provider ? f.model : (provider.default_model ?? "");
  const [free, setFree] = useState(!!p.original && p.price_in === 0 && p.price_out === 0);
  const suggestions = provider ? suggestModelIds(provider.kind, prices) : [];
  const set = (k: keyof Price, v: string) => setF({ ...f, [k]: k === "model" || k === "note" ? v : Number(v) });
  const num = (k: keyof Price, label: string) => (
    <Field label={label}><Input type="number" min={0} step="0.001" value={String(f[k])} disabled={free && (RATE_KEYS as readonly string[]).includes(k)} onChange={(e) => set(k, e.target.value)} /></Field>
  );
  const toggleFree = (on: boolean) => {
    setFree(on);
    if (on) setF({ ...f, price_in: 0, price_out: 0, cache_read: 0, cache_write: 0 });
  };
  const save = async () => {
    try {
      const body = free ? { ...f, price_in: 0, price_out: 0, cache_read: 0, cache_write: 0 } : f;
      await put("/api/model-prices", { ...body, model: modelValue });
      onSaved();
    } catch (e) { setError((e as Error).message); }
  };
  const remove = async () => { if (confirm(`Remove the price of ${p.original}?`)) { await del(`/api/model-prices/${encodeURIComponent(p.original!)}`); onSaved(); } };
  return (
    <Modal title={p.original ? `Price of ${p.original}` : "Add a model price"} onClose={onClose}
      footer={<>{p.original && <Button variant="destructive" onClick={remove}>Remove</Button>}<FooterGap /><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      {provider && (
        <Field label="Provider">
          <Choice value={String(provider.id)} onValueChange={(v) => { setProviderId(v); setTyped(false); }}
            options={usable.map((x) => ({ value: String(x.id), label: `${x.name} (${x.kind})` }))} />
        </Field>
      )}
      <Field label="Model id" hint="Exactly as the provider names it. A dated snapshot (…-20251001) uses the undated price.">
        <NoFillInput className="font-mono" value={modelValue} list={suggestions.length ? "price-model-ids" : undefined} onChange={(e) => { set("model", e.target.value); setTyped(true); }} placeholder="claude-sonnet-5-5" />
        {suggestions.length > 0 && <datalist id="price-model-ids">{suggestions.map((id) => <option key={id} value={id} />)}</datalist>}
      </Field>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={free} onCheckedChange={(v) => toggleFree(v === true)} /> Free model (all prices 0)</label>
      <div className="grid gap-4 sm:grid-cols-2">{num("price_in", "Input $ / M")}{num("price_out", "Output $ / M")}{num("cache_read", "Cache read $ / M")}{num("cache_write", "Cache write $ / M")}</div>
      <div className="grid gap-4 sm:grid-cols-2">
        {num("long_threshold", "Long-prompt threshold (tokens, 0 = none)")}
        {num("long_multiplier", "Multiplier above it")}
      </div>
      <Field label="Note"><NoFillInput value={f.note} onChange={(e) => set("note", e.target.value)} placeholder="Where the price comes from" /></Field>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </Modal>
  );
}

function fillDays(daily: Usage["daily"], days: number) {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const today = new Date();
  const first = days ? addDays(today, -(days - 1)) : daily.length ? new Date(daily[0].day + "T12:00:00") : today;
  const out: Usage["daily"] = [];
  for (let d = new Date(first); ymd(d) <= ymd(today); d = addDays(d, 1)) {
    out.push(byDay.get(ymd(d)) ?? { day: ymd(d), runs: 0, cost_usd: 0, unpriced: 0, tokens_in: 0, cache_read: 0, cache_write: 0, tokens_out: 0 });
  }
  return out;
}
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtDay = (day: string) => new Date(day + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const shortDay = (day: string) => new Date(day + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "numeric" });
const timeOf = (iso: string) => new Date(iso.replace(" ", "T") + "Z").toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
function niceMax(v: number) {
  if (v <= 0) return 0.01;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v)!;
}
