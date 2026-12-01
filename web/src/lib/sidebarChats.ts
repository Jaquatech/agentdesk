export const SIDEBAR_CHATS = 5;

/** Chats (newest first) shown under a project: the first 5, plus the open chat when it is older. All when expanded. */
export function visibleChats<T extends { id: number }>(chats: T[], activeId: number | undefined, expanded: boolean): { shown: T[]; hasMore: boolean } {
  if (chats.length <= SIDEBAR_CHATS) return { shown: chats, hasMore: false };
  if (expanded) return { shown: chats, hasMore: true };
  return { shown: chats.filter((c, i) => i < SIDEBAR_CHATS || c.id === activeId), hasMore: true };
}
