import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { catchUpWithBase } from "../src/orchestrator/git.ts";

const run = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", ...args], { cwd, encoding: "utf8" }).trim();

function repoWithTaskBranch() {
  const repo = mkdtempSync(join(tmpdir(), "ad-catchup-"));
  run(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "a.txt"), "1");
  run(repo, "add", ".");
  run(repo, "commit", "-q", "-m", "one");
  const wt = join(repo, "..", `${basename(repo)}-wt`);
  run(repo, "worktree", "add", "-q", "-b", "task/x", wt, "main");
  // Newer work reaches main after the task branch was made.
  writeFileSync(join(repo, "b.txt"), "2");
  run(repo, "add", ".");
  run(repo, "commit", "-q", "-m", "two");
  writeFileSync(join(repo, "c.txt"), "3");
  run(repo, "add", ".");
  run(repo, "commit", "-q", "-m", "three");
  return { repo, wt };
}

describe("catchUpWithBase", () => {
  it("moves a task branch with no commits of its own to the base", async () => {
    const { repo, wt } = repoWithTaskBranch();
    expect(await catchUpWithBase(wt, "main")).toBe(2);
    expect(run(wt, "rev-parse", "HEAD")).toBe(run(repo, "rev-parse", "main"));
    expect(await catchUpWithBase(wt, "main")).toBe(0); // already current
  });

  it("leaves a branch with its own commits alone", async () => {
    const { wt } = repoWithTaskBranch();
    writeFileSync(join(wt, "mine.txt"), "x");
    run(wt, "add", ".");
    run(wt, "commit", "-q", "-m", "task work");
    const before = run(wt, "rev-parse", "HEAD");
    expect(await catchUpWithBase(wt, "main")).toBe(0);
    expect(run(wt, "rev-parse", "HEAD")).toBe(before);
  });

  it("leaves a branch with uncommitted changes alone", async () => {
    const { wt } = repoWithTaskBranch();
    writeFileSync(join(wt, "draft.txt"), "x");
    const before = run(wt, "rev-parse", "HEAD");
    expect(await catchUpWithBase(wt, "main")).toBe(0);
    expect(run(wt, "rev-parse", "HEAD")).toBe(before);
  });

  it("does nothing when the base does not exist", async () => {
    const { wt } = repoWithTaskBranch();
    expect(await catchUpWithBase(wt, "origin/main")).toBe(0);
  });
});
