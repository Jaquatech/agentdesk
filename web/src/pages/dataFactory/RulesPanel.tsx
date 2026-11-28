import { useState } from "react";
import { Plus } from "lucide-react";
import { del, put, useLoad } from "../../api.ts";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { RuleDialog, type RuleTarget, type Terms } from "./RuleDialog.tsx";
import { TryRules } from "./TryRules.tsx";
import { groupBuiltins, needsOffConfirm, offBody, type Builtin, type DataRules, type OwnRule } from "./rules.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const row = "flex flex-wrap items-start justify-between gap-3 border-b py-3 last:border-b-0";

/** What the sensitive-data check looks for in one project: default rules, own word lists and patterns, and a try-out. */
export function RulesPanel({ projectId }: { projectId: number }) {
  const rules = useLoad<DataRules>(`/api/projects/${projectId}/data-rules`);
  const terms = useLoad<Terms>(`/api/projects/${projectId}/sensitive-terms`);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<RuleTarget | null>(null);
  const [offAsk, setOffAsk] = useState<Builtin | null>(null);
  const [deleting, setDeleting] = useState<OwnRule | null>(null);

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

  const lists = data.rules.filter((r) => r.kind === "list");
  const patterns = data.rules.filter((r) => r.kind === "pattern");
  const count = (n: number | undefined) => `${n ?? 0} ${n === 1 ? "entry" : "entries"}`;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-auto p-6">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <Card className="min-w-0 shrink-0">
        <CardHeader><CardTitle>Default rules</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          {groupBuiltins(data.builtins).map((g) => (
            <section key={g.group} aria-label={g.group}>
              <h3 className="font-medium">{g.group}</h3>
              <ul>
                {g.rules.map((r) => (
                  <li key={r.id} className={row}>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-medium">{r.name}</span>
                      <span className="text-muted-foreground">{r.description}</span>
                      <span className="text-xs text-muted-foreground">Becomes <code>{r.placeholder}</code></span>
                      <pre className="max-w-full overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-2 text-xs">{r.example}</pre>
                    </div>
                    <Switch checked={r.enabled} aria-label={`${r.name}: ${r.enabled ? "on" : "off"}`} onCheckedChange={(on) => toggleBuiltin(r, on)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </CardContent>
      </Card>

      <Card className="min-w-0 shrink-0">
        <CardHeader><CardTitle>Your word lists</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <ul>
            {([["people", "Names of people", "Person_n"], ["terms", "Other terms", "Term_n"]] as const).map(([id, label, placeholder]) => (
              <li key={id} className={row}>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-medium">{label}</span>
                  <span className="text-xs text-muted-foreground">{count(terms.data?.[id].length)}, becomes <code>{placeholder}</code></span>
                </div>
                <div className="flex items-center gap-3">
                  <Button size="sm" variant="outline" disabled={!terms.data} aria-label={`Edit ${label}`}
                    onClick={() => terms.data && setDialog({ type: "terms", which: id, terms: terms.data })}>Edit</Button>
                  <Switch checked={data.lists[id].enabled} aria-label={`${label}: ${data.lists[id].enabled ? "on" : "off"}`} onCheckedChange={(on) => void setOff(id, on)} />
                </div>
              </li>
            ))}
            {lists.map((r) => <OwnRow key={r.id} rule={r} onEdit={() => setDialog({ type: "own", rule: r })} onDelete={() => setDeleting(r)} onToggle={(on) => void toggleOwn(r, on)} />)}
          </ul>
          <div><Button size="sm" variant="outline" onClick={() => setDialog({ type: "new", kind: "list" })}><Plus /> Add word list</Button></div>
        </CardContent>
      </Card>

      <Card className="min-w-0 shrink-0">
        <CardHeader><CardTitle>Your patterns</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {patterns.length === 0 && <p className="text-muted-foreground">No own patterns yet.</p>}
          <ul>
            {patterns.map((r) => <OwnRow key={r.id} rule={r} onEdit={() => setDialog({ type: "own", rule: r })} onDelete={() => setDeleting(r)} onToggle={(on) => void toggleOwn(r, on)} />)}
          </ul>
          <div><Button size="sm" variant="outline" onClick={() => setDialog({ type: "new", kind: "pattern" })}><Plus /> Add pattern</Button></div>
        </CardContent>
      </Card>

      <TryRules projectId={projectId} rulesKey={JSON.stringify([data, terms.data])} />

      {dialog && (
        <RuleDialog projectId={projectId} target={dialog} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); setError(null); reload(); }} />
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
            <AlertDialogAction variant="destructive" onClick={() => { const r = deleting; setDeleting(null); if (r) void act(() => del(`/api/data-rules/${r.id}`)); }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function OwnRow({ rule, onEdit, onDelete, onToggle }: { rule: OwnRule; onEdit: () => void; onDelete: () => void; onToggle: (on: boolean) => void }) {
  const on = rule.enabled === 1;
  const detail = rule.kind === "list"
    ? `${rule.body.split("\n").length} entries`
    : `Pattern, ${rule.ignore_case ? "ignores case" : "case matters"}`;
  return (
    <li className={row}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-medium">{rule.name}</span>
        <span className="text-xs text-muted-foreground">{detail}, becomes <code>{rule.label}_n</code></span>
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" variant="outline" aria-label={`Edit ${rule.name}`} onClick={onEdit}>Edit</Button>
        <Button size="sm" variant="outline" aria-label={`Delete ${rule.name}`} onClick={onDelete}>Delete</Button>
        <Switch checked={on} aria-label={`${rule.name}: ${on ? "on" : "off"}`} onCheckedChange={onToggle} />
      </div>
    </li>
  );
}
