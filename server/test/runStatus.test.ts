import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { buildApp } from "../src/index.ts";
import { bus, type LiveEvent } from "../src/bus.ts";
import { engineOverride } from "../src/providers/index.ts";
import { taskToMarkdown } from "../src/taskExport.ts";
import type { EngineRequest, EngineResult } from "../src/engines/types.ts";

const ok = (summary: string, output?: Record<string, unknown>): EngineResult =>
  ({ ok: true, summary, output, turns: 1, costUsd: 0.01, tokensIn: 100, cacheRead: 0, cacheWrite: 0, tokensOut: 10, seconds: 0 });

function gitRepo() {
  const dir = mkdtempSync(join(tmpdir(), "ad-proj-"));
  const g = (...a: string[]) => execFileSync("git", a, { cwd: dir });
  g("init", "-q", "-b", "main");
  writeFileSync(join(dir, "README.md"), "# demo\n");
  g("add", "-A");
  g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
  return dir;
}

async function waitFor<T>(fn: () => T | undefined | false, ms = 15000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v as T;
    if (Date.now() - t0 > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("run status", { timeout: process.platform === "win32" ? 15_000 : 5_000 }, () => {
  let data: string, repo: string, ctx: Awaited<ReturnType<typeof buildApp>>, cookie: string;
  let gate: () => void;
  let stepSent = false;
  const events: LiveEvent[] = [];
  const listen = (e: LiveEvent) => { events.push(e); };

  const get = async (url: string) => ctx.app.inject({ method: "GET", url, headers: { cookie, host: "localhost" } });
  const call = async (method: "POST" | "PUT", url: string, payload?: unknown) =>
    (await ctx.app.inject({ method, url, payload: payload as object, headers: { cookie, host: "localhost" } })).json();

  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-data-"));
    repo = gitRepo();
    events.length = 0;
    stepSent = false;
    bus.on("event", listen);
    ctx = await buildApp({ dataDir: data });
    const setup = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    cookie = String(setup.headers["set-cookie"]).split(";")[0];
    const secret = await call("POST", "/api/secrets", { name: "key", value: "sk-test-1234567890" });
    const prov = await call("POST", "/api/providers", { name: "Anthropic", kind: "anthropic", secret_id: secret.id, default_model: "m" });
    for (const [name, role] of [["Ada", "planner"], ["Bo", "worker"], ["Cy", "reviewer"]]) {
      await call("POST", "/api/agents", { name, role, provider_id: prov.id });
    }
    await call("PUT", "/api/settings", { max_review_rounds: "2", push_and_pr: "false" });
  });

  afterEach(async () => {
    bus.off("event", listen);
    gate?.();
    engineOverride.engine = undefined;
    await ctx.app.close();
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it("shows the phase, live usage and live steps while a build runs, and clears them after", async () => {
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, verify: "" });
    const chat = await call("POST", "/api/chats", { project_id: project.id });
    const release = new Promise<void>((r) => { gate = r; });
    engineOverride.engine = {
      run: async (req: EngineRequest) => {
        if (req.agent.role === "planner") {
          return ok("plan", { reply: "Adding hello.", tasks: [{ slug: "add-hello", title: "Add hello", spec: "Create src/hello.txt", paths: ["src/"] }] });
        }
        if (req.agent.role === "worker") {
          req.onStep?.({ t: 1500, kind: "model", text: "Looking at the repo", ms: 900, tokens: { in: 1000, out: 50, cacheRead: 200, cacheWrite: 100 } });
          stepSent = true;
          await release;
          mkdirSync(join(req.cwd, "src"), { recursive: true });
          writeFileSync(join(req.cwd, "src", "hello.txt"), "hello\n");
          return ok("Added hello");
        }
        return ok("r", { verdict: "approve", review: "Good" });
      },
    };
    ctx.orch.start();
    await call("POST", `/api/chats/${chat.id}/messages`, { content: "please add hello" });
    const task = await waitFor(() => ctx.db.prepare("SELECT * FROM tasks WHERE chat_id = ?").get(chat.id) as { id: number; message_id: number } | undefined);
    await call("POST", `/api/messages/${task.message_id}/run`);
    await waitFor(() => stepSent);

    const body = (await get(`/api/tasks/${task.id}`)).json();
    expect(body.phase.text).toBe("Waiting for Bo to finish the build");
    expect(typeof body.phase.since).toBe("number");
    expect(body.live.tokens).toBe(1050);
    expect(events.some((e) => e.type === "run" && e.taskId === task.id)).toBe(true);
    expect(events.some((e) => e.type === "phase" && e.taskId === task.id && e.phase?.text === "Preparing the branch")).toBe(true);

    const md = (await get(`/api/tasks/${task.id}/export.md`)).body;
    expect(md).toContain("Looking at the repo");
    expect(md).toContain("running (steps so far)");
    expect(md).toMatch(/\d\d:\d\d:\d\d UTC · \*\*Agent:\*\* Looking at the repo/);
    expect(md).toMatch(/started \d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC/);

    gate();
    await waitFor(() => ["approved", "failed", "needs_attention"].includes(ctx.orch.task(task.id).status));
    await waitFor(() => ctx.orch.phaseOf(task.id) === null);
    const after = (await get(`/api/tasks/${task.id}`)).json();
    expect(after.phase).toBeNull();
    expect(after.live).toBeNull();
  });

  it("numbers several runs of one kind in one round as attempts", async () => {
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, verify: "" });
    const chat = await call("POST", "/api/chats", { project_id: project.id });
    const t = ctx.db.prepare("INSERT INTO tasks (chat_id, project_id, slug, title, spec) VALUES (?, ?, 's', 'T', '')").run(chat.id, project.id);
    const run = ctx.db.prepare("INSERT INTO runs (task_id, kind, round, status, transcript, started_at) VALUES (?, ?, ?, 'done', ?, '2026-01-02 03:04:05')");
    const steps = JSON.stringify([{ t: 2000, kind: "note", text: "hi" }]);
    run.run(t.lastInsertRowid, "build", 0, steps);
    run.run(t.lastInsertRowid, "build", 0, steps);
    run.run(t.lastInsertRowid, "review", 0, steps);
    const md = taskToMarkdown(ctx.db, Number(t.lastInsertRowid)) ?? "";
    expect(md).toContain("build · round 1 · attempt 1");
    expect(md).toContain("build · round 1 · attempt 2");
    expect(md).not.toContain("review · round 1 · attempt");
    expect(md).toContain("03:04:07 UTC · *hi*");
  });
});
