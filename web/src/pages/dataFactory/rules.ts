/** Pure helpers of the Data rules tab: grouping, the request bodies and the list lines. */
import { parseTermLines } from "./pipeline.ts";

export type Builtin = {
  id: string; group: string; name: string; kind: string; placeholder: string; description: string; example: string; enabled: boolean;
};
export type OwnRule = { id: number; kind: "list" | "pattern"; name: string; label: string; body: string; ignore_case: number; enabled: number };
export type DataRules = {
  builtins: Builtin[];
  lists: { people: { enabled: boolean }; terms: { enabled: boolean } };
  rules: OwnRule[];
};
export type TextMatch = { start: number; end: number; value: string; kind: string; placeholder: string };
export type TryResult = { output: string; matches: TextMatch[] };

/** The built-in rules per group. Groups and the rules inside them keep the order the server sent. */
export function groupBuiltins(builtins: Builtin[]): { group: string; rules: Builtin[] }[] {
  const out: { group: string; rules: Builtin[] }[] = [];
  for (const rule of builtins) {
    const found = out.find((g) => g.group === rule.group);
    if (found) found.rules.push(rule); else out.push({ group: rule.group, rules: [rule] });
  }
  return out;
}

export type RuleKind = "default" | "list" | "pattern";
/** One row of the rules list. `key` is also the `only` value of the test route. */
export type RuleItem = {
  key: string; name: string; kind: RuleKind; on: boolean;
  builtin?: Builtin; own?: OwnRule; fixedList?: "people" | "terms";
};
export type RuleSection = { heading: string; items: RuleItem[] };

export const FIXED_LISTS = [["people", "Names of people", "Person_n"], ["terms", "Other terms", "Term_n"]] as const;

/** The rows of the list in screen order: default groups (server order), own word lists, own patterns. */
export function ruleSections(data: DataRules): RuleSection[] {
  const defaults = groupBuiltins(data.builtins).map((g): RuleSection => ({
    heading: g.group,
    items: g.rules.map((r) => ({ key: r.id, name: r.name, kind: "default", on: r.enabled, builtin: r })),
  }));
  const own = (kind: "list" | "pattern") => data.rules.filter((r) => r.kind === kind)
    .map((r): RuleItem => ({ key: `rule:${r.id}`, name: r.name, kind, on: r.enabled === 1, own: r }));
  return [
    ...defaults,
    {
      heading: "Your word lists",
      items: [
        ...FIXED_LISTS.map(([id, name]): RuleItem => ({ key: id, name, kind: "list", on: data.lists[id].enabled, fixedList: id })),
        ...own("list"),
      ],
    },
    { heading: "Your patterns", items: own("pattern") },
  ];
}

/** The word a match becomes: the placeholder of a default rule, `<label>_n` of an own rule, `Person_n` / `Term_n` of the two lists. */
export const rulePlaceholder = (item: RuleItem): string =>
  item.builtin?.placeholder ?? (item.own ? `${item.own.label}_n` : FIXED_LISTS.find(([id]) => id === item.fixedList)?.[2] ?? "");

/** Entries of an own word list: empty lines left out. */
export const ownEntries = (body: string): string[] => body.split("\n").filter((l) => l.trim() !== "");

/** The muted second line of a row: the placeholder, and for word lists the entry count when known. */
export function ruleSubline(item: RuleItem, entryCount?: number): string {
  const ph = rulePlaceholder(item);
  if (item.kind !== "list" || entryCount === undefined) return ph;
  return `${ph} - ${entryCount} ${entryCount === 1 ? "entry" : "entries"}`;
}

/** Keys of all rows in screen order. */
export const ruleKeys = (sections: RuleSection[]) => sections.flatMap((s) => s.items.map((i) => i.key));

/** The selected key when it still exists, otherwise the first rule. */
export const keepSelection = (keys: string[], selected: string | null) => (selected !== null && keys.includes(selected) ? selected : keys[0] ?? null);

/** The rule to select after `deleted` is removed: the next one in the list, else the one before it. */
export function selectionAfterDelete(keys: string[], deleted: string): string | null {
  const rest = keys.filter((k) => k !== deleted);
  const at = keys.indexOf(deleted);
  return rest[Math.min(Math.max(at, 0), rest.length - 1)] ?? null;
}

/** The body of `POST .../data-rules/test`: `only` is sent for the selected rule, not when all enabled rules are tested. */
export function testBody(text: string, selected: string | null, all: boolean): { text: string; only?: string } {
  return all || selected === null ? { text } : { text, only: selected };
}

/** Ids of everything that is switched off now: built-in rules and the two word lists. */
export function offIds(data: DataRules): string[] {
  return [
    ...data.builtins.filter((r) => !r.enabled).map((r) => r.id),
    ...(data.lists.people.enabled ? [] : ["people"]),
    ...(data.lists.terms.enabled ? [] : ["terms"]),
  ];
}

/** The body of `PUT .../data-rules/off` after one rule is turned on or off: every other rule keeps its state. */
export function offBody(data: DataRules, id: string, on: boolean): { off: string[] } {
  const rest = offIds(data).filter((x) => x !== id);
  return { off: on ? rest : [...rest, id] };
}

/** What switching a set of rules on or off needs: one off-list request (default rules and the two lists) and one request per own rule. */
export type BulkPlan = { off?: string[]; own: { id: number; enabled: boolean }[] };

/** The requests that set `items` to `on`. Only rules whose state changes are sent; the off-list keeps every other rule as it is. */
export function bulkPlan(data: DataRules, items: RuleItem[], on: boolean): BulkPlan {
  const changing = items.filter((i) => i.on !== on);
  const fixed = changing.filter((i) => !i.own);
  const off = new Set(offIds(data));
  for (const i of fixed) { if (on) off.delete(i.key); else off.add(i.key); }
  return {
    ...(fixed.length > 0 ? { off: [...off] } : {}),
    own: changing.flatMap((i) => (i.own ? [{ id: i.own.id, enabled: on }] : [])),
  };
}

/** The enabled secrets rules that switching `items` off would stop replacing; nothing when switching on. */
export const secretsToConfirm = (items: RuleItem[], on: boolean): RuleItem[] =>
  on ? [] : items.filter((i) => i.on && i.builtin !== undefined && needsOffConfirm(i.builtin));

/** The state of the All checkbox: all ticked, none ticked, or some. */
export function allState(keys: string[], ticked: ReadonlySet<string>): boolean | "indeterminate" {
  const count = keys.filter((k) => ticked.has(k)).length;
  return count === 0 ? false : count === keys.length ? true : "indeterminate";
}

/** Entries of a list from the text box: one per line, trimmed, no empty lines, no duplicates. */
export const parseListLines = parseTermLines;

/** Whether a rule of this group needs a confirmation before it is turned off. */
export const needsOffConfirm = (rule: Pick<Builtin, "group">) => rule.group === "Secrets";

/** The body of a create or update request for an own list or pattern. */
export function ruleBody(form: { kind: "list" | "pattern"; name: string; label: string; body: string; ignoreCase: boolean; enabled: boolean }) {
  return {
    kind: form.kind,
    name: form.name.trim(),
    label: form.label.trim(),
    body: form.kind === "list" ? parseListLines(form.body).join("\n") : form.body,
    ignore_case: form.ignoreCase,
    enabled: form.enabled,
  };
}
