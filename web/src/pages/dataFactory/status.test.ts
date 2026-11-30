import { describe, expect, it } from "vitest";
import { stepStatus, type FlowData } from "./status.ts";

const empty: FlowData = { datasets: [], models: 0, runs: [], judged: false, votes: null };

describe("stepStatus", () => {
  it("says where to start when nothing is imported", () => {
    const s = stepStatus(empty);
    expect(s.import).toEqual({ text: "Start here", tone: "attention" });
    for (const id of ["datasets", "models", "runs", "judge", "review", "reports", "rules"] as const) expect(s[id].tone).toBe("neutral");
  });
  it("asks for approval", () => {
    const s = stepStatus({ ...empty, datasets: [{ approved_at: null }, { approved_at: "2026-01-01" }] });
    expect(s.datasets).toEqual({ text: "1 waits for you", tone: "attention" });
    expect(stepStatus({ ...empty, datasets: [{ approved_at: null }, { approved_at: null }] }).datasets.text).toBe("2 wait for you");
  });
  it("shows a running run as live", () => {
    expect(stepStatus({ ...empty, runs: [{ id: 4, status: "running" }] }).runs).toEqual({ text: "Run 4 running", tone: "live" });
  });
  it("counts votes and flags an unjudged run", () => {
    const s = stepStatus({ ...empty, runs: [{ id: 1, status: "done" }], votes: { voted: 38, total: 120 } });
    expect(s.review.text).toBe("38 of 120");
    expect(s.judge).toEqual({ text: "Not judged yet", tone: "attention" });
    expect(s.reports.text).toBe("Ready");
  });
});
