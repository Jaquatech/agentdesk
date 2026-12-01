import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../src/index.ts";

describe("usage: filter by project", () => {
  let data: string, ctx: Awaited<ReturnType<typeof buildApp>>, cookie: string, a: number, b: number;

  const get = async (url: string) => (await ctx.app.inject({ method: "GET", url, headers: { cookie, host: "localhost" } }));
  const usage = async (qs: string) => (await get(`/api/usage?days=30${qs}`)).json();

  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-usage-project-"));
    ctx = await buildApp({ dataDir: data });
    const s = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    cookie = String(s.headers["set-cookie"]).split(";")[0];
    const proj = ctx.db.prepare("INSERT INTO projects (name, source, path) VALUES (?, 'local', '/tmp/x')");
    a = Number(proj.run("Alpha").lastInsertRowid);
    b = Number(proj.run("Beta").lastInsertRowid);
    const chatA = Number(ctx.db.prepare("INSERT INTO chats (project_id, title) VALUES (?, 'A chat')").run(a).lastInsertRowid);
    const ins = ctx.db.prepare("INSERT INTO runs (kind, engine, model, status, cost_usd, project_id, chat_id, started_at) VALUES (?, 'anthropic', 'm', 'ok', ?, ?, ?, datetime('now'))");
    ins.run("build", 1, a, null);
    ins.run("chat", 2, a, null);
    ins.run("chat", 4, null, chatA); // only a chat of project A
    ins.run("build", 8, b, null);
    ins.run("chat", 16, null, null); // neither
  });
  afterEach(async () => {
    await ctx.app.close();
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it("counts a project's runs, including a run known only by its chat", async () => {
    const u = await usage(`&project=${a}`);
    expect(u.totals.runs).toBe(3);
    expect(u.totals.cost_usd).toBe(7);
    expect(u.byProject.map((r: { name: string }) => r.name)).toEqual(["Alpha"]);
    expect((await usage(`&project=${b}`)).totals.cost_usd).toBe(8);
  });

  it("combines with group", async () => {
    const u = await usage(`&project=${a}&group=tasks`);
    expect(u.totals.runs).toBe(1);
    expect(u.totals.cost_usd).toBe(1);
  });

  it("filters the daily log and the CSV", async () => {
    const day = (await usage(`&project=${a}`)).daily[0].day;
    const rows = (await get(`/api/usage/runs?day=${day}&project=${a}`)).json();
    expect(rows).toHaveLength(3);
    expect(rows.every((r: { project: string }) => r.project === "Alpha")).toBe(true);
    expect((await get(`/api/usage/runs?day=${day}&project=${a}&group=tasks`)).json()).toHaveLength(1);
    const csv = (await get(`/api/usage/export.csv?days=30&project=${a}`)).body;
    expect(csv.split("\r\n")).toHaveLength(4);
    expect(csv).not.toContain("Beta");
  });

  it("ignores a value that is not a positive integer", async () => {
    const all = await usage("");
    expect(all.totals.runs).toBe(5);
    for (const bad of ["abc", "1%20OR%201=1", "0", "-1", "1.5", ""]) {
      expect((await usage(`&project=${bad}`)).totals).toEqual(all.totals);
    }
  });

  it("leaves the budget alone", async () => {
    const before = (await get("/api/budget")).json();
    await usage(`&project=${a}`);
    expect((await get("/api/budget")).json()).toEqual(before);
    expect(before.day.spent).toBe(31);
  });
});
