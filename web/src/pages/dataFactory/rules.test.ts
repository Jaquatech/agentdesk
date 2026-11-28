import { describe, expect, it } from "vitest";
import { kindLabel } from "./pipeline.ts";
import { groupBuiltins, offBody, parseListLines, type Builtin, type DataRules } from "./rules.ts";

const rule = (id: string, group: string, enabled = true): Builtin => ({ id, group, name: id, kind: "secret", placeholder: "X_n", description: "", example: "", enabled });
const data = (builtins: Builtin[], people = true): DataRules => ({ builtins, lists: { people: { enabled: people }, terms: { enabled: true } }, rules: [] });

describe("groupBuiltins", () => {
  it("keeps the order of groups and rules from the server", () => {
    const groups = groupBuiltins([rule("a", "Secrets"), rule("b", "Network"), rule("c", "Secrets"), rule("d", "Money and ids")]);
    expect(groups.map((g) => g.group)).toEqual(["Secrets", "Network", "Money and ids"]);
    expect(groups[0].rules.map((r) => r.id)).toEqual(["a", "c"]);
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
