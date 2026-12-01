import { describe, it, expect } from "vitest";
import { groupsByTab, stoppedTasks, stoppedText, type Overview, type Pi, type Sprint } from "./model.ts";

const pi = (id: number, status: Pi["status"] = "active") => ({ id, name: `PI ${id}`, goal: "", status, usage: null }) satisfies Pi;
const sprint = (number: number, status: Sprint["status"], pi_id: number | null, released_at: string | null = null) => ({ id: number, number, status, pi_id, released_at }) as Sprint;
const overview = (pis: Pi[], sprints: Sprint[]) => ({ pis, sprints }) as Overview;
const numbers = (groups: { sprints: Sprint[] }[]) => groups.map((g) => g.sprints.map((s) => s.number));

describe("groupsByTab", () => {
  it("puts a PI with only planned sprints under Coming", () => {
    const tabs = groupsByTab(overview([pi(1)], [sprint(1, "planning", 1)]));
    expect(numbers(tabs.coming)).toEqual([[1]]);
    expect(tabs.current).toEqual([]);
    expect(tabs.releases).toEqual([]);
  });

  it("puts a PI with a running sprint under Current; its released sprints are in the Releases list", () => {
    const tabs = groupsByTab(overview([pi(1)], [sprint(1, "released", 1, "2026-11-01 10:00:00"), sprint(2, "released", 1, "2026-11-02 10:00:00"), sprint(3, "active", 1)]));
    expect(numbers(tabs.current)).toEqual([[1, 2, 3]]);
    expect(tabs.releases.map((s) => s.number)).toEqual([2, 1]);
    expect(tabs.coming).toEqual([]);
  });

  it("lists releases of all PIs in one list, newest release first, then the higher sprint number", () => {
    const tabs = groupsByTab(overview([pi(1, "closed"), pi(2)], [
      sprint(1, "released", 1, "2026-11-01 10:00:00"),
      sprint(2, "released", 2, "2026-11-03 08:00:00"),
      sprint(3, "released", 2, "2026-11-03 08:00:00"),
      sprint(4, "released", null, "2026-11-02T09:00:00.000Z"),
      sprint(5, "released", 1, null),
    ]));
    expect(tabs.releases.map((s) => s.number)).toEqual([3, 2, 4, 1, 5]);
  });

  it("shows a closed PI only under Releases", () => {
    const tabs = groupsByTab(overview([pi(1, "closed")], [sprint(1, "released", 1)]));
    expect(tabs.current).toEqual([]);
    expect(tabs.coming).toEqual([]);
    expect(tabs.releases.map((s) => s.number)).toEqual([1]);
  });

  it("groups sprints without a PI, or with an unknown PI, in a group with no PI", () => {
    const tabs = groupsByTab(overview([], [sprint(1, "planning", null), sprint(2, "active", 99), sprint(3, "released", null)]));
    expect(tabs.coming.map((g) => g.pi)).toEqual([null]);
    expect(numbers(tabs.coming)).toEqual([[1]]);
    expect(numbers(tabs.current)).toEqual([[2]]);
    expect(tabs.releases.map((s) => s.number)).toEqual([3]);
  });
});

describe("stoppedTasks", () => {
  const t = (...status: string[]) => status.map((s) => ({ status: s }));
  it("counts tasks that are not merged once none is working", () => {
    expect(stoppedTasks(t("cancelled"))).toBe(1);
    expect(stoppedTasks(t("merged", "failed", "needs_attention", "cancelled"))).toBe(3);
  });
  it("is 0 while a task works, when all merged, or without tasks", () => {
    expect(stoppedTasks(t("cancelled", "building"))).toBe(0);
    expect(stoppedTasks(t("merged", "merged"))).toBe(0);
    expect(stoppedTasks([])).toBe(0);
  });
  it("words one and many", () => {
    expect(stoppedText(1)).toBe("1 stopped task. Retry it, or close the sprint.");
    expect(stoppedText(2)).toBe("2 stopped tasks. Retry them, or close the sprint.");
  });
});
