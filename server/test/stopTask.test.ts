import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { buildApp } from "../src/index.ts";
import { engineOverride } from "../src/providers/index.ts";
import type { EngineRequest, EngineResult } from "../src/engines/types.ts";

const ok = (summary: string, output?: Record<string, unknown>): EngineResult =>
  ({ ok: true, summary, output, turns: 1, costUsd: 0.01, tokensIn: 100, cacheRead: 0, cacheWrite: 0, tokensOut: 10, seconds: 0 });

async function waitFor<T>(fn: () => T | undefined, ms = 20000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("stopping a task", () => {
  let data: string, repo: string, ctx: Awaited<ReturnType<typeof buildApp>>;
  let call: (method: string, url: string, payload?: unknown) => Promise<any>;
  let workerCalls = 0;
  let hangFirstWorker = false;

  const script = (req: EngineRequest): EngineResult | Promise<EngineResult> => {
    const tool = req.output?.name ?? req.agent.role;
    if (tool === "submit_backlog") return ok("b", { reply: "Added.", items: [{ title: "Add alpha", story: "s", acceptance: "- [ ] alpha" }] });
    if (tool === "submit_architecture") return ok("a", { tech_notes: "Write src/alpha.txt", paths: ["src/"] });
    if (tool === "submit_estimate") return ok("e", { points: 3, reason: "small" });
    if (tool === "submit_notes") return ok("n", { notes: "## Release notes\n- alpha" });
    if (tool === "submit_review") return ok("r", { verdict: "approve", review: "Good" });
    if (req.agent.role === "planner") return ok("plan", { reply: "Adding.", tasks: [{ slug: "Add Hello", title: "Add hello", spec: "Create src/hello.txt", paths: ["src/"] }] });
    if (req.agent.role === "worker") {
      workerCalls++;
      // A developer call that ignores the abort signal and never returns.
      if (hangFirstWorker && workerCalls === 1) return new Promise<EngineResult>(() => {});
      mkdirSync(join(req.cwd, "src"), { recursive: true });
      writeFileSync(join(req.cwd, "src", "alpha.txt"), "alpha\n");
      return ok("Added alpha");
    }
    throw new Error("unexpected " + tool);
  };

  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-data-"));
    repo = mkdtempSync(join(tmpdir(), "ad-stop-"));
    const g = (...a: string[]) => execFileSync("git", a, { cwd: repo });
    g("init", "-q", "-b", "main");
    writeFileSync(join(repo, "README.md"), "# demo\n");
    g("add", "-A");
    g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
    workerCalls = 0;
    hangFirstWorker = false;
    engineOverride.engine = { run: async (req) => script(req) };
    ctx = await buildApp({ dataDir: data });
    const setup = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    const cookie = String(setup.headers["set-cookie"]).split(";")[0];
    call = async (method, url, payload) => (await ctx.app.inject({ method: method as "GET", url, payload: payload as object, headers: { cookie, host: "localhost" } })).json();
    const secret = await call("POST", "/api/secrets", { name: "key", value: "sk-test-1234567890" });
    const prov = await call("POST", "/api/providers", { name: "Anthropic", kind: "anthropic", secret_id: secret.id, default_model: "m" });
    for (const [name, role] of [["Ada", "planner"], ["Bo", "worker"], ["Cy", "reviewer"]]) await call("POST", "/api/agents", { name, role, provider_id: prov.id });
    await call("PUT", "/api/settings", { max_review_rounds: "1", push_and_pr: "false" });
    ctx.orch.stopGraceMs = 50;
    ctx.orch.start();
  });

  afterEach(async () => {
    engineOverride.engine = undefined;
    const working = (ctx.orch.scrum as unknown as { working: Set<string> }).working;
    for (let i = 0; i < 100 && working.size; i++) await new Promise((r) => setTimeout(r, 50));
    await ctx.app.close();
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  const status = (id: number) => (ctx.db.prepare("SELECT status FROM tasks WHERE id = ?").get(id) as { status: string }).status;

  async function plainTask() {
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, verify: "" });
    const chat = await call("POST", "/api/chats", { project_id: project.id });
    await call("POST", `/api/chats/${chat.id}/messages`, { content: "please add hello" });
    return await waitFor(() => ctx.db.prepare("SELECT * FROM tasks WHERE chat_id = ?").get(chat.id) as { id: number; message_id: number } | undefined);
  }

  it("Stop cancels a building task that has nothing running behind it", async () => {
    const task = await plainTask();
    ctx.db.prepare("UPDATE tasks SET status = 'building' WHERE id = ?").run(task.id);
    expect((ctx.orch as unknown as { running: Map<number, unknown> }).running.has(task.id)).toBe(false);
    await call("POST", `/api/tasks/${task.id}/cancel`);
    expect(status(task.id)).toBe("cancelled");
  });

  it("a developer call that ignores Stop frees the developer, and Retry starts a new run", async () => {
    hangFirstWorker = true;
    const task = await plainTask();
    await call("POST", `/api/messages/${task.message_id}/run`);
    await waitFor(() => workerCalls === 1 || undefined);
    await call("POST", `/api/tasks/${task.id}/cancel`);
    expect(status(task.id)).toBe("cancelled");
    await waitFor(() => (ctx.orch as unknown as { busyAgents: Set<number> }).busyAgents.size === 0 || undefined);
    await call("POST", `/api/tasks/${task.id}/retry`, {});
    await waitFor(() => workerCalls === 2 || undefined);
    await waitFor(() => status(task.id) === "approved" || undefined);
  });

  it("stopping the only task of a sprint does not complete the sprint; Retry lets it merge", async () => {
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    await call("PUT", `/api/projects/${project.id}/scrum/settings`, { process: "scrum" });
    const item = await call("POST", `/api/projects/${project.id}/backlog`, { title: "Add alpha", story: "s", acceptance: "a" });
    await waitFor(() => (ctx.db.prepare("SELECT status FROM backlog_items WHERE id = ?").get(item.id) as { status: string }).status === "ready" || undefined);
    const sprint = await call("POST", `/api/projects/${project.id}/sprints`, { name: "S" });
    hangFirstWorker = true;
    await call("POST", `/api/sprints/${sprint.id}/start`, {});
    const task = await waitFor(() => ctx.db.prepare("SELECT id FROM tasks WHERE item_id = ?").get(item.id) as { id: number } | undefined);
    await waitFor(() => workerCalls === 1 || undefined);
    await call("POST", `/api/tasks/${task.id}/cancel`);
    await waitFor(() => (ctx.orch as unknown as { busyAgents: Set<number> }).busyAgents.size === 0 || undefined);
    await new Promise((r) => setTimeout(r, 200)); // settle has run by now

    const sprintStatus = () => (ctx.db.prepare("SELECT status FROM sprints WHERE id = ?").get(sprint.id) as { status: string }).status;
    expect(sprintStatus()).toBe("active");
    expect(JSON.stringify(await call("POST", `/api/sprints/${sprint.id}/release`))).toContain("Finish the sprint first");
    const overview = await call("GET", `/api/projects/${project.id}/scrum`);
    expect(overview.cycle.text).toBe(`Sprint 1 "S" has 1 stopped task. Retry it, or close the sprint.`);

    await call("POST", `/api/tasks/${task.id}/retry`, {});
    await waitFor(() => status(task.id) === "merged" || undefined);
    await waitFor(() => sprintStatus() === "done" || undefined);
  });
});
