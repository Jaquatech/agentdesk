import { describe, expect, it } from "vitest";
import type { TaskStatus } from "../../api.ts";
import { firstPassRate, greeting, needsYou, sprintSplit } from "./model.ts";

const t = (id: number, status: string, round = 0) => ({ id, title: `T${id}`, status: status as TaskStatus, round });

describe("home model", () => {
  it("greets by the hour", () => {
    expect(greeting(5)).toBe("Good morning");
    expect(greeting(13)).toBe("Good afternoon");
    expect(greeting(20)).toBe("Good evening");
  });

  it("lists approvals first, then attention, then ready", () => {
    const list = needsYou([{ id: 9, request: "npm i", agent: "Orbit" }], [t(1, "approved"), t(2, "failed"), t(3, "needs_attention")]);
    expect(list.map((i) => [i.kind, i.id])).toEqual([["approval", 9], ["attention", 2], ["attention", 3], ["ready", 1]]);
  });

  it("leaves proposed tasks out and lists an approved one once", () => {
    const list = needsYou([], [t(1, "proposed"), t(2, "approved"), t(2, "approved")]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "ready", id: 2 });
  });

  it("splits a sprint", () => {
    const tasks = ["merged", "merged", "merged", "building", "reviewing", "failed", "queued", "queued"].map((s, i) => t(i, s));
    expect(sprintSplit(tasks)).toEqual({ merged: 3, building: 2, attention: 1, queued: 2 });
  });

  it("first pass rate is null without finished tasks", () => {
    expect(firstPassRate([])).toBeNull();
    expect(firstPassRate([t(1, "merged", 0), t(2, "merged", 2), t(3, "building", 0)])).toBe(0.5);
  });
});
