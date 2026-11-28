import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { buildApp } from "../src/index.ts";
import { openDb } from "../src/db.ts";

describe("data rules", () => {
  let data: string, repo: string, ctx: Awaited<ReturnType<typeof buildApp>>;
  let send: (method: string, url: string, payload?: unknown) => Promise<{ statusCode: number; json: () => any }>;
  let call: (method: string, url: string, payload?: unknown) => Promise<any>;
  let projectId: number;
  const base = () => `/api/projects/${projectId}/data-rules`;

  let datasetId = 0;
  const upload = async (inputs: string[], name = "set") => {
    const text = inputs.map((input, i) => JSON.stringify({ input, expected: `a${i}` })).join("\n");
    const r = await call("POST", `/api/projects/${projectId}/datasets`, { name, format: "jsonl", text });
    datasetId = r.dataset_id as number;
    return r.version.id as number;
  };
  const approve = (versionId: number, body: unknown = {}) => send("POST", `/api/dataset-versions/${versionId}/approve`, body);
  const inputsOf = (versionId: number) =>
    (ctx.db.prepare("SELECT input FROM eval_cases WHERE version_id = ? ORDER BY position").all(versionId) as { input: string }[]).map((r) => r.input);
  const approvedCopy = () =>
    ctx.db.prepare("SELECT id FROM eval_dataset_versions WHERE cleaned_from IS NOT NULL AND approved_at IS NOT NULL AND dataset_id = ?").get(datasetId) as { id: number } | undefined;
  const pad = (...first: string[]) => [...first, "x1", "x2", "x3", "x4", "x5"].slice(0, Math.max(6, first.length));

  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-dr-"));
    repo = mkdtempSync(join(tmpdir(), "ad-dr-repo-"));
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
    writeFileSync(join(repo, "README.md"), "# demo\n");
    ctx = await buildApp({ dataDir: data });
    const setup = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    const cookie = String(setup.headers["set-cookie"]).split(";")[0];
    send = (method, url, payload) => ctx.app.inject({ method: method as any, url, payload: payload as any, headers: { cookie, host: "localhost" } });
    call = async (m, u, p) => (await send(m, u, p)).json();
    projectId = (await call("POST", "/api/projects", { name: "df", source: "local", path: repo, data_factory: 1 })).id;
  });

  afterEach(async () => {
    await ctx.app.close();
    rmSync(data, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });

  it("the migration adds the table and the column to a database with a project", () => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO projects (name, source, path, data_factory) VALUES ('p', 'local', '/tmp/x', 1)").run();
    expect(db.prepare("SELECT data_rules_off FROM projects").get()).toEqual({ data_rules_off: "" });
    db.prepare("INSERT INTO eval_data_rules (project_id, kind, name, label, body) VALUES (1, 'list', 'n', 'AB', 'x')").run();
    expect(db.prepare("SELECT ignore_case, enabled FROM eval_data_rules").get()).toEqual({ ignore_case: 1, enabled: 1 });
    db.prepare("DELETE FROM projects").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM eval_data_rules").get()).toEqual({ n: 0 });
  });

  it("creates, updates and deletes rules", async () => {
    const made = await send("POST", base(), { kind: "list", name: "Clients", label: "CLIENT", body: "Acme\nGlobex*" });
    expect(made.statusCode).toBe(201);
    const rule = made.json();
    expect(rule).toMatchObject({ kind: "list", name: "Clients", label: "CLIENT", body: "Acme\nGlobex*", ignore_case: 1, enabled: 1 });
    const upd = await call("PUT", `/api/data-rules/${rule.id}`, { name: "Customers", body: ["Acme", "Initech"], enabled: false });
    expect(upd).toMatchObject({ name: "Customers", body: "Acme\nInitech", enabled: 0, label: "CLIENT" });
    const all = await call("GET", base());
    expect(all.rules).toHaveLength(1);
    expect(all.builtins.length).toBeGreaterThan(5);
    expect(all.builtins.every((b: any) => b.enabled === true)).toBe(true);
    expect(all.lists).toEqual({ people: { enabled: true }, terms: { enabled: true } });
    expect((await send("DELETE", `/api/data-rules/${rule.id}`)).statusCode).toBe(200);
    expect((await call("GET", base())).rules).toEqual([]);
    expect((await send("DELETE", `/api/data-rules/${rule.id}`)).statusCode).toBe(404);
    expect((await send("PUT", `/api/data-rules/${rule.id}`, { name: "x" })).statusCode).toBe(404);
  });

  it("refuses wrong rules with a plain message", async () => {
    const bad = async (payload: Record<string, unknown>) => {
      const r = await send("POST", base(), { kind: "list", name: "n", label: "ABC", body: "alpha", ...payload });
      expect(r.statusCode).toBe(400);
      return String(r.json().error);
    };
    expect(await bad({ kind: "other" })).toContain("kind");
    expect(await bad({ name: "" })).toContain("1 to 60");
    expect(await bad({ name: "x".repeat(61) })).toContain("1 to 60");
    expect(await bad({ label: "A" })).toContain("2 to 20 letters");
    expect(await bad({ label: "A".repeat(21) })).toContain("2 to 20 letters");
    expect(await bad({ label: "AB1" })).toContain("2 to 20 letters");
    expect(await bad({ label: "email" })).toContain("built-in");
    expect(await bad({ label: "BusinessId" })).toContain("built-in");
    expect(await bad({ body: "" })).toContain("at least 1");
    expect(await bad({ body: "a".repeat(201) })).toContain("200");
    expect(await bad({ body: Array.from({ length: 2001 }, (_, i) => `entry${i}`).join("\n") })).toContain("2000");
    expect(await bad({ body: "alpha\nalpha" })).toContain("twice");
    expect(await bad({ kind: "pattern", body: "(" })).toContain("not a valid");
    expect(await bad({ kind: "pattern", body: "a".repeat(501) })).toContain("500");
    expect(await bad({ kind: "pattern", body: "a*" })).toContain("empty");
    expect(await bad({ kind: "pattern", body: "\\p{Foo}" })).toContain("not a valid");
    for (let i = 0; i < 50; i++) expect((await send("POST", base(), { kind: "list", name: `n${i}`, label: "AB", body: `entry${i}` })).statusCode).toBe(201);
    expect(await bad({})).toContain("50");
  });

  it("finds a list and a pattern and replaces them with their label on approval", async () => {
    await call("POST", base(), { kind: "list", name: "Clients", label: "CLIENT", body: "Acme\nGlobex*" });
    await call("POST", base(), { kind: "pattern", name: "Order", label: "ORDER", body: "ORD-\\d{4}" });
    const v = await upload(pad("Acme bought ORD-1234", "globexes and acme again, ORD-9999 too"));
    const check = await call("POST", `/api/dataset-versions/${v}/check`, {});
    expect(check.counts).toEqual({ "custom:CLIENT": 3, "custom:ORDER": 2 });
    expect(check.findings.map((f: any) => f.placeholder).sort()).toEqual(["CLIENT_1", "CLIENT_2", "ORDER_1", "ORDER_2"]);
    expect((await approve(v)).statusCode).toBe(200);
    const copy = approvedCopy()!;
    expect(inputsOf(copy.id).slice(0, 2)).toEqual(["CLIENT_1 bought ORDER_1", "CLIENT_2 and CLIENT_1 again, ORDER_2 too"]);
    expect(JSON.parse((ctx.db.prepare("SELECT cleaned_counts FROM eval_dataset_versions WHERE id = ?").get(copy.id) as any).cleaned_counts)).toEqual({ "custom:CLIENT": 3, "custom:ORDER": 2 });
  });

  it("rules that share a label share the numbering, and a disabled rule finds nothing", async () => {
    await call("POST", base(), { kind: "list", name: "A", label: "CLIENT", body: "Acme" });
    await call("POST", base(), { kind: "list", name: "B", label: "CLIENT", body: "Globex" });
    const off = (await call("POST", base(), { kind: "list", name: "C", label: "OTHER", body: "Initech", enabled: false })).id;
    const t = await call("POST", `${base()}/test`, { text: "Acme Globex Initech CLIENT_7" });
    expect(t.output).toBe("CLIENT_1 CLIENT_2 Initech CLIENT_7");
    expect(t.matches.map((m: any) => [m.kind, m.placeholder])).toEqual([["custom:CLIENT", "CLIENT_1"], ["custom:CLIENT", "CLIENT_2"]]);
    expect(off).toBeGreaterThan(0);
  });

  it("turning off email and people keeps those values, and the off list is validated", async () => {
    await call("PUT", `/api/projects/${projectId}/sensitive-terms`, { people: ["Maija Meikalainen"], terms: [] });
    const v = await upload(pad("mail anna.example@example.com about Maija Meikalainen"));
    expect(await call("POST", `/api/dataset-versions/${v}/check`, {})).toMatchObject({ counts: { email: 1, person: 1 } });
    expect((await send("PUT", `${base()}/off`, { off: ["email", "people", "nope"] })).statusCode).toBe(400);
    expect((await send("PUT", `${base()}/off`, { off: "email" })).statusCode).toBe(400);
    expect(await call("PUT", `${base()}/off`, { off: ["email", "people", "host"] })).toEqual({ off: ["email", "people", "host"] });
    const got = await call("GET", base());
    expect(got.builtins.find((b: any) => b.id === "email").enabled).toBe(false);
    expect(got.lists.people.enabled).toBe(false);
    expect(got.lists.terms.enabled).toBe(true);
    const check = await call("POST", `/api/dataset-versions/${v}/check`, {});
    expect(check.finding_count).toBe(0);
    expect((await approve(v)).statusCode).toBe(200);
    expect(inputsOf(approvedCopy()?.id ?? v)[0]).toBe("mail anna.example@example.com about Maija Meikalainen");
  });

  it("an own pattern wins over the phone rule on the same digits; disabled_kinds accepts own kinds", async () => {
    await call("POST", base(), { kind: "pattern", name: "Ticket", label: "TICKET", body: "\\+358 40 555 0123" });
    const t = await call("POST", `${base()}/test`, { text: "call +358 40 555 0123 now" });
    expect(t.output).toBe("call TICKET_1 now");
    expect(t.matches).toHaveLength(1);
    expect(t.matches[0]).toMatchObject({ kind: "custom:TICKET", value: "+358 40 555 0123", start: 5, end: 21 });
    const v = await upload(pad("call +358 40 555 0123 now"));
    expect((await send("POST", `/api/dataset-versions/${v}/check`, { disabled_kinds: ["custom:NOPE"] })).statusCode).toBe(400);
    const kept = await send("POST", `/api/dataset-versions/${v}/check`, { disabled_kinds: ["custom:TICKET"] });
    expect(kept.statusCode).toBe(200);
    expect(kept.json().counts).toEqual({});
  });

  it("a slow pattern fails the check, the test and the approval, and approves nothing", async () => {
    await call("POST", base(), { kind: "pattern", name: "Slow", label: "SLOW", body: "(a+)+$" });
    const bad = "a".repeat(40) + "!";
    const message = 'Pattern "Slow" takes too long. Change it or turn it off.';
    const v = await upload(pad(bad));
    const t0 = Date.now();
    const check = await send("POST", `/api/dataset-versions/${v}/check`, {});
    expect(check.statusCode).toBe(400);
    expect(check.json().error).toBe(message);
    const test = await send("POST", `${base()}/test`, { text: bad });
    expect(test.statusCode).toBe(400);
    expect(test.json().error).toBe(message);
    const approved = await approve(v);
    expect(approved.statusCode).toBe(400);
    expect(approved.json().error).toBe(message);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(ctx.db.prepare("SELECT approved_at FROM eval_dataset_versions WHERE id = ?").get(v)).toEqual({ approved_at: null });
    expect(approvedCopy()).toBeUndefined();
  });

  it("the test route returns output and matches, and limits the text", async () => {
    const t = await call("POST", `${base()}/test`, { text: "write to anna.example@example.com" });
    expect(t.output).toBe("write to Email_1");
    expect(t.matches).toEqual([{ start: 9, end: 33, value: "anna.example@example.com", kind: "email", placeholder: "Email_1" }]);
    expect((await send("POST", `${base()}/test`, { text: "x".repeat(20_001) })).statusCode).toBe(400);
    expect((await send("POST", `${base()}/test`, { text: "x".repeat(20_000) })).statusCode).toBe(200);
    expect((await send("POST", `${base()}/test`, {})).statusCode).toBe(400);
  });

  it("`only` runs just the named rule, even a switched-off one, and refuses wrong values", async () => {
    const text = "mail anna.example@example.com host 10.1.2.3 Acme Maija Meikalainen";
    await call("PUT", `/api/projects/${projectId}/sensitive-terms`, { people: ["Maija Meikalainen"], terms: [] });
    const list = (await call("POST", base(), { kind: "list", name: "Clients", label: "CLIENT", body: "Acme" })).id;
    const pattern = (await call("POST", base(), { kind: "pattern", name: "Hosts", label: "NET", body: "10\\.1\\.2\\.3", enabled: false })).id;
    await send("PUT", `${base()}/off`, { off: ["email", "people"] });
    const values = async (only?: string) => {
      const r = await send("POST", `${base()}/test`, only === undefined ? { text } : { text, only });
      expect(r.statusCode).toBe(200);
      return r.json().matches.map((m: any) => m.value);
    };
    expect(await values()).toEqual(["example.com", "10.1.2.3", "Acme"]);
    expect(await values("email")).toEqual(["anna.example@example.com"]);
    expect(await values("people")).toEqual(["Maija Meikalainen"]);
    expect(await values("ip")).toEqual(["10.1.2.3"]);
    expect(await values(`rule:${list}`)).toEqual(["Acme"]);
    expect(await values(`rule:${pattern}`)).toEqual(["10.1.2.3"]);
    expect(await values("terms")).toEqual([]);

    for (const bad of ["nope", "rule:99999", "rule:x", ""]) {
      const r = await send("POST", `${base()}/test`, { text, only: bad });
      expect(r.statusCode).toBe(400);
      expect(typeof r.json().error).toBe("string");
    }
    expect((await send("POST", `${base()}/test`, { text, only: 5 })).statusCode).toBe(400);
    const other = (await call("POST", "/api/projects", { name: "df2", source: "local", path: repo, data_factory: 1 })).id;
    expect((await send("POST", `/api/projects/${other}/data-rules/test`, { text, only: `rule:${list}` })).statusCode).toBe(400);
  });

  it("`only` follows the value-check option of secret_assign", async () => {
    const run = async (only: string) => (await call("POST", `${base()}/test`, { text: "token: required", only })).matches.length;
    expect(await run("secret_assign")).toBe(0);
    expect(await run("secret_value_check")).toBe(0);
    await send("PUT", `${base()}/off`, { off: ["secret_value_check"] });
    expect(await run("secret_assign")).toBe(1);
    expect(await run("secret_value_check")).toBe(1);
    await send("PUT", `${base()}/off`, { off: ["secret_assign"] });
    expect(await run("secret_assign")).toBe(0);
    await send("PUT", `${base()}/off`, { off: ["secret_assign", "secret_value_check"] });
    expect(await run("secret_assign")).toBe(1);
  });

  it("routes refuse a project with the Data factory off", async () => {
    const rule = (await call("POST", base(), { kind: "list", name: "n", label: "AB", body: "alpha" })).id;
    ctx.db.prepare("UPDATE projects SET data_factory = 0 WHERE id = ?").run(projectId);
    expect((await send("GET", base())).statusCode).toBe(409);
    expect((await send("PUT", `${base()}/off`, { off: [] })).statusCode).toBe(409);
    expect((await send("POST", base(), { kind: "list", name: "n", label: "AB", body: "beta" })).statusCode).toBe(409);
    expect((await send("PUT", `/api/data-rules/${rule}`, { name: "x" })).statusCode).toBe(409);
    expect((await send("DELETE", `/api/data-rules/${rule}`)).statusCode).toBe(409);
    expect((await send("POST", `${base()}/test`, { text: "alpha" })).statusCode).toBe(409);
    expect((await send("GET", "/api/projects/9999/data-rules")).statusCode).toBe(404);
  });
});
