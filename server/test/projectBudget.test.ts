import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../src/index.ts";
import { budgetStatus, overBudget } from "../src/budget.ts";

describe("project spending limits", () => {
  let data: string, ctx: Awaited<ReturnType<typeof buildApp>>;
  let call: (m: string, u: string, p?: unknown) => Promise<{ status: number; body: any }>;
  let a: number, b: number;

  const spend = (project: number, cost: number, sprintId: number | null = null) =>
    ctx.db.prepare("INSERT INTO runs (project_id, kind, model, engine, status, cost_usd, sprint_id) VALUES (?, 'chat', 'm', 'api', 'done', ?, ?)").run(project, cost, sprintId);
  const sprintFor = (project: number) => Number(ctx.db.prepare("INSERT INTO sprints (project_id, number, name, status) VALUES (?, 1, 'S', 'active')").run(project).lastInsertRowid);

  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-pb-"));
    ctx = await buildApp({ dataDir: data });
    const s = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    const cookie = String(s.headers["set-cookie"]).split(";")[0];
    call = async (method, url, payload) => {
      const r = await ctx.app.inject({ method: method as any, url, payload: payload as any, headers: { cookie, host: "localhost" } });
      return { status: r.statusCode, body: r.json() };
    };
    ctx.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('budget_day_usd', '0')").run();
    a = (await call("POST", "/api/projects", { name: "a", source: "local", path: data })).body.id;
    b = (await call("POST", "/api/projects", { name: "b", source: "local", path: data })).body.id;
  });
  afterEach(async () => {
    await ctx.app.close();
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  const setProject = (id: number, fields: Record<string, unknown>) => ctx.db.prepare(`UPDATE projects SET ${Object.keys(fields).map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...(Object.values(fields) as (string | number | null)[]), id);

  it("refuses project A over its own daily limit while B still works", () => {
    setProject(a, { budget_day_usd: 1 });
    spend(a, 1.2);
    expect(overBudget(ctx.db, null, a)).toContain("this project has spent");
    expect(overBudget(ctx.db, null, a)).toContain("Raise it in the project's settings");
    expect(overBudget(ctx.db, null, b)).toBeNull();
    expect(overBudget(ctx.db)).toBeNull();
  });

  it("the global limit stops both projects", () => {
    ctx.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('budget_day_usd', '1')").run();
    spend(a, 0.6); spend(b, 0.6);
    expect(overBudget(ctx.db, null, a)).toContain("Raise the limit in Settings");
    expect(overBudget(ctx.db, null, b)).toContain("daily limit of $1");
  });

  it("NULL means no project limit and 0 means none", () => {
    spend(a, 50);
    expect(budgetStatus(ctx.db, null, a).project_day).toBeNull();
    expect(overBudget(ctx.db, null, a)).toBeNull();
    setProject(a, { budget_day_usd: 0 });
    expect(budgetStatus(ctx.db, null, a).project_day).toMatchObject({ limit: 0, over: false });
    expect(overBudget(ctx.db, null, a)).toBeNull();
  });

  it("a project sprint limit overrides Settings, NULL falls back", () => {
    ctx.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('budget_sprint_usd', '10')").run();
    const sprint = sprintFor(a);
    spend(a, 3, sprint);
    expect(overBudget(ctx.db, sprint, a)).toBeNull();
    setProject(a, { budget_sprint_usd: 2 });
    expect(overBudget(ctx.db, sprint, a)).toContain("Raise the limit in the project's settings");
    setProject(a, { budget_sprint_usd: 0 });
    expect(overBudget(ctx.db, sprint, a)).toBeNull();
    setProject(a, { budget_sprint_usd: null });
    spend(a, 8, sprint);
    expect(overBudget(ctx.db, sprint, a)).toMatch(/sprint has used \$11\.00 of its \$10 limit\. Raise the limit in Settings/);
  });

  it("validates and stores the two fields", async () => {
    const ok = await call("PUT", `/api/projects/${a}`, { name: "a", source: "local", path: data, budget_day_usd: "2.5", budget_sprint_usd: "" });
    expect(ok.status).toBe(200);
    let got = (await call("GET", "/api/projects")).body.find((p: any) => p.id === a);
    expect(got).toMatchObject({ budget_day_usd: 2.5, budget_sprint_usd: null });
    await call("PUT", `/api/projects/${a}`, { name: "a", source: "local", path: data, budget_day_usd: null, budget_sprint_usd: 0 });
    got = (await call("GET", "/api/projects")).body.find((p: any) => p.id === a);
    expect(got).toMatchObject({ budget_day_usd: null, budget_sprint_usd: 0 });
    for (const bad of ["-1", "abc", "NaN"]) {
      const r = await call("PUT", `/api/projects/${a}`, { name: "a", source: "local", path: data, budget_day_usd: bad });
      expect(r.status).toBe(400);
      expect(r.body.error).toContain("daily limit");
    }
    const created = await call("POST", "/api/projects", { name: "c", source: "local", path: data, budget_sprint_usd: "-5" });
    expect(created.status).toBe(400);
    const made = await call("POST", "/api/projects", { name: "d", source: "local", path: data, budget_day_usd: "4" });
    expect((await call("GET", "/api/projects")).body.find((p: any) => p.id === made.body.id).budget_day_usd).toBe(4);
  });

  it("GET /api/budget with project returns its bar and sprint", async () => {
    setProject(a, { budget_day_usd: 1 });
    spend(a, 0.9);
    const sprint = sprintFor(a);
    const r = await call("GET", `/api/budget?project=${a}`);
    expect(r.body.project_day).toMatchObject({ limit: 1, spent: 0.9, warn: true });
    expect(r.body.sprint_info.id).toBe(sprint);
    expect((await call("GET", "/api/budget")).body.project_day).toBeNull();
    expect((await call("GET", "/api/budget?project=abc")).status).toBe(400);
    expect((await call("GET", "/api/budget?project=0")).status).toBe(400);
  });
});
