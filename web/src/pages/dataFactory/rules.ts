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
