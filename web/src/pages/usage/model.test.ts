import { describe, expect, it } from "vitest";
import { kindWords, limitLines, limitValue, projectSprint } from "./model.ts";

const bar = (spent: number, limit: number) => ({ spent, limit, over: false, warn: false });

describe("limitLines", () => {
  it("is as before without a project", () => {
    const l = limitLines({ day: bar(1, 10), sprint: bar(2, 20), sprint_info: { number: 3 } }, false);
    expect(l.map((x) => x.label)).toEqual(["Today", "Sprint 3"]);
  });
  it("puts the project first, with no bar when it has no limit", () => {
    const l = limitLines({ day: bar(1, 10), project_day: null, sprint: null, sprint_info: null }, true);
    expect(l.map((x) => x.label)).toEqual(["This project today", "All projects today"]);
    expect(l[0].bar).toBeNull();
  });
  it("shows the project bar when it has a limit", () => {
    const l = limitLines({ day: bar(1, 0), project_day: bar(4, 5), sprint: bar(2, 20), sprint_info: { number: 1 } }, true);
    expect(l.map((x) => x.label)).toEqual(["This project today", "All projects today", "Sprint 1"]);
    expect(l[0].bar?.limit).toBe(5);
  });
});

describe("limitValue", () => {
  it("maps empty to null and keeps zero", () => {
    expect(limitValue("")).toBeNull();
    expect(limitValue(undefined)).toBeNull();
    expect(limitValue("0")).toBe(0);
    expect(limitValue("5")).toBe(5);
    expect(limitValue(7.5)).toBe(7.5);
    expect(limitValue("-1")).toBeNull();
  });
});

describe("projectSprint", () => {
  it("scales the spend to the whole sprint", () => expect(projectSprint(61.2, 4, 10)).toBe(153));
  it("is null before a full day or without a length", () => {
    expect(projectSprint(5, 0, 10)).toBeNull();
    expect(projectSprint(5, 3, 0)).toBeNull();
  });
});

describe("kindWords", () => {
  it("uses plain words", () => expect(kindWords("build,review,eval")).toBe("building, reviews, Data factory"));
  it("keeps unknown kinds and handles empty", () => {
    expect(kindWords("judge,rollup")).toBe("judge, summaries");
    expect(kindWords("")).toBe("");
  });
});
