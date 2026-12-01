import { describe, expect, it } from "vitest";
import { visibleChats } from "./sidebarChats.ts";

const chats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));

describe("visibleChats", () => {
  it("shows all and no button for 5 or fewer", () => {
    expect(visibleChats(chats(5), undefined, false)).toEqual({ shown: chats(5), hasMore: false });
    expect(visibleChats(chats(2), 9, false).hasMore).toBe(false);
  });
  it("shows 5 when there are more", () => {
    const r = visibleChats(chats(8), 2, false);
    expect(r.shown.map((c) => c.id)).toEqual([1, 2, 3, 4, 5]);
    expect(r.hasMore).toBe(true);
  });
  it("keeps an older open chat visible", () => {
    expect(visibleChats(chats(8), 7, false).shown.map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 7]);
  });
  it("shows all when expanded", () => {
    const r = visibleChats(chats(8), undefined, true);
    expect(r.shown).toHaveLength(8);
    expect(r.hasMore).toBe(true);
  });
});
