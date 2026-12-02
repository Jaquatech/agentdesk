import { withSuggestion } from "./chatDraft.ts";

/** A backlog item the product manager proposed, waiting on the reply that carries it (see `Scrum.confirmItems`). */
export type DraftItem = { title: string; story: string; acceptance: string; assumed: string[] };

export type DraftPlan = { draft_items?: DraftItem[]; confirmed?: boolean };

export type DraftState = "open" | "created" | "replaced";

/** The text "Change it" puts in the message box. The user finishes the sentence and sends it. */
export const CHANGE_DRAFT_TEXT = "Change the draft: ";

/** The message box after "Change it": the text goes under what is typed, and a second press adds nothing. */
export function withChangeText(text: string): string {
  return text.includes(CHANGE_DRAFT_TEXT.trim()) ? text : withSuggestion(text, CHANGE_DRAFT_TEXT);
}

/** The id of the newest message that carries a draft, or 0. `plans` is each message's id and its parsed plan data. */
export function newestDraftId(plans: readonly { id: number; plan: DraftPlan }[]): number {
  let newest = 0;
  for (const { id, plan } of plans) if (plan.draft_items?.length && id > newest) newest = id;
  return newest;
}

/** What a draft card shows: confirmed ones say Created, an older draft says Replaced, only the newest can be answered. */
export function draftState(plan: DraftPlan, messageId: number, newestId: number): DraftState {
  if (plan.confirmed) return "created";
  return messageId === newestId ? "open" : "replaced";
}

/** The acceptance text as list lines: the "- [ ]" markers the product manager writes are dropped. */
export function acceptanceLines(acceptance: string): string[] {
  return acceptance.split("\n").map((l) => l.replace(/^\s*(?:[-*]\s*(?:\[[ xX]\]\s*)?|\d+[.)]\s+)/, "").trim()).filter(Boolean);
}
