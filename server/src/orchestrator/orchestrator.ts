import { join } from "node:path";
import { existsSync } from "node:fs";
import type { DB } from "../db.ts";
import { getSettings, json } from "../db.ts";
import { pickAgent, pickPlanner, teamAgents, teamOfChat, team } from "../teams.ts";
import type { Scrum } from "../scrum.ts";
import { overBudget } from "../budget.ts";
import type { Vault } from "../crypto.ts";
import { bus, type AgentState } from "../bus.ts";
import type { AgentRow, EngineRequest, EngineResult, TranscriptEntry } from "../engines/types.ts";
import { resolveProvider, engineFor } from "../providers/index.ts";
import { plannedVerify } from "../godMode.ts";
import { chooseModel, DIFFICULTIES, isAutoModel, LEVELS, providerModels, roleWork, ROUNDS_PER_STEP, TASK_WORK, type Difficulty, type Level } from "../modelChoice.ts";
import type { Work } from "../modelGuide.ts";
import {
  ensureProjectCheckout, ensureWorktree, catchUpWithBase, commitChanges, headSha, diffAgainstBase, baseRef, comparisonRef, projectHasRemote,
  git, pushAndOpenPr, pushBranch, mergeBaseInto, prComment, mergeTask, removeWorktree, syncBranch, squashInto, ensureSprintWorktree, type ProjectRow,
} from "./git.ts";
import { runCommandLine, tail, type ShellKind } from "./shell.ts";
import { loadForPrompt, storeImageNotes, type AttachmentRow, type PromptAttachments } from "../attachments.ts";
import { readChatAttachment, type Conversion } from "../attachmentMarkdown.ts";
import { renderPdfPages } from "../pdfPages.ts";
import { scanMarkdown, scanPrompt } from "../scanReader.ts";
import { parseRules } from "../attachmentRules.ts";
import { getCapabilities } from "../providers/capabilities.ts";
import { placeEnvFile, type EnvFileHandle } from "./envFile.ts";
import { blockingTask, dropCircularAfter, isStuck, unmergedDependency, waitKey } from "./overlap.ts";
import { setupProblem } from "../verifyHelp.ts";
import { DEFAULT_WORKER_TOOLS } from "../engines/types.ts";
import { PLAN_TOOL, REVIEW_TOOL, NOTES_TOOL, ROLE_TEMPLATES, WIKI_LINE, PLAN_WIKI_LINES, GOD_MODE_LINES, GOD_VERIFY_LINE, PLAN_TOOL_GOD_VERIFY, NEXT_STEP_LINE, withoutWikiWrites, withoutWikiField, buildWorkerPrompt, buildReviewPrompt } from "./prompts.ts";
import { applyWikiWrites, projectWikiContext, readWikiPage, searchWikiPages, syncTaskPage, type WikiWrite } from "../documents.ts";
import { chatWindow, clipRollup, currentSummary, formatJournal, journalLines, recordRollupFailure, rollupAnchor, rollupBatch, rollupPrompt, storeSummary, windowTurns, type ChatTurn } from "../chatHistory.ts";

export type TaskRow = {
  id: number; chat_id: number; project_id: number; message_id: number | null; slug: string; title: string;
  spec: string; paths: string; worker_id: number | null; reviewer_id: number | null; status: TaskStatus;
  round: number; branch: string; worktree: string; commit_sha: string; pr_url: string; verdict: string;
  summary: string; review: string; error: string; feedback: string; cost_usd: number; tokens: number; created_at: string; updated_at: string;
  item_id: number | null; sprint_id: number | null; after_ids: string;
  /** Automatic models: the planner's kind of work and difficulty, and the model the last build ran on. */
  work: string; difficulty: string; model: string;
};

export type TaskStatus = "proposed" | "queued" | "building" | "verifying" | "reviewing" | "approved" | "merged"
  | "needs_attention" | "failed" | "cancelled" | "interrupted";


/**
 * The team lead: the planner turns a chat message into tasks; each task runs
 * worktree → worker → commit (path check) → verify → reviewer → fix rounds → push + PR → human merge.
 */
export class Orchestrator {
  private running = new Map<number, AbortController>();
  /** Bringing approved tasks up to date after a merge: one merge at a time, so each task gets all of them. */
  private refreshes: Promise<void> = Promise.resolve();
  /** God mode merges, one at a time. */
  private autoMerges: Promise<void> = Promise.resolve();
  private stopped = false;
  private busyAgents = new Set<number>();
  private planning = new Set<number>();
  /** Steps of runs still in progress (the stored transcript is written when a run ends). */
  private liveSteps = new Map<number, TranscriptEntry[]>();

  /** Runs paused on a question to the user: approval id → resolve. */
  private pendingApprovals = new Map<number, (answer: { allowed: boolean; by?: string }) => void>();

  liveTranscript(runId: number) {
    return this.liveSteps.get(runId);
  }

  private step(runId: number, taskId: number | undefined, entry: TranscriptEntry) {
    const list = this.liveSteps.get(runId) ?? [];
    if (list.length < 600) list.push(entry);
    this.liveSteps.set(runId, list);
    bus.publish({ type: "step", taskId, runId, entry });
  }
  /** What each task is doing right now, for the task view. Memory only. */
  private phases = new Map<number, { text: string; since: number }>();

  phaseOf(taskId: number) {
    return this.phases.get(taskId) ?? null;
  }

  setPhase(taskId: number, text: string | null) {
    const phase = text ? { text: text.slice(0, 160), since: Date.now() } : null;
    if (phase) this.phases.set(taskId, phase);
    else if (!this.phases.delete(taskId)) return;
    bus.publish({ type: "phase", taskId, phase });
  }
  private tickTimer?: NodeJS.Timeout;
  /** Scrum: backlog, sprints and releases. Set by the app; a project on the Scrum process is handed to it. */
  scrum?: Scrum;
  /** One merge at a time per sprint branch. */
  private sprintMerges = new Map<number, Promise<unknown>>();
  private budgetTold = new Set<string>();

  constructor(private db: DB, private vault: Vault, public dataDir: string) {}

  start() {
    // Work that was running when the server stopped cannot be resumed mid-call.
    this.db.prepare(`UPDATE tasks SET status = 'interrupted', error = 'Server restarted while this task ran', updated_at = datetime('now')
      WHERE status IN ('building','verifying','reviewing')`).run();
    this.db.prepare(`UPDATE runs SET status = 'interrupted', ended_at = datetime('now') WHERE status = 'running'`).run();
    this.db.prepare(`UPDATE approvals SET status = 'expired', decided_at = datetime('now') WHERE status = 'pending'`).run();
    for (const a of this.db.prepare("SELECT id FROM agents").all() as { id: number }[]) this.activity(a.id, "idle");
    this.tickTimer = setInterval(() => this.tick(), 2000);
  }

  stop() {
    clearInterval(this.tickTimer);
    this.stopped = true;
    for (const c of this.running.values()) c.abort();
  }

  // ---------- helpers ----------

  agent(id: number | null | undefined): AgentRow | undefined {
    return id ? this.db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as AgentRow | undefined : undefined;
  }

  project(id: number): ProjectRow {
    const p = this.db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as ProjectRow | undefined;
    if (!p) throw new Error("Project not found");
    return p;
  }

  task(id: number): TaskRow {
    return this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as TaskRow;
  }

  private activity(agentId: number, state: AgentState, detail?: string, taskId?: number, chatId?: number) {
    bus.publish({ type: "agent", agentId, state, detail, taskId, chatId });
  }

  updateTask(id: number, fields: Partial<TaskRow>) {
    const keys = Object.keys(fields);
    if (keys.length) {
      this.db.prepare(`UPDATE tasks SET ${keys.map((k) => `${k} = @${k}`).join(", ")}, updated_at = datetime('now') WHERE id = @id`)
        .run({ ...fields, id });
    }
    const watch = ["title", "spec", "summary", "review", "verdict"];
    if (!this.db.prepare("SELECT id FROM documents WHERE task_id = ?").get(id) || keys.some((k) => watch.includes(k))) syncTaskPage(this.db, id);
    const t = this.task(id);
    const page = this.db.prepare("SELECT id FROM documents WHERE task_id = ?").get(id) as { id: number } | undefined;
    (t as TaskRow & { document_id?: number | null }).document_id = page?.id ?? null;
    bus.publish({ type: "task", chatId: t.chat_id, task: t });
    return t;
  }

  postMessage(chatId: number, role: "user" | "assistant" | "event", content: string, agentId?: number | null, plan?: unknown,
    beforePublish?: (messageId: number) => void) {
    const info = this.db.prepare("INSERT INTO messages (chat_id, role, agent_id, content, plan) VALUES (?, ?, ?, ?, ?)")
      .run(chatId, role, agentId ?? null, content, plan ? JSON.stringify(plan) : null);
    this.db.prepare("UPDATE chats SET updated_at = datetime('now') WHERE id = ?").run(chatId);
    beforePublish?.(Number(info.lastInsertRowid));
    const message = this.messagePayload(info.lastInsertRowid);
    bus.publish({ type: "message", chatId, message });
    return message as { id: number };
  }

  /** Replaces the plan data of a message and tells the UI. */
  setMessagePlan(chatId: number, messageId: number, plan: unknown) {
    this.db.prepare("UPDATE messages SET plan = ? WHERE id = ? AND chat_id = ?").run(JSON.stringify(plan), messageId, chatId);
    bus.publish({ type: "message", chatId, message: this.messagePayload(messageId) });
  }

  private messagePayload(messageId: number | bigint) {
    return {
      ...(this.db.prepare("SELECT * FROM messages WHERE id = ?").get(messageId) as { id: number }),
      attachments: this.db.prepare("SELECT id, name, mime, size, note, status, image_note FROM attachments WHERE message_id = ? ORDER BY id").all(messageId),
    };
  }

  /** Stores the one-line notes an agent wrote for the images it was shown, and publishes the messages that got one. */
  recordImageNotes(chatId: number, raw: unknown) {
    for (const id of storeImageNotes(this.db, chatId, raw)) {
      bus.publish({ type: "message", chatId, message: this.messagePayload(id) });
    }
  }

  private log(taskId: number, line: string) {
    bus.publish({ type: "log", taskId, line });
  }

  private pickAgent(role: "planner" | "worker" | "reviewer", o: { teamId?: number | null; preferred?: number | null; name?: string } = {}) {
    return pickAgent(this.db, role, o);
  }

  /** The planner that answers a chat: the one picked for the chat or project, else its team's planner (or the default one when no team is set). */
  plannerFor(chatId: number) {
    return pickPlanner(this.db, { chatId });
  }

  /**
   * Files on the latest user message, ready for the model. Images go through when the model can read them,
   * text is inlined, and anything else is named with the reason. One loader for a plain chat and a Scrum chat.
   * Notes for files that were not sent are stored on the attachment and published so the chat can show them.
   */
  async promptAttachments(chatId: number, agent: AgentRow, history: { id: number; role: string }[]): Promise<PromptAttachments | undefined> {
    const latest = [...history].reverse().find((m) => m.role === "user");
    if (!latest) return undefined;
    const files = this.db.prepare("SELECT * FROM attachments WHERE message_id = ? AND chat_id = ? ORDER BY id").all(latest.id, chatId) as AttachmentRow[];
    if (!files.length) return undefined;
    const p = resolveProvider(this.db, this.vault, agent, (await this.autoModel(agent))?.model);
    const caps = await getCapabilities(p.kind, p.baseUrl, p.model, p.apiKey);
    const attachments = loadForPrompt(files, { vision: caps.vision, model: p.model, rules: parseRules(getSettings(this.db).attachment_rules) });
    const noted = new Map(attachments.notes.map((n) => [n.id, n.text]));
    const upd = this.db.prepare("UPDATE attachments SET note = ? WHERE id = ?");
    let changed = false;
    for (const f of files) {
      const text = noted.get(f.id) ?? "";
      if ((f.note ?? "") !== text) { upd.run(text, f.id); changed = true; }
    }
    if (changed) bus.publish({ type: "message", chatId, message: this.messagePayload(latest.id) });
    return attachments;
  }

  private startRun(o: { taskId?: number; chatId?: number; projectId?: number; sprintId?: number; itemId?: number; agent: AgentRow; kind: string; round: number; model: string; engine: string }) {
    // A task of a sprint brings its sprint and item to every run, so usage can be reported per sprint.
    const t = o.taskId ? this.db.prepare("SELECT sprint_id, item_id FROM tasks WHERE id = ?").get(o.taskId) as { sprint_id: number | null; item_id: number | null } | undefined : undefined;
    const info = this.db.prepare("INSERT INTO runs (task_id, chat_id, project_id, agent_id, kind, round, model, engine, sprint_id, item_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(o.taskId ?? null, o.chatId ?? null, o.projectId ?? null, o.agent.id, o.kind, o.round, o.model, o.engine,
        o.sprintId ?? t?.sprint_id ?? null, o.itemId ?? t?.item_id ?? null);
    return Number(info.lastInsertRowid);
  }

  private endRun(runId: number, r: EngineResult, log: string[]) {
    this.liveSteps.delete(runId);
    this.db.prepare(`UPDATE runs SET status = ?, turns = ?, cost_usd = ?, tokens_in = ?, cache_read = ?, cache_write = ?, tokens_out = ?, seconds = ?,
      transcript = ?, summary = ?, log = ?, ended_at = datetime('now') WHERE id = ?`)
      .run(r.ok ? "done" : "failed", r.turns, r.costUsd, r.tokensIn, r.cacheRead, r.cacheWrite, r.tokensOut, r.seconds,
        r.transcript ? JSON.stringify(r.transcript) : null,
        (r.error ? `ERROR: ${r.error}\n\n` : "") + (r.output?.verdict ? `Verdict: ${r.output.verdict}\n\n` : "") + r.summary.slice(0, 20_000),
        log.slice(-400).join("\n"), runId);
  }

  /**
   * The model an automatic agent runs for a call (undefined when the agent has a fixed model, or the guide knows none of
   * the provider's models). Without `work` the role decides: planning for planners, review for reviewers. A proto or
   * normal project plans on one step below the strongest once one of its tasks is merged: the first plan sets the shape.
   */
  async autoModel(agent: AgentRow, o: { work?: Work; difficulty?: Difficulty; step?: number; projectId?: number } = {}) {
    if (!isAutoModel(agent.model) || !agent.provider_id) return undefined;
    const p = this.db.prepare("SELECT kind FROM providers WHERE id = ?").get(agent.provider_id) as { kind: string } | undefined;
    if (!p) return undefined;
    const models = await providerModels(this.db, this.vault, agent.provider_id);
    const raw = o.projectId ? (this.db.prepare("SELECT level FROM projects WHERE id = ?").get(o.projectId) as { level: string } | undefined)?.level : undefined;
    const level = LEVELS.includes(raw as Level) ? raw as Level : undefined;
    const work = o.work ?? roleWork(agent.role);
    const followUp = work === "planning" && (level === "proto" || level === "normal")
      && !!this.db.prepare("SELECT 1 FROM tasks WHERE project_id = ? AND status = 'merged' LIMIT 1").get(o.projectId);
    return chooseModel(this.db, { kind: p.kind, models, work, difficulty: o.difficulty, step: o.step, level, followUp }) ?? undefined;
  }

  /** Runs one agent call with activity events, a run record and cost bookkeeping. */
  async callAgent(o: {
    agent: AgentRow; kind: string; chatId?: number; taskId?: number; round?: number; cwd: string; prompt: string;
    mode: "read" | "write"; output?: EngineRequest["output"]; signal?: AbortSignal; idleState?: AgentState; projectId?: number;
    sprintId?: number; itemId?: number;
    attachments?: EngineRequest["attachments"];
    /** Verify commands a developer may run without asking. */
    ownCommands?: EngineRequest["ownCommands"];
    /** index: wiki titles only. job: also overview, architecture and setup. none: a cheap call with no wiki text. Claude CLI always gets the index plus Overview. */
    wiki?: "index" | "job" | "none";
    /** The model for this call when the agent's model is automatic (a build round's choice). */
    model?: string;
  }): Promise<EngineResult> {
    // Spending limits: refuse before anything is spent.
    const taskSprint = o.taskId ? (this.db.prepare("SELECT sprint_id FROM tasks WHERE id = ?").get(o.taskId) as { sprint_id: number | null } | undefined)?.sprint_id : undefined;
    const budgetProject = o.projectId
      ?? (o.chatId ? (this.db.prepare("SELECT project_id FROM chats WHERE id = ?").get(o.chatId) as { project_id: number } | undefined)?.project_id : undefined)
      ?? (o.taskId ? (this.db.prepare("SELECT project_id FROM tasks WHERE id = ?").get(o.taskId) as { project_id: number } | undefined)?.project_id : undefined);
    const stop = overBudget(this.db, o.sprintId ?? taskSprint, budgetProject);
    if (stop) return { ok: false, summary: "", turns: 0, costUsd: null, tokensIn: 0, cacheRead: 0, cacheWrite: 0, tokensOut: 0, seconds: 0, error: stop };
    const provider = resolveProvider(this.db, this.vault, o.agent, o.model ?? (await this.autoModel(o.agent, { projectId: budgetProject }))?.model);
    const project = o.chatId
      ? this.db.prepare("SELECT p.* FROM projects p JOIN chats c ON c.project_id = p.id WHERE c.id = ?").get(o.chatId) as ProjectRow | undefined
      : o.projectId ? this.db.prepare("SELECT * FROM projects WHERE id = ?").get(o.projectId) as ProjectRow | undefined : undefined;
    const offerWiki = !!project && o.wiki !== "none";
    // The switch is read on every call. Off: General pages only, no page writes, and no text that asks for them.
    const wikiOff = !!project && project.project_wiki === 0;
    const depth = !offerWiki ? null : provider.kind === "claude-cli" ? "claude" as const : o.wiki === "job" ? "job" as const : "index" as const;
    const system = [
      o.agent.context || ROLE_TEMPLATES[o.agent.role],
      project?.context ? `# Project notes\n${project.context}` : "",
      depth && project ? projectWikiContext(this.db, project.id, depth, wikiOff) : "",
    ].filter(Boolean).join("\n\n");
    const prompt = wikiOff ? withoutWikiWrites(o.prompt) : o.prompt;
    const output = wikiOff && o.output ? withoutWikiField(o.output) : o.output;
    const runId = this.startRun({
      taskId: o.taskId, chatId: o.chatId, projectId: o.projectId ?? project?.id, sprintId: o.sprintId, itemId: o.itemId, agent: o.agent, kind: o.kind,
      round: o.round ?? 0, model: provider.model || (provider.kind === "claude-cli" ? "claude-cli default" : ""), engine: provider.kind,
    });
    const lines: string[] = [];
    this.db.prepare("UPDATE runs SET prompt_chars = ? WHERE id = ?").run(system.length + prompt.length, runId);
    if (o.taskId) bus.publish({ type: "run", taskId: o.taskId, runId });
    this.busyAgents.add(o.agent.id);
    this.activity(o.agent.id, o.kind === "review" ? "reviewing" : "thinking", o.kind, o.taskId, o.chatId);
    const attachmentChat = o.chatId;
    try {
      const result = await engineFor(provider).run({
        agent: o.agent, provider, cwd: o.cwd, system, prompt, mode: o.mode, output, signal: o.signal,
        attachments: o.attachments, ownCommands: o.ownCommands,
        onActivity: (state, detail) => this.activity(o.agent.id, o.kind === "review" && state === "thinking" ? "reviewing" : state, detail, o.taskId, o.chatId),
        onLog: (line) => { lines.push(line); if (o.taskId) this.log(o.taskId, `[${o.agent.name}] ${line}`); },
        onStep: (entry) => this.step(runId, o.taskId, entry),
        askApproval: o.agent.ask_approval === 0 ? undefined
          : (q) => this.askUser({ ...q, runId, taskId: o.taskId, chatId: o.chatId, agent: o.agent, signal: o.signal }),
        // Wiki writes never touch the worktree, so every project call gets them, including read-only roles.
        // read_wiki and search_wiki come with them. General pages can be read and cannot be written.
        writeWiki: offerWiki && project && !wikiOff ? (page) => {
          const [one] = applyWikiWrites(this.db, project.id, [page]);
          return one?.result ?? "empty body";
        } : undefined,
        readWiki: offerWiki && project ? (q) => readWikiPage(this.db, project.id, q, wikiOff) : undefined,
        searchWiki: offerWiki && project ? (q) => searchWikiPages(this.db, project.id, q, wikiOff) : undefined,
        // Every role in a chat can read that chat's files. The tool takes a name, never a path.
        readAttachment: attachmentChat ? (name, part) => readChatAttachment(this.db, attachmentChat, name, part) : undefined,
      });
      if (project && !wikiOff && result.ok) noteWiki(this.db, project.id, result, lines);
      this.endRun(runId, result, lines);
      if (o.taskId) {
        this.db.prepare("UPDATE tasks SET cost_usd = cost_usd + ?, tokens = tokens + ? WHERE id = ?")
          .run(result.costUsd ?? 0, result.tokensIn + result.cacheRead + result.cacheWrite + result.tokensOut, o.taskId);
        bus.publish({ type: "run", taskId: o.taskId, runId });
      }
      return result;
    } catch (err) {
      const r: EngineResult = { ok: false, summary: "", turns: 0, costUsd: null, tokensIn: 0, cacheRead: 0, cacheWrite: 0, tokensOut: 0, seconds: 0, error: String((err as Error).message ?? err) };
      this.endRun(runId, r, lines);
      if (o.taskId) bus.publish({ type: "run", taskId: o.taskId, runId });
      return r;
    } finally {
      this.busyAgents.delete(o.agent.id);
      this.activity(o.agent.id, "idle", undefined, undefined, undefined);
    }
  }

  /**
   * Reads a scanned PDF (no text layer) with the agent chosen under Attachment handling > Reading scans. Once, at
   * upload: the reply becomes the file's Markdown copy. Returns null when no agent is chosen, so the file stays
   * needs_ocr. Every other failure is returned as `failed: reason`. One agent call, kind `scan`, in Usage.
   */
  async readScan(chatId: number, name: string, bytes: Buffer): Promise<Conversion | null> {
    const settings = getSettings(this.db);
    const raw = String(settings.scan_reader_agent_id ?? "").trim();
    const agentId = Math.round(Number(raw));
    const agent = raw && Number.isInteger(agentId) && agentId > 0 ? this.agent(agentId) : undefined;
    if (!agent) return null;
    const pageText = String(settings.scan_reader_max_pages ?? "").trim();
    const pageCap = pageText === "" ? NaN : Math.round(Number(pageText));
    const maxPages = Number.isFinite(pageCap) ? Math.min(50, Math.max(1, pageCap)) : 10;
    const fail = (reason: string): Conversion => ({ status: `failed: ${reason.slice(0, 120)}`, markdown: null });
    const chat = this.db.prepare("SELECT project_id FROM chats WHERE id = ?").get(chatId) as { project_id: number } | undefined;
    if (!chat) return null;
    const p = resolveProvider(this.db, this.vault, agent, (await this.autoModel(agent))?.model);
    if (p.kind === "claude-cli") return fail("Claude CLI cannot read scans here, pick an agent with an API provider");
    const caps = await getCapabilities(p.kind, p.baseUrl, p.model, p.apiKey);
    if (caps.vision === false) return fail("the chosen agent's model cannot read images");
    let rendered: Awaited<ReturnType<typeof renderPdfPages>>;
    try {
      rendered = await renderPdfPages(bytes, maxPages);
    } catch (err) {
      return fail(String((err as Error).message ?? err));
    }
    const { pages, total } = rendered;
    if (!pages.length) return fail("the PDF has no pages");
    const project = this.project(chat.project_id);
    const result = await this.callAgent({
      agent, kind: "scan", chatId, cwd: project.path, prompt: scanPrompt(pages.length, total, name), mode: "read", wiki: "none",
      attachments: {
        images: pages.map((pg) => ({ name: `${name} page ${pg.page}`, mime: "image/png", base64: pg.png.toString("base64") })),
        texts: [], skipped: [], paths: [], readPaths: [], notes: [],
      },
    });
    if (!result.ok) return fail(result.error || "the agent call failed");
    return scanMarkdown(result.summary, pages.length, total);
  }

  // ---------- planning ----------

  /**
   * The messages of a chat a call sends (`windowTurns`). Before that, when more than a window and a half of messages
   * are newer than the chat's summary, one agent folds the oldest into the chat's single running summary (a
   * journal row of kind `rollup`) until a window is left. At most one call per reply; none when a spending limit
   * is reached (nothing is counted then). Settings `rollup_agent_id` names the agent; otherwise it is the planner.
   * A failed call is recorded and tried again after half a window of new messages (a whole window after three
   * failures); the old summary stays. A roll-up never fails the chat.
   */
  async prepareHistory(chatId: number, planner: AgentRow): Promise<ChatTurn[]> {
    const chat = this.db.prepare("SELECT project_id FROM chats WHERE id = ?").get(chatId) as { project_id: number } | undefined;
    if (!chat) return [];
    const settings = getSettings(this.db);
    const window = chatWindow(this.db, chatId);
    const dropped = rollupBatch(this.db, chatId, window);
    if (dropped.length && !overBudget(this.db, null, chat.project_id)) {
      const project = this.project(chat.project_id);
      const taken = clipRollup(dropped);
      const raw = String(settings.rollup_agent_id ?? "").trim();
      const picked = Math.round(Number(raw));
      const writer = raw && Number.isInteger(picked) && picked > 0 ? (this.agent(picked) ?? planner) : planner;
      const anchor = rollupAnchor(this.db, chatId);
      let failed = false;
      try {
        const result = await this.callAgent({
          agent: writer, kind: "rollup", chatId, projectId: project.id, cwd: project.path,
          prompt: rollupPrompt(taken, currentSummary(this.db, chatId)), mode: "read", wiki: "none",
        });
        const lines = (result.summary || "").split(/\r?\n/).map((s) => s.replace(/^[-*]\s*/, "").trim()).filter(Boolean);
        if (result.ok && lines.length) {
          storeSummary(this.db, { projectId: project.id, chatId, agentId: writer.id, lines, rolledTo: taken[taken.length - 1].id });
        } else failed = true;
      } catch {
        failed = true;
      }
      if (failed) {
        try { recordRollupFailure(this.db, chatId, anchor); } catch { /* a roll-up must not fail the chat */ }
      }
    }
    return windowTurns(this.db, chatId, window);
  }

  isPlanning(chatId: number) {
    return this.planning.has(chatId);
  }

  async plan(chatId: number): Promise<void> {
    if (this.planning.has(chatId)) return;
    const chat = this.db.prepare("SELECT * FROM chats WHERE id = ?").get(chatId) as { id: number; project_id: number } | undefined;
    if (!chat) return;
    // A Scrum project: the product manager turns the message into backlog items instead of tasks.
    if ((this.db.prepare("SELECT process FROM projects WHERE id = ?").get(chat.project_id) as { process: string } | undefined)?.process === "scrum" && this.scrum) {
      this.planning.add(chatId);
      try { await this.scrum.chat(chatId); } finally { this.planning.delete(chatId); }
      return;
    }
    const teamId = teamOfChat(this.db, chatId);
    const planner = pickPlanner(this.db, { chatId });
    if (!planner) {
      const t = team(this.db, teamId);
      this.postMessage(chatId, "event", t
        ? `Team ${t.name} has no planner. Add one to the team under Teams.`
        : "No planner agent yet. Create one under Agents (role: planner).");
      return;
    }
    this.planning.add(chatId);
    try {
      const project = this.project(chat.project_id);
      await ensureProjectCheckout(project);
      const history = await this.prepareHistory(chatId, planner);
      // The latest user message's files go to the model; earlier ones are only named.
      const latestUser = [...history].reverse().find((m) => m.role === "user");
      const attachments = await this.promptAttachments(chatId, planner, history);
      const workers = teamAgents(this.db, teamId, "worker"); // only this team's developers get work
      // Every chat of the project shares the task list and the journal, so a new chat picks up where the last left off.
      type ProjectTask = { id: number; slug: string; title: string; status: string; error: string; chat_id: number; chat: string; worker: string | null };
      const tasks = (this.db.prepare(`SELECT t.id, t.slug, t.title, t.status, t.error, t.chat_id, c.title AS chat, a.name AS worker
        FROM tasks t JOIN chats c ON c.id = t.chat_id LEFT JOIN agents a ON a.id = t.worker_id
        WHERE t.project_id = ? ORDER BY t.id DESC LIMIT 30`).all(chat.project_id) as ProjectTask[]).reverse();
      const allSlugs = (this.db.prepare("SELECT slug FROM tasks WHERE project_id = ?").all(chat.project_id) as { slug: string }[]).map((t) => t.slug);
      const journal = journalLines(this.db, chat.project_id, chatId);
      const RETRYABLE = ["failed", "needs_attention", "interrupted", "cancelled"];
      const describe = (t: ProjectTask) => `- ${t.slug} [${t.status}] "${t.title}" (developer ${t.worker ?? "any"}${t.chat_id === chatId ? ", this chat" : `, chat "${t.chat}"`})` +
        (t.error && RETRYABLE.includes(t.status) ? ` — ${t.error.split("\n")[0].slice(0, 160)}` : "");
      const verify = json.parse<string[]>(project.verify, []);
      // God mode with no checks: the planner proposes them, so developers can run them without asking.
      const askVerify = project.autonomy === "god" && !verify.length;
      const prompt = `# Conversation
${history.map((m) => `## ${m.role === "user" ? "User" : "You (earlier)"}\n${m.content}${m.files && m.id !== latestUser?.id ? `\n(attached earlier: ${m.files})` : ""}`).join("\n\n")}

# Team
Developer agents: ${workers.map((w) => `${w.name} (${firstLine(w.context) || "developer"})`).join("; ") || "(none yet)"}.
Verify commands run after every task: ${verify.join(" ; ") || "(none set)"}.

# Tasks in this project (all chats, newest last)
${tasks.map(describe).join("\n") || "none yet"}

# Project journal (notes from earlier chats, oldest first)
${formatJournal(journal)}
Base branch: ${project.base_branch}. You are in the project folder (read-only for you).

Answer the latest user message. If code must change, write the tasks; otherwise return an empty task list.
If the user asks to merge finished work, do not write tasks for it: put the slugs of the approved tasks to merge in \`merge\`
(they then get a Merge button). Approved tasks: ${tasks.filter((t) => t.status === "approved").map((t) => t.slug).join(", ") || "none"}.
If the user asks to run tasks that are still proposed, put their slugs in \`start\` (they then get a Run button) and do not write them again.
Proposed: ${tasks.filter((t) => t.status === "proposed").map((t) => t.slug).join(", ") || "none"}.
If the user asks to run earlier tasks again, put them in \`retry\` (any chat of this project; set \`worker\` to hand one to another
developer) instead of writing new tasks. Retryable: ${tasks.filter((t) => RETRYABLE.includes(t.status)).map((t) => t.slug).join(", ") || "none"}.${NEXT_STEP_LINE}
When a task needs code from another task of this plan, or from one not merged yet, put that slug in its \`after\`: it waits until that task is merged. Leave it empty for tasks that can run side by side.
When your reply offers the user a next step ("say the word", "shall I…"), put it in \`suggestions\` as a button; usually 0-2.
Add to \`journal\` only what a later chat must know (a decision, a finding, why something failed); usually nothing.
${PLAN_WIKI_LINES.slice(1)}${project.autonomy === "god" ? GOD_MODE_LINES : ""}${askVerify ? GOD_VERIFY_LINE : ""}`;

      const result = await this.callAgent({ agent: planner, kind: "plan", chatId, cwd: project.path, prompt, mode: "read", output: askVerify ? PLAN_TOOL_GOD_VERIFY : PLAN_TOOL, attachments });
      if (!result.ok || !result.output) {
        this.postMessage(chatId, "event", `Planner ${planner.name} failed: ${result.error ?? "no plan returned"}`, planner.id);
        return;
      }
      this.recordImageNotes(chatId, result.output.image_notes);
      if (askVerify) {
        const lines = plannedVerify(result.output.verify);
        const dropped = Array.isArray(result.output.verify) ? result.output.verify.length - lines.length : 0;
        if (lines.length) {
          this.db.prepare("UPDATE projects SET verify = ? WHERE id = ? AND verify = '[]'").run(JSON.stringify(lines), project.id);
          this.postMessage(chatId, "event", `Verify commands for this project, set by the planner: ${lines.map((l) => `\`${l}\``).join(", ")}. Change them in the project's settings.`);
        }
        if (dropped > 0) this.postMessage(chatId, "event", `${dropped} proposed verify command${dropped === 1 ? " was" : "s were"} not saved: only a plain call of a known test, build or lint runner is.`);
      }
      const plan = normalizePlan(result.output, allSlugs); // slugs are unique per project: they name branches
      const bySlug = new Map(tasks.map((t) => [t.slug, t]));
      // Actions refer to task ids, so a button works for tasks from other chats too.
      const merge = (Array.isArray(result.output.merge) ? result.output.merge.map(String) : [])
        .map((s) => bySlug.get(s)).filter((t): t is ProjectTask => !!t && t.status === "approved").map((t) => t.id);
      const start = (Array.isArray(result.output.start) ? result.output.start.map(String) : [])
        .map((s) => bySlug.get(s)).filter((t): t is ProjectTask => !!t && t.status === "proposed").map((t) => t.id);
      const retry = (Array.isArray(result.output.retry) ? result.output.retry : [])
        .map((r: string | { slug?: unknown; worker?: unknown } | null) => ({ task: bySlug.get(String(typeof r === "string" ? r : r?.slug)), worker: typeof r === "object" && r?.worker ? String(r.worker) : undefined }))
        .filter((r) => r.task && RETRYABLE.includes(r.task.status))
        .map((r) => {
          const w = r.worker ? this.pickAgent("worker", { teamId, name: r.worker }) : undefined;
          return { id: r.task!.id, worker_id: w && w.name.toLowerCase() === r.worker!.toLowerCase() ? w.id : undefined };
        });
      const suggestions = normalizeSuggestions(result.output.suggestions);
      const notes = (Array.isArray(result.output.journal) ? result.output.journal : [])
        .map((n: unknown) => String(n).trim().slice(0, 400)).filter(Boolean).slice(0, 3);
      for (const n of notes) {
        this.db.prepare("INSERT INTO project_journal (project_id, chat_id, agent_id, text) VALUES (?, ?, ?, ?)").run(chat.project_id, chatId, planner.id, n);
      }
      const msg = this.postMessage(chatId, "assistant", plan.reply, planner.id,
        plan.tasks.length || merge.length || start.length || retry.length || notes.length || suggestions.length
          ? { ...plan, merge_ids: merge, ...(start.length ? { start_ids: start } : {}), retry, journal: notes, ...(suggestions.length ? { suggestions } : {}) } : undefined);
      for (const t of plan.tasks) {
        // A named developer if the planner chose one, otherwise the one with the fewest open tasks.
        const named = t.worker ? this.pickAgent("worker", { teamId, name: t.worker }) : undefined;
        const worker = named && named.name.toLowerCase() === t.worker!.toLowerCase() ? named : this.leastLoadedWorker(teamId);
        this.db.prepare(`INSERT INTO tasks (chat_id, project_id, message_id, slug, title, spec, paths, worker_id, status, work, difficulty)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?)`)
          .run(chatId, chat.project_id, msg.id, t.slug, t.title, t.spec, JSON.stringify(t.paths ?? []), worker?.id ?? null,
            t.work ?? "", t.difficulty ?? "");
      }
      // \`after\`: a slug of this plan first, otherwise an earlier task of the project that is not merged yet.
      const created = this.db.prepare("SELECT id, slug FROM tasks WHERE message_id = ?").all(msg.id) as { id: number; slug: string }[];
      const inPlan = new Map(plan.tasks.map((t) => [t.key ?? t.slug, created.find((c) => c.slug === t.slug)?.id]));
      const wanted = new Map<number, number[]>();
      for (const t of plan.tasks) {
        const self = created.find((c) => c.slug === t.slug)?.id;
        const ids = [...new Set((t.after ?? []).map((s) => inPlan.get(s) ?? (bySlug.get(s)?.status !== "merged" ? bySlug.get(s)?.id : undefined)))]
          .filter((id): id is number => !!id && id !== self);
        if (self && ids.length) wanted.set(self, ids);
      }
      const { after, dropped } = dropCircularAfter(wanted);
      for (const [id, ids] of after) this.db.prepare("UPDATE tasks SET after_ids = ? WHERE id = ?").run(JSON.stringify(ids), id);
      if (dropped.length) {
        const links = dropped.map(([id, dep]) => `**${this.task(id).title}** no longer waits for **${this.task(dep).title}**`);
        this.postMessage(chatId, "event", `The plan had tasks waiting for each other, which would never start: ${links.join("; ")}.`);
      }
      for (const t of created) this.updateTask(t.id, {});
      if (plan.tasks.length && (project.autonomy === "god" || getSettings(this.db).auto_run_plans === "true")) this.approvePlan(msg.id);
    } catch (err) {
      this.postMessage(chatId, "event", `Planning failed: ${(err as Error).message}`);
    } finally {
      this.planning.delete(chatId);
    }
  }

  leastLoadedWorker(teamId: number | null): AgentRow | undefined {
    const open = this.db.prepare(`SELECT COUNT(*) AS n FROM tasks WHERE worker_id = ?
      AND status IN ('proposed','queued','building','verifying','reviewing')`);
    return teamAgents(this.db, teamId, "worker")
      .map((a) => ({ a, n: (open.get(a.id) as { n: number }).n }))
      .sort((x, y) => x.n - y.n || x.a.id - y.a.id)[0]?.a;
  }

  /** Runs one proposed task, from any chat (the planner's Run button); the rest of its plan stays proposed. */
  startProposed(taskId: number) {
    const t = this.task(taskId);
    if (t.status !== "proposed") throw new Error(`Task is ${t.status}`);
    this.updateTask(taskId, { status: "queued" });
    this.tick();
  }

  approvePlan(messageId: number) {
    const rows = this.db.prepare("SELECT id FROM tasks WHERE message_id = ? AND status = 'proposed'").all(messageId) as { id: number }[];
    for (const r of rows) this.updateTask(r.id, { status: "queued" });
    this.tick();
    return rows.length;
  }

  // ---------- scheduling ----------

  tick() {
    const settings = getSettings(this.db);
    const maxParallel = Math.max(1, Number(settings.max_parallel) || 3);
    if (this.running.size >= maxParallel) return;
    const queued = this.db.prepare("SELECT * FROM tasks WHERE status = 'queued' ORDER BY id").all() as TaskRow[];
    const sprintTasks = queued.some((q) => q.sprint_id)
      ? this.db.prepare("SELECT id, title, status, paths, sprint_id FROM tasks WHERE sprint_id IS NOT NULL").all() as { id: number; title: string; status: string; paths: string; sprint_id: number | null }[]
      : [];
    for (const t of queued) {
      if (this.running.size >= maxParallel) break;
      // Same files as an earlier task of the sprint: wait until that one has merged, then start from its result.
      // A task that was just started still says "queued" in the database for a moment: count it as working.
      // The planner's \`after\`: wait until those tasks are merged, so this one starts from their code.
      const dep = unmergedDependency(json.parse<number[]>(t.after_ids, []), (id) => this.db.prepare("SELECT id, title, status FROM tasks WHERE id = ?").get(id) as { id: number; title: string; status: string } | undefined);
      if (dep) {
        const stopped = isStuck(dep.status) || dep.status === "cancelled";
        const key = `${t.id}:after:${dep.id}:${stopped}`;
        if (!this.budgetTold.has(key)) {
          this.budgetTold.add(key);
          this.postMessage(t.chat_id, "event", `**${t.title}** waits until **${dep.title}** is merged${stopped ? `, which has stopped (${dep.status.replace("_", " ")}). Retry it, or cancel this task` : ""}.`);
        }
        continue;
      }
      const blocker = blockingTask(t, sprintTasks.map((o) => (this.running.has(o.id) && o.status === "queued" ? { ...o, status: "building" } : o)), (s) => json.parse<string[]>(s, []));
      if (blocker) {
        // Told once per blocker, and once more if it stops (a different message); not on every status change of the blocker.
        const stuck = isStuck(blocker.status);
        const key = waitKey(t.id, blocker);
        if (!this.budgetTold.has(key)) {
          this.budgetTold.add(key);
          this.postMessage(t.chat_id, "event", `**${t.title}** is waiting for **${blocker.title}**, which changes the same files${stuck ? ` and has stopped (${blocker.status.replace("_", " ")}). Retry or cancel it` : ""}.`);
        }
        continue;
      }
      // Over a spending limit: the task waits (it stays queued) and starts when the limit is raised or the day turns.
      const stop = overBudget(this.db, t.sprint_id, t.project_id);
      if (stop) {
        const key = `${t.id}:${stop.slice(0, 40)}:${new Date().toDateString()}`;
        if (!this.budgetTold.has(key)) { this.budgetTold.add(key); this.postMessage(t.chat_id, "event", `**${t.title}** is waiting. ${stop}`); }
        continue;
      }
      // One task per developer at a time: an agent has one desk.
      let worker = this.agent(t.worker_id);
      if (!worker || !worker.enabled) {
        worker = teamAgents(this.db, teamOfChat(this.db, t.chat_id), "worker").find((a) => !this.busyAgents.has(a.id));
        if (!worker) continue;
        this.db.prepare("UPDATE tasks SET worker_id = ? WHERE id = ?").run(worker.id, t.id);
      }
      if (this.busyAgents.has(worker.id) || this.isAgentReserved(worker.id)) {
        const key = `${t.id}:wait-dev:${worker.id}`;
        if (!this.budgetTold.has(key)) {
          this.budgetTold.add(key);
          this.postMessage(t.chat_id, "event", `Waiting for ${worker.name}`);
        }
        continue;
      }
      // A new wait for this developer later gets its own message.
      this.budgetTold.delete(`${t.id}:wait-dev:${worker.id}`);
      const ctrl = new AbortController();
      this.running.set(t.id, ctrl);
      const workerId = worker.id;
      this.busyAgents.add(workerId);
      const release = () => this.freeSlot(t.id, ctrl, workerId, t.sprint_id);
      this.releases.set(t.id, release);
      this.runTask(t.id, ctrl.signal)
        .catch((err) => this.runCrashed(t.id, ctrl.signal, err))
        .finally(release);
    }
  }

  /** Public so a test can shorten it: how long a run may take to end after Stop before its slot is freed anyway. */
  stopGraceMs = 15000;
  /** The slot-freeing function of each task's current run. */
  private releases = new Map<number, () => void>();

  /**
   * Frees a task's slot (its desk and its place in `running`). Does nothing unless `ctrl` is still the run
   * that holds it, so a run that ends late cannot free a newer run's slot.
   */
  private freeSlot(taskId: number, ctrl: AbortController, workerId: number, sprintId: number | null) {
    if (this.running.get(taskId) !== ctrl) return;
    this.running.delete(taskId);
    this.releases.delete(taskId);
    this.busyAgents.delete(workerId);
    this.setPhase(taskId, null);
    if (this.stopped) return;
    if (sprintId) void this.scrum?.settle(sprintId);
    this.tick();
  }

  /** runTask threw out of its own error handling: the task must not stay "building". */
  private runCrashed(taskId: number, signal: AbortSignal, err: unknown) {
    const message = String((err as Error)?.message ?? err);
    try {
      if (!signal.aborted && ["queued", "building", "verifying", "reviewing"].includes(this.task(taskId).status)) {
        this.db.prepare("UPDATE tasks SET status = 'failed', error = ?, updated_at = datetime('now') WHERE id = ?").run(message, taskId);
      }
    } catch { /* the database may be closed */ }
    try {
      const t = this.task(taskId);
      bus.publish({ type: "task", chatId: t.chat_id, task: t });
    } catch { /* nothing to publish */ }
    console.error(`Task ${taskId} stopped unexpectedly`);
  }

  private isAgentReserved(agentId: number) {
    for (const id of this.running.keys()) if (this.task(id)?.worker_id === agentId) return true;
    return false;
  }

  cancel(taskId: number) {
    const ctrl = this.running.get(taskId);
    const t = this.task(taskId);
    if (ctrl) {
      ctrl.abort();
      this.setPhase(taskId, null);
      // A run that never returns after Stop must not keep the developer busy or block Retry.
      const release = this.releases.get(taskId);
      if (release) setTimeout(release, this.stopGraceMs).unref();
    }
    // Any status but the final ones, also with nothing running behind it (a "building" task left by a lost run).
    if (!["merged", "cancelled"].includes(t.status)) {
      this.updateTask(taskId, { status: "cancelled" });
      if (t.sprint_id) void this.scrum?.settle(t.sprint_id);
      this.tick(); // a task that waited for this one can start
    }
  }

  /** Runs a stopped task again, on its own branch; optionally with another developer. */
  retry(taskId: number, workerId?: number) {
    const t = this.task(taskId);
    if (!["interrupted", "failed", "needs_attention", "cancelled"].includes(t.status)) throw new Error(`Task is ${t.status}`);
    if (t.sprint_id) {
      const sp = this.db.prepare("SELECT number, status FROM sprints WHERE id = ?").get(t.sprint_id) as { number: number; status: string } | undefined;
      // The sprint branch is gone after the release: the work has to be planned again.
      if (sp?.status === "released") throw new Error(`Sprint ${sp.number} was already released. Plan the item again from the backlog.`);
      // A closed sprint that is not released yet can still take the work; keep the item from being planned twice meanwhile.
      if (sp?.status === "done" && t.item_id) {
        this.db.prepare("UPDATE backlog_items SET status = 'in_sprint', sprint_id = ?, updated_at = datetime('now') WHERE id = ? AND status = 'ready' AND sprint_id IS NULL").run(t.sprint_id, t.item_id);
      }
    }
    if (workerId) {
      const w = this.agent(workerId);
      if (!w || w.role !== "worker") throw new Error("Pick a developer agent");
      this.updateTask(taskId, { worker_id: workerId });
    }
    // Out of rounds: a retry is one more fix round with the last feedback. Otherwise the stopped round runs again.
    if (t.status === "needs_attention" && t.feedback) this.updateTask(taskId, { round: t.round + 1 });
    this.updateTask(taskId, { status: "queued", error: "" });
    this.tick();
  }

  // ---------- the pipeline ----------

  private async runTask(taskId: number, signal: AbortSignal) {
    let t = this.task(taskId);
    const project = this.project(t.project_id);
    const worker = this.agent(t.worker_id)!;
    const settings = getSettings(this.db);
    const maxRounds = Math.max(0, Number(settings.max_review_rounds) || 0);
    const verify = json.parse<string[]>(project.verify, []);
    const setup = json.parse<string[]>(project.setup, []);
    const afterBuild = json.parse<string[]>(project.after_build ?? "[]", []);
    const paths = [...json.parse<string[]>(t.paths, []), ...json.parse<string[]>(project.allowed_paths, [])];
    const shell = (project.shell || "auto") as ShellKind;
    // A stopped run is abandoned: whatever it still finishes must not change the task (a retry may own it by now).
    const update = (fields: Partial<TaskRow>) => signal.aborted ? this.task(taskId) : this.updateTask(taskId, fields);
    const say = (text: string, agentId?: number) => { if (!signal.aborted) this.postMessage(t.chat_id, "event", text, agentId); };

    const phase = (text: string) => { if (!signal.aborted) this.setPhase(taskId, text); };

    try {
      phase("Preparing the branch");
      await ensureProjectCheckout(project);
      // A sprint task starts from, is reviewed against and merges into its sprint branch.
      const sprint = t.sprint_id ? this.db.prepare("SELECT * FROM sprints WHERE id = ?").get(t.sprint_id) as { id: number; branch: string; number: number } | undefined : undefined;
      const { wt, branch } = await ensureWorktree(project, join(this.dataDir, "worktrees"), t.slug, false, sprint?.branch);
      if (signal.aborted) return;
      t = update({ branch, worktree: wt, status: "building" });
      phase("Bringing the branch up to date");
      if (sprint) await syncBranch(wt, sprint.branch);
      else {
        // ensureWorktree fetched just now, so origin/<base> is current.
        const start = await baseRef(project);
        const ahead = await catchUpWithBase(wt, start.ref);
        if (start.diverged) this.log(taskId, `${project.base_branch} and origin/${project.base_branch} both have commits the other lacks: this task uses your local ${project.base_branch}. Pull or push to bring them together.`);
        if (ahead) this.log(taskId, `Brought ${branch} up to date with ${project.base_branch} (${ahead} new commit${ahead === 1 ? "" : "s"}); it had no commits of its own.`);
      }

      for (const cmd of setup) {
        phase(`Running setup: ${cmd}`);
        this.log(taskId, `$ ${cmd}`);
        const r = await runCommandLine(cmd, shell, { cwd: wt, timeoutMs: 20 * 60_000, signal, onLine: (l) => this.log(taskId, l) });
        if (r.code !== 0) throw new Error(`Setup failed: ${cmd}\n${tail(r.stderr || r.stdout, 15)}`);
      }

      let feedback = t.round > 0 ? t.feedback : "";
      // What the task did, from the rounds that changed files: a later round that changes nothing must not replace it.
      let delivered = t.round > 0 || t.commit_sha ? t.summary : "";
      for (let round = t.round; ; round++) {
        if (signal.aborted) return;
        const auto = await this.autoModel(worker, {
          work: TASK_WORK.includes(t.work as Work) ? t.work as Work : "backend",
          difficulty: DIFFICULTIES.includes(t.difficulty as Difficulty) ? t.difficulty as Difficulty : "normal",
          step: Math.floor(round / ROUNDS_PER_STEP),
          projectId: t.project_id,
        });
        t = update({ status: "building", round, ...(auto ? { model: auto.model } : {}) });
        const on = auto ? ` on ${auto.model} (${auto.reason})` : "";
        say(round === 0 ? `${worker.name} started **${t.title}**${on}` : `${worker.name} works on review round ${round + 1} of **${t.title}**${on}`, worker.id);

        const prompt = buildWorkerPrompt({ title: t.title, spec: t.spec, branch, round, feedback, paths, verify, afterBuild, envForChecks: !!project.checks_env_file });
        // With an env file for checks the developer is told not to run them, so they are not pre-approved.
        const ownCommands = project.checks_env_file ? undefined : { commands: verify, shell };
        phase(`Waiting for ${worker.name} to finish the build`);
        const built = await this.callAgent({ agent: worker, kind: "build", chatId: t.chat_id, taskId, round, cwd: wt, prompt, mode: "write", signal, wiki: "job", ownCommands, model: auto?.model });
        if (signal.aborted) return;
        if (!built.ok) throw new Error(`${worker.name} did not finish: ${built.error ?? "unknown error"}`);
        update({ summary: built.summary });

        // The project's after-build commands (e.g. a lockfile refresh developers are not allowed to run): their changes are committed with the round.
        for (const cmd of afterBuild) {
          phase(`Running after-build: ${cmd}`);
          this.log(taskId, `$ ${cmd}`);
          const r = await runCommandLine(cmd, shell, { cwd: wt, timeoutMs: 20 * 60_000, signal, onLine: (l) => this.log(taskId, l) });
          if (signal.aborted) return;
          if (r.code !== 0) throw new Error(`After-build command failed: ${cmd}\n${tail(r.stderr || r.stdout, 15)}`);
        }

        phase("Committing the changes");
        const commit = await commitChanges(wt, `${t.title}${round ? ` (round ${round + 1})` : ""}\n\n${built.summary.slice(0, 2000)}`, paths);
        if (signal.aborted) return;
        if (commit.outside.length) {
          throw new Error(`Changed files outside the allowed paths, nothing committed: ${commit.outside.join(", ")}`);
        }
        if (!commit.committed && round === 0) {
          // A restarted task has its earlier work on the branch already: finding nothing left to do is fine then.
          const have = await diffAgainstBase(wt, sprint ? sprint.branch : await comparisonRef(project, wt)).catch(() => "");
          if (!have.trim()) throw new Error("The worker made no changes");
        }
        if (commit.committed) delivered = delivered && round > 0 ? `${delivered}\n\nRound ${round + 1}: ${built.summary.slice(0, 1500)}` : built.summary.slice(0, 3000);
        const summary = delivered || built.summary;
        update({ summary });
        const sha = await headSha(wt);
        if (signal.aborted) return;
        update({ commit_sha: sha });

        // Verify: every command must pass.
        update({ status: "verifying" });
        this.activity(worker.id, "waiting", "running checks", taskId, t.chat_id);
        let failure = "", setupIssue: string | undefined;
        if (verify.length) phase("Running the checks");
        if (verify.length) ({ failure, setupProblem: setupIssue } = await this.runChecks(taskId, t.chat_id, worker, round, verify, shell, wt, signal, project));
        this.activity(worker.id, "idle");
        if (signal.aborted) return;
        if (failure && setupIssue) {
          // Nothing the developer changes in the code can fix this: stop now instead of spending more rounds.
          const error = `A check cannot pass because of the project setup, not the code: ${setupIssue}\n\n${failure}\n\nFix it in the project settings (Verify, Setup or Env file for checks), then press Retry.`;
          update({ status: "needs_attention", error, feedback: "" });
          say(`Checks cannot pass on **${t.title}**: ${setupIssue} This is a project setup problem, so it was not sent back to ${worker.name}. Fix it in the project settings and press Retry.`);
          return;
        }
        if (failure) {
          feedback = `## Verify failed\n${failure}\nFix the cause; do not weaken or skip the check.`;
          if (round >= maxRounds) {
            update({ status: "needs_attention", error: failure, feedback });
            say(`Checks failed on **${t.title}** and no rounds are left:\n${failure}`);
            return;
          }
          update({ feedback });
          say(`Checks failed on **${t.title}**; sending it back to ${worker.name}.`);
          continue;
        }

        // Review.
        const reviewer = this.pickAgent("reviewer", { teamId: teamOfChat(this.db, t.chat_id), preferred: t.reviewer_id });
        if (!reviewer) {
          await this.finishApproved(project, t, wt, branch, summary, "(no reviewer agent configured)", sprint?.id, signal);
          return;
        }
        update({ status: "reviewing", reviewer_id: reviewer.id });
        const base = sprint ? sprint.branch : await comparisonRef(project, wt);
        const diffStat = await diffAgainstBase(wt, base);
        if (signal.aborted) return;
        const specs = t.spec + (feedback ? `\n\n### Round ${round + 1} feedback\n${feedback}` : "");
        phase(`Waiting for ${reviewer.name} to finish the review`);
        const reviewed = await this.callAgent({
          agent: reviewer, kind: "review", chatId: t.chat_id, taskId, round, cwd: wt, mode: "read", output: REVIEW_TOOL, signal,
          prompt: buildReviewPrompt({ title: t.title, specs, branch, base, diffStat, verify }),
        });
        if (signal.aborted) return;
        if (!reviewed.ok || !reviewed.output) throw new Error(`Review by ${reviewer.name} failed: ${reviewed.error ?? "no verdict"}`);
        const verdict = String(reviewed.output.verdict) === "approve" ? "approve" : "changes";
        const reviewText = String(reviewed.output.review ?? "");
        const fixes = (reviewed.output.fixes as string[] | undefined) ?? [];
        update({ verdict, review: reviewText });
        say(`${reviewer.name} reviewed **${t.title}**: **${verdict}**\n\n${reviewText}${fixes.length ? `\n\n**Fixes**\n${fixes.map((f) => `- ${f}`).join("\n")}` : ""}`, reviewer.id);

        if (verdict === "approve") {
          update({ feedback: "" });
          await this.finishApproved(project, this.task(taskId), wt, branch, summary, reviewText, sprint?.id, signal);
          return;
        }
        feedback = `## Review round ${round + 1} (${reviewer.name})\n${fixes.length ? fixes.map((f) => `- ${f}`).join("\n") : reviewText}`;
        if (round >= maxRounds) {
          update({ status: "needs_attention", error: "Reviewer still asks for changes after the last round", feedback });
          return;
        }
        update({ feedback });
      }
    } catch (err) {
      if (signal.aborted) return;
      const message = String((err as Error).message ?? err);
      this.updateTask(taskId, { status: "failed", error: message });
      say(`**${t.title}** failed: ${message}`);
      this.activity(worker.id, "error", message.slice(0, 60), taskId, t.chat_id);
      setTimeout(() => this.activity(worker.id, "idle"), 8000);
    }
  }

  // ---------- approvals ----------

  /** Pauses the run until the user allows or denies the command (or the task is stopped). */
  private askUser(q: { command: string; cwd: string; runId: number; taskId?: number; chatId?: number; agent: AgentRow; signal?: AbortSignal }) {
    const info = this.db.prepare(`INSERT INTO approvals (task_id, run_id, chat_id, agent_id, kind, request, cwd) VALUES (?, ?, ?, ?, 'command', ?, ?)`)
      .run(q.taskId ?? null, q.runId, q.chatId ?? null, q.agent.id, q.command, q.cwd);
    const id = Number(info.lastInsertRowid);
    this.activity(q.agent.id, "waiting", "needs your OK", q.taskId, q.chatId);
    bus.publish({ type: "approval", approval: this.approval(id) });
    return new Promise<{ allowed: boolean; by?: string }>((resolve) => {
      const finish = (answer: { allowed: boolean; by?: string }) => {
        this.pendingApprovals.delete(id);
        this.activity(q.agent.id, answer.allowed ? "running" : "thinking", answer.allowed ? q.command.slice(0, 60) : "carrying on without it", q.taskId, q.chatId);
        resolve(answer);
      };
      this.pendingApprovals.set(id, finish);
      q.signal?.addEventListener("abort", () => {
        if (!this.pendingApprovals.has(id)) return;
        this.db.prepare("UPDATE approvals SET status = 'expired', decided_at = datetime('now') WHERE id = ?").run(id);
        bus.publish({ type: "approval", approval: this.approval(id) });
        finish({ allowed: false, by: "stopped" });
      }, { once: true });
    });
  }

  approval(id: number) {
    return this.db.prepare(`SELECT ap.*, a.name AS agent, t.title AS task, c.title AS chat, p.name AS project
      FROM approvals ap LEFT JOIN agents a ON a.id = ap.agent_id LEFT JOIN tasks t ON t.id = ap.task_id
      LEFT JOIN chats c ON c.id = ap.chat_id LEFT JOIN projects p ON p.id = c.project_id WHERE ap.id = ?`).get(id) as Record<string, unknown> | undefined;
  }

  /**
   * The user's answer. "always" adds a rule to the agent's allowed list: the given prefix (all commands that start
   * with it) or the exact command. Commands with pipes or redirects can only be allowed once.
   */
  decide(id: number, d: { allow: boolean; always?: boolean; prefix?: string; by: string }) {
    const row = this.approval(id);
    if (!row) throw new Error("Not found");
    if (row.status !== "pending") throw new Error(`Already ${row.status}`);
    const resolve = this.pendingApprovals.get(id);
    let rule = "";
    if (d.allow && d.always) {
      const command = String(row.request);
      if (/[|><`]|\$\(/.test(command)) throw new Error("Commands with pipes, redirects or $( ) can only be allowed once");
      const prefix = (d.prefix ?? command).trim();
      if (!prefix || !command.startsWith(prefix)) throw new Error("The rule must be the start of the command");
      rule = prefix === command ? `Bash(${prefix})` : `Bash(${prefix}:*)`;
      const agent = this.agent(Number(row.agent_id));
      if (agent) {
        const list = json.parse<string[]>(agent.allowed_tools, []);
        const base = list.length ? list : agent.role === "worker" ? [...DEFAULT_WORKER_TOOLS] : [];
        if (!base.includes(rule)) base.push(rule);
        this.db.prepare("UPDATE agents SET allowed_tools = ? WHERE id = ?").run(JSON.stringify(base), agent.id);
      }
    }
    this.db.prepare("UPDATE approvals SET status = ?, decided_by = ?, rule = ?, decided_at = datetime('now') WHERE id = ?")
      .run(d.allow ? "allowed" : "denied", d.by, rule, id);
    bus.publish({ type: "approval", approval: this.approval(id) });
    // No waiting run (server restarted): the decision is recorded, the rule still applies next time.
    resolve?.({ allowed: d.allow, by: d.by });
    return this.approval(id);
  }

  /**
   * Runs the verify commands as a "checks" run, so they show in the task's Activity like an agent call.
   * The project's env file (if set) is in the worktree only while they run. `setupProblem` is set when the failure is the
   * project's setup (missing script, command, environment variable), which no code change fixes.
   */
  private async runChecks(taskId: number, chatId: number, worker: AgentRow, round: number, verify: string[], shell: ShellKind, wt: string, signal: AbortSignal, project: ProjectRow) {
    const runId = this.startRun({ taskId, chatId, agent: worker, kind: "checks", round, model: "", engine: "shell" });
    const t0 = Date.now();
    const transcript: TranscriptEntry[] = [];
    let failure = "", setupIssue: string | undefined, stopped = false;
    let envFile: EnvFileHandle = { note: "", cleanup: () => {} };
    try {
      envFile = placeEnvFile(project.path, wt, project.checks_env_file ?? "", project.checks_env_target || ".env");
      if (envFile.note) this.log(taskId, envFile.note);
      for (const cmd of verify) {
        this.log(taskId, `$ ${cmd}`);
        const started = Date.now();
        const r = await runCommandLine(cmd, shell, { cwd: wt, timeoutMs: 30 * 60_000, signal, onLine: (l) => this.log(taskId, l) });
        const out = tail(`${r.stdout}\n${r.stderr}`, 80);
        // Stop pressed while it ran: the command was ended by us, so it did not fail and says nothing about the code.
        const cut = signal.aborted && r.code !== 0;
        const entry: TranscriptEntry = { t: started - t0, kind: "tool", tool: "command", input: cmd, output: `exit ${r.code}${r.timedOut ? " (timed out)" : ""}${cut ? " (stopped)" : ""}\n${out}`, isError: r.code !== 0, ms: Date.now() - started };
        transcript.push(entry);
        this.step(runId, taskId, entry);
        if (cut) { stopped = true; break; }
        if (r.code !== 0) {
          failure = `\`${cmd}\` failed (exit ${r.code}):\n\`\`\`\n${tail(`${r.stdout}\n${r.stderr}`, 40)}\n\`\`\``;
          setupIssue = setupProblem(`${r.stdout}\n${r.stderr}`);
          break;
        }
      }
    } catch (err) {
      // The env file could not be placed: a project setting problem, not the developer's.
      failure = (err as Error).message;
      setupIssue = failure;
      const entry: TranscriptEntry = { t: Date.now() - t0, kind: "error", text: failure, isError: true };
      transcript.push(entry);
      this.step(runId, taskId, entry);
    } finally {
      envFile.cleanup();
    }
    this.endRun(runId, { ok: !failure && !stopped, summary: stopped ? "Stopped while the checks were running" : failure ? "A check failed" : "All checks passed", turns: transcript.length, costUsd: null,
      tokensIn: 0, cacheRead: 0, cacheWrite: 0, tokensOut: 0, seconds: Math.round((Date.now() - t0) / 1000), transcript }, []);
    return { failure, setupProblem: setupIssue };
  }

  /** Approved in a sprint: no pull request; the work merges into the sprint branch, one task at a time. */
  private async mergeIntoSprint(project: ProjectRow, t: TaskRow, sprintId: number, summary: string) {
    const sprint = this.db.prepare("SELECT * FROM sprints WHERE id = ?").get(sprintId) as { branch: string };
    const run = async () => {
      const swt = await ensureSprintWorktree(project, join(this.dataDir, "worktrees"), sprintId, sprint.branch);
      const r = await squashInto(swt, t.branch, `${t.title}\n\n${summary.slice(0, 3000)}`);
      if (!r.ok) {
        this.updateTask(t.id, { status: "needs_attention", error: `Conflicts with work already in the sprint branch: ${r.conflicts.join(", ")}. Retry it after the other tasks are done.` });
        this.postMessage(t.chat_id, "event", `**${t.title}** conflicts with the sprint branch (${r.conflicts.join(", ")}). Retry it once the other tasks have merged.`);
        return;
      }
      await removeWorktree(project, t.worktree, t.branch, true);
      this.updateTask(t.id, { status: "merged", worktree: "" });
      if (t.item_id) this.db.prepare("UPDATE backlog_items SET status = 'done', sprint_id = ?, updated_at = datetime('now') WHERE id = ?").run(sprintId, t.item_id);
      this.postMessage(t.chat_id, "event", `**${t.title}** passed QA and is merged into the sprint branch \`${sprint.branch}\`.`);
      void this.scrum?.mergedLate(sprintId, t.title);
    };
    const prev = this.sprintMerges.get(sprintId) ?? Promise.resolve();
    const next = prev.then(run, run);
    this.sprintMerges.set(sprintId, next.catch(() => {}));
    await next;
  }

  private async finishApproved(project: ProjectRow, t: TaskRow, wt: string, branch: string, summary: string, review: string, sprintId?: number, signal?: AbortSignal) {
    if (signal?.aborted) return;
    if (sprintId) {
      this.setPhase(t.id, "Merging into the sprint branch");
      return this.mergeIntoSprint(project, t, sprintId, summary);
    }
    let pr = t.pr_url;
    if (getSettings(this.db).push_and_pr === "true" && process.env.AGENTDESK_DEMO !== "1") {
      this.setPhase(t.id, "Pushing and opening the pull request");
      try {
        const body = `${summary}\n\n---\n**Review**\n\n${review}\n\nCost $${t.cost_usd.toFixed(2)} · ${(t.tokens / 1e6).toFixed(1)}M tokens`;
        pr = pr ? (await prComment(project, wt, branch, body), pr) : await pushAndOpenPr(project, wt, branch, t.title, body);
      } catch (err) {
        this.postMessage(t.chat_id, "event", `Push / PR for **${t.title}** failed: ${(err as Error).message}`);
      }
    }
    if (signal?.aborted) return;
    this.updateTask(t.id, { status: "approved", pr_url: pr || "" });
    // The message carries the task's Merge button, so the chat where the work was asked for can merge it.
    // God mode merges approved work by itself, one merge at a time, so tasks that wait for it can start.
    if (project.autonomy !== "god") {
      this.postMessage(t.chat_id, "event", `**${t.title}** is ready to merge${pr ? ` · [pull request](${pr})` : ""}.`, undefined, { merge_ids: [t.id] });
    } else {
      this.autoMerges = this.autoMerges.then(async () => {
        if (this.stopped || this.task(t.id)?.status !== "approved") return;
        await this.merge(t.id);
        this.tick();
      }).catch((err) => {
        if (!this.stopped) this.postMessage(t.chat_id, "event", `God mode could not merge **${t.title}**: ${(err as Error).message}`, undefined, { merge_ids: [t.id] });
      });
    }
  }

  async merge(taskId: number): Promise<string> {
    const t = this.task(taskId);
    if (t.status !== "approved") throw new Error(`Task is ${t.status}, not approved`);
    const project = this.project(t.project_id);
    const msg = `${t.title}\n\n${t.summary.slice(0, 3000)}\n\nCost: $${t.cost_usd.toFixed(2)}, ${t.tokens} tokens`;
    const result = await mergeTask(project, t.worktree, t.branch, msg);
    if (!result.startsWith("Complete")) this.updateTask(taskId, { status: "merged" });
    this.postMessage(t.chat_id, "event", `**${t.title}**: ${result}.`);
    if (!result.startsWith("Complete")) this.afterPlanMerged(t);
    if (!result.startsWith("Complete") && !t.sprint_id) {
      this.refreshes = this.refreshes.then(() => this.refreshApproved(project, t)).catch((err) => {
        if (!this.stopped) this.postMessage(t.chat_id, "event", `Bringing the other approved tasks up to date failed: ${(err as Error).message}`);
      });
    }
    return result;
  }

  /**
   * Once every task of a plan is merged (or cancelled), say what comes next: the step the planner named in \`next\`
   * and the project's Road map page. The chat shows a "Plan next step" button for it, which only fills the message box.
   */
  private afterPlanMerged(t: TaskRow) {
    if (!t.message_id || t.sprint_id) return;
    const siblings = this.db.prepare("SELECT title, status FROM tasks WHERE message_id = ?").all(t.message_id) as { title: string; status: string }[];
    const open = siblings.filter((s) => s.status !== "merged" && s.status !== "cancelled");
    if (open.length) {
      this.postMessage(t.chat_id, "event", `Still open from this plan: ${open.map((s) => `**${s.title}** (${s.status.replace("_", " ")})`).join(", ")}.`);
      return;
    }
    const msg = this.db.prepare("SELECT plan FROM messages WHERE id = ?").get(t.message_id) as { plan: string | null } | undefined;
    const next = String(json.parse<{ next?: unknown }>(msg?.plan ?? null, {}).next ?? "").trim().slice(0, 300);
    // With the project wiki off, agents do not keep the Road map page, so it is not offered.
    const wikiOff = this.project(t.project_id)?.project_wiki === 0;
    const roadmap = wikiOff ? undefined
      : this.db.prepare("SELECT id FROM documents WHERE project_id = ? AND slot = 'roadmap'").get(t.project_id) as { id: number } | undefined;
    const merged = siblings.filter((s) => s.status === "merged").length;
    const cancelled = siblings.length - merged;
    const text = cancelled ? `This plan is done: ${merged} merged, ${cancelled} cancelled.`
      : siblings.length > 1 ? `All ${siblings.length} tasks from this plan are merged.` : "This plan is merged.";
    // The step itself is shown by the card under the message.
    this.postMessage(t.chat_id, "event", text, undefined,
      next || roadmap ? { next_step: { text: next, roadmap_id: roadmap?.id ?? null } } : undefined);
  }

  /**
   * After a merge, the project's other approved tasks get the new base merged in, so their pull requests stay
   * mergeable and are checked against the merged code. While a task is checked it is `verifying` and counts as
   * running, so Merge and Discard are refused and Stop ends it. Clean and the checks pass: approved again (and pushed
   * when AgentDesk pushes). A check fails: Needs attention with the failure as feedback (Retry fixes it). A conflict,
   * checks that cannot run, or Stop: the branch is left as it was.
   */
  private async refreshApproved(project: ProjectRow, merged: TaskRow) {
    const ids = (this.db.prepare(`SELECT id FROM tasks WHERE project_id = ? AND status = 'approved' AND sprint_id IS NULL AND id != ? ORDER BY id`)
      .all(project.id, merged.id) as { id: number }[]).map((r) => r.id);
    if (!ids.length || this.stopped) return;
    if (await projectHasRemote(project)) await git(project.path, "fetch", "origin", "--quiet").catch(() => "");
    const base = (await baseRef(project)).ref;
    for (const id of ids) {
      if (this.stopped) return;
      const task = this.task(id); // it may have been merged or discarded while earlier ones were checked
      if (task.status !== "approved" || !task.worktree || !existsSync(task.worktree) || this.running.has(id)) continue;
      const ctrl = new AbortController();
      this.running.set(id, ctrl);
      try {
        await this.refreshTask(project, task, merged, base, ctrl.signal);
      } catch (err) {
        if (this.stopped) return;
        if (!ctrl.signal.aborted) this.updateTask(id, { status: "approved" });
        this.postMessage(task.chat_id, "event", `Bringing **${task.title}** up to date failed: ${(err as Error).message}`);
      } finally {
        if (this.running.get(id) === ctrl) { this.running.delete(id); this.setPhase(id, null); }
      }
      if (!this.stopped) this.tick();
    }
  }

  private async refreshTask(project: ProjectRow, t: TaskRow, merged: TaskRow, base: string, signal: AbortSignal) {
    const say = (text: string) => this.postMessage(t.chat_id, "event", text);
    this.updateTask(t.id, { status: "verifying" });
    this.setPhase(t.id, "Bringing the approved task up to date");
    const before = await headSha(t.worktree, false);
    const putBack = () => git(t.worktree, "reset", "--keep", before);
    const r = await mergeBaseInto(t.worktree, base);
    const verify = json.parse<string[]>(project.verify, []);
    const worker = this.agent(t.worker_id);
    let failure = "", problem: string | undefined;
    try {
      if (r.merged && !signal.aborted) {
        this.log(t.id, `Merged ${r.merged} new commit${r.merged === 1 ? "" : "s"} of ${project.base_branch} into ${t.branch} after ${merged.title} was merged.`);
        if (verify.length && !worker) problem = "the task's developer no longer exists";
        else if (verify.length && worker) {
          ({ failure, setupProblem: problem } = await this.runChecks(t.id, t.chat_id, worker, t.round, verify, (project.shell || "auto") as ShellKind, t.worktree, signal, project));
        }
      }
    } catch (err) {
      if (r.merged && !this.stopped) await putBack(); // never leave an unchecked merge on an approved branch
      throw err;
    }
    if (this.stopped) return;
    if (signal.aborted) { // Stop: the task is already cancelled
      if (r.merged) await putBack();
      return;
    }
    if (r.conflicts.length) {
      this.updateTask(t.id, { status: "approved" });
      say(`**${t.title}** conflicts with **${merged.title}**, which was just merged (${r.conflicts.join(", ")}). Its branch is unchanged; resolve the conflict before merging it.`);
      return;
    }
    if (problem) {
      await putBack();
      if (signal.aborted) return;
      this.updateTask(t.id, { status: "approved" });
      say(`**${t.title}** was not checked against **${merged.title}**: ${problem.replace(/\.$/, "")}. Its branch is unchanged. This is not a code problem; see the project settings.`);
      return;
    }
    if (failure) {
      this.updateTask(t.id, { status: "needs_attention", error: `Checks fail after merging ${project.base_branch}`, feedback: `After ${merged.title} was merged into ${project.base_branch} and merged into this branch, a check fails. Fix it:\n\n${failure}` });
      say(`**${t.title}** no longer passes its checks with **${merged.title}** merged. Retry it so the developer can fix that.`);
      return;
    }
    // Only a branch AgentDesk has pushed itself (it has a pull request), and only while pushing is switched on.
    if (r.merged && t.pr_url && getSettings(this.db).push_and_pr === "true" && process.env.AGENTDESK_DEMO !== "1") {
      await pushBranch(project, t.worktree, t.branch);
      if (signal.aborted) return;
    }
    this.updateTask(t.id, { status: "approved" });
    if (r.merged) say(`**${t.title}** is up to date with **${merged.title}**${verify.length ? " and its checks still pass" : ""}.`);
  }

  async discard(taskId: number) {
    const t = this.task(taskId);
    if (this.running.has(taskId)) throw new Error("Stop the task first");
    // Discard = the branch is gone: local worktree and branch, and the pushed branch (an open PR closes with it).
    if (t.branch) await removeWorktree(this.project(t.project_id), t.worktree, t.branch, true, true);
    this.updateTask(taskId, { status: "cancelled", worktree: "" });
  }

  /** Reads a repository with the planner (read-only) and drafts the project notes every agent gets. */
  async draftProjectNotes(path: string): Promise<string> {
    const projectId = (this.db.prepare("SELECT id FROM projects WHERE path = ?").get(path) as { id: number } | undefined)?.id;
    const planner = pickPlanner(this.db, { projectId });
    if (!planner) throw new Error("Create a planner agent first; it writes the draft.");
    const r = await this.callAgent({
      agent: planner, kind: "notes", cwd: path, mode: "read", output: NOTES_TOOL,
      projectId,
      prompt: `Read this repository and write short project notes for AI developer agents that will work in it.
Cover, in Markdown, under 60 lines: what the project is (2 lines), a code map (folder/file → what lives there),
how to build, run and test it (exact commands), conventions to follow, and things not to touch (secrets, generated files).
Only state what you saw in the files; say "unknown" where you could not find something.
${WIKI_LINE}`,
    });
    if (!r.ok || !r.output) throw new Error(r.error ?? "No notes returned");
    return String(r.output.notes ?? "");
  }

  activeTaskIds() {
    return [...this.running.keys()];
  }
}

/** Applies a structured `wiki` field (planner, Scrum, review, notes, security, Claude CLI) and records each result on the run. */
function noteWiki(db: DB, projectId: number, result: EngineResult, lines: string[]) {
  const wiki = result.output?.wiki;
  if (!Array.isArray(wiki) || !wiki.length) return;
  const outcomes = applyWikiWrites(db, projectId, wiki as WikiWrite[]);
  for (const o of outcomes) lines.push(`wiki: ${o.result}`);
  const entry: TranscriptEntry = { t: result.transcript?.at(-1)?.t ?? 0, kind: "note", tool: "wiki", text: outcomes.map((o) => o.result).join("\n") };
  result.transcript = [...(result.transcript ?? []), entry];
}

function firstLine(text: string) {
  return (text || "").split(/\r?\n/).find((l) => l.trim())?.slice(0, 80) ?? "";
}

type PlanTask = { slug: string; title: string; spec: string; paths?: string[]; worker?: string; after?: string[]; key?: string; work?: string; difficulty?: string };

/** The slug form of a planner name: lower case, dashes, at most 40 characters. */
export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** The planner's suggested replies: at most 3, with a short label and a message; duplicates and empty ones dropped. */
export function normalizeSuggestions(raw: unknown): { label: string; message: string }[] {
  const out: { label: string; message: string }[] = [];
  for (const s of Array.isArray(raw) ? raw : []) {
    if (!s || typeof s !== "object") continue;
    const message = String((s as { message?: unknown }).message ?? "").trim().slice(0, 500);
    const label = (String((s as { label?: unknown }).label ?? "").trim() || message).slice(0, 60);
    if (!message || out.some((o) => o.message === message)) continue;
    out.push({ label, message });
    if (out.length === 3) break;
  }
  return out;
}

export function normalizePlan(raw: Record<string, unknown>, existing: string[]): { reply: string; tasks: PlanTask[]; next?: string } {
  const used = new Set(existing);
  const tasks = (Array.isArray(raw.tasks) ? raw.tasks : []).slice(0, 12).map((t: Record<string, unknown>, i: number) => {
    let slug = slugify(String(t.slug || t.title || `task-${i + 1}`)) || `task-${i + 1}`;
    const base = slug;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
    used.add(slug);
    return {
      slug, title: String(t.title || slug), spec: String(t.spec || ""),
      paths: Array.isArray(t.paths) ? t.paths.map(String) : [], worker: t.worker ? String(t.worker) : undefined,
      // \`key\` is the slug the planner wrote (before a -2 was added), so \`after\` in the same plan finds it.
      after: Array.isArray(t.after) ? t.after.map((a: unknown) => slugify(String(a))).filter(Boolean) : [], key: base,
      // Automatic models: anything but the listed values is dropped (the task then runs as normal code work).
      work: TASK_WORK.includes(t.work as Work) ? String(t.work) : "",
      difficulty: DIFFICULTIES.includes(t.difficulty as Difficulty) ? String(t.difficulty) : "",
    };
  }).filter((t) => t.spec.trim());
  const next = typeof raw.next === "string" ? raw.next.trim().slice(0, 300) : "";
  return { reply: String(raw.reply ?? ""), tasks, ...(next && tasks.length ? { next } : {}) };
}
