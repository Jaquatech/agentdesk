import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Engine, EngineRequest, EngineResult, TranscriptEntry } from "./types.ts";
import { parseAllowedTools, DEFAULT_WORKER_TOOLS } from "./types.ts";
import { runProgram, tail } from "../orchestrator/shell.ts";
import { projectNotes } from "./projectNotes.ts";
import { CLAUDE_WIKI_INSTRUCTIONS, claudeAttachmentPrompt, lastJsonBlock, takeWikiFromSummary } from "./claudeCli.ts";
import { callCost } from "../pricing.ts";

/** Read-only commands a planner or reviewer may run (the review prompt asks for `git diff base...HEAD`). */
const READ_COMMANDS = ["git diff", "git log", "git show", "git status", "ls"];

/**
 * Always refused, in both modes. Deny beats allow in Antigravity, so `git diff --output=../x` stays refused even
 * though `git diff` is allowed. MCP servers and web access are never needed for a task.
 */
const DENY_RULES = [
  "command(regex:git .*(--output|--ext-diff|--textconv).*)",
  "mcp(*)", "read_url(*)", "execute_url(*)",
];

/**
 * Antigravity's `command(<prefix>)` rules for an agent's allowed list (same syntax as Claude Code: `Bash(npm test:*)`).
 * A prefix rule matches one plain command only: `git status && touch x` is refused even with `command(git status)` allowed.
 * File tools are left out: in accept-edits mode Antigravity lets the agent read and write inside the workspace only.
 */
export function agyCommandRules(mode: "read" | "write", rules: string[]): string[] {
  if (mode !== "write") return READ_COMMANDS.map((c) => `command(${c})`);
  const out: string[] = [];
  for (const raw of rules) {
    const bash = /^Bash\((.*)\)$/.exec(raw.trim())?.[1]?.trim();
    if (bash === undefined) continue;
    const cmd = bash.endsWith(":*") ? bash.slice(0, -2) : bash.endsWith(" *") ? bash.slice(0, -2) : bash;
    if (!cmd.trim() || /[()]/.test(cmd)) continue; // a ")" would end the rule early. "Bash(*)" becomes "command(*)", as in Claude Code
    out.push(`command(${cmd.trim()})`);
  }
  return [...new Set(out)];
}

/** The session-only settings passed with `--settings`. Nothing is saved to the user's own settings.json. */
export function agySettings(mode: "read" | "write", rules: string[], useKey: boolean): Record<string, unknown> {
  return {
    // Pinned: a user setting of always-proceed would otherwise run every command without asking.
    toolPermission: "request-review",
    allowNonWorkspaceAccess: false,
    permissions: {
      allow: agyCommandRules(mode, rules),
      deny: mode === "write" ? DENY_RULES : ["write_file(*)", ...DENY_RULES],
    },
    ...(useKey ? { modelProvider: "gemini" } : {}),
  };
}

/**
 * Which tools to use, added to every prompt (about 400 characters). Measured: without it the agent searched with
 * `grep` through run_command, was refused, and ended its turn. agy's own search and file tools need no permission.
 */
export function agyToolsNote(mode: "read" | "write", commandRules: string[]): string {
  const prefixes = commandRules.map((r) => /^command\((.*)\)$/.exec(r)?.[1]).filter((c): c is string => !!c && c !== "*");
  const files = mode === "write" ? "read and edit files with your file tools" : "read files with view_file; do not write any file";
  const run = commandRules.includes("command(*)") ? "run_command may run any command."
    : prefixes.length ? `run_command runs only commands that start with: ${prefixes.map((c) => `\`${c}\``).join(", ")}. One plain command per call (no &&, ; or |).`
    : "run_command is not available.";
  return `\n\n# Tools in this run\nSearch with grep_search, find_by_name and list_dir, and ${files}; they need no permission. ${run} Any other command is refused and ends your turn, so do not try it.`;
}

/** `agy` from AGENTDESK_AGY_BIN, else PATH, else the installer's ~/.local/bin (not on PATH for a server started outside a login shell). */
export function agyProgram(): string {
  if (process.env.AGENTDESK_AGY_BIN) return process.env.AGENTDESK_AGY_BIN;
  const local = join(homedir(), ".local", "bin", process.platform === "win32" ? "agy.exe" : "agy");
  const onPath = (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":")
    .some((d) => d && existsSync(join(d, process.platform === "win32" ? "agy.exe" : "agy")));
  return !onPath && existsSync(local) ? local : "agy";
}

/** The parts of agy's stream-json lines that are read here. */
type AgyUsage = { input_tokens?: number; output_tokens?: number; thinking_tokens?: number; cache_read_tokens?: number };
type AgyStep = {
  step_index?: number; state?: string; step_type?: string; text_delta?: string; tool_name?: string; usage?: AgyUsage;
  duration_seconds?: number;
  tool_info?: { name?: string; parameters?: Record<string, unknown>; output?: unknown; error?: { type?: string; message?: string } };
};
type AgyResult = {
  status?: string; response?: string; error?: unknown; num_turns?: number; usage?: AgyUsage;
  structured_output?: unknown; denied_actions?: { action?: string; display_name?: string }[];
};
type AgyEvent = { event?: string; step_update?: AgyStep; result?: AgyResult };

/**
 * Runs Google's Antigravity CLI headless (`agy -p`) in the worktree. Uses the user's own `agy` sign-in, or the
 * provider's key as a Gemini API key. Antigravity has no turn limit flag; the agent's timeout still applies.
 */
export class AntigravityCliEngine implements Engine {
  constructor(private program = agyProgram()) {}

  async run(req: EngineRequest): Promise<EngineResult> {
    const t0 = Date.now();
    const write = req.mode === "write";
    const rules: string[] = write && req.agent.allowed_tools && req.agent.allowed_tools !== "[]"
      ? JSON.parse(req.agent.allowed_tools)
      : DEFAULT_WORKER_TOOLS;
    parseAllowedTools(rules); // validates the list shape
    const own = (req.ownCommands?.commands ?? []).map((c) => c.trim()).filter((c) => /^[A-Za-z0-9 ._/\\:=@+-]+$/.test(c)).map((c) => `Bash(${c})`);

    // agy reads AGENTS.md and GEMINI.md itself, not CLAUDE.md; pass that as text like the Claude CLI engine does.
    const settings = agySettings(req.mode, [...rules, ...own], !!req.provider.apiKey);
    const allow = (settings.permissions as { allow: string[] }).allow;
    let prompt = `${req.system}${projectNotes(req.cwd)}\n\n${req.prompt}${agyToolsNote(req.mode, allow)}`;
    const files = req.attachments?.paths ?? [];
    prompt += claudeAttachmentPrompt(req.attachments, "your file reading tool");
    if (req.output) {
      prompt += `\n\n# Output\nYour final answer is one JSON object (${req.output.description}). Its schema is enforced.`;
    } else if (req.writeWiki) {
      prompt += CLAUDE_WIKI_INSTRUCTIONS;
    }

    // Settings and schema go in files: inline JSON does not survive cmd.exe quoting on Windows.
    const tmp = mkdtempSync(join(tmpdir(), "agentdesk-agy-"));
    const settingsFile = join(tmp, "settings.json");
    writeFileSync(settingsFile, JSON.stringify(settings));
    const args = ["--input-format=stream-json", "--output-format=stream-json", "--mode=accept-edits", `--settings=${settingsFile}`,
      "--disable-slash-commands"];
    if (req.provider.model) args.push(`--model=${req.provider.model}`);
    if (req.output) {
      const schemaFile = join(tmp, "schema.json");
      writeFileSync(schemaFile, JSON.stringify(req.output.input_schema));
      args.push(`--json-schema=${schemaFile}`);
    }
    // Attachments live outside the worktree; let agy read their folder.
    for (const d of new Set(files.map((f) => dirname(f)))) args.push(`--add-dir=${d}`);
    // `-p=` with an empty value: the prompt comes as one stream-json message on stdin, so its length is not limited by the command line.
    args.push("-p=");

    let result = null as AgyResult | null;
    const transcript: TranscriptEntry[] = [{ t: 0, kind: "prompt", text: prompt.slice(0, 60_000) }];
    req.onStep?.(transcript[0]);
    const add = (e: Omit<TranscriptEntry, "t">) => {
      if (transcript.length >= 600) return;
      const entry = { t: Date.now() - t0, ...e };
      transcript.push(entry);
      req.onStep?.(entry);
    };
    const texts = new Map<number, string>();
    let lastText = "";
    const price = req.provider.price;
    const refused: string[] = [];
    let r: Awaited<ReturnType<typeof runProgram>>;
    try {
      r = await runProgram(this.program, args, {
        cwd: req.cwd,
        env: req.provider.apiKey ? { GEMINI_API_KEY: req.provider.apiKey } : {},
        stdin: JSON.stringify({ event: "user", message: { content: prompt } }) + "\n",
        timeoutMs: (req.agent.timeout_min || 60) * 60_000,
        signal: req.signal,
        onLine: (line, stream) => {
          if (stream === "stderr") { if (line.trim()) req.onLog?.(line); return; }
          let ev: AgyEvent;
          try { ev = JSON.parse(line); } catch { return; }
          if (ev.event === "result" && ev.result) { result = ev.result; return; }
          const s = ev.step_update;
          if (ev.event !== "step_update" || !s) return;
          const idx = s.step_index ?? -1;
          if (s.step_type === "agent_response") {
            const text = (texts.get(idx) ?? "") + (s.text_delta ?? "");
            texts.set(idx, text);
            if (s.state !== "ACTIVE" && text.trim()) {
              lastText = text.trim();
              req.onActivity?.("thinking");
              req.onLog?.(text.slice(0, 500));
              const u = s.usage ? usageOf(s.usage) : undefined;
              // Same shape as the API loop: `in` counts cached input too.
              add({ kind: "model", text: text.slice(0, 20_000), ms: s.duration_seconds ? Math.round(s.duration_seconds * 1000) : undefined,
                tokens: u ? { in: u.input + u.cacheRead, out: u.output, cacheRead: u.cacheRead } : undefined });
            }
            return;
          }
          if (s.step_type !== "tool") return;
          const name = String(s.tool_name ?? s.tool_info?.name ?? "tool");
          const input = s.tool_info?.parameters ?? {};
          if (s.state === "ACTIVE") {
            if (name === "update_steps") return;
            const { state, detail } = describeAgyTool(name, input);
            req.onActivity?.(state, detail);
            req.onLog?.(`→ ${detail}`);
            add({ kind: "tool", tool: name, input });
            return;
          }
          if (name === "update_steps") return;
          const err = s.tool_info?.error?.message;
          if (err) {
            add({ kind: "tool", tool: "result", output: err.slice(0, 8_000), isError: true });
            if (/permission check failed|denied permission/i.test(err)) refused.push(`${name} ${JSON.stringify(input).slice(0, 300)}`);
          } else {
            const out = s.tool_info?.output;
            add({ kind: "tool", tool: "result", output: (typeof out === "string" ? out : JSON.stringify(out ?? "")).slice(0, 8_000) });
          }
        },
      });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }

    const seconds = Math.round((Date.now() - t0) / 1000);
    const res = result as AgyResult | null;
    if (!res) {
      return { transcript, ok: false, summary: "", turns: 0, costUsd: null, tokensIn: 0, cacheRead: 0, cacheWrite: 0, tokensOut: 0, seconds,
        error: r.code === 127 || /ENOENT/.test(r.stderr) ? `Antigravity CLI not found (${this.program}). Install it or set AGENTDESK_AGY_BIN.`
          : `No result from agy (exit ${r.code}${r.timedOut ? ", timed out" : ""}): ${tail(r.stderr || r.stdout, 8)}` };
    }
    // Headless agy cannot stop and ask: a refused call ends the turn. Show each one so the allowed list can be widened.
    for (const d of refused) add({ kind: "error", text: `Refused (not in the allowed list): ${d}` });
    const usage = usageOf(res.usage ?? {});
    // agy's response joins every message of the turn ("Next, I'll ..."); the summary is the last one, as with Claude Code.
    const response = String(res.response ?? "").trim();
    const summary = lastText && response.endsWith(lastText) ? lastText : response;
    const ok = res.status === "SUCCESS";
    const out: EngineResult = {
      transcript,
      ok,
      summary,
      turns: res.num_turns ?? 0,
      // agy reports tokens, not money: priced from the turn's totals when the model has a price, otherwise unknown.
      // Not from the steps: agy puts usage on only some of them (a real build: steps summed to 5% of the total).
      costUsd: price ? Math.round(callCost(price, usage) * 1e6) / 1e6 : null,
      tokensIn: usage.input,
      cacheRead: usage.cacheRead,
      cacheWrite: 0,
      tokensOut: usage.output,
      seconds,
      error: ok ? undefined : `${res.status ?? "error"}: ${String(typeof res.error === "string" ? res.error : JSON.stringify(res.error ?? summary)).slice(0, 300)}`,
    };
    if (req.output && out.ok) {
      const structured = res.structured_output;
      const parsed = structured && typeof structured === "object" && !Array.isArray(structured)
        ? structured as Record<string, unknown> : lastJsonBlock(response);
      if (parsed) out.output = parsed;
      else {
        out.ok = false;
        out.error = refused.length ? `A command was refused before the agent answered: ${refused[0]}` : "The agent did not return the requested JSON object";
      }
    } else if (req.writeWiki && out.ok) {
      const taken = takeWikiFromSummary(summary);
      if (taken.wiki) {
        out.summary = taken.summary;
        out.output = { wiki: taken.wiki };
      }
    }
    if (out.ok && !out.summary && refused.length) {
      out.ok = false;
      out.error = `A command was refused before the agent finished: ${refused[0]}`;
    }
    return out;
  }
}

/** agy's usage as AgentDesk counts it: input without cache reads, thinking billed as output. */
function usageOf(u: AgyUsage) {
  return { input: u.input_tokens ?? 0, output: (u.output_tokens ?? 0) + (u.thinking_tokens ?? 0), cacheRead: u.cache_read_tokens ?? 0, cacheWrite: 0 };
}

function describeAgyTool(name: string, input: Record<string, unknown>) {
  const file = String(input.Path || input.AbsolutePath || input.TargetFile || input.Path || input.SearchPath || input.DirectoryPath || "").split(/[\\/]/).slice(-2).join("/");
  switch (name) {
    case "read_file": case "view_file": case "list_dir": case "find_by_name": case "grep_search": return { state: "reading" as const, detail: `${name} ${file}` };
    case "edit_file": case "write_to_file": case "write_file": case "replace_file_content": case "multi_replace_file_content": case "sed_file": case "notebook_edit":
      return { state: "typing" as const, detail: `${name} ${file}` };
    case "run_command": return { state: "running" as const, detail: String(input.CommandLine ?? "").slice(0, 60) };
    default: return { state: "thinking" as const, detail: name };
  }
}
