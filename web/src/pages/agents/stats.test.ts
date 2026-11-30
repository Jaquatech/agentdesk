import { describe, expect, it } from "vitest";
import { agentStats, firstRoundShare } from "./stats.ts";

const t = (round: number, status = "merged") => ({ worker_id: 1, reviewer_id: 2, status, round });

describe("firstRoundShare", () => {
  it("is null with no tasks", () => expect(firstRoundShare([])).toBeNull());
  it("is null with two tasks", () => expect(firstRoundShare([t(0), t(0)])).toBeNull());
  it("is the share approved in round 1 with five tasks", () => expect(firstRoundShare([t(0), t(0), t(0), t(1), t(2)])).toBe(0.6));
  it("ignores tasks that were not reviewed", () => expect(firstRoundShare([t(0), t(0), t(0, "building"), t(1, "failed")])).toBeNull());
});

describe("agentStats", () => {
  it("counts merged tasks of a developer", () => {
    expect(agentStats([t(0), t(0), t(0), t(1, "building")], { id: 1, role: "worker" })).toEqual({ done: 3, share: 1 });
  });
  it("has no share for a reviewer", () => {
    expect(agentStats([t(0)], { id: 2, role: "reviewer" })).toEqual({ done: 1, share: null });
  });
});
