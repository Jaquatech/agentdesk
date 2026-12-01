import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { buildApp } from "../src/index.ts";
import { engineOverride } from "../src/providers/index.ts";
import { DemoEngine } from "../src/engines/demo.ts";
import { applyWikiWrites, projectWikiContext, readWikiPage, searchWikiPages, WIKI_READ_CAP } from "../src/documents.ts";
import { chatWindow, messagesDueForRollup, type RollupState } from "../src/chatHistory.ts";
import { historyWindow, openDb, type DB } from "../src/db.ts";
import { seedDemo } from "../src/demoSeed.ts";
import { runTool } from "../src/engines/tools.ts";
import type { EngineRequest, EngineResult } from "../src/engines/types.ts";

const ok = (summary: string, output?: Record<string, unknown>): EngineResult =>
  ({ ok: true, summary, output, turns: 1, costUsd: 0, tokensIn: 100, cacheRead: 20, cacheWrite: 0, tokensOut: 10, seconds: 0 });

function gitRepo() {
  const dir = mkdtempSync(join(tmpdir(), "ad-lean-"));
  const g = (...a: string[]) => execFileSync("git", a, { cwd: dir });
  g("init", "-q", "-b", "main");
  writeFileSync(join(dir, "README.md"), "# demo\n");
  g("add", "-A");
  g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
  return dir;
}

async function waitFor<T>(fn: () => T | undefined, ms = 8000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 30));
  }
}

describe("lean context", () => {
  const cleanup: (() => Promise<void>)[] = [];
  afterEach(async () => {
    engineOverride.engine = undefined;
    while (cleanup.length) await cleanup.pop()!();
  });

  async function app() {
    const data = mkdtempSync(join(tmpdir(), "ad-lean-data-"));
    const repo = gitRepo();
    const ctx = await buildApp({ dataDir: data });
    cleanup.push(async () => {
      await ctx.app.close();
      rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
    const setup = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    const cookie = String(setup.headers["set-cookie"]).split(";")[0];
    const call = async (method: string, url: string, payload?: unknown) => {
      const r = await ctx.app.inject({ method: method as "GET", url, payload: payload as object, headers: { cookie, host: "localhost" } });
      return { status: r.statusCode, body: r.json() as Record<string, unknown> };
    };
    const secret = await call("POST", "/api/secrets", { name: "key", value: "sk-test-1234567890" });
    const prov = await call("POST", "/api/providers", { name: "Anthropic", kind: "anthropic", secret_id: secret.body.id, default_model: "m" });
    for (const [name, role] of [["Ada", "planner"], ["Bo", "worker"], ["Cy", "reviewer"]]) {
      await call("POST", "/api/agents", { name, role, provider_id: prov.body.id });
    }
    return { ctx, repo, call };
  }

  function fill(ctx: Awaited<ReturnType<typeof buildApp>>, chatId: number, n: number) {
    const ins = ctx.db.prepare("INSERT INTO messages (chat_id, role, content) VALUES (?, ?, ?)");
    for (let i = 1; i <= n; i++) ins.run(chatId, i % 2 ? "user" : "assistant", i === 1 ? "EARLY-MARKER the first note" : `filler turn ${i}`);
  }

  it("clamps the history window and a 40-message chat sends only that window", async () => {
    const { ctx, repo, call } = await app();
    const settings = await call("GET", "/api/settings");
    expect(settings.body.chat_history_messages).toBe("10");
    expect((await call("PUT", "/api/settings", { chat_history_messages: "3" })).body.chat_history_messages).toBe("6");
    expect((await call("PUT", "/api/settings", { chat_history_messages: "100" })).body.chat_history_messages).toBe("40");
    expect((await call("PUT", "/api/settings", { chat_history_messages: "6" })).body.chat_history_messages).toBe("6");

    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const chat = await call("POST", "/api/chats", { project_id: project.body.id });
    fill(ctx, chat.body.id as number, 39);
    const prompts: string[] = [];
    engineOverride.engine = { run: async (req) => {
      prompts.push(req.prompt);
      if (req.prompt.startsWith("# Summarize dropped chat messages")) return ok("Kept a decision.\nKept a name.\nKept an outcome.");
      return ok("plan", { reply: "Noted.", tasks: [] });
    }};
    await call("POST", `/api/chats/${chat.body.id}/messages`, { content: "LATEST-MARKER the question" });
    await waitFor(() => ctx.db.prepare("SELECT id FROM messages WHERE chat_id = ? AND content = 'Noted.'").get(chat.body.id) as { id: number } | undefined);
    const plan = prompts.find((p) => p.includes("# Conversation"))!;
    expect(plan).toContain("LATEST-MARKER");
    expect(plan).not.toContain("EARLY-MARKER");
    expect(plan.match(/^## (?:User|You \(earlier\))/gm)).toHaveLength(6);
    expect(ctx.db.prepare("SELECT COUNT(*) AS n FROM project_journal WHERE chat_id = ? AND text LIKE 'Earlier in this chat:%'").get(chat.body.id)).toEqual({ n: 1 });

    await call("POST", `/api/chats/${chat.body.id}/messages`, { content: "one more, still inside the slide" });
    await waitFor(() => (ctx.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND role = 'assistant'").get(chat.body.id) as { n: number }).n >= 2 ? true : undefined);
    expect(prompts.filter((p) => p.startsWith("# Summarize dropped chat messages"))).toHaveLength(1);
    expect(ctx.db.prepare("SELECT COUNT(*) AS n FROM project_journal WHERE chat_id = ? AND text LIKE 'Earlier in this chat:%'").get(chat.body.id)).toEqual({ n: 1 });
  });

  it("a scrum chat uses the same window", async () => {
    const { ctx, repo, call } = await app();
    await call("PUT", "/api/settings", { chat_history_messages: "6" });
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, process: "scrum" });
    const chat = await call("POST", "/api/chats", { project_id: project.body.id });
    fill(ctx, chat.body.id as number, 19);
    let prompt = "";
    engineOverride.engine = { run: async (req) => {
      if (req.prompt.startsWith("# Summarize dropped chat messages")) return ok("One.\nTwo.\nThree.");
      prompt = req.prompt;
      return ok("pm", { reply: "Noted.", items: [] });
    }};
    await call("POST", `/api/chats/${chat.body.id}/messages`, { content: "LATEST-OWNER hello" });
    await waitFor(() => ctx.db.prepare("SELECT id FROM messages WHERE chat_id = ? AND content = 'Noted.'").get(chat.body.id) as { id: number } | undefined);
    expect(prompt).toContain("LATEST-OWNER");
    expect(prompt).not.toContain("EARLY-MARKER");
    expect(prompt.match(/^## (?:Business owner|You \(earlier\))/gm)).toHaveLength(6);
    expect(prompt).toMatch(/Project journal/);
  });

  it("the demo planner reads an old decision from the wiki, and the prompt stays inside the window", async () => {
    const { ctx, repo, call } = await app();
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const id = project.body.id as number;
    await call("POST", "/api/documents", { title: "Ship on Fridays", body: "Ship day.\nFriday is the release day, and only then.", project_id: id, section: "decisions" });
    const chat = await call("POST", "/api/chats", { project_id: id });
    fill(ctx, chat.body.id as number, 39);
    const demo = new DemoEngine();
    const seen: { system: string; prompt: string }[] = [];
    engineOverride.engine = { run: async (req: EngineRequest) => {
      seen.push({ system: req.system, prompt: req.prompt });
      if (req.prompt.startsWith("# Summarize dropped chat messages")) return demo.run(req);
      const ask = ([...req.prompt.matchAll(/## (?:User|Business owner)\n([^\n]*)/g)].at(-1)?.[1] ?? "");
      if (/\b(decide|decision|wiki|look up|lookup)\b/i.test(ask)) {
        const result = await demo.run(req);
        expect(result.transcript?.some((e) => e.tool === "read_wiki" && String(e.output).includes("only then"))).toBe(true);
        expect(result.transcript?.some((e) => e.tool === "search_wiki")).toBe(true);
        return result;
      }
      return ok("plan", { reply: "Noted.", tasks: [] });
    }};
    await call("POST", `/api/chats/${chat.body.id}/messages`, { content: "What did we decide about Friday? Please look it up in the wiki." });
    const reply = await waitFor(() => ctx.db.prepare("SELECT content FROM messages WHERE chat_id = ? AND role = 'assistant' ORDER BY id DESC LIMIT 1").get(chat.body.id) as { content: string } | undefined);
    expect(reply.content).toMatch(/only then/);
    const plan = seen.find((s) => s.prompt.includes("# Conversation"))!;
    expect(plan.prompt).not.toContain("EARLY-MARKER");
    expect(plan.prompt).not.toContain("only then");
    expect(plan.prompt.match(/^## (?:User|You \(earlier\))/gm)).toHaveLength(10);
    expect(plan.system).toMatch(/# Project wiki/);
    expect(plan.system).toMatch(/Ship day/);
    expect(plan.system).not.toMatch(/only then/);
    expect(plan.system.length).toBeLessThan(24_000);
    expect(seen.filter((s) => s.prompt.startsWith("# Summarize dropped chat messages"))).toHaveLength(1);

    await call("POST", `/api/chats/${chat.body.id}/messages`, { content: "thanks, that is all" });
    await waitFor(() => (ctx.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND role = 'assistant'").get(chat.body.id) as { n: number }).n >= 2 ? true : undefined);
    expect(seen.filter((s) => s.prompt.startsWith("# Summarize dropped chat messages"))).toHaveLength(1);
    expect(ctx.db.prepare("SELECT COUNT(*) AS n FROM project_journal WHERE chat_id = ? AND text LIKE 'Earlier in this chat:%'").get(chat.body.id)).toEqual({ n: 1 });

    const usage = (await call("GET", `/api/chats/${chat.body.id}`)).body.usage as { tokens: number; last_prompt_chars: number };
    expect(usage.tokens).toBeGreaterThan(0);
    expect(usage.last_prompt_chars).toBeGreaterThan(100);
    expect(usage.last_prompt_chars).toBeLessThan(24_000);
  });

  it("read_wiki and search_wiki return the page, and a general page can be read but not written", async () => {
    const { ctx, repo, call } = await app();
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const id = project.body.id as number;
    ctx.db.prepare("UPDATE documents SET body = ? WHERE project_id = ? AND slot = 'architecture'").run("ARCH-LINE\nARCH-DEEP stays for the architect.", id);
    ctx.db.prepare("UPDATE documents SET body = ? WHERE project_id = ? AND slot = 'overview'").run("Overview line.\nOVERVIEW-DEEP for the overview page.", id);
    await call("POST", "/api/documents", { title: "Ship on Fridays", body: "Ship day.\nFriday is the release day.", project_id: id, section: "decisions" });
    await call("POST", "/api/documents", { title: "Long note", body: "Long line.\n" + "z".repeat(25_000) + "\nLONG-MARKER", project_id: id, section: "decisions" });

    const index = projectWikiContext(ctx.db, id);
    expect(index).toMatch(/ARCH-LINE/);
    expect(index).not.toMatch(/ARCH-DEEP/);
    expect(index).not.toMatch(/LONG-MARKER/);
    expect(index.length).toBeLessThan(24_000);
    const bodies = (ctx.db.prepare("SELECT COALESCE(SUM(LENGTH(body)), 0) AS n FROM documents WHERE project_id = ? OR project_id IS NULL").get(id) as { n: number }).n;
    expect(bodies).toBeGreaterThan(24_000);
    expect(projectWikiContext(ctx.db, id, "job")).toMatch(/ARCH-DEEP/);
    expect(projectWikiContext(ctx.db, id, "job")).toMatch(/OVERVIEW-DEEP/);
    const claude = projectWikiContext(ctx.db, id, "claude");
    expect(claude).toMatch(/no read_wiki tool/);
    expect(claude).toMatch(/OVERVIEW-DEEP/);
    expect(claude).not.toMatch(/ARCH-DEEP/);

    const page = readWikiPage(ctx.db, id, { title: "Ship on Fridays" });
    expect(page).toMatch(/Friday is the release day/);
    const found = searchWikiPages(ctx.db, id, "What did we decide about Friday?");
    expect(found).toMatch(/Ship on Fridays/);
    expect(found).toMatch(/Ship day/);

    const guide = readWikiPage(ctx.db, id, { title: "Coding guidelines" });
    expect(guide).toMatch(/General/);
    expect(guide).toMatch(/Every behaviour change has a check/);
    const refused = applyWikiWrites(ctx.db, id, [{ title: "Coding guidelines", section: "generic", body: "LEAK the project" }]);
    expect(refused.map((w) => w.result).join(" ")).toMatch(/general page/);
    expect(readWikiPage(ctx.db, id, { title: "Coding guidelines" })).not.toMatch(/LEAK/);

    ctx.db.prepare("UPDATE documents SET body = ? WHERE project_id = ? AND slot = 'architecture'").run("ARCH-LINE\n" + "x".repeat(WIKI_READ_CAP) + "ARCH-DEEP-CUT", id);
    const cut = await runTool("read_wiki", { section: "architecture" }, {
      cwd: repo, canWrite: false, commandPrefixes: [],
      readWiki: (q) => readWikiPage(ctx.db, id, q),
    });
    expect(cut.content).toMatch(/page cut/);
    expect(cut.content).toMatch(/characters omitted/);
    expect(cut.content).not.toMatch(/ARCH-DEEP-CUT/);
    const denied = await runTool("read_wiki", { title: "Coding guidelines" }, { cwd: repo, canWrite: false, commandPrefixes: [] });
    expect(denied.isError).toBe(true);

    const worker = ctx.db.prepare("SELECT * FROM agents WHERE name = 'Bo'").get() as import("../src/engines/types.ts").AgentRow;
    let job = "", plain = "";
    engineOverride.engine = { run: async (req) => {
      if (req.agent.role === "worker") job = req.system;
      else plain = req.system;
      return ok("x");
    } };
    await ctx.orch.callAgent({ agent: worker, kind: "build", projectId: id, cwd: repo, prompt: "build", mode: "write", wiki: "job" });
    const planner = ctx.db.prepare("SELECT * FROM agents WHERE name = 'Ada'").get() as import("../src/engines/types.ts").AgentRow;
    await ctx.orch.callAgent({ agent: planner, kind: "plan", projectId: id, cwd: repo, prompt: "plan", mode: "read" });
    expect(job).toMatch(/OVERVIEW-DEEP/);
    expect(job).toMatch(/page cut/);
    expect(plain).not.toMatch(/OVERVIEW-DEEP/);
    expect(plain).toMatch(/read_wiki/);
  });

  it("the demo seed's wiki index stays under the old 24000 character cap", async () => {
    const data = mkdtempSync(join(tmpdir(), "ad-lean-demo-"));
    const ctx = await buildApp({ dataDir: data });
    cleanup.push(async () => {
      await ctx.app.close();
      rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
    expect(seedDemo(ctx.db, data)).toBe(true);
    const project = ctx.db.prepare("SELECT id FROM projects").get() as { id: number };
    const wiki = projectWikiContext(ctx.db, project.id);
    expect(wiki.length).toBeLessThan(24_000);
    expect(wiki).toMatch(/Airlock door chime/);
    expect(wiki).toMatch(/# Project wiki/);
    expect(wiki).not.toMatch(/Chime when the airlock door opens/);
    expect(wiki).not.toMatch(/The first two gadgets are on Mars/);
    expect(projectWikiContext(ctx.db, project.id, "job")).toMatch(/## Architecture \(architecture\)/);
    expect(projectWikiContext(ctx.db, project.id, "claude")).not.toMatch(/## Architecture \(architecture\)/);
  });

  it("a failing roll-up does not run again on the next message and does not break the chat", async () => {
    const { ctx, repo, call } = await app();
    await call("PUT", "/api/settings", { chat_history_messages: "6" });
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const chat = await call("POST", "/api/chats", { project_id: project.body.id });
    fill(ctx, chat.body.id as number, 39);
    const prompts: string[] = [];
    const failedRollup: EngineResult = { ok: false, summary: "This line must not be stored.", turns: 0, costUsd: null, tokensIn: 0, cacheRead: 0, cacheWrite: 0, tokensOut: 0, seconds: 0, error: "rollup boom" };
    engineOverride.engine = { run: async (req) => {
      prompts.push(req.prompt);
      if (req.prompt.startsWith("# Summarize dropped chat messages")) return failedRollup;
      return ok("plan", { reply: "Still here.", tasks: [] });
    }};
    await call("POST", `/api/chats/${chat.body.id}/messages`, { content: "first after the failure" });
    await waitFor(() => (ctx.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND role = 'assistant'").get(chat.body.id) as { n: number }).n >= 1 ? true : undefined);
    await call("POST", `/api/chats/${chat.body.id}/messages`, { content: "second message, no second roll-up" });
    await waitFor(() => (ctx.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND role = 'assistant'").get(chat.body.id) as { n: number }).n >= 2 ? true : undefined);
    expect(prompts.filter((p) => p.startsWith("# Summarize dropped chat messages"))).toHaveLength(1);
    expect(prompts.filter((p) => p.includes("# Conversation"))).toHaveLength(2);
    expect(ctx.db.prepare("SELECT content FROM messages WHERE chat_id = ? AND role = 'event' AND content LIKE 'Planning failed%'").all(chat.body.id)).toEqual([]);
    const state = ctx.db.prepare("SELECT history_rolled_to, history_rollup_failures, history_rollup_anchor FROM chats WHERE id = ?").get(chat.body.id) as { history_rolled_to: number; history_rollup_failures: number; history_rollup_anchor: number };
    expect(state.history_rollup_failures).toBe(1);
    expect(state.history_rolled_to).toBe(0);
    expect(state.history_rollup_anchor).toBeGreaterThan(0);
    expect(ctx.db.prepare("SELECT COUNT(*) AS n FROM project_journal WHERE text LIKE '%must not be stored%'").get()).toEqual({ n: 0 });

  });

  it("an ok answer with no summary lines is a failure too: nothing is stored, and the next message does not try again", async () => {
    const { ctx, repo, call } = await app();
    await call("PUT", "/api/settings", { chat_history_messages: "6" });
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const chat2 = await call("POST", "/api/chats", { project_id: project.body.id });
    fill(ctx, chat2.body.id as number, 39);
    const prompts2: string[] = [];
    engineOverride.engine = { run: async (req) => {
      prompts2.push(req.prompt);
      if (req.prompt.startsWith("# Summarize dropped chat messages")) return ok("   \n  ");
      return ok("plan", { reply: "Still here.", tasks: [] });
    }};
    await call("POST", `/api/chats/${chat2.body.id}/messages`, { content: "blank summary" });
    await waitFor(() => (ctx.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND role = 'assistant'").get(chat2.body.id) as { n: number }).n >= 1 ? true : undefined);
    await call("POST", `/api/chats/${chat2.body.id}/messages`, { content: "still no second roll-up" });
    await waitFor(() => (ctx.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND role = 'assistant'").get(chat2.body.id) as { n: number }).n >= 2 ? true : undefined);
    expect(prompts2.filter((p) => p.startsWith("# Summarize dropped chat messages"))).toHaveLength(1);
    expect(ctx.db.prepare("SELECT history_rollup_failures, history_rolled_to FROM chats WHERE id = ?").get(chat2.body.id)).toEqual({ history_rollup_failures: 1, history_rolled_to: 0 });
    expect(ctx.db.prepare("SELECT COUNT(*) AS n FROM project_journal WHERE chat_id = ? AND kind = 'rollup'").get(chat2.body.id)).toEqual({ n: 0 });
  });

  const SUMMARY_START = "# Summarize dropped chat messages";
  const assistants = (ctx: Awaited<ReturnType<typeof buildApp>>, chatId: number) =>
    (ctx.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND role = 'assistant'").get(chatId) as { n: number }).n;
  const rollups = (ctx: Awaited<ReturnType<typeof buildApp>>, chatId: number) =>
    ctx.db.prepare("SELECT text FROM project_journal WHERE chat_id = ? AND kind = 'rollup' ORDER BY id").all(chatId) as { text: string }[];

  it("sends 40 notes, this chat's summary (at most 10 rows) and the newest summary of 3 other chats, each named", async () => {
    const { ctx, repo, call } = await app();
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const chat = await call("POST", "/api/chats", { project_id: project.body.id, title: "Main chat" });
    const ins = ctx.db.prepare("INSERT INTO project_journal (project_id, chat_id, text, kind) VALUES (?, ?, ?, ?)");
    for (let i = 1; i <= 40; i++) ins.run(project.body.id, null, `JNOTE-${i}-END`, "");
    for (let i = 1; i <= 15; i++) ins.run(project.body.id, chat.body.id, `Earlier in this chat:\nJOWN-${i}-END`, "rollup");
    for (let c = 1; c <= 5; c++) {
      const other = await call("POST", "/api/chats", { project_id: project.body.id, title: `Other ${c}` });
      ins.run(project.body.id, other.body.id, `Earlier in this chat:\nJOLD-${c}-END`, "rollup");
      ins.run(project.body.id, other.body.id, `Earlier in this chat:\nJOTHER-${c}-END`, "rollup");
    }
    ins.run(project.body.id, null, "JGONE-END", "rollup");
    let prompt = "";
    engineOverride.engine = { run: async (req) => { prompt = req.prompt; return ok("plan", { reply: "Noted.", tasks: [] }); } };
    await call("POST", `/api/chats/${chat.body.id}/messages`, { content: "hello" });
    await waitFor(() => ctx.db.prepare("SELECT id FROM messages WHERE chat_id = ? AND content = 'Noted.'").get(chat.body.id) as { id: number } | undefined);
    expect(prompt.match(/JNOTE-\d+-END/g)).toHaveLength(40);
    expect(prompt.match(/JOWN-\d+-END/g)).toHaveLength(10);
    expect(prompt).toMatch(/JOWN-6-END/);
    expect(prompt).toMatch(/JOWN-15-END/);
    expect(prompt).not.toMatch(/JOWN-5-END/);
    expect(prompt).toMatch(/Summary of this chat:\nJOWN-6-END/);
    expect(prompt.match(/JOTHER-\d+-END/g)).toEqual(["JOTHER-3-END", "JOTHER-4-END", "JOTHER-5-END"]);
    expect(prompt).not.toMatch(/JOLD-/);
    expect(prompt).toMatch(/Summary of the chat "Other 5":\nJOTHER-5-END/);
    expect(prompt).not.toMatch(/JGONE-END/);
    expect(prompt).not.toMatch(/Earlier in this chat:/);
  });

  it("the message window is a project setting: default 10, project wins, empty follows Settings, clamped, kept when not sent", async () => {
    const { ctx, repo, call } = await app();
    expect(ctx.db.prepare("SELECT value FROM settings WHERE key = 'chat_history_messages'").get()).toBeUndefined();
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const id = project.body.id as number;
    const chat = await call("POST", "/api/chats", { project_id: id });
    const win = () => chatWindow(ctx.db, chat.body.id as number);
    const stored = () => (ctx.db.prepare("SELECT chat_history_messages AS n FROM projects WHERE id = ?").get(id) as { n: number }).n;
    const form = { name: "demo", source: "local", path: repo };
    expect(historyWindow("")).toBe(10);
    expect(stored()).toBe(0);
    expect(win()).toBe(10);
    await call("PUT", "/api/settings", { chat_history_messages: "20" });
    expect(win()).toBe(20);
    await call("PUT", `/api/projects/${id}`, { ...form, chat_history_messages: "8" });
    expect([stored(), win()]).toEqual([8, 8]);
    await call("PUT", "/api/settings", { chat_history_messages: "30" });
    expect(win()).toBe(8);
    await call("PUT", `/api/projects/${id}`, form);
    expect(stored()).toBe(8);
    await call("PUT", `/api/projects/${id}`, { ...form, chat_history_messages: "3" });
    expect(win()).toBe(6);
    await call("PUT", `/api/projects/${id}`, { ...form, chat_history_messages: 100 });
    expect(win()).toBe(40);
    await call("PUT", `/api/projects/${id}`, { ...form, chat_history_messages: "" });
    expect([stored(), win()]).toEqual([0, 30]);
  });

  it("a long chat: after every reply each older message is in the prompt or already in the summary", async () => {
    const { ctx, repo, call } = await app();
    await call("PUT", "/api/settings", { chat_history_messages: "6" });
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const chat = await call("POST", "/api/chats", { project_id: project.body.id });
    const chatId = chat.body.id as number;
    let answer = 0, summaries = 0;
    const lost: string[] = [];
    const summaryPrompts: string[] = [];
    engineOverride.engine = { run: async (req) => {
      if (req.prompt.startsWith(SUMMARY_START)) {
        summaryPrompts.push(req.prompt);
        return ok(`SUMMARY-${++summaries}-END`);
      }
      const rolled = (ctx.db.prepare("SELECT history_rolled_to AS n FROM chats WHERE id = ?").get(chatId) as { n: number }).n;
      const all = ctx.db.prepare("SELECT id, content FROM messages WHERE chat_id = ? AND role != 'event' ORDER BY id").all(chatId) as { id: number; content: string }[];
      for (const m of all) if (m.id > rolled && !req.prompt.includes(m.content)) lost.push(m.content);
      return ok("plan", { reply: `ANS-${++answer}-END`, tasks: [] });
    }};
    // Three messages are added directly before each reply, so the chat grows fast and there are few slow planner calls.
    const seed = ctx.db.prepare("INSERT INTO messages (chat_id, role, content) VALUES (?, ?, ?)");
    for (let i = 1; i <= 7; i++) {
      for (const k of ["a", "b", "c"]) seed.run(chatId, k === "b" ? "assistant" : "user", `SEED-${i}${k}-END`);
      await call("POST", `/api/chats/${chatId}/messages`, { content: `USERMSG-${i}-END` });
      await waitFor(() => ctx.db.prepare("SELECT id FROM messages WHERE chat_id = ? AND content = ?").get(chatId, `ANS-${i}-END`) as { id: number } | undefined);
    }
    expect(lost).toEqual([]);
    expect(summaries).toBeGreaterThan(2);
    // the second call is given the first summary, and the chat keeps one row
    expect(summaryPrompts[0]).toContain("none yet");
    expect(summaryPrompts[1]).toContain("SUMMARY-1-END");
    expect(summaryPrompts[2]).toContain("SUMMARY-2-END");
    expect(summaryPrompts[2]).not.toContain("SUMMARY-1-END");
    expect(rollups(ctx, chatId)).toEqual([{ text: `Earlier in this chat:\nSUMMARY-${summaries}-END` }]);
  });

  it("chat B names chat A on A's summary, A keeps its own after many summaries elsewhere, and a deleted chat's summary is not sent", async () => {
    const { ctx, repo, call } = await app();
    await call("PUT", "/api/settings", { chat_history_messages: "6" });
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const pid = project.body.id as number;
    let prompt = "";
    let label = "";
    engineOverride.engine = { run: async (req) => {
      if (req.prompt.startsWith(SUMMARY_START)) return ok(`SUM-${label}-END`);
      prompt = req.prompt;
      return ok("plan", { reply: "Noted.", tasks: [] });
    }};
    const talk = async (chatId: number, text: string) => {
      const before = assistants(ctx, chatId);
      await call("POST", `/api/chats/${chatId}/messages`, { content: text });
      await waitFor(() => assistants(ctx, chatId) > before ? true : undefined);
    };
    const longChat = async (title: string) => {
      const c = await call("POST", "/api/chats", { project_id: pid, title });
      fill(ctx, c.body.id as number, 30);
      label = title.replace(/\W/g, "");
      await talk(c.body.id as number, "go on");
      return c.body.id as number;
    };
    const a = await longChat("Alpha plan");
    ctx.db.prepare("INSERT INTO project_journal (project_id, chat_id, text) VALUES (?, ?, 'KEPT-NOTE-END')").run(pid, a);
    const b = (await call("POST", "/api/chats", { project_id: pid, title: "Beta" })).body.id as number;
    await talk(b, "hi");
    expect(prompt).toContain('Summary of the chat "Alpha plan":\nSUM-Alphaplan-END');
    expect(prompt).not.toContain("Summary of this chat");

    for (let i = 1; i <= 4; i++) {
      const other = await call("POST", "/api/chats", { project_id: pid, title: `Elsewhere ${i}` });
      ctx.db.prepare("INSERT INTO project_journal (project_id, chat_id, text, kind) VALUES (?, ?, ?, 'rollup')").run(pid, other.body.id, `Earlier in this chat:\nELSE-${i}-END`);
    }
    await talk(a, "back in A");
    expect(prompt.match(/ELSE-\d-END/g)).toEqual(["ELSE-2-END", "ELSE-3-END", "ELSE-4-END"]);
    expect(prompt).toContain("Summary of this chat:\nSUM-Alphaplan-END");
    expect(rollups(ctx, a)).toHaveLength(1);

    await call("DELETE", `/api/chats/${a}`);
    expect(ctx.db.prepare("SELECT COUNT(*) AS n FROM project_journal WHERE kind = 'rollup' AND text LIKE '%Alphaplan%'").get()).toEqual({ n: 0 });
    await talk(b, "after the delete");
    expect(prompt).not.toContain("Alphaplan");
    expect(prompt).toContain("KEPT-NOTE-END");
  });

  it("a decision at the end of a 3000-character message reaches the summary prompt", async () => {
    const { ctx, repo, call } = await app();
    await call("PUT", "/api/settings", { chat_history_messages: "6" });
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const chat = await call("POST", "/api/chats", { project_id: project.body.id });
    const chatId = chat.body.id as number;
    ctx.db.prepare("INSERT INTO messages (chat_id, role, content) VALUES (?, 'user', ?)").run(chatId, `${"x".repeat(2900)} DECISION-AT-END: we use Postgres`);
    fill(ctx, chatId, 20);
    let summaryPrompt = "";
    engineOverride.engine = { run: async (req) => {
      if (req.prompt.startsWith(SUMMARY_START)) { summaryPrompt = req.prompt; return ok("Postgres chosen."); }
      return ok("plan", { reply: "Noted.", tasks: [] });
    }};
    await call("POST", `/api/chats/${chatId}/messages`, { content: "next" });
    await waitFor(() => assistants(ctx, chatId) >= 1 ? true : undefined);
    expect(summaryPrompt).toContain("DECISION-AT-END: we use Postgres");
    expect(summaryPrompt).toContain("characters left out");
    expect(summaryPrompt.length).toBeLessThan(12_000);
  });

  it("a spending-limit stop records no failure, and summaries resume when the limit is lifted", async () => {
    const { ctx, repo, call } = await app();
    await call("PUT", "/api/settings", { chat_history_messages: "6", budget_day_usd: "0.5" });
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const chat = await call("POST", "/api/chats", { project_id: project.body.id });
    const chatId = chat.body.id as number;
    let summaryCalls = 0;
    engineOverride.engine = { run: async (req) => {
      if (req.prompt.startsWith(SUMMARY_START)) { summaryCalls++; return ok("Kept."); }
      return { ...ok("plan", { reply: "Noted.", tasks: [] }), costUsd: 1 };
    }};
    await call("POST", `/api/chats/${chatId}/messages`, { content: "first" });
    await waitFor(() => assistants(ctx, chatId) >= 1 ? true : undefined);
    fill(ctx, chatId, 30);
    await call("POST", `/api/chats/${chatId}/messages`, { content: "over the limit" });
    await waitFor(() => ctx.db.prepare("SELECT id FROM messages WHERE chat_id = ? AND role = 'event' AND content LIKE 'Planner%'").get(chatId) as { id: number } | undefined);
    expect(summaryCalls).toBe(0);
    expect(ctx.db.prepare("SELECT history_rollup_failures AS f, history_rolled_to AS r FROM chats WHERE id = ?").get(chatId)).toEqual({ f: 0, r: 0 });
    await call("PUT", "/api/settings", { budget_day_usd: "0" });
    await call("POST", `/api/chats/${chatId}/messages`, { content: "limit lifted" });
    await waitFor(() => assistants(ctx, chatId) >= 2 ? true : undefined);
    expect(summaryCalls).toBe(1);
    expect(rollups(ctx, chatId)).toHaveLength(1);
  });

  it("a scrum reply with journal notes stores them with the chat and agent", async () => {
    const { ctx, repo, call } = await app();
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo, process: "scrum" });
    const chat = await call("POST", "/api/chats", { project_id: project.body.id });
    const chatId = chat.body.id as number;
    engineOverride.engine = { run: async () => ok("pm", { reply: "Noted.", items: [], journal: ["NOTE-ONE-END", "  ", "NOTE-TWO-END", "c", "d"] }) };
    await call("POST", `/api/chats/${chatId}/messages`, { content: "we ship in March" });
    await waitFor(() => assistants(ctx, chatId) >= 1 ? true : undefined);
    const rows = ctx.db.prepare("SELECT text, agent_id, kind FROM project_journal WHERE chat_id = ? ORDER BY id").all(chatId) as { text: string; agent_id: number; kind: string }[];
    expect(rows.map((r) => r.text)).toEqual(["NOTE-ONE-END", "NOTE-TWO-END", "c"]);
    expect(rows.every((r) => r.agent_id > 0 && r.kind === "")).toBe(true);
    const msg = ctx.db.prepare("SELECT plan FROM messages WHERE chat_id = ? AND role = 'assistant'").get(chatId) as { plan: string };
    expect(JSON.parse(msg.plan)).toEqual({ journal: ["NOTE-ONE-END", "NOTE-TWO-END", "c"] });
  });

  it("uses the configured roll-up agent for the summary", async () => {
    const { ctx, repo, call } = await app();
    expect((await call("GET", "/api/settings")).body.rollup_agent_id).toBe("");
    expect((await call("PUT", "/api/settings", { rollup_agent_id: "999999" })).body.rollup_agent_id).toBe("");
    const provider = ctx.db.prepare("SELECT id FROM providers").get() as { id: number };
    const tiny = await call("POST", "/api/agents", { name: "Tiny", role: "worker", provider_id: provider.id });
    expect((await call("PUT", "/api/settings", { rollup_agent_id: String(tiny.body.id) })).body.rollup_agent_id).toBe(String(tiny.body.id));
    const project = await call("POST", "/api/projects", { name: "demo", source: "local", path: repo });
    const chat = await call("POST", "/api/chats", { project_id: project.body.id });
    fill(ctx, chat.body.id as number, 39);
    const seen: string[] = [];
    engineOverride.engine = { run: async (req) => {
      seen.push(`${req.prompt.startsWith("# Summarize dropped chat messages") ? "roll" : "plan"}:${req.agent.name}`);
      if (req.prompt.startsWith("# Summarize dropped chat messages")) return ok("One.\nTwo.\nThree.");
      return ok("plan", { reply: "Noted.", tasks: [] });
    }};
    await call("POST", `/api/chats/${chat.body.id}/messages`, { content: "please summarize the old part" });
    await waitFor(() => ctx.db.prepare("SELECT id FROM messages WHERE chat_id = ? AND content = 'Noted.'").get(chat.body.id) as { id: number } | undefined);
    expect(seen).toContain("roll:Tiny");
    expect(seen).toContain("plan:Ada");
    const row = ctx.db.prepare(`SELECT a.name AS name, j.kind AS kind FROM project_journal j JOIN agents a ON a.id = j.agent_id
      WHERE j.chat_id = ? AND j.kind = 'rollup'`).get(chat.body.id) as { name: string; kind: string };
    expect(row).toEqual({ name: "Tiny", kind: "rollup" });
  });
});

describe("wiki search", () => {
  const dbs: DB[] = [];
  const dirs: string[] = [];
  afterEach(() => {
    while (dbs.length) dbs.pop()!.close();
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  function wiki() {
    const dir = mkdtempSync(join(tmpdir(), "ad-search-"));
    dirs.push(dir);
    const db = openDb(join(dir, "app.db"));
    dbs.push(db);
    const id = Number(db.prepare("INSERT INTO projects (name, source, path) VALUES ('demo', 'local', ?)").run(dir).lastInsertRowid);
    const page = (title: string, body: string, projectId: number | null, section = "") => {
      db.prepare("INSERT INTO documents (project_id, title, body, kind, section) VALUES (?, ?, ?, ?, ?)")
        .run(projectId, title, body, projectId == null ? "generic" : "project", section);
    };
    return { db, id, page };
  }

  it("matches two-character terms as whole words, and git does not match digit", () => {
    const { db, id, page } = wiki();
    page("Counters", "A digit counter sits here and nowhere else.", id, "decisions");
    page("Source control", "We use git for history and nothing else.", id, "decisions");
    page("API catalog", "The API returns JSON to callers.", id, "decisions");
    page("Cycle length", "The PI lasts three sprints.", id, "decisions");
    page("Reports", "Use SQL for the totals.", id, "decisions");

    const git = searchWikiPages(db, id, "git");
    expect(git).toMatch(/Source control/);
    expect(git).toMatch(/git for history/);
    expect(git).not.toMatch(/Counters/);

    const pi = searchWikiPages(db, id, "PI");
    expect(pi).toMatch(/Cycle length/);
    expect(pi).toMatch(/lasts three sprints/);
    expect(pi).not.toMatch(/API catalog/);

    const api = searchWikiPages(db, id, "API");
    expect(api).toMatch(/API catalog/);
    expect(api).toMatch(/returns JSON/);
    expect(searchWikiPages(db, id, "SQL")).toMatch(/Use SQL for the totals/);
  });

  it("ranks a title match above a body match, snippets the match, and lists a project page first on a tie", () => {
    const { db, id, page } = wiki();
    const pad = "lorem ".repeat(80);
    page("Body only", `${pad}\nThe zxqterm sits in the middle of the page.\n${pad}`, id, "decisions");
    page("zxqterm in the title", `${pad}\nNo special token here.\n${pad}`, id, "decisions");
    const ranked = searchWikiPages(db, id, "zxqterm");
    expect(ranked.indexOf("zxqterm in the title")).toBeGreaterThanOrEqual(0);
    expect(ranked.indexOf("zxqterm in the title")).toBeLessThan(ranked.indexOf("Body only"));
    expect(ranked).toMatch(/zxqterm sits in the middle/);

    page("qtermrank zebra", "project page", id, "decisions");
    page("qtermrank apple", "general page", null);
    const order = searchWikiPages(db, id, "qtermrank");
    expect(order.indexOf("qtermrank zebra")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("qtermrank zebra")).toBeLessThan(order.indexOf("qtermrank apple"));
  });
});

describe("roll-up schedule", () => {
  const quiet: RollupState = { history_rolled_to: 0, history_rollup_failures: 0, history_rollup_anchor: 0 };
  const msgs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, role: "user", content: `m${i + 1}` }));

  it("folds the oldest messages once more than a window and a half is new, leaving a window", () => {
    expect(messagesDueForRollup(msgs(9), 6, quiet)).toEqual([]);
    expect(messagesDueForRollup(msgs(10), 6, quiet).map((m) => m.id)).toEqual([1, 2, 3, 4]);
    // messages up to id 4 are already in the summary: 6 are new, nothing is due
    expect(messagesDueForRollup(msgs(10), 6, { ...quiet, history_rolled_to: 4 })).toEqual([]);
    expect(messagesDueForRollup(msgs(13), 6, { ...quiet, history_rolled_to: 4 })).toEqual([]);
    expect(messagesDueForRollup(msgs(14), 6, { ...quiet, history_rolled_to: 4 }).map((m) => m.id)).toEqual([5, 6, 7, 8]);
  });

  it("retries a failed roll-up after half a window, and after three failures after a whole window", () => {
    // The failure happened when message 10 was the newest.
    const once = { history_rolled_to: 0, history_rollup_failures: 1, history_rollup_anchor: 10 };
    expect(messagesDueForRollup(msgs(12), 6, once)).toEqual([]);
    expect(messagesDueForRollup(msgs(13), 6, once).map((m) => m.id)).toEqual(Array.from({ length: 7 }, (_, i) => i + 1));
    const third = { history_rolled_to: 0, history_rollup_failures: 3, history_rollup_anchor: 10 };
    expect(messagesDueForRollup(msgs(15), 6, third)).toEqual([]);
    expect(messagesDueForRollup(msgs(16), 6, third).length).toBe(10);
  });
});
