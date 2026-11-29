/**
 * A project's data rules: which built-in rules run, plus own word lists and own patterns. Reading, validation and
 * writing, and the running of own patterns under a time limit. Case text, list entries and matched values are never
 * logged and never put in an error message.
 */
import { performance } from "node:perf_hooks";
import vm from "node:vm";
import type { DB } from "../db.ts";
import { BUILTIN_RULES, entrySpans, type CustomFinder, type CustomRules, type Span } from "./sensitive.ts";

export const MAX_RULES = 50;
export const MAX_LIST_ENTRIES = 2000;
export const MAX_ENTRY_CHARS = 200;
export const MAX_PATTERN_CHARS = 500;
export const MAX_TEST_CHARS = 20_000;
/** Time one pattern may take on one text, and in total for one check. */
export const PATTERN_TEXT_MS = 250;
export const PATTERN_TOTAL_MS = 3000;

/** The words the anonymizer uses for its own placeholders; a label cannot be one of them. */
const BUILTIN_PLACEHOLDER_WORDS = ["person", "term", "email", "phone", "id", "businessid", "card", "iban", "ip", "host", "secret"];
const LIST_OFF_IDS = ["people", "terms"];

export type DataRule = {
  id: number;
  kind: "list" | "pattern";
  name: string;
  label: string;
  body: string;
  ignore_case: number;
  enabled: number;
};

export class PatternTimeError extends Error {
  constructor(name: string) {
    super(`Pattern "${name}" takes too long. Change it or turn it off.`);
  }
}

// ---- built-in rules turned off ----

export function readOff(db: DB, projectId: number): string[] {
  const row = db.prepare("SELECT data_rules_off FROM projects WHERE id = ?").get(projectId) as { data_rules_off: string } | undefined;
  if (!row || row.data_rules_off === "") return [];
  try {
    const parsed: unknown = JSON.parse(row.data_rules_off);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Known ids only, without duplicates; a string is returned when the value is wrong. */
export function cleanOff(value: unknown): string[] | string {
  if (!Array.isArray(value) || !value.every((x) => typeof x === "string")) return "off must be a list of rule ids";
  const known = new Set<string>([...BUILTIN_RULES.map((r) => r.id), ...LIST_OFF_IDS]);
  if (!(value as string[]).every((x) => known.has(x))) return "off can only name built-in rules, people and terms";
  return [...new Set(value as string[])];
}

export function writeOff(db: DB, projectId: number, off: string[]): void {
  db.prepare("UPDATE projects SET data_rules_off = ? WHERE id = ?").run(off.length === 0 ? "" : JSON.stringify(off), projectId);
}

// ---- own rules: reading and validation ----

export function listRules(db: DB, projectId: number): DataRule[] {
  return db
    .prepare("SELECT id, kind, name, label, body, ignore_case, enabled FROM eval_data_rules WHERE project_id = ? ORDER BY id")
    .all(projectId) as DataRule[];
}

export function ruleRow(db: DB, id: number): (DataRule & { project_id: number }) | undefined {
  return db
    .prepare("SELECT id, project_id, kind, name, label, body, ignore_case, enabled FROM eval_data_rules WHERE id = ?")
    .get(id) as (DataRule & { project_id: number }) | undefined;
}

type RuleInput = { kind: "list" | "pattern"; name: string; label: string; body: string; ignore_case: number; enabled: number };

const flag = (v: unknown, fallback: number): number | string => {
  if (v === undefined) return fallback;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === 0 || v === 1) return v;
  return "ignore_case and enabled must be true or false";
};

function cleanList(value: unknown): string | string[] {
  const lines = Array.isArray(value) && value.every((x) => typeof x === "string") ? (value as string[]) : typeof value === "string" ? value.split(/\r?\n/) : null;
  if (!lines) return "A list needs its entries as text, one per line";
  const entries = lines.map((l) => l.trim()).filter((l) => l !== "");
  if (entries.length < 1) return "A list needs at least 1 entry";
  if (entries.length > MAX_LIST_ENTRIES) return `A list can have up to ${MAX_LIST_ENTRIES} entries`;
  if (entries.some((e) => e.length > MAX_ENTRY_CHARS)) return `Each entry can be up to ${MAX_ENTRY_CHARS} characters`;
  if (entries.some((e) => (e.endsWith("*") ? e.slice(0, -1).trim() : e).length < 2)) return "Each entry needs at least 2 characters before a closing *";
  if (new Set(entries).size !== entries.length) return "The list has the same entry twice";
  return entries;
}

function cleanPattern(value: unknown): string | { body: string } {
  if (typeof value !== "string" || value === "") return "A pattern needs text";
  if (value.length > MAX_PATTERN_CHARS) return `A pattern can be up to ${MAX_PATTERN_CHARS} characters`;
  let re: RegExp;
  try {
    re = new RegExp(value, "u");
  } catch {
    return "This pattern is not a valid regular expression";
  }
  if (re.test("")) return "A pattern must not match empty text";
  return { body: value };
}

/** Checks a create or update body. `current` is the stored rule on update (kind cannot change). */
export function cleanRule(b: Record<string, unknown>, current?: DataRule): RuleInput | string {
  const kind = current ? current.kind : b.kind;
  if (kind !== "list" && kind !== "pattern") return "kind must be list or pattern";
  const name = typeof (b.name ?? current?.name) === "string" ? String(b.name ?? current?.name).trim() : "";
  if (name.length < 1 || name.length > 60) return "The name needs 1 to 60 characters";
  const label = b.label ?? current?.label;
  if (typeof label !== "string" || !/^[A-Za-z]{2,20}$/.test(label)) return "The label needs 2 to 20 letters, A to Z only";
  if (BUILTIN_PLACEHOLDER_WORDS.includes(label.toLowerCase())) return "This label is used by a built-in rule. Choose another";
  const ignoreCase = flag(b.ignore_case, current?.ignore_case ?? 1);
  const enabled = flag(b.enabled, current?.enabled ?? 1);
  if (typeof ignoreCase === "string") return ignoreCase;
  if (typeof enabled === "string") return enabled;
  const raw = b.body ?? current?.body;
  let body: string;
  if (kind === "list") {
    const list = cleanList(raw);
    if (typeof list === "string") return list;
    body = list.join("\n");
  } else {
    const pattern = cleanPattern(raw);
    if (typeof pattern === "string") return pattern;
    body = pattern.body;
  }
  return { kind, name, label, body, ignore_case: ignoreCase, enabled };
}

export function createRule(db: DB, projectId: number, r: RuleInput): number | string {
  const n = (db.prepare("SELECT COUNT(*) AS n FROM eval_data_rules WHERE project_id = ?").get(projectId) as { n: number }).n;
  if (n >= MAX_RULES) return `A project can have up to ${MAX_RULES} rules`;
  const info = db
    .prepare("INSERT INTO eval_data_rules (project_id, kind, name, label, body, ignore_case, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(projectId, r.kind, r.name, r.label, r.body, r.ignore_case, r.enabled);
  return Number(info.lastInsertRowid);
}

export function updateRule(db: DB, id: number, r: RuleInput): void {
  db.prepare("UPDATE eval_data_rules SET name = ?, label = ?, body = ?, ignore_case = ?, enabled = ?, updated_at = datetime('now') WHERE id = ?")
    .run(r.name, r.label, r.body, r.ignore_case, r.enabled, id);
}

export function deleteRule(db: DB, id: number): void {
  db.prepare("DELETE FROM eval_data_rules WHERE id = ?").run(id);
}

// ---- running the rules ----

// The pattern is built and run inside a separate context so `timeout` can stop a runaway match. Only numbers come out.
const SCRIPT = new vm.Script(`(() => {
  const re = new RegExp(__source, __flags);
  const out = [];
  for (const m of __text.matchAll(re)) {
    if (m[0].length > 0) out.push(m.index, m.index + m[0].length);
  }
  return out;
})()`);

/** One pattern rule that stops with PatternTimeError when it is too slow. `spent` is shared by one check. */
function patternFinder(sandbox: vm.Context, rule: DataRule, spent: Map<number, number>): CustomFinder {
  const context = sandbox as Record<string, unknown>;
  const flags = rule.ignore_case ? "giu" : "gu";
  return {
    label: rule.label,
    find: (text) => {
      if (text === "") return [];
      const used = spent.get(rule.id) ?? 0;
      if (used >= PATTERN_TOTAL_MS) throw new PatternTimeError(rule.name);
      context.__source = rule.body;
      context.__flags = flags;
      context.__text = text;
      const t0 = performance.now();
      let raw: unknown;
      try {
        raw = SCRIPT.runInContext(context, { timeout: Math.min(PATTERN_TEXT_MS, PATTERN_TOTAL_MS - used) });
      } catch (e) {
        if ((e as { code?: string }).code === "ERR_SCRIPT_EXECUTION_TIMEOUT") throw new PatternTimeError(rule.name);
        throw e;
      } finally {
        context.__text = "";
        spent.set(rule.id, used + (performance.now() - t0));
      }
      const nums = Array.from(raw as ArrayLike<number>);
      const spans: Span[] = [];
      for (let i = 0; i < nums.length; i += 2) spans.push({ start: nums[i], end: nums[i + 1] });
      return spans;
    },
  };
}

export type ProjectRules = { off: Set<string>; custom: CustomRules };

/** The project's rules for one check, test or approval. Disabled own rules are left out. The time budget starts new. */
export function loadRules(db: DB, projectId: number, only?: { ruleId: number }): ProjectRules {
  const all = listRules(db, projectId);
  const rules = only ? all.filter((r) => r.id === only.ruleId) : all.filter((r) => r.enabled === 1);
  const context = vm.createContext({}, { codeGeneration: { strings: false, wasm: false } });
  const spent = new Map<number, number>();
  const custom: CustomRules = {
    patterns: rules.filter((r) => r.kind === "pattern").map((r) => patternFinder(context, r, spent)),
    lists: rules
      .filter((r) => r.kind === "list")
      .map((r) => {
        const entries = r.body.split("\n");
        return { label: r.label, find: (text: string) => entrySpans(text, entries, r.ignore_case === 1) };
      }),
    labels: [...new Set(all.map((r) => r.label))],
  };
  return { off: new Set(readOff(db, projectId)), custom };
}

/**
 * The rules for testing one rule alone (`only` of the test route): a built-in rule id, `people`, `terms` or
 * `rule:<id>`. That rule runs even when it is switched off; nothing else finds anything. `secret_value_check` is an
 * option of `secret_assign`, so either one runs `secret_assign` with the option as the project has it.
 * A string is returned when the value is not valid for this project.
 */
export function loadOnlyRule(db: DB, projectId: number, only: string): ProjectRules | string {
  const everyId = [...BUILTIN_RULES.map((r) => r.id), ...LIST_OFF_IDS];
  const own = /^rule:(\d+)$/.exec(only);
  if (own) {
    const rule = listRules(db, projectId).find((r) => r.id === Number(own[1]));
    if (!rule) return "No such rule in this project";
    return { ...loadRules(db, projectId, { ruleId: rule.id }), off: new Set(everyId) };
  }
  if (!everyId.includes(only)) return "only must name a built-in rule, people, terms or rule:<id>";
  const base = loadRules(db, projectId);
  const custom: CustomRules = { patterns: [], lists: [], labels: base.custom.labels };
  if (only === "secret_assign" || only === "secret_value_check") {
    const keepCheck = !base.off.has("secret_value_check");
    return { off: new Set(everyId.filter((id) => id !== "secret_assign" && !(id === "secret_value_check" && keepCheck))), custom };
  }
  return { off: new Set(everyId.filter((id) => id !== only)), custom };
}

/** Labels of all of the project's own rules, enabled or not, as `custom:<label>` kinds a request may name. */
export function customKinds(db: DB, projectId: number): string[] {
  return [...new Set(listRules(db, projectId).map((r) => `custom:${r.label}`))];
}
