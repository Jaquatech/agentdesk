import { describe, expect, it } from "vitest";
import { avatarLook } from "./avatar";

describe("avatarLook", () => {
  it("is stable across calls", () => {
    expect(avatarLook("Osku", 1)).toEqual(avatarLook("Osku", 1));
  });
  it("gives different names different shirts", () => {
    const sample: [string, number][] = [["Osku", 1], ["Nova", 2], ["Orbit", 3], ["Comet", 4], ["Sentinel", 5], ["Aino", 6], ["Tuuli", 8], ["Kaisa", 10], ["Pilvi", 11], ["Sofia", 15]];
    const shirts = new Set(sample.map(([n, id]) => avatarLook(n, id).shirt));
    expect(shirts.size).toBeGreaterThanOrEqual(8);
  });
  it("lets appearance override the shirt only", () => {
    const base = avatarLook("Osku", 1);
    const l = avatarLook("Osku", 1, '{"shirt":"#000000"}');
    expect(l.shirt).toBe("#000000");
    expect(l.hair).toBe(base.hair);
    expect(l.skin).toBe(base.skin);
  });
  it("ignores broken appearance text", () => {
    expect(avatarLook("Osku", 1, "not json")).toEqual(avatarLook("Osku", 1));
  });
});
