import type { DB } from "./db.ts";

/** The development-cycle guide, kept as a generic document so it stays readable after the Guides menu moved. */
const CYCLE = `AgentDesk runs a project in one of two ways. Pick it per project under Projects → **How work is run**.
Both use the same safety net: every task gets its own branch, the verify commands must pass, and a reviewer agent (QA) checks it before anything is merged.

## Free chat: quick changes

1. **You ask** in the project's chat. The team's planner reads the code and proposes tasks.
2. **You press Start N tasks.** Each task starts on its own branch and worktree.
3. **A developer builds it**, the verify commands run, the reviewer approves or asks for changes (up to the fix rounds set in Settings).
4. **You press Merge.** GitHub projects get a pull request first.

Best for: a fix, a small feature, trying an idea. You decide every step.

## Scrum: planned work in sprints

For work that is bigger than one chat: many requests, several developers, and a release at the end. Work moves through the stages below.
The chat of a Scrum project always talks to the product manager, and a bar above it shows which stage you are in.

1. **Set up** (you, once). Make a team with a planner (the **product manager**), one or more developers, a reviewer (QA), and optionally an **architect** and a **security reviewer** (Teams). The gallery on the Agents page has a Scrum product manager and an Architect. Set the project to Scrum and decide how many points one developer does per sprint (default 8).
2. **Backlog** (business owners + product manager). Optionally ask for a **PI** (a goal over several sprints) or a sprint. Then describe what is needed in the chat, in your own words. The product manager turns it into backlog items with a user story and acceptance criteria. You can add items at any stage and ask "review the backlog" for duplicates, gaps and a suggested order.
3. **Refinement** (automatic). Each new item goes on by itself: the **architect** reads the code and writes technical notes (approach, files, tests, a suggested developer), then a **developer** estimates the size in points (1 to 13). When that is done the item is **Ready**. An item sized 13 is too big for a task: split it. If a step fails, the item shows *stopped* with a Retry button.
4. **Priority** (you). On the Backlog & PIs page, move items up or down. The order is the order the sprint is filled in.
5. **Sprint planning** (Scrum master: automatic proposal). Create a sprint. The Scrum master proposes ready items in priority order until the capacity is used (*developers in the team × points per developer*). It stops at the first item that does not fit, so priority is never skipped. Untick or tick items to change the plan, then press **Start sprint**.
6. **The sprint runs** (developers + QA). The sprint gets its own git branch. Every item becomes a task: a developer builds it, the verify commands run, QA reviews it, with fix rounds as needed. An approved task is merged into the **sprint branch**, not into main. Progress messages go to the sprint's own chat. If a task stops, retry it from Running tasks, or press **Close sprint** to send unfinished items back to the backlog.
7. **Sprint complete** (automatic). When every task has merged, the sprint is complete and the product manager writes the **release notes**. Open the sprint to read them.
8. **Security review** (optional). The security reviewer reads everything the sprint changed compared with main: secrets, injection, missing checks, risky dependencies. It reports "no blocking findings" or "issues found" with the details. Worth running before anything customer-facing; skip it for internal tools.
9. **Release to production** (you). Merges the sprint branch into the base branch and pushes it (when the project has a remote). Main is untouched until this moment. The project folder must be on the base branch with no uncommitted changes. If the push is refused (protected branch), the merge stays local and you are told.

## Reading the numbers

- **Token use per sprint** is on each sprint card and adds up under the PI. It is split by kind of work: product manager, refinement, development, QA, security and release notes. Refinement of an item counts for the sprint the item went into; work before that is listed as "not in any sprint yet".
- **Capacity** is a guide, not a promise. Points are relative: calibrate after the first sprint. If the team always finishes early, raise the points per developer; if tasks keep stopping, lower it.
- **Spending limits** (Settings): a cap per day and one per sprint. A banner appears from 80%. At the limit, queued tasks wait and no new agent call starts; raise the limit and work carries on by itself. A task that was mid-call fails with "Budget reached": press Retry. Only finished calls are counted, and local or unpriced models count as $0.
- **One sprint at a time:** release or close the running sprint before starting the next.

## Which model for which role

- **Product manager** — Sonnet. Unclear requests become unclear items for everyone downstream.
- **Architect** — Sonnet (Opus for hard systems). Its notes are what a cheaper developer model follows; planning mistakes spread to every task.
- **Developers** — Haiku for code and logic, Sonnet for UI. Haiku is good enough for routine code at a fraction of the cost; layout and CSS need more.
- **Estimating** — the developer's own model. The same agent that would do the work sizes it.
- **QA reviewer** — Sonnet. Catches the developer's mistakes; reads little and writes little, so it stays cheap.
- **Security reviewer** — Sonnet (Opus for sensitive code). Runs once per sprint over the whole diff, so a stronger model costs little overall.

See **Choosing AI models** for ratings of each model and what your own runs cost.

## Common problems

- **An item stays "refining" or shows stopped.** The team lacks an architect or developer, or a model failed. Fix the team, then Retry on the item.
- **"No ready item fits."** Nothing is Ready yet, or every ready item is bigger than the capacity. Check sizes on the Backlog & PIs page.
- **A task conflicts with the sprint branch.** Two tasks changed the same lines. Retry it after the other tasks have merged, or have the architect give tasks separate files.
- **Release says the folder has uncommitted changes.** Commit or stash your own work in the project folder and check it is on the base branch.
- **Merge says the pull request is a draft.** Fixed in current versions: pull requests open ready for review, and Merge marks older drafts ready first.
`;

/** Intro for the live model guide. The ratings themselves stay computed, so this page does not freeze them. */
const MODELS = `Which model to give which agent. If you are new, use the **start here** models and move up only when a task fails.
When you pick a model for an agent, the form lists what your provider offers for that job, using this guide.

The ratings below are the live guide: solid pips were seen in real runs here, faded pips are expectations. Your own runs are listed on each model when this machine has them.
`;

/** Shared coding and testing notes. No project, data, or customer names: this page is general. */
const GUIDELINES = `How to change code in any project. Names of a particular project, its data, or its customers do not belong on this page.

## Changes

- Match the surrounding code. Small, readable edits. No new package unless the task says so.
- One task changes one concern. Say what is out of scope.
- Secrets and personal data are never printed, logged, or committed.

## Testing

- Every behaviour change has a check that fails without the change and passes with it.
- Run the project's verify commands. A check that cannot run (missing script, missing setting) is a setup problem, not a reason to delete the check.
- Prefer the smallest test that proves the change. Do not weaken a check to make it pass.
- A task is not done while its checks fail.
`;

const STANDARDS = `How to work to a high standard in any project. It adds to the coding guidelines: those say how to change code, this says when a change is good enough. Names of a particular project, its data, or its customers do not belong on this page.

## Principles

- **Find the twin before you write.** Open the existing file that does the same job well and copy its shape, names and order.
- **Every convention gets a check.** If a script can enforce it (lint rule, type check, test), it does. A rule that lives only in memory gets broken.
- **Pass means exit code 0.** Judge a check by its exit code, never by reading its output.
- **A fix comes with the test that fails without it.**
- **Decisions are pure, effects sit at the edge.** Logic goes in small functions with plain inputs and tests; network, files and the screen only call them.
- **Untrusted input stays text.** Output from a model, an agent, a file or a tool is shown as text, never run or used as a path, command or URL without validation.
- **Measure before optimizing,** and say what was measured.

## Ask first

Stop and ask before: a new dependency, a change to how the database schema is built, anything touching secrets, security boundaries or git safety.

## Stage gates

1. **Gate 0, start.** The task fits in one sentence a user would recognise. The twin is open. Ask-first items are raised.
2. **Gate 1, works.** Lint, tests and build exit 0. A user interface change is checked in a real browser, by keyboard, in dark and light.
3. **Gate 2, clean.** Read the whole diff cold, as a strict reviewer and as a newcomer. Remove code that restates itself (comments that narrate, helpers with one caller, options nobody passes, leftover logs). Behaviour and public names do not change. Docs and release notes are updated.
4. **Gate 3, release ready** (only when a release is asked for). Four lenses: usability (a beginner finishes the main flows without the manual), security (rules re-read against the diff, no new outbound calls, dependency changes reviewed), platform (current web guidance checked for each new pattern), project knowledge (written rules held, versions match). Every finding ends fixed with a test, listed as open, or listed as settled with the reason.

## Code style

- Readable first, then fast, never clever. Names in full words; a yes/no value reads as a question.
- Comments are rare: only where a reader would get the code wrong without it, three lines or fewer.
- No defensive code for cases the types rule out; check unknown data once, at the edge (API replies, model output, files).
- Split a file at about 500 lines or when it holds two ideas.

## Tests

- Run the real app in a real browser in CI against known demo data. Find things by role and name (what a user or screen reader sees), not by CSS class.
- Start with: every page loads without console errors, the demo data appears, one keyboard-only flow works. Then an automated accessibility scan of every page and of dialogs, error states and open menus.
- A demo mode with scripted agents makes this cheap and gives people a safe place to try the product.

## Keep the notes alive

- Write release notes as you go, in an "Unreleased" section, not at release time.
- Keep a short list of costly mistakes (pitfalls) and add to it when something bites.
- Keep a list of decisions: settled (with the reason, so it is not raised again) and known and open.
`;

const UI = `How to build the user interface in any project. Names of a particular project, its data, or its customers do not belong on this page.

## Principles

1. **Behaviour lives in one layer, pages only compose.** Keyboard handling, focus, selection, dismissal, popups and the ARIA they need are written once (in a trusted library or the shared component layer) and reused. A page never builds its own dialog, menu, popover, tabs, tooltip or focus trap. If a primitive is missing, add it to the shared layer first.
2. **Accessibility is part of done,** not a later audit. Every flow works with the keyboard alone. Status that changes without a user action (task state, errors, notices) is announced to assistive technology. Forms validate after the user touched a field and say what to do.
3. **Text and links stay readable.** Text colours must reach 4.5:1 against what is behind them in both themes; a brand colour made for button backgrounds is often too dark as text. Links in running text are told apart by more than colour (underline).
4. **Prefer deriving over syncing.** Compute a value from state or handle an event instead of an effect that copies state. Effects that load data list every value they use.
5. **Reduced motion is respected;** anything that moves has a still version.
6. **Look at the real thing.** Type checks do not show layout problems: check a changed screen in a real browser, in dark and light, by keyboard.

## Before writing UI

- Open the existing screen that does the same job and copy its shape.
- Check current web platform guidance for the pattern (a built-in browser feature often replaces a script).

## Checks that catch the most

- The linter's accessibility rules, kept at zero warnings.
- An automated accessibility scan in the browser tests: every page in both themes, plus dialogs, error states, open menus and banners. It finds only part of the problems; keyboard and screen-reader checks by hand stay part of the gates.
- A Content-Security-Policy that forbids inline scripts and other hosts, with the browser console checked for violations.

## Untrusted content

Text from a model, an agent, a repository or a tool is shown as text or sanitized Markdown, never inserted as HTML.
`;

const BUILTIN = [
  { builtin: "guidelines", title: "Coding guidelines", body: GUIDELINES },
  { builtin: "models", title: "Choosing AI models", body: MODELS },
  { builtin: "cycle", title: "Development cycle", body: CYCLE },
  { builtin: "standards", title: "Engineering standards", body: STANDARDS },
  { builtin: "ui", title: "UI guidelines", body: UI },
] as const;

/** The single living page of a project. Decisions and release notes are sections that hold many pages. */
export const STANDARD_PAGES = [
  { slot: "overview", title: "Overview", body: "What this project is, its goals, and the stack.\n" },
  { slot: "architecture", title: "Architecture", body: "How the system is shaped.\n" },
  { slot: "roadmap", title: "Road map", body: "Backlog items and ideas that are not tasked yet.\n" },
  { slot: "setup", title: "Setup", body: "How to run it, the environment, and gotchas.\n" },
] as const;

type TaskBits = { id: number; project_id: number; title: string; spec: string; summary: string; review: string; verdict: string };

/** Insert any missing general guides, then the standard pages of every project and a page for every task. */
export function seedDocuments(db: DB) {
  const ins = db.prepare("INSERT INTO documents (title, body, kind, builtin) VALUES (?, ?, 'generic', ?)");
  db.transaction(() => {
    for (const page of BUILTIN) {
      if (!db.prepare("SELECT id FROM documents WHERE builtin = ?").get(page.builtin)) ins.run(page.title, page.body, page.builtin);
    }
    for (const p of db.prepare("SELECT id FROM projects").all() as { id: number }[]) ensureProjectPages(db, p.id);
    for (const t of db.prepare("SELECT id FROM tasks").all() as { id: number }[]) ensureTaskPage(db, t.id);
    for (const s of db.prepare("SELECT id FROM sprints WHERE release_notes != ''").all() as { id: number }[]) ensureReleasePage(db, s.id);
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('documents_seeded', '1')").run();
  })();
}

/** Overview, Architecture, Road map, and Setup. Decisions stays an empty section; Release notes gets a page per sprint (syncReleasePage). */
export function ensureProjectPages(db: DB, projectId: number) {
  const ins = db.prepare("INSERT INTO documents (project_id, title, body, kind, section, slot) VALUES (?, ?, ?, 'project', ?, ?)");
  for (const page of STANDARD_PAGES) {
    if (db.prepare("SELECT id FROM documents WHERE project_id = ? AND slot = ?").get(projectId, page.slot)) continue;
    ins.run(projectId, page.title, page.body, page.slot, page.slot);
  }
}

export function taskPageBody(t: Pick<TaskBits, "spec" | "summary" | "review" | "verdict">) {
  const verdict = t.verdict === "approve" ? "Approved." : t.verdict === "changes" ? "Changes asked." : "";
  const review = [verdict, t.review?.trim() ?? ""].filter(Boolean).join("\n\n");
  return `## Spec\n\n${t.spec ?? ""}\n\n## Developer's summary\n\n${t.summary ?? ""}\n\n## Review\n\n${review}\n`;
}

type Heading = { start: number; end: number };

function headings(body: string, name: string): Heading[] {
  const re = new RegExp(`^## ${name}[ \\t]*$`, "gim");
  const found: Heading[] = [];
  for (let m = re.exec(body); m; m = re.exec(body)) found.push({ start: m.index, end: m.index + m[0].length });
  return found;
}

/** Text from a heading to the next of the page's own headings that follows it (a `## ` inside a section does not end it). */
function sectionText(body: string, own: (Heading | undefined)[], h: Heading | undefined): string | null {
  if (!h) return null;
  const next = own.filter((o): o is Heading => !!o && o.start > h.start).map((o) => o.start);
  return body.slice(h.end, next.length ? Math.min(...next) : undefined).trim();
}

/** Read Spec, Developer's summary, and Review out of a task page. Missing headings are left unchanged. */
export function parseTaskPage(body: string): { spec?: string; summary?: string; review?: string; verdict?: string } {
  const out: { spec?: string; summary?: string; review?: string; verdict?: string } = {};
  const specH = headings(body, "Spec")[0];
  const summaryH = headings(body, "Developer's summary").at(-1);
  const reviews = headings(body, "Review");
  const reviewH = summaryH ? reviews.find((r) => r.start > summaryH.start) : reviews.at(-1);
  const own = [specH, summaryH, reviewH];
  const spec = sectionText(body, own, specH);
  const summary = sectionText(body, own, summaryH);
  const reviewBlock = sectionText(body, own, reviewH);
  if (spec !== null) out.spec = spec;
  if (summary !== null) out.summary = summary;
  if (reviewBlock !== null) {
    if (/^Approved\.?\s*/i.test(reviewBlock)) { out.verdict = "approve"; out.review = reviewBlock.replace(/^Approved\.?\s*/i, "").trim(); }
    else if (/^Changes asked\.?\s*/i.test(reviewBlock)) { out.verdict = "changes"; out.review = reviewBlock.replace(/^Changes asked\.?\s*/i, "").trim(); }
    else out.review = reviewBlock;
  }
  return out;
}

/** Create the task's wiki page if it does not exist yet, then copy the task's text onto it. */
export function syncTaskPage(db: DB, taskId: number) {
  const t = db.prepare("SELECT id, project_id, title, spec, summary, review, verdict FROM tasks WHERE id = ?").get(taskId) as TaskBits | undefined;
  if (!t) return;
  const body = taskPageBody(t);
  const existing = db.prepare("SELECT id FROM documents WHERE task_id = ?").get(taskId) as { id: number } | undefined;
  if (existing) {
    db.prepare("UPDATE documents SET title = ?, body = ?, project_id = ?, updated_at = datetime('now') WHERE id = ?")
      .run(t.title, body, t.project_id, existing.id);
    refreshLinks(db, existing.id, body);
    return;
  }
  const info = db.prepare("INSERT INTO documents (project_id, title, body, kind, section, task_id) VALUES (?, ?, ?, 'project', 'tasks', ?)")
    .run(t.project_id, t.title, body, t.id);
  refreshLinks(db, Number(info.lastInsertRowid), body);
}

export function ensureTaskPage(db: DB, taskId: number) {
  if (!db.prepare("SELECT id FROM documents WHERE task_id = ?").get(taskId)) syncTaskPage(db, taskId);
}

/** The sprint's release notes as a page in the project's Release notes section; created when the notes exist, refreshed when they are rewritten. */
export function syncReleasePage(db: DB, sprintId: number) {
  const s = db.prepare("SELECT id, project_id, number, name, release_notes FROM sprints WHERE id = ?").get(sprintId) as
    { id: number; project_id: number; number: number; name: string; release_notes: string } | undefined;
  if (!s || !s.release_notes.trim()) return;
  const title = `Sprint ${s.number}: ${s.name}`;
  const existing = db.prepare("SELECT id FROM documents WHERE sprint_id = ?").get(sprintId) as { id: number } | undefined;
  if (existing) {
    db.prepare("UPDATE documents SET title = ?, body = ?, project_id = ?, updated_at = datetime('now') WHERE id = ?").run(title, s.release_notes, s.project_id, existing.id);
    refreshLinks(db, existing.id, s.release_notes);
    return;
  }
  const info = db.prepare("INSERT INTO documents (project_id, title, body, kind, section, sprint_id) VALUES (?, ?, ?, 'project', 'releases', ?)")
    .run(s.project_id, title, s.release_notes, sprintId);
  refreshLinks(db, Number(info.lastInsertRowid), s.release_notes);
}

export function ensureReleasePage(db: DB, sprintId: number) {
  if (!db.prepare("SELECT id FROM documents WHERE sprint_id = ?").get(sprintId)) syncReleasePage(db, sprintId);
}

/** A release page was edited in the wiki: the text becomes the sprint's release notes. */
export function applyReleasePage(db: DB, sprintId: number, body: string) {
  db.prepare("UPDATE sprints SET release_notes = ? WHERE id = ?").run(body, sprintId);
}

/** A task page was edited in the wiki: copy Spec, summary, and Review back onto the task. */
export function applyTaskPage(db: DB, taskId: number, title: string, body: string) {
  const cur = db.prepare("SELECT spec, summary, review, verdict FROM tasks WHERE id = ?").get(taskId) as { spec: string; summary: string; review: string; verdict: string } | undefined;
  if (!cur) return;
  const parsed = parseTaskPage(body);
  db.prepare("UPDATE tasks SET title = ?, spec = ?, summary = ?, review = ?, verdict = ?, updated_at = datetime('now') WHERE id = ?")
    .run(title, parsed.spec ?? cur.spec, parsed.summary ?? cur.summary, parsed.review ?? cur.review, parsed.verdict ?? cur.verdict, taskId);
}

/** Page ids mentioned as #/documents/N or doc:N. */
export function mentionedPages(body: string): number[] {
  const ids = new Set<number>();
  for (const m of body.matchAll(/#\/documents\/(\d+)/g)) ids.add(Number(m[1]));
  for (const m of body.matchAll(/\bdoc:(\d+)\b/g)) ids.add(Number(m[1]));
  return [...ids];
}

export function refreshLinks(db: DB, docId: number, body: string) {
  db.prepare("DELETE FROM document_links WHERE from_id = ?").run(docId);
  const ins = db.prepare("INSERT OR IGNORE INTO document_links (from_id, to_id) VALUES (?, ?)");
  for (const to of mentionedPages(body)) {
    if (to === docId) continue;
    if (db.prepare("SELECT id FROM documents WHERE id = ?").get(to)) ins.run(docId, to);
  }
}

export type WikiWrite = { title?: string; section?: string; body?: string };

/** One entry per requested write: `updated`, or a short reason the page was left as it was. */
export type WikiWriteResult = { result: string };

/** `Road map`, `road-map`, `Overview.md` and `docs/Setup.md` all become a single key. */
function normalizeWikiKey(raw: string): string {
  const base = raw.trim().toLowerCase().replace(/\\/g, "/").split("/").pop() ?? "";
  return base.replace(/\.md$/i, "").replace(/[\s_-]+/g, "");
}

function slotFor(raw: string): string | undefined {
  const key = normalizeWikiKey(raw);
  if (!key) return undefined;
  for (const page of STANDARD_PAGES) {
    if (key === page.slot || key === normalizeWikiKey(page.title)) return page.slot;
  }
  return undefined;
}

function manyFor(raw: string): "decisions" | "releases" | undefined {
  const key = normalizeWikiKey(raw);
  if (key === "decisions" || key === "decision") return "decisions";
  if (key === "releases" || key === "release" || key === "releasenotes" || key === "releasenote") return "releases";
  return undefined;
}

/**
 * Project-agent writes. Only this project's pages.
 * Slot pages (overview, architecture, roadmap, setup) are matched by section, then by title, and a missing title is ignored.
 * decisions and releases are one page per title. A General page is never changed.
 */
export function applyWikiWrites(db: DB, projectId: number, writes: WikiWrite[]): WikiWriteResult[] {
  const results: WikiWriteResult[] = [];
  const note = db.prepare("UPDATE documents SET body = ?, updated_at = datetime('now') WHERE id = ?");
  const general = db.prepare("SELECT title FROM documents WHERE project_id IS NULL").all() as { title: string }[];
  const generalTitle = (raw: string) => {
    const key = normalizeWikiKey(raw);
    if (!key) return undefined;
    return general.find((g) => normalizeWikiKey(g.title) === key)?.title;
  };
  for (const w of writes ?? []) {
    if (!w || typeof w !== "object") { results.push({ result: 'unknown section ""' }); continue; }
    const title = String(w.title ?? "").trim().slice(0, 200);
    const body = String(w.body ?? "");
    const sectionRaw = String(w.section ?? "").trim();
    if (!body.trim()) { results.push({ result: "empty body" }); continue; }
    const fromSection = slotFor(sectionRaw);
    const many = fromSection ? undefined : manyFor(sectionRaw);
    // A slot title is only a fallback when the section itself is not already a project section.
    const slot = fromSection ?? (many ? undefined : slotFor(title));
    if (!slot) {
      const blocked = generalTitle(title) ?? generalTitle(sectionRaw);
      if (blocked) { results.push({ result: `general page "${blocked}"` }); continue; }
    }
    if (slot) {
      const row = db.prepare("SELECT id FROM documents WHERE project_id = ? AND slot = ?").get(projectId, slot) as { id: number } | undefined;
      if (!row) { results.push({ result: `unknown section "${sectionRaw || slot}"` }); continue; }
      note.run(body, row.id);
      refreshLinks(db, row.id, body);
      results.push({ result: "updated" });
      continue;
    }
    if (!many) { results.push({ result: `unknown section "${sectionRaw}"` }); continue; }
    if (!title) { results.push({ result: "missing title" }); continue; }
    const row = db.prepare("SELECT id, sprint_id FROM documents WHERE project_id = ? AND section = ? AND title = ? AND task_id IS NULL")
      .get(projectId, many, title) as { id: number; sprint_id: number | null } | undefined;
    if (row) {
      note.run(body, row.id);
      refreshLinks(db, row.id, body);
      if (row.sprint_id) applyReleasePage(db, row.sprint_id, body);
    } else {
      const info = db.prepare("INSERT INTO documents (project_id, title, body, kind, section) VALUES (?, ?, ?, 'project', ?)")
        .run(projectId, title, body, many);
      refreshLinks(db, Number(info.lastInsertRowid), body);
    }
    results.push({ result: "updated" });
  }
  return results;
}

/** One page returned by read_wiki. Longer pages are cut and the note says how much was left out. */
export const WIKI_READ_CAP = 6_000;

type WikiDoc = { title: string; section: string; slot: string; kind: string; project_id: number | null; body: string };

/** index: titles only. job: index plus overview, architecture and setup. claude: index plus Overview (no read tool). */
export type WikiDepth = "index" | "job" | "claude";

function wikiDocs(db: DB, projectId: number, generalOnly = false): WikiDoc[] {
  const all = db.prepare(`SELECT title, section, slot, kind, project_id, body FROM documents
    WHERE project_id = ? OR project_id IS NULL
    ORDER BY project_id IS NULL, section, title`).all(projectId) as WikiDoc[];
  return generalOnly ? all.filter((d) => d.project_id == null) : all;
}

export const WIKI_OFF_LINE = "The project wiki is off for this project. Only General pages can be read.";

function wikiFirstLine(body: string): string {
  const line = (body || "").split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
  return line.replace(/^#+\s*/, "").replace(/\s+/g, " ").slice(0, 140) || "(empty)";
}

function cappedBody(body: string): string {
  if (body.length <= WIKI_READ_CAP) return body;
  return `${body.slice(0, WIKI_READ_CAP)}\n\n(page cut; ${body.length - WIKI_READ_CAP} characters omitted)`;
}

function indexLines(pages: WikiDoc[]): string {
  return pages.map((p) => {
    const label = p.project_id == null ? "general" : (p.section || p.slot || p.kind || "project");
    return `- ${p.title} (${label}, ${p.body.length} characters): ${wikiFirstLine(p.body)}`;
  }).join("\n");
}

/**
 * Wiki text for a system prompt. The default is an index (title, section, first line, length), including General pages
 * so they can be looked up. `job` also writes out overview, architecture and setup. `claude` writes out Overview only.
 */
export function projectWikiContext(db: DB, projectId: number, depth: WikiDepth = "index", generalOnly = false) {
  const docs = wikiDocs(db, projectId, generalOnly);
  if (generalOnly) {
    const general = docs.length ? `\n\n# General pages\n${indexLines(docs)}` : "";
    return `${WIKI_OFF_LINE}${general}`;
  }
  if (!docs.length) return "";
  const project = docs.filter((d) => d.project_id != null);
  const general = docs.filter((d) => d.project_id == null);
  const lead = depth === "claude"
    ? "# Project wiki\nIndex of titles. This engine has no read_wiki tool, so Overview is included below and the other pages are listed only."
    : "# Project wiki\nIndex only: title, section, first line, length. Use read_wiki (section or title) or search_wiki (query) to open a page. General pages can be read and cannot be written. Keep project pages true when you learn something that belongs there.";
  let out = `${lead}\n${indexLines(project) || "(no project pages)"}`;
  if (general.length) out += `\n\n# General pages\n${indexLines(general)}`;
  const slots = depth === "job" ? ["overview", "architecture", "setup"] : depth === "claude" ? ["overview"] : [];
  if (slots.length) {
    const blocks = slots.flatMap((slot) => {
      const page = project.find((p) => p.slot === slot);
      return page ? [`## ${page.title} (${slot})\n${cappedBody(page.body)}`] : [];
    });
    if (blocks.length) out += `\n\n# Written out\n${blocks.join("\n\n")}`;
  }
  return out;
}

function renderWikiPage(p: WikiDoc): string {
  const where = p.project_id == null ? "General" : (p.section || p.kind || "project");
  return `# ${p.title} (${where})\n${cappedBody(p.body)}`;
}

/** One page, by section (overview, decisions, …) or title. General pages are included. Several matches list titles instead of bodies. */
export function readWikiPage(db: DB, projectId: number, q: { section?: string; title?: string }, generalOnly = false): string {
  const section = String(q.section ?? "").trim();
  const title = String(q.title ?? "").trim();
  if (!section && !title) return "Pass a section or a title.";
  const sec = section ? normalizeWikiKey(section) : "";
  const tit = title ? normalizeWikiKey(title) : "";
  let hits = wikiDocs(db, projectId, generalOnly).filter((p) => {
    const secOk = !sec || [p.section, p.slot, p.title, p.kind].some((v) => normalizeWikiKey(v) === sec);
    const titleOk = !tit || normalizeWikiKey(p.title) === tit;
    return secOk && titleOk;
  });
  const own = hits.filter((p) => p.project_id != null);
  if (own.length) hits = own;
  if (!hits.length) return `No page matches ${title || section}.`;
  if (hits.length > 1) return `Several pages match. Read one by title:\n${hits.map((p) => `- ${p.title} (${p.project_id == null ? "General" : p.section || p.kind})`).join("\n")}`;
  return renderWikiPage(hits[0]);
}

const SEARCH_STOP = new Set([
  "what", "did", "about", "this", "that", "with", "from", "have", "your", "when", "where", "which", "look", "the", "and", "for", "please",
  "an", "or", "of", "to", "in", "on", "is", "it", "be", "as", "at", "by", "we", "do", "if", "so", "no", "up", "my", "me", "am",
]);
const SNIPPET_CHARS = 160;
const SEARCH_PAGE_LIMIT = 8;
/** A title match outranks a section match, which outranks a body match. Each distinct term counts once, at its best place. */
const TITLE_WEIGHT = 3;
const SECTION_WEIGHT = 2;
const BODY_WEIGHT = 1;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Index of `term` as a whole word, or -1. Letters and digits stay inside a word, so "git" does not match "digit". */
function wordIndex(hay: string, term: string): number {
  if (!term) return -1;
  const match = new RegExp(`(?:^|[^a-z0-9])(${escapeRegExp(term)})(?![a-z0-9])`, "i").exec(hay);
  if (!match || match[1] == null) return -1;
  return match.index + match[0].length - match[1].length;
}

function termWeight(page: WikiDoc, term: string): number {
  if (wordIndex(page.title, term) >= 0) return TITLE_WEIGHT;
  if (wordIndex(page.section, term) >= 0 || wordIndex(page.slot, term) >= 0) return SECTION_WEIGHT;
  if (wordIndex(page.body, term) >= 0) return BODY_WEIGHT;
  return 0;
}

function snippetAround(text: string, terms: string[]): string {
  let at = -1;
  let len = 0;
  for (const term of terms) {
    const index = wordIndex(text, term);
    if (index >= 0 && (at < 0 || index < at)) { at = index; len = term.length; }
  }
  const clean = (slice: string) => slice.replace(/\s+/g, " ").trim();
  if (at < 0) return clean(text).slice(0, SNIPPET_CHARS);
  const pad = Math.max(0, Math.floor((SNIPPET_CHARS - len) / 2));
  let from = Math.max(0, at - pad);
  const to = Math.min(text.length, from + Math.max(SNIPPET_CHARS, len));
  if (len < SNIPPET_CHARS && to - from < SNIPPET_CHARS) from = Math.max(0, to - SNIPPET_CHARS);
  if (from > at) from = at;
  let snip = clean(text.slice(from, to));
  if (from > 0) snip = `…${snip}`;
  if (to < text.length) snip = `${snip}…`;
  return snip;
}

function matchSnippet(page: WikiDoc, terms: string[]): string {
  const pageText = `${page.title}\n${page.body}`;
  if (terms.some((term) => wordIndex(pageText, term) >= 0)) return snippetAround(pageText, terms);
  return snippetAround(`${page.section} ${page.slot}\n${pageText}`, terms);
}

/**
 * Pages whose title, section or text contains a query word, at most 8. General pages are included.
 * Terms of two or more characters are kept; a short stop-word list is dropped. A term matches a whole word,
 * ignoring case. Rank is how many distinct terms match, with a title or section match counting more than the body.
 * Equal rank lists a project page before a General page. The snippet is about 160 characters around the first match.
 */
export function searchWikiPages(db: DB, projectId: number, query: string, generalOnly = false): string {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return "Pass a query.";
  const terms = [...new Set(q.split(/\s+/).map((w) => w.replace(/[^a-z0-9]+/g, "")).filter((w) => w.length >= 2 && !SEARCH_STOP.has(w)))].slice(0, 8);
  if (!terms.length) return "(no matching pages)";
  const ranked = wikiDocs(db, projectId, generalOnly).flatMap((page) => {
    let score = 0;
    for (const term of terms) score += termWeight(page, term);
    return score > 0 ? [{ page, score }] : [];
  }).sort((a, b) => b.score - a.score
    || Number(a.page.project_id == null) - Number(b.page.project_id == null)
    || a.page.title.localeCompare(b.page.title))
    .slice(0, SEARCH_PAGE_LIMIT);
  if (!ranked.length) return "(no matching pages)";
  return ranked.map(({ page }) => {
    const where = page.project_id == null ? "General" : (page.section || page.kind || "project");
    return `- ${page.title} (${where}): ${matchSnippet(page, terms)}`;
  }).join("\n");
}
