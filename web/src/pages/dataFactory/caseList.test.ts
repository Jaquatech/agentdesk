import { describe, expect, it } from "vitest";
import { addCases, casesLine, casesUrl, hasMoreCases } from "./caseList.ts";

describe("caseList", () => {
  it("words the count line", () => {
    expect(casesLine(20, 250)).toBe("Showing 20 of 250 cases.");
  });
  it("offers more only while some are left", () => {
    expect(hasMoreCases(20, 250)).toBe(true);
    expect(hasMoreCases(250, 250)).toBe(false);
    expect(hasMoreCases(0, 0)).toBe(false);
  });
  it("asks for 20 first, then 100 from the offset", () => {
    expect(casesUrl(7, 0)).toBe("/api/dataset-versions/7/cases?limit=20&offset=0");
    expect(casesUrl(7, 20)).toBe("/api/dataset-versions/7/cases?limit=100&offset=20");
  });
  it("does not add a position twice", () => {
    expect(addCases([{ position: 0 }, { position: 1 }], [{ position: 1 }, { position: 2 }]).map((c) => c.position)).toEqual([0, 1, 2]);
  });
});
