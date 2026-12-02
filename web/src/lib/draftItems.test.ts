import { describe, expect, it } from "vitest";
import { acceptanceLines, CHANGE_DRAFT_TEXT, draftState, newestDraftId, withChangeText } from "./draftItems.ts";

const item = { title: "A", story: "s", acceptance: "", assumed: [] };

describe("draft items", () => {
  it("finds the newest message with a draft", () => {
    expect(newestDraftId([])).toBe(0);
    expect(newestDraftId([{ id: 3, plan: {} }, { id: 5, plan: { draft_items: [item] } }, { id: 9, plan: { draft_items: [] } }, { id: 7, plan: { draft_items: [item], confirmed: true } }])).toBe(7);
  });

  it("tells open, created and replaced drafts apart", () => {
    expect(draftState({ draft_items: [item] }, 5, 5)).toBe("open");
    expect(draftState({ draft_items: [item] }, 4, 5)).toBe("replaced");
    expect(draftState({ draft_items: [item], confirmed: true }, 4, 5)).toBe("created");
  });

  it("puts the change text under what is typed, once", () => {
    expect(withChangeText("")).toBe(CHANGE_DRAFT_TEXT);
    expect(withChangeText("Also add tests.")).toBe(`Also add tests.\n${CHANGE_DRAFT_TEXT}`);
    expect(withChangeText("Change the draft: ")).toBe("Change the draft: ");
  });

  it("drops list markers from acceptance lines", () => {
    expect(acceptanceLines("- [ ] It works\n- [x] Done\n* plain\n1. numbered\n\nbare")).toEqual(["It works", "Done", "plain", "numbered", "bare"]);
  });
});
