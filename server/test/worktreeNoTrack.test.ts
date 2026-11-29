import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ensureWorktree, type ProjectRow } from "../src/orchestrator/git.ts";

const run = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", ...args], { cwd, encoding: "utf8" }).trim();

describe("ensureWorktree", () => {
  it("starts task branches from origin without tracking it, so parallel starts do not race for .git/config", async () => {
    const root = mkdtempSync(join(tmpdir(), "ad-notrack-"));
    run(root, "init", "-q", "--bare", "-b", "main", "remote.git");
    run(root, "clone", "-q", join(root, "remote.git"), "repo");
    const repo = join(root, "repo");
    run(repo, "commit", "-q", "--allow-empty", "-m", "one");
    run(repo, "push", "-q", "origin", "HEAD:main");
    const p = { id: 7, path: repo, base_branch: "main", source: "github" } as ProjectRow;
    const config = readFileSync(join(repo, ".git", "config"), "utf8");

    const slugs = ["a", "b", "c", "d", "e", "f"];
    const made = await Promise.all(slugs.map((s) => ensureWorktree(p, join(root, "wt"), s)));

    expect(made.map((m) => m.branch)).toEqual(slugs.map((s) => `task/${s}`));
    expect(readFileSync(join(repo, ".git", "config"), "utf8")).toBe(config);
    for (const s of slugs) {
      expect(() => run(repo, "config", "--get", `branch.task/${s}.merge`)).toThrow();
      expect(run(join(root, "wt", `7-${s}`), "rev-parse", "HEAD")).toBe(run(repo, "rev-parse", "origin/main"));
    }
  });
});
