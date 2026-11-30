import { describe, expect, it } from "vitest";
import { kindWords, projectSprint } from "./model.ts";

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
