import { useState } from "react";
import { Plus } from "lucide-react";
import { del, put, useLoad } from "../../api.ts";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { RuleDetail, RuleState } from "./RuleDetail.tsx";
import { RuleDialog, type RuleTarget, type Terms } from "./RuleDialog.tsx";
import { TryRules } from "./TryRules.tsx";
import { allState, bulkPlan, keepSelection, ownEntries, ruleKeys, ruleSections, ruleSubline, secretsToConfirm, selectionAfterDelete, type DataRules, type OwnRule, type RuleItem } from "./rules.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What the sensitive-data check looks for in one project: a list of rules, the selected rule and a box to test it. */
export function RulesPanel({ projectId }: { projectId: number }) {
  const rules = useLoad<DataRules>(`/api/projects/${projectId}/data-rules`);
  const terms = useLoad<Terms>(`/api/projects/${projectId}/sensitive-terms`);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<RuleTarget | null>(null);
  const [offAsk, setOffAsk] = useState<RuleItem[] | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<OwnRule | null>(null);
  const [pick, setPick] = useState<string | null>(null);

  const data = rules.data;
  const reload = () => { rules.reload(); terms.reload(); };
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
      reload();
    } catch (e) {
      setError(message(e));
      reload();
    }
  };

  /** Sets rules on or off now: one off-list request for default rules and the two lists, one request per own rule that changes. */
  const change = async (items: RuleItem[], on: boolean) => {
    const plan = bulkPlan(data!, items, on);
    setSaving(true);
    await act(async () => {
      if (plan.off) await put(`/api/projects/${projectId}/data-rules/off`, { off: plan.off });
      for (const o of plan.own) await put(`/api/data-rules/${o.id}`, { enabled: o.enabled });
    });
    setSaving(false);
  };
  // Turning enabled secrets rules off needs a yes first.
  const apply = (items: RuleItem[], on: boolean) => {
    if (secretsToConfirm(items, on).length > 0) setOffAsk(items); else void change(items, on);
  };

  if (rules.error) return <div className="p-6"><p role="alert" className="text-sm text-destructive">{rules.error}</p></div>;
  if (!data) return null;

  const sections = ruleSections(data);
  const keys = ruleKeys(sections);
  const selected = keepSelection(keys, pick);
  const item = sections.flatMap((s) => s.items).find((i) => i.key === selected) ?? null;
  // Ticks of rules that are gone (deleted) drop out here.
  const live = new Set(keys.filter((k) => ticked.has(k)));
  const tick = (key: string, on: boolean) => setTicked((t) => { const n = new Set(t); if (on) n.add(key); else n.delete(key); return n; });
  const chosen = sections.flatMap((s) => s.items).filter((i) => live.has(i.key));
  const entries = !item || item.kind !== "list" ? undefined : item.own ? ownEntries(item.own.body) : terms.data?.[item.fixedList ?? "people"];
  const edit = (i: RuleItem) => {
    if (i.own) setDialog({ type: "own", rule: i.own });
    else if (i.fixedList && terms.data) setDialog({ type: "terms", which: i.fixedList, terms: terms.data });
  };

  return (
    <>
    <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[minmax(16rem,25%)_minmax(0,1fr)] lg:grid-rows-1">
      <nav aria-label="Rules" className="max-h-60 min-h-0 overflow-auto border-b lg:max-h-none lg:border-b-0 lg:border-r">
        <div className="sticky top-0 z-10 border-b bg-background">
          <div className="p-2">
            <Button size="sm" variant="outline" className="w-full" onClick={() => setDialog({ type: "new", kind: "list" })}><Plus /> Add rule</Button>
          </div>
          <div className="flex items-center gap-2 border-t px-3 py-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={allState(keys, live)}
                onCheckedChange={(v) => setTicked(v === true ? new Set(keys) : new Set())}
                className="data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground data-[state=indeterminate]:before:absolute data-[state=indeterminate]:before:h-0.5 data-[state=indeterminate]:before:w-2 data-[state=indeterminate]:before:bg-current data-[state=indeterminate]:[&_svg]:hidden"
              />
              All
            </label>
            <div className="ml-auto flex gap-2">
              <Button size="sm" variant="outline" disabled={chosen.length === 0 || saving} onClick={() => apply(chosen, true)}>Enable</Button>
              <Button size="sm" variant="outline" disabled={chosen.length === 0 || saving} onClick={() => apply(chosen, false)}>Disable</Button>
            </div>
          </div>
        </div>
        {sections.map((sec) => (
          <section key={sec.heading} aria-label={sec.heading}>
            <h3 className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">{sec.heading}</h3>
            <ul className="flex flex-col">
              {sec.items.map((i) => {
                const count = i.kind !== "list" ? undefined : i.own ? ownEntries(i.own.body).length : terms.data?.[i.fixedList ?? "people"].length;
                return (
                  <li key={i.key} className={cn("flex items-center gap-2 border-b px-3 hover:bg-accent/50", i.key === selected && "bg-accent")}>
                    <Checkbox checked={live.has(i.key)} aria-label={`Select ${i.name}`} onCheckedChange={(v) => tick(i.key, v === true)} />
                    <button
                      type="button"
                      aria-current={i.key === selected ? "true" : undefined}
                      onClick={() => setPick(i.key)}
                      className="flex min-w-0 flex-1 flex-col gap-0.5 px-1 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
                    >
                      <span className="truncate text-sm font-medium" title={i.name}>{i.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{ruleSubline(i, count)}</span>
                    </button>
                    <RuleState on={i.on} className="shrink-0" />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </nav>

      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-auto p-6">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <TryRules
          projectId={projectId}
          selected={selected}
          rulesKey={JSON.stringify([data, terms.data])}
          between={item && (
            <RuleDetail item={item} entries={entries} onToggle={(on) => apply([item], on)} onEdit={() => edit(item)} onDelete={() => item.own && setDeleting(item.own)} />
          )}
        />
      </div>
    </div>

      {dialog && (
        <RuleDialog
          projectId={projectId}
          target={dialog}
          onClose={() => setDialog(null)}
          onSaved={(savedId) => { setDialog(null); setError(null); if (savedId !== undefined) setPick(`rule:${savedId}`); reload(); }}
        />
      )}

      <AlertDialog open={offAsk !== null} onOpenChange={(open) => { if (!open) setOffAsk(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disable secrets rules?</AlertDialogTitle>
            <AlertDialogDescription>
              {offAsk ? `${secretsToConfirm(offAsk, false).map((i) => i.name).join(", ")} will no longer be replaced, so such secrets stay in approved datasets and are sent to models.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { const r = offAsk; setOffAsk(null); if (r) void change(r, false); }}>Disable</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this rule?</AlertDialogTitle>
            <AlertDialogDescription>{deleting ? `"${deleting.name}" is deleted from this project.` : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const r = deleting;
                setDeleting(null);
                if (!r) return;
                setPick(selectionAfterDelete(keys, `rule:${r.id}`));
                tick(`rule:${r.id}`, false);
                void act(() => del(`/api/data-rules/${r.id}`));
              }}
            >Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
