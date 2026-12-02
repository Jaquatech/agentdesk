import { getSettings, historyWindow, json, type DB } from "./db.ts";
import { earlierFileSummary } from "./attachmentMarkdown.ts";
import { parseRules } from "./attachmentRules.ts";

/** One non-event message, oldest-first once the window is applied. `files` is a size-and-parts line; the latest user message's bytes are loaded separately. */
export type ChatTurn = { id: number; role: string; content: string; files: string | null };

/** Most characters a draft adds to a message in the history. */
export const DRAFT_TEXT_CHARS = 1200;

/** A product manager reply that carried a draft: one line per item title and each assumption, so "change it" can refer to it. */
function draftText(plan: string | null): string {
  if (!plan || !plan.includes('"draft_items"')) return "";
  const p = json.parse<{ draft_items?: { title?: string; assumed?: string[] }[]; confirmed?: boolean }>(plan, {});
  if (!p.draft_items?.length) return "";
  const lines = p.draft_items.flatMap((d) => [`- ${String(d.title ?? "").slice(0, 120)}`, ...(d.assumed ?? []).map((a) => `  Assumed: ${String(a).slice(0, 150)}`)]);
  const text = `\n(draft items${p.confirmed ? ", created" : ", not created yet"}:\n${lines.join("\n")})`;
  return text.length > DRAFT_TEXT_CHARS ? `${text.slice(0, DRAFT_TEXT_CHARS - 4)} ...)` : text;
}

/** The last `limit` messages of a chat, oldest first. Event lines (status) are not part of the conversation the model sees. */
export function recentTurns(db: DB, chatId: number, limit: number): ChatTurn[] {
  const turns = (db.prepare(`SELECT id, role, content, plan FROM messages
    WHERE chat_id = ? AND role != 'event' ORDER BY id DESC LIMIT ?`)
    .all(chatId, limit) as { id: number; role: string; content: string; plan: string | null }[]).reverse()
    .map(({ plan, ...t }) => ({ ...t, content: t.content + draftText(plan) }));
  if (!turns.length) return [];
  const ids = turns.map((t) => t.id);
  const files = db.prepare(`SELECT id, message_id, name, size, path, status, image_note FROM attachments
    WHERE message_id IN (${ids.map(() => "?").join(",")}) ORDER BY id`)
    .all(...ids) as { id: number; message_id: number; name: string; size: number; path: string; status: string; image_note: string }[];
  const byMessage = new Map<number, typeof files>();
  for (const f of files) {
    const list = byMessage.get(f.message_id) ?? [];
    list.push(f);
    byMessage.set(f.message_id, list);
  }
  const rules = parseRules(getSettings(db).attachment_rules);
  return turns.map((t) => {
    const line = earlierFileSummary(byMessage.get(t.id) ?? [], rules);
    return { ...t, files: line || null };
  });
}

/**
 * The messages a call sends: everything newer than `history_rolled_to`, but never fewer than the newest `window`
 * messages (older ones fill up when the summary already covers most) and never more than twice that.
 */
export function windowTurns(db: DB, chatId: number, window: number): ChatTurn[] {
  const state = db.prepare("SELECT history_rolled_to AS n FROM chats WHERE id = ?").get(chatId) as { n: number } | undefined;
  const newer = (db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND role != 'event' AND id > ?")
    .get(chatId, state?.n ?? 0) as { n: number }).n;
  return recentTurns(db, chatId, Math.min(2 * window, Math.max(window, newer)));
}

/** Deliberate journal notes kept in a prompt. Roll-ups are counted separately so they cannot push these out. */
export const JOURNAL_NOTE_LIMIT = 40;
/** Roll-up rows of the chat itself kept in a prompt (normally one; several only until the next call merges them). */
export const JOURNAL_ROLLUP_LIMIT = 10;
/** Newest summaries of other chats of the project kept in a prompt. */
export const OTHER_CHAT_SUMMARIES = 3;
/** After this many failed roll-ups a chat waits a whole window instead of half a window. */
export const ROLLUP_ATTEMPTS = 3;
/** The stored text of a roll-up starts with this; it is removed again when a prompt is written. */
export const ROLLUP_PREFIX = "Earlier in this chat:";
export const ROLLUP_MAX_LINES = 8;
export const ROLLUP_MAX_CHARS = 1200;

export type JournalLine = { id: number; text: string; created_at: string; kind: string };

export type RollupState = {
  history_rolled_to: number;
  history_rollup_failures: number;
  history_rollup_anchor: number;
};

/** The message window `W` of a chat: its project's own value when set (above 0), else the Settings value. Read on every call. */
export function chatWindow(db: DB, chatId: number): number {
  const row = db.prepare("SELECT p.chat_history_messages AS n FROM chats c JOIN projects p ON p.id = c.project_id WHERE c.id = ?")
    .get(chatId) as { n: number } | undefined;
  return historyWindow(row && row.n > 0 ? row.n : getSettings(db).chat_history_messages);
}

function plainSummary(text: string): string {
  return text.startsWith(ROLLUP_PREFIX) ? text.slice(ROLLUP_PREFIX.length).trim() : text;
}

/** The chat's current summary: all its roll-up rows, oldest first (normally one). */
export function currentSummary(db: DB, chatId: number): string {
  const rows = db.prepare("SELECT text FROM (SELECT id, text FROM project_journal WHERE chat_id = ? AND kind = 'rollup' ORDER BY id DESC LIMIT ?) ORDER BY id")
    .all(chatId, JOURNAL_ROLLUP_LIMIT) as { text: string }[];
  return rows.map((r) => plainSummary(r.text)).join("\n");
}

/**
 * Journal lines for a prompt, oldest first: the newest deliberate notes, this chat's summary, and the newest
 * summary of at most three other chats. A summary line says whose it is. Summaries of deleted chats are not sent.
 */
export function journalLines(db: DB, projectId: number, chatId: number): JournalLine[] {
  const notes = db.prepare(`SELECT id, text, created_at, kind FROM project_journal
    WHERE project_id = ? AND kind != 'rollup' ORDER BY id DESC LIMIT ?`)
    .all(projectId, JOURNAL_NOTE_LIMIT) as JournalLine[];
  const own = db.prepare(`SELECT id, text, created_at, kind FROM project_journal
    WHERE project_id = ? AND kind = 'rollup' AND chat_id = ? ORDER BY id DESC LIMIT ?`)
    .all(projectId, chatId, JOURNAL_ROLLUP_LIMIT) as JournalLine[];
  const others = db.prepare(`SELECT j.id, j.text, j.created_at, j.kind, c.title AS chat FROM project_journal j JOIN chats c ON c.id = j.chat_id
    WHERE j.project_id = ? AND j.kind = 'rollup' AND j.chat_id != ?
      AND j.id = (SELECT MAX(x.id) FROM project_journal x WHERE x.chat_id = j.chat_id AND x.kind = 'rollup')
    ORDER BY j.id DESC LIMIT ?`)
    .all(projectId, chatId, OTHER_CHAT_SUMMARIES) as (JournalLine & { chat: string })[];
  const label = (r: JournalLine, whose: string): JournalLine => ({ id: r.id, created_at: r.created_at, kind: r.kind, text: `Summary of ${whose}:\n${plainSummary(r.text)}` });
  return [...notes, ...own.map((r) => label(r, "this chat")), ...others.map((r) => label(r, `the chat "${r.chat}"`))].sort((a, b) => a.id - b.id);
}

export function formatJournal(rows: { text: string; created_at: string }[]): string {
  return rows.map((j) => `- ${j.created_at.slice(0, 10)}: ${j.text}`).join("\n") || "empty";
}

/** How many messages must come after a failed roll-up before another try: half a window, a whole window after three failures. */
export function rollupRetryGap(window: number, failures = 1): number {
  return failures >= ROLLUP_ATTEMPTS ? window : Math.max(1, Math.floor(window / 2));
}

/**
 * Messages to fold into the summary before a reply, oldest first. Nothing is due until more than `W + H` messages
 * are newer than `history_rolled_to`; then the oldest ones are due until `W` are left. After a failure the next
 * try waits until `H` more messages have come since `history_rollup_anchor` (the newest message id at the
 * failure); after three failures it waits `W`.
 */
export function messagesDueForRollup(
  messages: { id: number; role: string; content: string }[],
  window: number,
  state: RollupState,
): { id: number; role: string; content: string }[] {
  const all = messages.filter((m) => m.role !== "event");
  const fresh = all.filter((m) => m.id > state.history_rolled_to);
  if (fresh.length <= window + Math.floor(window / 2)) return [];
  if (state.history_rollup_failures > 0 && state.history_rollup_anchor > 0) {
    const since = all.filter((m) => m.id > state.history_rollup_anchor).length;
    if (since < rollupRetryGap(window, state.history_rollup_failures)) return [];
  }
  return fresh.slice(0, fresh.length - window);
}

export function rollupBatch(db: DB, chatId: number, window: number): { id: number; role: string; content: string }[] {
  const state = db.prepare("SELECT history_rolled_to, history_rollup_failures, history_rollup_anchor FROM chats WHERE id = ?")
    .get(chatId) as RollupState | undefined;
  if (!state) return [];
  const all = db.prepare("SELECT id, role, content FROM messages WHERE chat_id = ? AND role != 'event' ORDER BY id")
    .all(chatId) as { id: number; role: string; content: string }[];
  return messagesDueForRollup(all, window, state);
}

/** Id of the newest conversation message: a failed roll-up waits for messages after it. */
export function rollupAnchor(db: DB, chatId: number): number {
  return (db.prepare("SELECT MAX(id) AS id FROM messages WHERE chat_id = ? AND role != 'event'").get(chatId) as { id: number | null }).id ?? 0;
}

export function recordRollupFailure(db: DB, chatId: number, anchor: number) {
  db.prepare("UPDATE chats SET history_rollup_failures = history_rollup_failures + 1, history_rollup_anchor = ? WHERE id = ?")
    .run(anchor, chatId);
}

export function recordRollupSuccess(db: DB, chatId: number, rolledTo: number) {
  db.prepare("UPDATE chats SET history_rolled_to = ?, history_rollup_failures = 0, history_rollup_anchor = 0 WHERE id = ?")
    .run(rolledTo, chatId);
}

/** Replace the chat's roll-up rows by one row with the new summary, and move `history_rolled_to`, in one transaction. */
export function storeSummary(db: DB, o: { projectId: number; chatId: number; agentId: number; lines: string[]; rolledTo: number }) {
  const text = `${ROLLUP_PREFIX}\n${o.lines.slice(0, ROLLUP_MAX_LINES).join("\n").slice(0, ROLLUP_MAX_CHARS)}`;
  db.transaction(() => {
    db.prepare("DELETE FROM project_journal WHERE chat_id = ? AND kind = 'rollup'").run(o.chatId);
    db.prepare("INSERT INTO project_journal (project_id, chat_id, agent_id, text, kind) VALUES (?, ?, ?, ?, 'rollup')")
      .run(o.projectId, o.chatId, o.agentId, text);
    recordRollupSuccess(db, o.chatId, o.rolledTo);
  })();
}

const MESSAGE_CLIP = 1500;
const MESSAGE_HEAD = 1000;
const MESSAGE_TAIL = 500;

/** One message for the summary call: at most 1500 characters, the first 1000 and the last 500 (a decision often comes last). */
export function clipMessage(content: string): string {
  if (content.length <= MESSAGE_CLIP) return content;
  return `${content.slice(0, MESSAGE_HEAD)}\n[... ${content.length - MESSAGE_HEAD - MESSAGE_TAIL} characters left out ...]\n${content.slice(-MESSAGE_TAIL)}`;
}

/** Keep a roll-up prompt bounded: each message is clipped, and the total stays under `maxChars`. What does not fit stays due. */
export function clipRollup<T extends { content: string }>(messages: T[], maxChars = 12_000): T[] {
  const out: T[] = [];
  let used = 0;
  for (const m of messages) {
    const content = clipMessage(m.content);
    if (out.length && used + content.length > maxChars) break;
    out.push({ ...m, content });
    used += content.length;
  }
  return out;
}

export const ROLLUP_MARKER = "# Summarize dropped chat messages";

export function rollupPrompt(messages: { role: string; content: string }[], current = ""): string {
  const body = messages.map((m) => `## ${m.role === "user" ? "User" : "Assistant"}\n${m.content}`).join("\n\n");
  return `${ROLLUP_MARKER}
These messages fell out of the history window and will not be sent again. Write the new running summary of this chat from the current summary and these messages: at most ${ROLLUP_MAX_LINES} short lines, ${ROLLUP_MAX_CHARS} characters. Keep decisions, constraints the user stated, names, numbers, open questions and outcomes. When a later message changes an earlier decision, keep only the newer one and mention that it changed. No tasks, no greeting. Answer with the summary lines only.

# Current summary
${current || "none yet"}

# Dropped messages
${body}`;
}
