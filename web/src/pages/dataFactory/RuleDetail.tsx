import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { rulePlaceholder, type RuleItem } from "./rules.ts";

const KIND = { default: "Default rule", list: "Word list", pattern: "Pattern" } as const;

/** The word that says whether a rule is on: green Enabled or red Disabled. */
export function RuleState({ on, className }: { on: boolean; className?: string }) {
  return <span className={cn("text-xs font-medium", on ? "text-success" : "text-destructive", className)}>{on ? "Enabled" : "Disabled"}</span>;
}

/** The selected rule: what it is, whether it is enabled with a button to change that, and Edit / Delete where they apply. Data text is shown as text. */
export function RuleDetail({ item, entries, onToggle, onEdit, onDelete }: {
  item: RuleItem;
  /** Entries of a word list, when known. */
  entries: string[] | undefined;
  onToggle: (on: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const placeholder = rulePlaceholder(item);
  const count = entries?.length ?? 0;
  const canEdit = item.kind !== "default";
  return (
    <Card size="sm" className="shrink-0" role="region" aria-label="Selected rule">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <CardTitle className="min-w-0 break-words">{item.name}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <RuleState on={item.on} className="text-sm" />
            <Button size="sm" variant="outline" onClick={() => onToggle(!item.on)}>{item.on ? "Disable" : "Enable"}</Button>
            {canEdit && <Button size="sm" aria-label={`Edit ${item.name}`} disabled={!entries && !item.own} onClick={onEdit}>Edit</Button>}
            {canEdit && item.own && <Button size="sm" variant="destructive" aria-label={`Delete ${item.name}`} onClick={onDelete}>Delete</Button>}
          </div>
        </div>
        <CardDescription>{KIND[item.kind]} · Becomes <code>{placeholder}</code></CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
      {item.builtin && (
        <>
          <p>{item.builtin.description}</p>
          <div>
            <span className="text-xs text-muted-foreground">Example</span>
            <pre role="group" tabIndex={0} aria-label="Example" className="max-h-40 max-w-full overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-2 text-xs">{item.builtin.example}</pre>
          </div>
        </>
      )}
      {item.kind === "list" && (
        <div>
          <span className="text-xs text-muted-foreground">{count} {count === 1 ? "entry" : "entries"}</span>
          <div role="group" tabIndex={0} aria-label="Entries" className="max-h-48 overflow-auto rounded-md border p-2 text-xs">
            <ul>{(entries ?? []).map((e, i) => <li key={`${i}-${e}`} className="break-all">{e}</li>)}</ul>
          </div>
        </div>
      )}
      {item.own && item.kind === "pattern" && (
        <>
          <div>
            <span className="text-xs text-muted-foreground">Expression</span>
            <pre role="group" tabIndex={0} aria-label="Expression" className="max-h-40 max-w-full overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-2 font-mono text-xs">{item.own.body}</pre>
          </div>
          <p>Ignore case: {item.own.ignore_case ? "yes" : "no"}</p>
        </>
      )}
      </CardContent>
    </Card>
  );
}
