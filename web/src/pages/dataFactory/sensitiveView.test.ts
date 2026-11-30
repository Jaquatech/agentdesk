import { describe, expect, it } from "vitest";
import { likelyMissedNames, splitMarks, toneFor } from "./sensitiveView.ts";

describe("splitMarks", () => {
  it("marks one needle in the middle", () => {
    expect(splitMarks("Mail anna@x.com now", ["anna@x.com"])).toEqual([
      { text: "Mail ", mark: false }, { text: "anna@x.com", mark: true }, { text: " now", mark: false },
    ]);
  });
  it("marks overlapping needles once, longest first", () => {
    expect(splitMarks("Matti Korhonen", ["Matti", "Matti Korhonen"])).toEqual([{ text: "Matti Korhonen", mark: true }]);
  });
  it("gives one unmarked segment without needles", () => {
    expect(splitMarks("hello", [])).toEqual([{ text: "hello", mark: false }]);
    expect(splitMarks("hello", [""])).toEqual([{ text: "hello", mark: false }]);
  });
  it("is case-insensitive and keeps the original text", () => {
    expect(splitMarks("ANNA", ["anna"])).toEqual([{ text: "ANNA", mark: true }]);
  });
  it("marks Person_10 whole when Person_1 is also a needle", () => {
    expect(splitMarks("Hi Person_10", ["Person_1", "Person_10"])).toEqual([
      { text: "Hi ", mark: false }, { text: "Person_10", mark: true },
    ]);
  });
});

describe("likelyMissedNames", () => {
  it("finds surnames after a person placeholder, in order, unique", () => {
    expect(likelyMissedNames(["Hi Person_1 Korhonen and Person_2 Äijälä.", "Person_1 Korhonen"], [])).toEqual(["Korhonen", "Äijälä"]);
  });
  it("skips known names, case-insensitive", () => {
    expect(likelyMissedNames(["Hi Person_1 Korhonen and Person_2 Äijälä."], ["korhonen"])).toEqual(["Äijälä"]);
  });
  it("ignores lower-case words", () => {
    expect(likelyMissedNames(["Person_1 and"], [])).toEqual([]);
  });
});

describe("toneFor", () => {
  it("maps kinds and falls back to neutral", () => {
    expect(toneFor("email")).toBe("info");
    expect(toneFor("card")).toBe("alert");
    expect(toneFor("business_id")).toBe("violet");
    expect(toneFor("custom:Order")).toBe("neutral");
    expect(toneFor("toString")).toBe("neutral");
  });
});
