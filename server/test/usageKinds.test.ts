import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../src/index.ts";

describe("usage: kinds per model", () => {
  let data: string, ctx: Awaited<ReturnType<typeof buildApp>>, cookie: string;

  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-usage-kinds-"));
    ctx = await buildApp({ dataDir: data });
    const s = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    cookie = String(s.headers["set-cookie"]).split(";")[0];
  });
  afterEach(async () => {
    await ctx.app.close();
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it("a model row lists the distinct kinds of its runs", async () => {
    const ins = ctx.db.prepare("INSERT INTO runs (kind, engine, model, status, cost_usd, started_at) VALUES (?, 'anthropic', 'model-x', 'ok', 1, datetime('now'))");
    ins.run("build");
    ins.run("review");
    ins.run("build");
    const res = await ctx.app.inject({ method: "GET", url: "/api/usage?days=30", headers: { cookie, host: "localhost" } });
    const row = res.json().byModel.find((m: { model: string }) => m.model === "model-x");
    expect(row.runs).toBe(3);
    expect(row.kinds.split(",").sort()).toEqual(["build", "review"]);
  });
});
