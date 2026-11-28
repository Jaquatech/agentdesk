import { describe, expect, it } from "vitest";
import { kindLabel } from "./pipeline.ts";
import {
  groupBuiltins, keepSelection, offBody, parseListLines, ruleBody, ruleKeys, ruleSections, ruleSubline, selectionAfterDelete, testBody,
  type Builtin, type DataRules, type OwnRule,
} from "./rules.ts";

const rule = (id: string, group: string, enabled = true): Builtin => ({ id, group, name: id, kind: "secret", placeholder: "X_n", description: "", example: "", enabled });
const data = (builtins: Builtin[], people = true): DataRules => ({ builtins, lists: { people: { enabled: people }, terms: { enabled: true } }, rules: [] });

describe("groupBuiltins", () => {
  it("keeps the order of groups and rules from the server", () => {
    const groups = groupBuiltins([rule("a", "Secrets"), rule("b", "Network"), rule("c", "Secrets"), rule("d", "Money and ids")]);
    expect(groups.map((g) => g.group)).toEqual(["Secrets", "Network", "Money and ids"]);
    expect(groups[0].rules.map((r) => r.id)).toEqual(["a", "c"]);
  });
});

describe("rule list", () => {
  const own = (id: number, kind: "list" | "pattern", enabled = 1): OwnRule => ({ id, kind, name: `own${id}`, label: "Lbl", body: "x", ignore_case: 1, enabled });
  const full: DataRules = {
    builtins: [rule("a", "Secrets"), rule("b", "Network", false), rule("c", "Secrets")],
    lists: { people: { enabled: true }, terms: { enabled: false } },
    rules: [own(7, "pattern"), own(5, "list", 0)],
  };

  it("lists default groups, word lists and patterns with their keys in order", () => {
    const sections = ruleSections(full);
    expect(sections.map((s) => s.heading)).toEqual(["Secrets", "Network", "Your word lists", "Your patterns"]);
    expect(ruleKeys(sections)).toEqual(["a", "c", "b", "people", "terms", "rule:5", "rule:7"]);
    expect(sections.flatMap((s) => s.items).map((i) => i.on)).toEqual([true, true, false, true, false, false, true]);
  });

  it("sends only for the selected rule and nothing when all rules are checked", () => {
    expect(testBody("t", "a", false)).toEqual({ text: "t", only: "a" });
    expect(testBody("t", "people", false)).toEqual({ text: "t", only: "people" });
    expect(testBody("t", "rule:7", false)).toEqual({ text: "t", only: "rule:7" });
    expect(testBody("t", "rule:7", true)).toEqual({ text: "t" });
    expect(testBody("t", null, false)).toEqual({ text: "t" });
  });

  it("moves the selection to a rule that exists after a delete", () => {
    const keys = ruleKeys(ruleSections(full));
    expect(selectionAfterDelete(keys, "rule:5")).toBe("rule:7");
    expect(selectionAfterDelete(keys, "rule:7")).toBe("rule:5");
    expect(selectionAfterDelete(["rule:7"], "rule:7")).toBeNull();
    expect(keepSelection(["a", "b"], "gone")).toBe("a");
    expect(keepSelection(["a", "b"], "b")).toBe("b");
    expect(keepSelection([], "b")).toBeNull();
  });
});

describe("ruleSubline", () => {
  const sections = ruleSections({
    builtins: [rule("a", "Secrets")],
    lists: { people: { enabled: true }, terms: { enabled: true } },
    rules: [
      { id: 5, kind: "list", name: "L", label: "Customer", body: "a\nb", ignore_case: 1, enabled: 1 },
      { id: 7, kind: "pattern", name: "P", label: "Order", body: "x", ignore_case: 1, enabled: 1 },
    ],
  });
  const item = (key: string) => sections.flatMap((s) => s.items).find((i) => i.key === key)!;
  it("shows the placeholder of a default rule and a pattern", () => {
    expect(ruleSubline(item("a"))).toBe("X_n");
    expect(ruleSubline(item("rule:7"))).toBe("Order_n");
  });
  it("adds the entry count for a word list", () => {
    expect(ruleSubline(item("rule:5"), 2)).toBe("Customer_n - 2 entries");
    expect(ruleSubline(item("people"), 1)).toBe("Person_n - 1 entry");
  });
});

describe("ruleBody for each kind of the add dialog", () => {
  const form = { name: " N ", label: " Lbl ", body: " a \n\na\nb", ignoreCase: false, enabled: true };
  it("sends a word list with cleaned entries", () => {
    expect(ruleBody({ ...form, kind: "list" })).toEqual({ kind: "list", name: "N", label: "Lbl", body: "a\nb", ignore_case: false, enabled: true });
  });
  it("sends a pattern with its expression as typed", () => {
    expect(ruleBody({ ...form, kind: "pattern" })).toEqual({ kind: "pattern", name: "N", label: "Lbl", body: " a \n\na\nb", ignore_case: false, enabled: true });
  });
});

describe("parseListLines", () => {
  it("trims, drops empty lines and duplicates", () => {
    expect(parseListLines("  Matt* \r\n\nAcme\nMatt*\n")).toEqual(["Matt*", "Acme"]);
  });
});

describe("offBody", () => {
  it("turning one rule off keeps the others that are off", () => {
    const d = data([rule("a", "Secrets"), rule("b", "Network", false), rule("c", "Network")], false);
    expect(offBody(d, "c", false)).toEqual({ off: ["b", "people", "c"] });
  });
  it("turning one rule on removes only that rule", () => {
    const d = data([rule("a", "Secrets", false), rule("b", "Network", false)]);
    expect(offBody(d, "a", true)).toEqual({ off: ["b"] });
  });
});

describe("kindLabel for own rules", () => {
  it("shows the label of custom:<label>", () => {
    expect(kindLabel("custom:Customer")).toBe("Customer");
    expect(kindLabel("custom:Customer", 1)).toBe("Customer");
  });
});
