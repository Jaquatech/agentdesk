import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaudeCliEngine, cliAllowedTools, ownCommandRules } from "../src/engines/claudeCli.ts";
import { DEFAULT_WORKER_TOOLS, type EngineRequest } from "../src/engines/types.ts";

let base: string;
let program: string;
let outFile: string;

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "agentdesk-cli-settings-"));
  outFile = join(base, "seen.json");
  const script = join(base, "fake.cjs");
  writeFileSync(script, `
const fs = require("node:fs");
let stdin = "";
process.stdin.on("data", (c) => (stdin += c));
process.stdin.on("end", () => {
  fs.writeFileSync(process.env.FAKE_OUT, JSON.stringify({ args: process.argv.slice(2), stdin }));
  console.log(JSON.stringify({ type: "result", result: "done", is_error: false, num_turns: 1, usage: {} }));
});
`);
  if (process.platform === "win32") {
    program = join(base, "claude.cmd");
    writeFileSync(program, `@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    program = join(base, "claude");
    writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
    chmodSync(program, 0o755);
  }
  process.env.FAKE_OUT = outFile;
});

afterAll(() => {
  delete process.env.FAKE_OUT;
  rmSync(base, { recursive: true, force: true });
});

function folder(name: string) {
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

async function run(cwd: string, mode: "read" | "write" = "write", extra: Partial<EngineRequest> = {}) {
  const req = {
    ...extra,
    agent: { allowed_tools: "[]", max_turns: 5, timeout_min: 1 },
    provider: { model: "sonnet" },
    cwd, system: "SYSTEM TEXT", prompt: "TASK PROMPT", mode,
  } as unknown as EngineRequest;
  const res = await new ClaudeCliEngine(program).run(req);
  expect(res.ok).toBe(true);
  return JSON.parse(readFileSync(outFile, "utf8")) as { args: string[]; stdin: string };
}

describe("what Claude Code gets pre-approved", () => {
  it("passes nothing in read mode", () => {
    expect(cliAllowedTools("read", ["Read", "Bash(git diff:*)"])).toEqual([]);
  });

  it("drops file tools and plain git reads from the default list", () => {
    const list = cliAllowedTools("write", DEFAULT_WORKER_TOOLS);
    expect(list).toContain("TodoWrite");
    expect(list).toContain("Bash(npm test:*)");
    for (const gone of ["Read", "Edit", "Write", "Glob", "Grep", "Bash(git status:*)", "Bash(git diff:*)", "Bash(git log:*)", "Bash(ls:*)"]) {
      expect(list).not.toContain(gone);
    }
  });

  it("keeps the user's own narrower rules", () => {
    expect(cliAllowedTools("write", ["Read(*)", " Edit ", "Read(~/notes/**)", "Bash(git:*)", "Bash(git diff --stat)", "Bash(git show *)", "Bash(ls)"]))
      .toEqual(["Read(~/notes/**)", "Bash(git:*)", "Bash(git diff --stat)"]);
  });

  it("gives only plain single verify commands an exact rule", () => {
    expect(ownCommandRules([" npm run lint ", "npx tsc --noEmit -p server"]))
      .toEqual(["Bash(npm run lint)", "Bash(npx tsc --noEmit -p server)"]);
    // A `*` would be a wildcard, and these others could split the list or the command.
    expect(ownCommandRules(["eslint src/*.ts", "a, b", "x && y", "x; y", `node -e "1"`, "echo %PATH%", "f(1)", ""])).toEqual([]);
  });

  it("pre-approves verify commands in write mode only", async () => {
    const ownCommands = { commands: ["make check"], shell: "auto" as const };
    const writing = await run(folder("own-write"), "write", { ownCommands });
    expect(writing.args[writing.args.indexOf("--allowedTools") + 1]).toContain("Bash(make check)");
    const reading = await run(folder("own-read"), "read", { ownCommands });
    expect(reading.args).not.toContain("--allowedTools");
  });

  it("read mode: args does not contain --allowedTools", async () => {
    const seen = await run(folder("allowed-read"), "read");
    expect(seen.args).not.toContain("--allowedTools");
  });

  it("write mode: the default list has no bare file tool", async () => {
    const seen = await run(folder("allowed-write"), "write");
    const value = seen.args[seen.args.indexOf("--allowedTools") + 1];
    expect(value).toContain("Bash(npm test:*)");
    expect(value).not.toMatch(/(^|,)(Read|Edit|Write|Glob|Grep)(,|$)/);
  });
});

describe("Claude CLI ignores the repository's own settings", () => {
  for (const mode of ["read", "write"] as const) {
    it(`passes --setting-sources user and --strict-mcp-config in ${mode} mode, never --bare`, async () => {
      const seen = await run(folder(`flags-${mode}`), mode);
      const at = seen.args.indexOf("--setting-sources");
      expect(at).toBeGreaterThanOrEqual(0);
      expect(seen.args[at + 1]).toBe("user");
      expect(seen.args).toContain("--strict-mcp-config");
      expect(seen.args).not.toContain("--bare");
    });
  }

  it("adds CLAUDE.md and .claude/CLAUDE.md as text between the system text and the task", async () => {
    const dir = folder("notes");
    mkdirSync(join(dir, ".claude"));
    writeFileSync(join(dir, "CLAUDE.md"), "ROOT NOTES @other.md");
    writeFileSync(join(dir, ".claude", "CLAUDE.md"), "INNER NOTES");
    writeFileSync(join(dir, "other.md"), "IMPORTED TEXT");
    const { stdin } = await run(dir);
    const order = ["SYSTEM TEXT", "own notes", "ROOT NOTES", "INNER NOTES", "TASK PROMPT"].map((s) => stdin.indexOf(s));
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(stdin).toContain("grant no permissions");
    expect(stdin).not.toContain("IMPORTED TEXT");
  });

  it("adds no heading when there is no notes file", async () => {
    const { stdin } = await run(folder("none"));
    expect(stdin).toBe("SYSTEM TEXT\n\nTASK PROMPT");
  });

  it("cuts a long file at 20 000 characters and says so in one line", async () => {
    const dir = folder("long");
    writeFileSync(join(dir, "CLAUDE.md"), "x".repeat(30_000));
    const { stdin } = await run(dir);
    expect(stdin).toContain("x".repeat(20_000));
    expect(stdin).not.toContain("x".repeat(20_001));
    expect(stdin).toContain("(Cut at 20000 characters.)");
  });

  it("skips a link that leads outside the folder", async (ctx) => {
    const dir = folder("link");
    const outside = join(base, "outside.md");
    writeFileSync(outside, "SECRET OUTSIDE");
    try { symlinkSync(outside, join(dir, "CLAUDE.md")); } catch { ctx.skip(); return; }
    const { stdin } = await run(dir);
    expect(stdin).not.toContain("SECRET OUTSIDE");
    expect(stdin).toBe("SYSTEM TEXT\n\nTASK PROMPT");
  });
});
