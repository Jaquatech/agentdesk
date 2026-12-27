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

async function waitFor<T>(fn: () => T | undefined, ms = 15000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("automatic models", { timeout: process.platform === "win32" ? 15_000 : 5_000 }, () => {
  let data: string, repo: string, ctx: Awaited<ReturnType<typeof buildApp>>;
  let call: (method: string, url: string, payload?: unknown) => Promise<any>;
  const used: string[] = [];

  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-data-"));
    repo = mkdtempSync(join(tmpdir(), "ad-proj-"));
    const g = (...a: string[]) => execFileSync("git", a, { cwd: repo });
    g("init", "-q", "-b", "main");
    writeFileSync(join(repo, "README.md"), "# demo\n");
    g("add", "-A");
    g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
    used.length = 0;
    ctx = await buildApp({ dataDir: data });
    const setup = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    const cookie = String(setup.headers["set-cookie"]).split(";")[0];
    call = async (method, url, payload) =>
      (await ctx.app.inject({ method: method as any, url, payload: payload as any, headers: { cookie, host: "localhost" } })).json();
    // Claude CLI: its models are the three aliases, so nothing is asked over the network.
    const prov = await call("POST", "/api/providers", { name: "Claude CLI", kind: "claude-cli" });
    for (const [name, role] of [["Ada", "planner"], ["Bo", "worker"], ["Cy", "reviewer"]]) {
      await call("POST", "/api/agents", { name, role, provider_id: prov.id, model: "auto" });
    }
    await call("PUT", "/api/settings", { max_review_rounds: "2", push_and_pr: "false" });
  });

  afterEach(async () => {
    engineOverride.engine = undefined;
    await ctx.app.close();
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it("plans on Opus, builds UI on Sonnet and moves to Opus after two failed rounds", async () => {
    const script = (req: EngineRequest): EngineResult => {
      used.push(`${req.agent.role}:${req.provider.model}`);
      if (req.agent.role === "planner") {
        return ok("plan", { reply: "Styling.", tasks: [{ slug: "style", title: "Style the page", spec: "Add src/a.css", paths: ["src/"], work: "ui", difficulty: "normal" }] });
      }
      mkdirSync(join(req.cwd, "src"), { recursive: true });
      writeFileSync(join(req.cwd, "src", `a${Math.random()}.css`), "x");
      return ok("done");
    };
    engineOverride.engine = { run: async (req) => script(req) };
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, verify: "exit 3" });
    const chat = await call("POST", "/api/chats", { project_id: project.id });
    ctx.orch.start();
    await call("POST", `/api/chats/${chat.id}/messages`, { content: "style it" });
    const task = await waitFor(() => ctx.db.prepare("SELECT * FROM tasks WHERE chat_id = ?").get(chat.id) as any);
    expect([task.work, task.difficulty]).toEqual(["ui", "normal"]);

    await call("POST", `/api/messages/${task.message_id}/run`);
    const t = await waitFor(() => { const x = ctx.orch.task(task.id); return x.status === "needs_attention" ? x : undefined; });
    expect(used).toEqual(["planner:opus", "worker:sonnet", "worker:sonnet", "worker:opus"]);
    expect(t.model).toBe("opus");
    const runs = ctx.db.prepare("SELECT model FROM runs WHERE task_id = ? AND kind = 'build' ORDER BY id").all(task.id).map((r: any) => r.model);
    expect(runs).toEqual(["sonnet", "sonnet", "opus"]);
    const said = ctx.db.prepare("SELECT content FROM messages WHERE chat_id = ? AND role = 'event' AND content LIKE '%on opus%'").get(chat.id) as { content: string };
    expect(said.content).toContain("moved up after 2 failed review rounds");
  });

  it("ignores a kind of work or difficulty the planner made up", async () => {
    engineOverride.engine = { run: async () => ok("plan", { reply: "x", tasks: [{ slug: "x", title: "X", spec: "x", work: "magic", difficulty: "extreme" }] }) };
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, verify: "" });
    const chat = await call("POST", "/api/chats", { project_id: project.id });
    ctx.orch.start();
    await call("POST", `/api/chats/${chat.id}/messages`, { content: "go" });
    const task = await waitFor(() => ctx.db.prepare("SELECT * FROM tasks WHERE chat_id = ?").get(chat.id) as any);
    expect([task.work, task.difficulty]).toEqual(["", ""]);
  });

  it("plans a proto or normal project's follow-ups one step lower once something is merged; serious stays on the strongest", async () => {
    const planner = ctx.db.prepare("SELECT * FROM agents WHERE role = 'planner'").get() as any;
    const plan = async (id: number) => (await ctx.orch.autoModel(planner, { projectId: id }))?.model;
    const merged = async (id: number) => {
      const chat = await call("POST", "/api/chats", { project_id: id });
      ctx.db.prepare("INSERT INTO tasks (project_id, chat_id, slug, title, spec, status) VALUES (?, ?, 'x', 'X', 'x', 'merged')").run(id, chat.id);
    };
    const proto = await call("POST", "/api/projects", { name: "p", source: "local", path: repo, verify: "", level: "proto" });
    const serious = await call("POST", "/api/projects", { name: "s", source: "local", path: repo, verify: "", level: "serious" });
    expect(await plan(proto.id)).toBe("opus");
    await merged(proto.id);
    await merged(serious.id);
    expect(await plan(proto.id)).toBe("sonnet");
    expect(await plan(serious.id)).toBe("opus");
  });

  it("God mode: a serious preset builds the project's team on Automatic, and a second run reuses it", async () => {
    const prov = ctx.db.prepare("SELECT id FROM providers").get() as { id: number };
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, verify: "", autonomy: "god", level: "serious" });
    const preview = await call("POST", "/api/team-presets/preview", { level: "serious", provider_id: prov.id });
    expect(preview.map((m: any) => [m.name, m.slot, m.model])).toEqual([
      ["Arttu", "planner", "auto"], ["Bruno", "worker", "auto"], ["Frida", "worker", "auto"],
      ["Tessa", "worker", "auto"], ["Kaarlo", "reviewer", "auto"], ["Sanna", "security", "auto"],
    ]);
    const made = await call("POST", `/api/projects/${project.id}/team-preset`, { level: "serious", provider_id: prov.id });
    expect(made).toMatchObject({ created: 6, members: 6 });
    const p = ctx.db.prepare("SELECT team_id, level, autonomy FROM projects WHERE id = ?").get(project.id) as any;
    expect([p.level, p.autonomy]).toEqual(["serious", "god"]);
    const team = ctx.db.prepare("SELECT * FROM teams WHERE id = ?").get(p.team_id) as any;
    const name = (id: number) => (ctx.db.prepare("SELECT name, ask_approval FROM agents WHERE id = ?").get(id) as any);
    expect([name(team.planner_id).name, name(team.architect_id).name, name(team.reviewer_id).name, name(team.security_id).name]).toEqual(["Arttu", "Arttu", "Kaarlo", "Sanna"]);
    expect(name(team.planner_id).ask_approval).toBe(0);
    const again = await call("POST", `/api/projects/${project.id}/team-preset`, { level: "proto", provider_id: prov.id });
    expect(again).toMatchObject({ created: 1, members: 3 }); // Arttu and Bruno again; proto has the pragmatic reviewer, Pekka
    expect((ctx.db.prepare("SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?").get(p.team_id) as any).n).toBe(3);
  });

  it("God mode: the planner is told to decide details, and its tasks start without a Run click", async () => {
    const prompts: string[] = [];
    engineOverride.engine = { run: async (req) => {
      if (req.agent.role === "planner") { prompts.push(req.prompt); return ok("plan", { reply: "x", tasks: [{ slug: "x", title: "X", spec: "x", paths: ["src/"] }] }); }
      return ok("nothing");
    } };
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, verify: "", autonomy: "god" });
    const chat = await call("POST", "/api/chats", { project_id: project.id });
    ctx.orch.start();
    await call("POST", `/api/chats/${chat.id}/messages`, { content: "go" });
    await waitFor(() => (ctx.db.prepare("SELECT status FROM tasks WHERE chat_id = ? AND status != 'proposed'").get(chat.id) as any));
    expect(prompts[0]).toContain("God mode: the owner decides only goals");
  });

  it("God mode: the planner sets missing verify commands, approved tasks merge by themselves and the next task starts", async () => {
    const seen: { tool: string[]; prompt: string }[] = [];
    engineOverride.engine = { run: async (req) => {
      if (req.agent.role === "planner") {
        seen.push({ tool: Object.keys((req.output?.input_schema as any)?.properties ?? {}), prompt: req.prompt });
        return ok("plan", { reply: "x", verify: ["git diff --quiet HEAD~1 HEAD -- README.md", "npm test && rm -rf /"], tasks: [
          { slug: "one", title: "One", spec: "Add src/one.txt", paths: ["src/"] },
          { slug: "two", title: "Two", spec: "Add src/two.txt", paths: ["src/"], after: ["one"] },
        ] });
      }
      if (req.agent.role === "worker") {
        mkdirSync(join(req.cwd, "src"), { recursive: true });
        writeFileSync(join(req.cwd, "src", req.prompt.includes("Add src/one.txt") ? "one.txt" : "two.txt"), "x");
        return ok("built");
      }
      return ok("r", { verdict: "approve", review: "ok" });
    } };
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, verify: "", autonomy: "god" });
    const chat = await call("POST", "/api/chats", { project_id: project.id });
    ctx.orch.start();
    await call("POST", `/api/chats/${chat.id}/messages`, { content: "go" });
    const done = await waitFor(() => {
      const rows = ctx.db.prepare("SELECT status FROM tasks WHERE chat_id = ?").all(chat.id) as { status: string }[];
      return rows.length === 2 && rows.every((r) => r.status === "merged") ? rows : undefined;
    }, 20000);
    expect(done).toHaveLength(2);
    expect(seen[0].tool).toContain("verify");
    expect(seen[0].prompt).toContain("This project has no verify commands");
    // Neither proposal is a plain runner call, so nothing is saved and the chat says so.
    expect((ctx.db.prepare("SELECT verify FROM projects WHERE id = ?").get(project.id) as any).verify).toBe("[]");
    const said = (ctx.db.prepare("SELECT content FROM messages WHERE chat_id = ? AND role = 'event'").all(chat.id) as { content: string }[]).map((m) => m.content);
    expect(said.some((m) => m.includes("2 proposed verify commands were not saved"))).toBe(true);
    expect(said.some((m) => m.includes("is ready to merge"))).toBe(false);
  }, 25000);

  it("God mode: a valid proposal becomes the project's verify commands, and later plans are not asked again", async () => {
    const tools: string[][] = [];
    engineOverride.engine = { run: async (req) => {
      tools.push(Object.keys((req.output?.input_schema as any)?.properties ?? {}));
      return ok("plan", { reply: "x", verify: ["node --test"], tasks: [] });
    } };
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, verify: "", autonomy: "god" });
    const chat = await call("POST", "/api/chats", { project_id: project.id });
    ctx.orch.start();
    await call("POST", `/api/chats/${chat.id}/messages`, { content: "go" });
    await waitFor(() => (ctx.db.prepare("SELECT verify FROM projects WHERE id = ? AND verify != '[]'").get(project.id) as any));
    expect((ctx.db.prepare("SELECT verify FROM projects WHERE id = ?").get(project.id) as any).verify).toBe('["node --test"]');
    await waitFor(() => (ctx.db.prepare("SELECT 1 FROM messages WHERE chat_id = ? AND role = 'assistant'").get(chat.id) as any));
    await call("POST", `/api/chats/${chat.id}/messages`, { content: "more" });
    await waitFor(() => tools.length === 2 ? true : undefined);
    expect(tools[0]).toContain("verify");
    expect(tools[1]).not.toContain("verify");
  });
});
