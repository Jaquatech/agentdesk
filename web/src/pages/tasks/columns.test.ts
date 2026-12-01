import { describe, expect, it } from "vitest";
import { columnFor, newestFirst, stepState, type BoardTask } from "./columns.ts";

const task = (status: string, extra: Partial<BoardTask> = {}) => ({ status, worktree: "", ...extra }) as BoardTask;

describe("columnFor", () => {
  it("puts each working status in its column", () => {
    expect(columnFor(task("queued"))).toBe("queued");
    expect(columnFor(task("building"))).toBe("building");
    expect(columnFor(task("verifying"))).toBe("checks");
    expect(columnFor(task("reviewing"))).toBe("review");
    expect(columnFor(task("needs_attention"))).toBe("attention");
    expect(columnFor(task("approved"))).toBe("ready");
  });
  it("sends everything that waits for the user to Needs you", () => {
    for (const s of ["proposed", "failed", "interrupted"]) expect(columnFor(task(s))).toBe("attention");
    expect(columnFor(task("cancelled", { worktree: "/w" }))).toBe("attention");
  });
  it("leaves merged and discarded tasks off the board", () => {
    expect(columnFor(task("merged"))).toBeNull();
    expect(columnFor(task("cancelled"))).toBeNull();
  });
});

describe("stepState", () => {
  it("shows a task that failed checks in round 2", () => {
    const t = task("needs_attention", { error: "exit 1", feedback: "## Verify failed\nexit 1" });
    expect(columnFor(t)).toBe("attention");
    expect(stepState(t)).toEqual(["on", "fail", "off", "off"]);
  });
  it("marks the review when the reviewer still wants changes", () => {
    expect(stepState(task("needs_attention", { error: "Reviewer still asks for changes after the last round" }))).toEqual(["on", "on", "fail", "off"]);
  });
  it("follows a task through the pipeline", () => {
    expect(stepState(task("building"))).toEqual(["on", "off", "off", "off"]);
    expect(stepState(task("verifying"))).toEqual(["on", "on", "off", "off"]);
    expect(stepState(task("approved"))).toEqual(["on", "on", "on", "off"]);
    expect(stepState(task("queued"))).toEqual(["off", "off", "off", "off"]);
  });
  it("marks where a stopped task stopped (the board card and the side panel use this one rule)", () => {
    expect(stepState(task("cancelled", { worktree: "/w" }))).toEqual(["fail", "off", "off", "off"]);
    expect(stepState(task("interrupted", { commit_sha: "abc" }))).toEqual(["on", "fail", "off", "off"]);
  });
});

describe("newestFirst", () => {
  it("sorts by updated_at descending, mixing stored and ISO times, then by id", () => {
    const t = (id: number, updated_at: string) => ({ id, updated_at });
    const out = newestFirst([t(1, "2026-11-01 10:00:00"), t(2, "2026-11-03T08:00:00.000Z"), t(3, "2026-11-03 08:00:00"), t(4, "2026-11-02 09:00:00")]);
    expect(out.map((x) => x.id)).toEqual([3, 2, 4, 1]);
  });
});
