import { describe, it, expect } from "vitest";
import { parseBox } from "./taskList.tsx";

describe("parseBox", () => {
  it("reads an unticked and a ticked marker and drops it from the text", () => {
    expect(parseBox("[ ] Shows the total")).toEqual({ checked: false, rest: "Shows the total" });
    expect(parseBox("[x] Done already")).toEqual({ checked: true, rest: "Done already" });
    expect(parseBox("[X] Done already")).toEqual({ checked: true, rest: "Done already" });
  });
  it("leaves other text alone", () => {
    expect(parseBox("Plain text")).toBeNull();
    expect(parseBox("[link](x) text")).toBeNull();
    expect(parseBox("[ ]nospace")).toBeNull();
  });
});
