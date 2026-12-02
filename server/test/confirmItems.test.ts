import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { buildApp } from "../src/index.ts";
import { engineOverride } from "../src/providers/index.ts";
import type { EngineRequest, EngineResult } from "../src/engines/types.ts";

const ok = (summary: string, output?: Record<string, unknown>): EngineResult =>
  ({ ok: true, summary, output, turns: 1, costUsd: 0.01, tokensIn: 100, cacheRead: 0, cacheWrite: 0, tokensOut: 10, seconds: 0 });

function gitRepo() {
  const dir = mkdtempSync(join(tmpdir(), "ad-confirm-"));
  const g = (...a: string[]) => execFileSync("git", a, { cwd: dir });
  g("init", "-q", "-b", "main");
  writeFileSync(join(dir, "README.md"), "# demo\n");
  g("add", "-A");
  g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
  return dir;
}

async function waitFor<T>(fn: () => T | undefined, ms = 20000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 50));
  }
}

type Msg = { id: number; role: string; plan: string | null; content: string };

describe("confirming new backlog items", () => {
  let data: string, repo: string, ctx: Awaited<ReturnType<typeof buildApp>>;
  let call: (method: string, url: string, payload?: unknown) => Promise<any>;
  let projectId = 0;
  let cookie = "";
  let items: Record<string, unknown>[] = [];
  const prompts: string[] = [];

  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-data-"));
    repo = gitRepo();
    prompts.length = 0;
    items = [
      { title: "Add alpha", story: "As an owner I want alpha", acceptance: "- [ ] alpha", assumed: ["Only admins use alpha", "  ", "No export"] },
      { title: "Add beta", story: "As an owner I want beta", acceptance: "- [ ] beta" },
    ];
    engineOverride.engine = { run: async (req: EngineRequest) => {
      const tool = req.output?.name ?? req.agent.role;
      if (tool === "submit_backlog") { prompts.push(req.prompt); return ok("b", { reply: "Here is a draft.", items }); }
      if (tool === "submit_architecture") return ok("a", { tech_notes: "notes", paths: ["src/"] });
      if (tool === "submit_estimate") return ok("e", { points: 2, reason: "small" });
      throw new Error("unexpected " + tool);
    } };
    ctx = await buildApp({ dataDir: data });
    const setup = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    cookie = String(setup.headers["set-cookie"]).split(";")[0];
    call = async (method, url, payload) => (await ctx.app.inject({ method: method as "GET", url, payload: payload as object, headers: { cookie, host: "localhost" } })).json();
    const secret = await call("POST", "/api/secrets", { name: "key", value: "sk-test-1234567890" });
    const prov = await call("POST", "/api/providers", { name: "Anthropic", kind: "anthropic", secret_id: secret.id, default_model: "m" });
    for (const [name, role] of [["Ada", "planner"], ["Bo", "worker"], ["Cy", "reviewer"]]) await call("POST", "/api/agents", { name, role, provider_id: prov.id });
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    projectId = project.id;
    await call("PUT", `/api/projects/${projectId}/scrum/settings`, { process: "scrum" });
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

  const messages = (chatId: number) => ctx.db.prepare("SELECT * FROM messages WHERE chat_id = ? ORDER BY id").all(chatId) as Msg[];
  const count = () => (ctx.db.prepare("SELECT COUNT(*) AS n FROM backlog_items").get() as { n: number }).n;

  /** Sends a message and waits for the product manager's answer to it. */
  async function ask(chatId: number, content: string) {
    const before = messages(chatId).filter((m) => m.role === "assistant").length;
    await call("POST", `/api/chats/${chatId}/messages`, { content });
    return await waitFor(() => {
      const list = messages(chatId).filter((m) => m.role === "assistant");
      return list.length > before && !ctx.orch.isPlanning(chatId) ? list.at(-1) : undefined;
    });
  }
  const confirm = (chatId: number, messageId: number) =>
    ctx.app.inject({ method: "POST", url: `/api/chats/${chatId}/confirm-items`, payload: { message_id: messageId }, headers: { host: "localhost", cookie } });

  it("keeps the items as a draft until the owner confirms, then creates them once", async () => {
    const chat = await call("POST", "/api/chats", { project_id: projectId });
    const draft = await ask(chat.id, "We need alpha and beta");
    expect(count()).toBe(0);
    const plan = JSON.parse(draft.plan ?? "{}");
    expect(plan.draft_items.map((d: { title: string }) => d.title)).toEqual(["Add alpha", "Add beta"]);
    expect(plan.draft_items[0].assumed).toEqual(["Only admins use alpha", "No export"]);
    expect(messages(chat.id).some((m) => m.role === "event" && m.content.startsWith("Created"))).toBe(false);

    const first = await confirm(chat.id, draft.id);
    expect(first.statusCode).toBe(200);
    expect(count()).toBe(2);
    const rows = ctx.db.prepare("SELECT title, request FROM backlog_items ORDER BY id").all() as { title: string; request: string }[];
    expect(rows[0].request).toContain("Assumptions (confirmed by the owner):\n- Only admins use alpha\n- No export");
    expect(rows[1].request).not.toContain("Assumptions");
    const after = JSON.parse(messages(chat.id).find((m) => m.id === draft.id)?.plan ?? "{}");
    expect(after.confirmed).toBe(true);
    expect(after.created_ids).toHaveLength(2);
    expect(messages(chat.id).some((m) => m.role === "event" && m.content.includes("Created item **Add alpha**, item **Add beta**. The architect and a developer refine"))).toBe(true);

    const second = await confirm(chat.id, draft.id);
    expect(second.statusCode).toBe(409);
    expect(count()).toBe(2);
  });

  it("two quick confirms create the items once", async () => {
    const chat = await call("POST", "/api/chats", { project_id: projectId });
    const draft = await ask(chat.id, "We need alpha and beta");
    const results = await Promise.all([confirm(chat.id, draft.id), confirm(chat.id, draft.id)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(count()).toBe(2);
  });

  it("refuses an older draft once a newer one exists, and shows the draft to the next call", async () => {
    const chat = await call("POST", "/api/chats", { project_id: projectId });
    const older = await ask(chat.id, "We need alpha and beta");
    items = [{ title: "Add gamma", story: "s", acceptance: "a", assumed: ["Gamma is for guests"] }];
    const newer = await ask(chat.id, "Actually gamma");
    expect(prompts.at(-1)).toContain("Assumed: Only admins use alpha");
    expect(prompts.at(-1)).toContain("- Add beta");

    const refused = await confirm(chat.id, older.id);
    expect(refused.statusCode).toBe(409);
    expect(count()).toBe(0);
    expect((await confirm(chat.id, newer.id)).statusCode).toBe(200);
    expect(ctx.db.prepare("SELECT title FROM backlog_items").all()).toEqual([{ title: "Add gamma" }]);
  });

  it("creates the items at once when the setting is false", async () => {
    await call("PUT", "/api/settings", { confirm_new_items: "false" });
    const chat = await call("POST", "/api/chats", { project_id: projectId });
    const answer = await ask(chat.id, "We need alpha and beta");
    expect(count()).toBe(2);
    expect(JSON.parse(answer.plan ?? "{}").draft_items).toBeUndefined();
    expect(prompts[0]).not.toContain("shown to the owner as a draft");
  });

  it("refuses a message of another chat and a message without a draft", async () => {
    const chat = await call("POST", "/api/chats", { project_id: projectId });
    const other = await call("POST", "/api/chats", { project_id: projectId });
    const draft = await ask(chat.id, "We need alpha and beta");
    expect((await confirm(other.id, draft.id)).statusCode).toBe(409);
    const userMessage = messages(chat.id).find((m) => m.role === "user")!;
    expect((await confirm(chat.id, userMessage.id)).statusCode).toBe(409);
    expect(count()).toBe(0);
  });
});
