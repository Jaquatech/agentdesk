import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AntigravityCliEngine, agyCommandRules, agySettings, agyToolsNote } from "../src/engines/antigravityCli.ts";
import { DEFAULT_WORKER_TOOLS, type EngineRequest } from "../src/engines/types.ts";
import { openDb } from "../src/db.ts";

let base: string;
let program: string;
let outFile: string;

/** A stand-in `agy`: records its arguments, stdin and the settings and schema files, then prints FAKE_EVENTS. */
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "agentdesk-agy-"));
  outFile = join(base, "seen.json");
  const script = join(base, "fake.cjs");
  writeFileSync(script, `
const fs = require("node:fs");
let stdin = "";
process.stdin.on("data", (c) => (stdin += c));
process.stdin.on("end", () => {
  const args = process.argv.slice(2);
  const file = (flag) => { const a = args.find((x) => x.startsWith(flag + "=")); return a ? fs.readFileSync(a.slice(flag.length + 1), "utf8") : null; };
  fs.writeFileSync(process.env.FAKE_OUT, JSON.stringify({ args, stdin, settings: file("--settings"), schema: file("--json-schema") }));
  for (const e of JSON.parse(process.env.FAKE_EVENTS)) console.log(JSON.stringify(e));
});
`);
  if (process.platform === "win32") {
    program = join(base, "agy.cmd");
    writeFileSync(program, `@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    program = join(base, "agy");
    writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
    chmodSync(program, 0o755);
  }
  process.env.FAKE_OUT = outFile;
});

afterAll(() => {
  delete process.env.FAKE_OUT;
  delete process.env.FAKE_EVENTS;
  rmSync(base, { recursive: true, force: true });
});

const step = (s: Record<string, unknown>) => ({ event: "step_update", step_update: s });
const result = (r: Record<string, unknown>) => ({ event: "result", result: { status: "SUCCESS", num_turns: 1, ...r } });

async function run(events: unknown[], mode: "read" | "write" = "write", extra: Partial<EngineRequest> = {}) {
  process.env.FAKE_EVENTS = JSON.stringify(events);
  const req = {
    agent: { allowed_tools: "[]", max_turns: 5, timeout_min: 1 },
    provider: { model: "gemini-test", kind: "antigravity-cli" },
    cwd: base, system: "SYSTEM TEXT", prompt: "TASK PROMPT", mode,
    ...extra,
  } as unknown as EngineRequest;
  const res = await new AntigravityCliEngine(program).run(req);
  const seen = JSON.parse(readFileSync(outFile, "utf8")) as { args: string[]; stdin: string; settings: string; schema: string | null };
  return { res, seen, settings: JSON.parse(seen.settings) as { toolPermission: string; permissions: { allow: string[]; deny: string[] }; modelProvider?: string } };
}

describe("Antigravity permission rules", () => {
  it("turns Bash rules into command prefixes and drops file tools", () => {
    const list = agyCommandRules("write", DEFAULT_WORKER_TOOLS);
    expect(list).toContain("command(npm test)");
    expect(list).toContain("command(dotnet build)");
    expect(list.some((r) => /Read|Edit|Write|Glob|Grep|TodoWrite/.test(r))).toBe(false);
    expect(agyCommandRules("write", ["Bash(*)", "Bash(a) b)", "Bash(npx tsc *)", "Bash(npm run lint)"])).toEqual(["command(*)", "command(npx tsc)", "command(npm run lint)"]);
  });

  it("gives planners and reviewers only the git reads and refuses every file write", () => {
    const s = agySettings("read", DEFAULT_WORKER_TOOLS, false) as { permissions: { allow: string[]; deny: string[] } };
    expect(s.permissions.allow).toEqual(["command(git diff)", "command(git log)", "command(git show)", "command(git status)", "command(ls)"]);
    expect(s.permissions.deny).toContain("write_file(*)");
    expect(s.permissions.deny.some((r) => r.includes("--output"))).toBe(true);
  });

  it("pins request-review and sets the Gemini key provider only with a key", () => {
    expect(agySettings("write", [], false)).toMatchObject({ toolPermission: "request-review" });
    expect(agySettings("write", [], false)).not.toHaveProperty("modelProvider");
    expect(agySettings("write", [], true)).toMatchObject({ modelProvider: "gemini" });
  });
});

describe("cost", () => {
  it("prices the turn's totals, not the few steps that carry usage", async () => {
    const price = { model: "gemini-test", price_in: 3, price_out: 15, cache_read: 0.15, cache_write: 0, long_threshold: 0, long_multiplier: 1 };
    const { res } = await run([
      step({ step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "ok", usage: { input_tokens: 10, output_tokens: 1 } }),
      result({ response: "ok", usage: { input_tokens: 1_000_000, output_tokens: 100_000, thinking_tokens: 0, cache_read_tokens: 1_000_000 } }),
    ], "write", { provider: { model: "gemini-test", kind: "antigravity-cli", price } } as Partial<EngineRequest>);
    expect(res.costUsd).toBeCloseTo(3 + 1.5 + 0.15, 6);
  });
});

describe("tools note", () => {
  it("points to agy's own search tools and lists the allowed command prefixes", () => {
    const note = agyToolsNote("write", ["command(npm test)", "command(npm run)"]);
    expect(note).toContain("grep_search");
    expect(note).toContain("`npm test`, `npm run`");
    expect(agyToolsNote("read", agyCommandRules("read", []))).toContain("do not write any file");
    expect(agyToolsNote("write", [])).toContain("run_command is not available");
  });
});

describe("AntigravityCliEngine", () => {
  it("sends the prompt on stdin, pins accept-edits, and reads the answer, tokens and steps", async () => {
    const { res, seen, settings } = await run([
      { event: "init", init: { cwd: base } },
      step({ step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: "Look" }),
      step({ step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "ing.", usage: { input_tokens: 100, output_tokens: 10, thinking_tokens: 5, cache_read_tokens: 40 } }),
      step({ step_index: 2, state: "ACTIVE", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "npm test" } } }),
      step({ step_index: 2, state: "DONE", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "npm test" }, output: "ok" } }),
      step({ step_index: 3, state: "DONE", step_type: "agent_response", text_delta: "All done." }),
      result({ response: "Looking.All done.", usage: { input_tokens: 100, output_tokens: 10, thinking_tokens: 5, cache_read_tokens: 40 } }),
    ]);
    expect(res.ok).toBe(true);
    expect(res.summary).toBe("All done.");
    expect([res.tokensIn, res.cacheRead, res.tokensOut]).toEqual([100, 40, 15]);
    expect(res.costUsd).toBeNull(); // no price known for the model
    expect(seen.args).toContain("--mode=accept-edits");
    expect(seen.args).toContain("--model=gemini-test");
    expect(seen.args.at(-1)).toBe("-p=");
    const msg = JSON.parse(seen.stdin) as { event: string; message: { content: string } };
    expect(msg.event).toBe("user");
    expect(msg.message.content).toContain("SYSTEM TEXT");
    expect(msg.message.content).toContain("TASK PROMPT");
    expect(msg.message.content).toContain("# Tools in this run");
    expect(settings.permissions.allow).toContain("command(npm test)");
    expect(res.transcript?.find((e) => e.kind === "model")).toMatchObject({ text: "Looking.", tokens: { in: 140, out: 15, cacheRead: 40 } });
    expect(res.transcript?.some((e) => e.kind === "tool" && e.tool === "run_command")).toBe(true);
  });

  it("passes the schema in a file and takes structured_output", async () => {
    const output = { name: "submit_review", description: "the verdict", input_schema: { type: "object", properties: { approved: { type: "boolean" } } } };
    const { res, seen } = await run([result({ response: "fine", structured_output: { approved: true } })], "read", { output } as Partial<EngineRequest>);
    expect(res.ok).toBe(true);
    expect(res.output).toEqual({ approved: true });
    expect(JSON.parse(seen.schema!)).toEqual(output.input_schema);
  });

  it("names a refused command when the turn ends without an answer", async () => {
    const { res } = await run([
      step({ step_index: 3, state: "ERROR", step_type: "tool", tool_name: "run_command",
        tool_info: { name: "run_command", parameters: { CommandLine: "touch x" }, error: { type: "TOOL_ERROR", message: "permission check failed for unsandboxed \"touch x\": user denied permission" } } }),
      result({ response: "", denied_actions: [{ action: "command" }] }),
    ]);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("touch x");
    expect(res.transcript?.some((e) => e.kind === "error" && e.text?.includes("Refused"))).toBe(true);
  });

  it("reports a failed run with its status", async () => {
    const { res } = await run([result({ status: "ERROR", error: "authentication required", response: "" })]);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("authentication required");
  });

  it("explains a missing program", async () => {
    process.env.FAKE_EVENTS = "[]";
    const res = await new AntigravityCliEngine(join(base, "no-such-agy")).run({
      agent: { allowed_tools: "[]", timeout_min: 1 }, provider: { model: "" }, cwd: base, system: "", prompt: "", mode: "read",
    } as unknown as EngineRequest);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/not found|No result/);
  });
});

describe("providers table rebuild for antigravity-cli", () => {
  it("keeps ids and the agents that point at them, and accepts the new kind", () => {
    const file = join(mkdtempSync(join(tmpdir(), "ad-agy-db-")), "t.db");
    let db = openDb(file);
    const pid = Number(db.prepare("INSERT INTO providers (name, kind) VALUES ('Claude', 'claude-cli')").run().lastInsertRowid);
    db.prepare("INSERT INTO agents (name, role, provider_id) VALUES ('Ada', 'worker', ?)").run(pid);
    const { version } = db.prepare("SELECT version FROM schema_version").get() as { version: number };
    db.prepare("UPDATE schema_version SET version = ?").run(version - 1); // run the rebuild again on real rows
    db.close();
    db = openDb(file);
    expect(db.prepare("SELECT provider_id FROM agents WHERE name = 'Ada'").get()).toEqual({ provider_id: pid });
    db.prepare("INSERT INTO providers (name, kind) VALUES ('Agy', 'antigravity-cli')").run();
    expect(() => db.prepare("INSERT INTO providers (name, kind) VALUES ('Bad', 'nope')").run()).toThrow();
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    db.close();
  });
});
