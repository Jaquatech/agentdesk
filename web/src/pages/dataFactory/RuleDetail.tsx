import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FIXED_LISTS, type RuleItem } from "./rules.ts";

const KIND = { default: "Default rule", list: "Word list", pattern: "Pattern" } as const;

/** The selected rule: what it is, its on/off switch, and Edit / Delete where they apply. Data text is shown as text. */
export function RuleDetail({ item, entries, onToggle, onEdit, onDelete }: {
  item: RuleItem;
  /** Entries of a word list, when known. */
  entries: string[] | undefined;
  onToggle: (on: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const placeholder = item.builtin?.placeholder
    ?? (item.own ? `${item.own.label}_n` : FIXED_LISTS.find(([id]) => id === item.fixedList)?.[2] ?? "");
  const count = entries?.length ?? 0;
  const switchId = useId();
  return (
    <section aria-label="Selected rule" className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-base font-medium">{item.name}</h2>
          <p className="text-xs text-muted-foreground">{KIND[item.kind]}</p>
        </div>
        <div className="flex items-center gap-2">
          {item.kind !== "default" && <Button size="sm" variant="outline" aria-label={`Edit ${item.name}`} disabled={!entries && !item.own} onClick={onEdit}>Edit</Button>}
          {item.own && <Button size="sm" variant="outline" aria-label={`Delete ${item.name}`} onClick={onDelete}>Delete</Button>}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Switch id={switchId} checked={item.on} onCheckedChange={onToggle} />
        <Label htmlFor={switchId}>On for this project</Label>
      </div>
      <p className="text-xs text-muted-foreground">Becomes <code>{placeholder}</code></p>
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
    </section>
  );
}
