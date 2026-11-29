import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { baseRef, comparisonRef, createSprintBranch, ensureWorktree, type ProjectRow } from "../src/orchestrator/git.ts";

const run = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", ...args], { cwd, encoding: "utf8" }).trim();

const commit = (repo: string, name: string) => {
  writeFileSync(join(repo, name), name);
  run(repo, "add", name);
  run(repo, "commit", "-q", "-m", name);
};

function setup() {
  const root = mkdtempSync(join(tmpdir(), "ad-baseref-"));
  run(root, "init", "-q", "--bare", "-b", "main", "remote.git");
  run(root, "clone", "-q", join(root, "remote.git"), "repo");
  const repo = join(root, "repo");
  run(repo, "checkout", "-q", "-B", "main");
  commit(repo, "one");
  run(repo, "push", "-q", "origin", "main");
  const p = { id: 3, path: repo, base_branch: "main", source: "local" } as ProjectRow;
  /** A second clone that pushes to origin, so origin/main moves without the local one. */
  const pushFromElsewhere = (name: string) => {
    const other = join(root, `other-${name}`);
    run(root, "clone", "-q", join(root, "remote.git"), other);
    commit(other, name);
    run(other, "push", "-q", "origin", "main");
    run(repo, "fetch", "-q", "origin");
  };
  return { root, repo, p, pushFromElsewhere };
}

describe("baseRef", () => {
  it("is the base branch when there is no remote", async () => {
    const root = mkdtempSync(join(tmpdir(), "ad-baseref-none-"));
    run(root, "init", "-q", "-b", "main", "repo");
    const repo = join(root, "repo");
    commit(repo, "one");
    expect(await baseRef({ id: 1, path: repo, base_branch: "main", source: "local" } as ProjectRow)).toEqual({ ref: "main", diverged: false });
  });

  it("uses local main when it is ahead, origin/main for a non-local source", async () => {
    const { repo, p } = setup();
    commit(repo, "local");
    expect(await baseRef(p)).toEqual({ ref: "main", diverged: false });
    expect(await baseRef({ ...p, source: "github" })).toEqual({ ref: "origin/main", diverged: false });
  });

  it("uses origin/main when local is only behind", async () => {
    const { p, pushFromElsewhere } = setup();
    pushFromElsewhere("remote");
    expect(await baseRef(p)).toEqual({ ref: "origin/main", diverged: false });
  });

  it("uses local main and reports divergence when both moved", async () => {
    const { repo, p, pushFromElsewhere } = setup();
    commit(repo, "local");
    pushFromElsewhere("remote");
    expect(await baseRef(p)).toEqual({ ref: "main", diverged: true });
  });

  it("ensureWorktree starts a task from local main when it is ahead of origin", async () => {
    const { root, repo, p } = setup();
    commit(repo, "local");
    const { wt } = await ensureWorktree(p, join(root, "wt"), "t1");
    expect(run(wt, "rev-parse", "HEAD")).toBe(run(repo, "rev-parse", "main"));
  });

  it("createSprintBranch starts from local main when it is ahead of origin", async () => {
    const { repo, p } = setup();
    commit(repo, "local");
    await createSprintBranch(p, "sprint/1");
    expect(run(repo, "rev-parse", "sprint/1")).toBe(run(repo, "rev-parse", "main"));
  });
});

describe("comparisonRef", () => {
  it("keeps comparing with the base the branch was made from", async () => {
    const { root, repo, p, pushFromElsewhere } = setup();
    pushFromElsewhere("remote");
    const { wt } = await ensureWorktree(p, join(root, "wt"), "t2");
    expect(run(wt, "rev-parse", "HEAD")).toBe(run(repo, "rev-parse", "origin/main"));
    commit(wt, "mine");
    commit(repo, "local");

    const ref = await comparisonRef(p, wt);
    expect(ref).toBe("origin/main");
    const stat = run(wt, "diff", "--stat", `${ref}...HEAD`);
    expect(stat).toContain("mine");
    expect(stat).not.toContain("local");
    expect(stat).not.toContain("remote");
  });
});
