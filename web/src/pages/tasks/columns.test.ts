import { describe, expect, it } from "vitest";
import { columnFor, stepState, type BoardTask } from "./columns.ts";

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
});
