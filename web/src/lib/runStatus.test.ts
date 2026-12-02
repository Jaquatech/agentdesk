import { describe, expect, it } from "vitest";
import { activityText, formatDuration, latestMessage, latestTool, mergeEntries, runLabels, runStatus, updatedAgo, type Entry } from "./runStatus.ts";

const START = "2026-12-01 18:58:00";
const startMs = Date.parse("2026-12-01T18:58:00Z");
const name = (id: number | null) => (id === 1 ? "Orbit" : "–");

describe("run status", () => {
  it("picks the newest message with text and the newest tool call", () => {
    const entries: Entry[] = [
      { t: 1, kind: "model", text: "First" },
      { t: 2, kind: "tool", tool: "read_file", input: { path: "src/a.ts" } },
      { t: 3, kind: "tool", tool: "result", output: "ok" },
      { t: 4, kind: "model", text: "Second" },
      { t: 5, kind: "tool", tool: "run_command", input: { command: "npm test" } },
      { t: 6, kind: "tool", tool: "result", output: "ok" },
      { t: 7, kind: "model", text: "  " },
    ];
    expect(latestMessage(entries)).toBe("Second");
    expect(latestTool(entries)).toBe("$ npm test");
    expect(latestMessage([])).toBeNull();
    expect(latestTool([{ t: 1, kind: "tool", tool: "finish" }])).toBeNull();
  });

  it("formats durations and the time since the newest entry", () => {
    expect(formatDuration(30_000)).toBe("less than a minute");
    expect(formatDuration(60_000)).toBe("1 min");
    expect(formatDuration(65 * 60_000)).toBe("1 h 5 min");
    expect(formatDuration(120 * 60_000)).toBe("2 h");
    const entries: Entry[] = [{ t: 1000, kind: "model", text: "a" }, { t: 90_000, kind: "tool", tool: "x" }];
    expect(updatedAgo(entries, START, startMs + 90_000 + 125_000)).toBe(125_000);
    expect(updatedAgo([], START, startMs)).toBeNull();
  });

  it("numbers attempts per round and kind, oldest first", () => {
    const labels = runLabels([
      { id: 5, kind: "build", round: 0 }, { id: 6, kind: "checks", round: 0 }, { id: 7, kind: "build", round: 0 },
      { id: 8, kind: "review", round: 0 }, { id: 9, kind: "build", round: 1 },
    ]);
    expect(labels.get(5)).toBe("Build, attempt 1");
    expect(labels.get(7)).toBe("Build, attempt 2");
    expect(labels.get(6)).toBe("Checks");
    expect(labels.get(8)).toBe("Review");
    expect(labels.get(9)).toBe("Build");
  });

  it("merges a fetched transcript with live steps without doubling", () => {
    const fetched: Entry[] = [{ t: 1, kind: "model" }, { t: 5, kind: "tool" }];
    const live: Entry[] = [{ t: 5, kind: "tool" }, { t: 8, kind: "model" }];
    expect(mergeEntries(fetched, live).map((e) => e.t)).toEqual([1, 5, 8]);
  });

  it("has no status when nothing is available, and says so after 10 seconds of nothing", () => {
    const base = { phase: null, runs: [], entries: [], now: startMs, agentName: name };
    expect(runStatus({ ...base, quietSince: null })).toBeNull();
    expect(runStatus({ ...base, quietSince: startMs - 5_000 })).toBeNull();
    expect(runStatus({ ...base, quietSince: startMs - 10_000 })?.stalled).toBe(true);
  });

  it("describes a running run", () => {
    const runs = [{ id: 3, kind: "build", round: 0, status: "done", started_at: START, agent_id: 1 }, { id: 4, kind: "build", round: 0, status: "running", started_at: START, agent_id: 1 }];
    const now = startMs + 70_000;
    const waiting = runStatus({ phase: { text: "Building", since: now - 61_000 }, runs, entries: [], now, quietSince: null, agentName: name });
    expect(waiting?.phase).toEqual({ text: "Building", for: "1 min" });
    expect(waiting?.run).toMatchObject({ agent: "Orbit", label: "Build, attempt 2", message: null, tool: null, updated: null });
    const s = runStatus({ phase: null, runs, entries: [{ t: 10_000, kind: "model", text: "Working" }, { t: 20_000, kind: "tool", tool: "read_file", input: { path: "a.ts" } }], now, quietSince: null, agentName: name });
    expect(s?.run).toMatchObject({ message: "Working", tool: "Read a.ts", updated: "less than a minute" });
    expect(s?.stalled).toBe(false);
  });

  it("says what a running run is doing", () => {
    const head: Entry[] = [{ t: 0, kind: "instructions", text: "i" }, { t: 1, kind: "prompt", text: "p" }];
    expect(activityText([])).toBe("Starting, waiting for the model");
    expect(activityText(head)).toBe("Starting, waiting for the model");
    // A tool call and no model text: never "waiting for the first answer".
    const tool = activityText([...head, { t: 2, kind: "tool", tool: "read_file", input: { path: "a.ts" } }]);
    expect(tool).toBe("Working");
    expect(tool.toLowerCase()).not.toContain("first answer");
    expect(activityText([...head, { t: 2, kind: "thinking", text: "hm" }])).toBe("Thinking");
    expect(activityText([...head, { t: 2, kind: "tool", tool: "read_file" }, { t: 3, kind: "tool", tool: "result", output: "x" }])).toBe("Working");
    expect(activityText([...head, { t: 2, kind: "model", text: "Done reading" }])).toBe("Writing an answer");
    expect(activityText([...head, { t: 2, kind: "tool", tool: "read_file" }, { t: 3, kind: "model", text: "ok" }])).toBe("Writing an answer");
    expect(activityText([...head, { t: 2, kind: "model", text: " " }])).toBe("Starting, waiting for the model");
    expect(activityText([...head, { t: 2, kind: "tool", tool: "read_file" }, { t: 3, kind: "tool", tool: "finish" }])).toBe("Working");
  });
});
