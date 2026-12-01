import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../src/index.ts";
import type { DB } from "../src/db.ts";

type Usage = { last_agent: string; last_kind: string; last_tokens: number; last_cost: number | null; last_status: string; last_prompt_chars: number };

function newChat(db: DB) {
  const project = Number(db.prepare("INSERT INTO projects (name, source, path) VALUES ('P', 'local', '/tmp/x')").run().lastInsertRowid);
  return db.prepare("INSERT INTO chats (project_id, title) VALUES (?, 't') RETURNING id").get(project) as { id: number };
}

describe("chat usage: last call", () => {
  const cleanup: (() => Promise<void>)[] = [];
  afterEach(async () => { while (cleanup.length) await cleanup.pop()!(); });

  async function app() {
    const data = mkdtempSync(join(tmpdir(), "ad-chatusage-"));
    const ctx = await buildApp({ dataDir: data });
    cleanup.push(async () => {
      await ctx.app.close();
      rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
    const setup = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    const cookie = String(setup.headers["set-cookie"]).split(";")[0];
    const usage = async (chatId: number) => {
      const r = await ctx.app.inject({ method: "GET", url: `/api/chats/${chatId}`, headers: { cookie, host: "localhost" } });
      return (r.json() as { usage: Usage }).usage;
    };
    return { ctx, usage };
  }

  it("takes the last-call fields from the newest non-shell run", async () => {
    const { ctx, usage } = await app();
    const chat = newChat(ctx.db);
    const agent = ctx.db.prepare("INSERT INTO agents (name, role) VALUES ('Ada', 'planner') RETURNING id").get() as { id: number };
    const ins = ctx.db.prepare(`INSERT INTO runs (chat_id, agent_id, kind, engine, status, cost_usd, tokens_in, cache_read, cache_write, tokens_out, prompt_chars)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    ins.run(chat.id, agent.id, "chat", "api", "done", 0.5, 1, 1, 1, 1, 10);
    ins.run(chat.id, agent.id, "plan", "api", "done", null, 100, 20, 5, 10, 400);
    ins.run(chat.id, agent.id, "build", "shell", "done", 9, 999, 0, 0, 0, 999);
    const u = await usage(chat.id);
    expect(u.last_agent).toBe("Ada");
    expect(u.last_kind).toBe("plan");
    expect(u.last_tokens).toBe(135);
    expect(u.last_cost).toBeNull();
    expect(u.last_status).toBe("done");
    expect(u.last_prompt_chars).toBe(400);
  });

  it("returns empty values for a chat with no runs", async () => {
    const { ctx, usage } = await app();
    const chat = newChat(ctx.db);
    const u = await usage(chat.id);
    expect(u).toMatchObject({ tokens: 0, last_agent: "", last_kind: "", last_tokens: 0, last_cost: null, last_status: "", last_prompt_chars: 0 });
  });
});
