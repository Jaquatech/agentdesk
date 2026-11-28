import { useState } from "react";
import { Plus } from "lucide-react";
import { del, put, useLoad } from "../../api.ts";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { RuleDetail } from "./RuleDetail.tsx";
import { RuleDialog, type RuleTarget, type Terms } from "./RuleDialog.tsx";
import { TryRules } from "./TryRules.tsx";
import { keepSelection, needsOffConfirm, offBody, ownEntries, ruleKeys, ruleSections, ruleSubline, selectionAfterDelete, type Builtin, type DataRules, type OwnRule, type RuleItem } from "./rules.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What the sensitive-data check looks for in one project: a list of rules, the selected rule and a box to test it. */
export function RulesPanel({ projectId }: { projectId: number }) {
  const rules = useLoad<DataRules>(`/api/projects/${projectId}/data-rules`);
  const terms = useLoad<Terms>(`/api/projects/${projectId}/sensitive-terms`);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<RuleTarget | null>(null);
  const [offAsk, setOffAsk] = useState<Builtin | null>(null);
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
    }
  };

  const setOff = (id: string, on: boolean) => act(() => put(`/api/projects/${projectId}/data-rules/off`, offBody(data!, id, on)));
  const toggleBuiltin = (r: Builtin, on: boolean) => {
    if (!on && needsOffConfirm(r)) setOffAsk(r); else void setOff(r.id, on);
  };
  const toggleOwn = (r: OwnRule, on: boolean) => act(() => put(`/api/data-rules/${r.id}`, { enabled: on }));

  if (rules.error) return <div className="p-6"><p role="alert" className="text-sm text-destructive">{rules.error}</p></div>;
  if (!data) return null;

  const sections = ruleSections(data);
  const keys = ruleKeys(sections);
  const selected = keepSelection(keys, pick);
  const item = sections.flatMap((s) => s.items).find((i) => i.key === selected) ?? null;
  const toggle = (i: RuleItem, on: boolean) => {
    if (i.own) void toggleOwn(i.own, on);
    else if (i.builtin) toggleBuiltin(i.builtin, on);
    else void setOff(i.key, on);
  };
  const entries = !item || item.kind !== "list" ? undefined : item.own ? ownEntries(item.own.body) : terms.data?.[item.fixedList ?? "people"];
  const edit = (i: RuleItem) => {
    if (i.own) setDialog({ type: "own", rule: i.own });
    else if (i.fixedList && terms.data) setDialog({ type: "terms", which: i.fixedList, terms: terms.data });
  };

  return (
    <>
    <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[minmax(16rem,25%)_minmax(0,1fr)] lg:grid-rows-1">
      <nav aria-label="Rules" className="max-h-60 min-h-0 overflow-auto border-b lg:max-h-none lg:border-b-0 lg:border-r">
        <div className="border-b p-2">
          <Button size="sm" variant="outline" className="w-full" onClick={() => setDialog({ type: "new", kind: "list" })}><Plus /> Add rule</Button>
        </div>
        {sections.map((sec) => (
          <section key={sec.heading} aria-label={sec.heading}>
            <h3 className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">{sec.heading}</h3>
            <ul className="flex flex-col">
              {sec.items.map((i) => {
                const count = i.kind !== "list" ? undefined : i.own ? ownEntries(i.own.body).length : terms.data?.[i.fixedList ?? "people"].length;
                return (
                  <li key={i.key} className={cn("flex items-center gap-2 border-b pr-3 hover:bg-accent/50", i.key === selected && "bg-accent")}>
                    <button
                      type="button"
                      aria-current={i.key === selected ? "true" : undefined}
                      onClick={() => setPick(i.key)}
                      className="flex min-w-0 flex-1 flex-col gap-0.5 px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
                    >
                      <span className="truncate text-sm font-medium" title={i.name}>{i.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{ruleSubline(i, count)}</span>
                      {!i.on && <span className="text-xs text-muted-foreground">Off</span>}
                    </button>
                    <Switch checked={i.on} aria-label={`${i.name}: on for this project`} onCheckedChange={(on) => toggle(i, on)} />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </nav>

      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-auto p-6">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {item && (
          <RuleDetail item={item} entries={entries} onToggle={(on) => toggle(item, on)} onEdit={() => edit(item)} onDelete={() => item.own && setDeleting(item.own)} />
        )}
        <TryRules projectId={projectId} selected={selected} rulesKey={JSON.stringify([data, terms.data])} />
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
            <AlertDialogTitle>Turn off this secrets rule?</AlertDialogTitle>
            <AlertDialogDescription>
              {offAsk ? `"${offAsk.name}" will no longer be replaced, so such secrets stay in approved datasets and are sent to models.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { const r = offAsk; setOffAsk(null); if (r) void setOff(r.id, false); }}>Turn off</AlertDialogAction>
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
                void act(() => del(`/api/data-rules/${r.id}`));
              }}
            >Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
