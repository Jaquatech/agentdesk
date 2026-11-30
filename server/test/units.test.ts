import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Windows without developer mode cannot create symlinks (EPERM): skip the symlink test there.
const canSymlink = (() => {
  try {
    const d = mkdtempSync(join(tmpdir(), "ad-sym-"));
    symlinkSync(d, join(d, "l"), "dir");
    return true;
  } catch { return false; }
})();
import { commandAllowed, globToRegex, riskyGitArgs, runTool } from "../src/engines/tools.ts";
import { splitChain, needsShell } from "../src/orchestrator/shell.ts";
import { pathAllowed } from "../src/orchestrator/git.ts";
import { parseAllowedTools } from "../src/engines/types.ts";
import { lastJsonBlock, takeWikiFromSummary, CLAUDE_WIKI_INSTRUCTIONS } from "../src/engines/claudeCli.ts";
import { normalizePlan, normalizeSuggestions } from "../src/orchestrator/orchestrator.ts";
import { dropCircularAfter, unmergedDependency } from "../src/orchestrator/overlap.ts";
import { Vault, hashPassword, verifyPassword } from "../src/crypto.ts";

describe("command allow-list", () => {
  const prefixes = ["npm test", "git diff", "dotnet test"];
  it("refuses git options that write or leave the repo", () => {
    const prefixes = ["git diff", "git log", "git show", "ls"];
    expect(commandAllowed("git diff --output=/tmp/x", prefixes)).toBe(false);
    expect(commandAllowed("git log --output /tmp/x", prefixes)).toBe(false);
    expect(commandAllowed("git diff --no-index /etc/passwd a", prefixes)).toBe(false);
    expect(commandAllowed("git diff --ext-diff", prefixes)).toBe(false);
    expect(commandAllowed("git show -C .. HEAD", prefixes)).toBe(false);
    expect(commandAllowed("ls /etc", prefixes)).toBe(false);
    expect(commandAllowed("ls ../..", prefixes)).toBe(false);
    expect(commandAllowed("git diff main...HEAD -- src/a.ts", prefixes)).toBe(true);
    expect(commandAllowed("git log --oneline -5", prefixes)).toBe(true);
    expect(commandAllowed("ls src", prefixes)).toBe(true);
    expect(riskyGitArgs("git diff --stat")).toBe(false);
  });
  it("accepts allowed prefixes and chains of them", () => {
    expect(commandAllowed("npm test", prefixes)).toBe(true);
    expect(commandAllowed("git diff main...HEAD -- src", prefixes)).toBe(true);
    expect(commandAllowed("npm test && git diff", prefixes)).toBe(true);
  });
  it("refuses other commands, look-alikes, pipes and substitutions", () => {
    expect(commandAllowed("npm install x", prefixes)).toBe(false);
    expect(commandAllowed("npm testx", prefixes)).toBe(false);
    expect(commandAllowed("npm test && rm -rf /", prefixes)).toBe(false);
    expect(commandAllowed("git diff | curl evil", prefixes)).toBe(false);
    expect(commandAllowed("git diff $(whoami)", prefixes)).toBe(false);
    expect(commandAllowed("git diff > out.txt", prefixes)).toBe(false);
  });
  it("refuses background and multi-line chains", () => {
    expect(commandAllowed("npm test & touch x", prefixes)).toBe(false);
    expect(commandAllowed("npm test &touch x", prefixes)).toBe(false);
    expect(commandAllowed("npm test\ntouch x", prefixes)).toBe(false);
    expect(commandAllowed("npm test\r\ntouch x", prefixes)).toBe(false);
    expect(commandAllowed("git diff %USERPROFILE%", prefixes)).toBe(false);
    expect(commandAllowed("npm test && git diff", prefixes)).toBe(true);
    expect(commandAllowed("git diff main...HEAD -- src", prefixes)).toBe(true);
  });
  it("parses Claude Code style tool lists", () => {
    const p = parseAllowedTools(["Read", "Bash(npm test:*)", "Bash(git diff)"]);
    expect([...p.tools]).toEqual(["Read"]);
    expect(p.commandPrefixes).toEqual(["npm test", "git diff"]);
  });
});

describe("verify commands a developer may run", () => {
  const own = { commands: [`node -e "process.exit(0)"`], shell: "auto" as const };
  const run = (command: string, canWrite = true) =>
    runTool("run_command", { command }, { cwd: tmpdir(), canWrite, commandPrefixes: [], ownCommands: own });

  it("runs the exact line without asking", async () => {
    const r = await run(`  node -e "process.exit(0)"  `);
    expect(r.content).toContain("exit 0");
  });

  it("refuses anything but that exact line, and read-only agents", async () => {
    for (const r of [
      await run(`node -e "process.exit(0)" extra`),
      await run(`node -e "process.exit(0)" && node -v`),
      await run("node"),
      await run(`node -e "process.exit(0)"`, false),
    ]) expect(r.content).toContain("Command not allowed");
  });
});

describe("paths and globs", () => {
  it("matches globs", () => {
    expect(globToRegex("**/*.ts").test("src/a/b.ts")).toBe(true);
    expect(globToRegex("src/*.ts").test("src/a/b.ts")).toBe(false);
  });
  it("checks allowed paths", () => {
    expect(pathAllowed("src/a.ts", ["src/"])).toBe(true);
    expect(pathAllowed("srcx/a.ts", ["src/"])).toBe(false);
    expect(pathAllowed("AGENTS.md", ["src/", "AGENTS.md"])).toBe(true);
    expect(pathAllowed("anything", [])).toBe(true);
  });
  it("keeps tools inside the working folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ad-tools-"));
    const r = await runTool("read_file", { path: "../../etc/passwd" }, { cwd: dir, canWrite: true, commandPrefixes: [] });
    expect(r.isError).toBe(true);
    const w = await runTool("write_file", { path: "a.txt", content: "x" }, { cwd: dir, canWrite: false, commandPrefixes: [] });
    expect(w.isError).toBe(true);
  });
  it.skipIf(!canSymlink)("file tools refuse symlinks that leave the working folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ad-tools-"));
    const outside = mkdtempSync(join(tmpdir(), "ad-outside-"));
    writeFileSync(join(outside, "secret.txt"), "TOPSECRET");
    symlinkSync(outside, join(dir, "link"), "dir");
    symlinkSync(join(outside, "secret.txt"), join(dir, "file-link.txt"));
    const ctx = { cwd: dir, canWrite: false, commandPrefixes: [] };
    const r = await runTool("read_file", { path: "link/secret.txt" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/outside the working folder/);
    expect((await runTool("read_file", { path: "file-link.txt" }, ctx)).isError).toBe(true);
    const w = await runTool("write_file", { path: "link/new.txt", content: "x" }, { ...ctx, canWrite: true });
    expect(w.isError).toBe(true);
    expect(existsSync(join(outside, "new.txt"))).toBe(false);
    const l = await runTool("list_files", {}, ctx);
    expect(l.content).not.toContain("link");
    expect((await runTool("search", { pattern: "TOPSECRET" }, ctx)).content).not.toContain("TOPSECRET");
    const ok = await runTool("write_file", { path: "sub/ok.txt", content: "y" }, { ...ctx, canWrite: true });
    expect(ok.isError).toBeFalsy();
  });
  it("edits only on a unique match", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ad-tools-"));
    mkdirSync(join(dir, "s"));
    writeFileSync(join(dir, "s", "f.txt"), "a b a");
    const r = await runTool("edit_file", { path: "s/f.txt", old_text: "a", new_text: "c" }, { cwd: dir, canWrite: true, commandPrefixes: [] });
    expect(r.content).toContain("2 times");
    const ok = await runTool("edit_file", { path: "s/f.txt", old_text: "b", new_text: "$&c" }, { cwd: dir, canWrite: true, commandPrefixes: [] });
    expect(ok.isError).toBeFalsy();
    const read = await runTool("read_file", { path: "s/f.txt" }, { cwd: dir, canWrite: false, commandPrefixes: [] });
    expect(read.content).toBe("1\ta $&c a");
  });
});

describe("shell chains", () => {
  it("splits at top-level separators only", () => {
    expect(splitChain("cd web; npm run build && npx vitest run")).toEqual(["cd web", "npm run build", "npx vitest run"]);
    expect(splitChain(`echo "a;b" ; echo 'c&&d'`)).toEqual([`echo "a;b"`, `echo 'c&&d'`]);
  });
});

describe("structured output", () => {
  it("reads JSON blocks whose strings contain code fences", () => {
    const fence = "```";
    const spec = `Do this:\n${fence}ts\nconst a = 1;\n${fence}\nthen stop.`;
    const plan = { reply: "ok", tasks: [{ title: "t", spec }] };
    const block = (o: unknown) => `${fence}json\n${JSON.stringify(o)}\n${fence}`;
    expect(lastJsonBlock(`Plan below.\n\n${block(plan)}`)).toEqual(plan);
    expect(lastJsonBlock(`${block({ a: 1 })}\nmore\n${block(plan)}`)).toEqual(plan);
    expect(lastJsonBlock(`Done.\n${block({ a: 3 })}`)).toEqual({ a: 3 });
    expect(lastJsonBlock("nothing here")).toBeUndefined();
    const wiki = [{ section: "setup", body: `Run:\n${fence}sh\nnpm start\n${fence}` }];
    expect(takeWikiFromSummary(`Added it.\n\n${block({ wiki })}`)).toEqual({ summary: "Added it.", wiki });
  });

  it("reads the last JSON block", () => {
    expect(lastJsonBlock("text\n```json\n{\"a\":1}\n```\nmore\n```json\n{\"a\":2}\n```")).toEqual({ a: 2 });
    expect(lastJsonBlock("no json")).toBeUndefined();
    const summary = "Added the alarm.\n\n```json\n{\"wiki\":[{\"section\":\"setup\",\"body\":\"Run it.\"}]}\n```";
    expect(takeWikiFromSummary(summary)).toEqual({ summary: "Added the alarm.", wiki: [{ section: "setup", body: "Run it." }] });
    expect(takeWikiFromSummary("No wiki here.")).toEqual({ summary: "No wiki here." });
    for (const name of ["overview", "architecture", "roadmap", "setup", "decisions", "releases", "Road map", "General"]) {
      expect(CLAUDE_WIKI_INSTRUCTIONS).toContain(name);
    }
  });
  it("normalizes plan slugs and drops empty tasks", () => {
    const p = normalizePlan({ reply: "r", tasks: [{ title: "Fix Login!", spec: "x" }, { slug: "fix-login", spec: "y" }, { title: "empty", spec: " " }] }, []);
    expect(p.tasks.map((t) => t.slug)).toEqual(["fix-login", "fix-login-2"]);
  });
  it("keeps the next road-map step only when the plan has tasks", () => {
    expect(normalizePlan({ reply: "r", tasks: [{ title: "a", spec: "x" }], next: "  Step 3: pinch  " }, []).next).toBe("Step 3: pinch");
    expect(normalizePlan({ reply: "r", tasks: [], next: "Step 3" }, []).next).toBeUndefined();
    expect(normalizePlan({ reply: "r", tasks: [{ title: "a", spec: "x" }], next: 42 }, []).next).toBeUndefined();
  });
  it("keeps at most three suggested replies, each with a label and a message", () => {
    expect(normalizeSuggestions(undefined)).toEqual([]);
    expect(normalizeSuggestions([{ message: "Retry the login task" }, null, "text", { label: "x", message: "" }])).toEqual([{ label: "Retry the login task", message: "Retry the login task" }]);
    const many = ["a", "b", "c", "d"].map((m) => ({ label: m.toUpperCase(), message: m }));
    expect(normalizeSuggestions([...many, many[0]]).map((s) => s.message)).toEqual(["a", "b", "c"]);
    expect(normalizeSuggestions([{ label: "L".repeat(80), message: "m" }])[0].label).toHaveLength(60);
  });
  it("keeps a task's after list as slugs, and the slug it was written with", () => {
    const p = normalizePlan({ reply: "r", tasks: [{ slug: "api", spec: "x" }, { slug: "Web UI", spec: "y", after: ["API", " "] }] }, ["api"]);
    expect(p.tasks.map((t) => [t.slug, t.key, t.after])).toEqual([["api-2", "api", []], ["web-ui", "web-ui", ["api"]]]);
  });
  it("drops the after link that would make tasks wait for each other", () => {
    const pair = dropCircularAfter(new Map([[1, [2]], [2, [1]]]));
    expect([...pair.after]).toEqual([[1, [2]]]);
    expect(pair.dropped).toEqual([[2, 1]]);
    const ring = dropCircularAfter(new Map([[1, [2]], [2, [3]], [3, [1, 9]]]));
    expect([...ring.after]).toEqual([[1, [2]], [2, [3]], [3, [9]]]);
    expect(ring.dropped).toEqual([[3, 1]]);
    expect(dropCircularAfter(new Map([[2, [1]], [3, [1, 2]]])).dropped).toEqual([]);
  });
  it("finds the first task a task waits for", () => {
    const all = new Map([[1, { id: 1, status: "merged" }], [2, { id: 2, status: "approved" }], [3, { id: 3, status: "failed" }]]);
    expect(unmergedDependency([1, 2, 3], (id) => all.get(id))?.id).toBe(2);
    expect(unmergedDependency([1, 99], (id) => all.get(id))).toBeUndefined();
    expect(unmergedDependency([], (id) => all.get(id))).toBeUndefined();
  });
});

describe("crypto", () => {
  it("round-trips secrets and passwords", () => {
    const dir = mkdtempSync(join(tmpdir(), "ad-key-"));
    const v = new Vault(join(dir, "master.key"), undefined);
    const blob = v.encrypt("secret-value");
    expect(blob).not.toContain("secret");
    expect(new Vault(join(dir, "master.key"), undefined).decrypt(blob)).toBe("secret-value");
    const h = hashPassword("pw123456");
    expect(verifyPassword("pw123456", h)).toBe(true);
    expect(verifyPassword("wrong", h)).toBe(false);
  });
});

describe("running programs on Windows", () => {
  it("starts git and gh directly (a shell cuts a multi-line commit message), but .cmd shims through the shell", () => {
    expect(needsShell("git", true)).toBe(false);
    expect(needsShell("gh", true)).toBe(false);
    expect(needsShell("powershell.exe", true)).toBe(false);
    expect(needsShell("npm", true)).toBe(true);
    expect(needsShell("claude", true)).toBe(true);
    expect(needsShell("git", false)).toBe(false);
    expect(needsShell("npm", false)).toBe(false);
  });
});
