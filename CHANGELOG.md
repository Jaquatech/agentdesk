# Release notes

## Unreleased

### Upgrading

The first start updates the database (three new task columns: `work`, `difficulty`, `model`; two new project columns: `autonomy`, `level`). Stop AgentDesk, back up the `data` folder, then run `npm run setup`.

### Added

- **Automatic** model for an agent: AgentDesk picks the model per call from the agent's provider using the model guide (`server/src/modelChoice.ts`). The planner gives each task a kind of work (`backend`, `ui`, `small`, `docs`) and a difficulty (`easy`, `normal`, `hard`); a build runs on the cheapest model rated good for easy work, the guide's starter pick for normal work and one step stronger for hard work, and moves one step up after every two failed review rounds. Planners and reviewers on Automatic use the guide's pick for planning or review. The chat event, the task (`tasks.model`, shown next to the developer) and the run record name the model used. The two new plan fields add about 360 characters (about 90 tokens) to every planner call's tool schema.
- Planning on Automatic uses the provider's strongest model (Opus on Claude, Carbon on Antigravity). In a proto or normal project, follow-up plans (after a task is merged) run one step lower (Sonnet, Neon); serious projects and projects without a level stay on the strongest. In a real test a small follow-up plan on Carbon cost $1.26, about four times its build and review together.
- Model guide: Gemini 4 families (Carbon strongest, Neon balanced, Hydrogen everyday coder, Helium cheapest; the Orchestrator models are marked not for single agents). Ratings are expectations. Automatic picks the effort level of a model listed as `-low` … `-xhigh`: `-medium` for easy work, `-xhigh` after moving up, else `-high`.
- **God mode** per project (`projects.autonomy`): the planner decides details itself and notes them as assumptions (`GOD_MODE_LINES`, 383 characters, about 100 tokens, only in God mode projects), its tasks start without a Run click, and Scrum backlog items skip the confirm step. Release stays with you. The project form asks the kind of project (`projects.level`: proto, normal, serious) and can set up a recommended team on save (`server/src/teamPresets.ts`, `POST /api/projects/:id/team-preset`, preview at `POST /api/team-presets/preview`): an architect on every level, more developers and stricter review as the level rises. The level moves builds and reviews of automatic agents one model step cheaper (proto) or stronger (serious).
- God mode merges approved tasks by itself (one at a time; the chat gets a Merge button when it cannot), so a task waiting for another starts at once. Merge was the one click left, and a plan with `after` stalled on it.
- God mode, project without verify commands: the planner proposes them (`PLAN_TOOL_GOD_VERIFY`, `GOD_VERIFY_LINE`, about 260 characters, only in that case). `plannedVerify` (`server/src/godMode.ts`) keeps only plain calls of known test, build and lint runners, at most four. Why: in a real run the developer was refused `node --test` and the task failed, and no checks ran at all.
- God mode developers made by a preset may also run `node --test`, `npx jest`, `go test`, `cargo test` and `deno test`.
- Project form: the God mode provider starts on the one most agents use. Project list: a God mode badge. Chat header in a God mode project says tasks start and merge by themselves.

### Changed
- README: the screenshots are now the same 12 screens as the landing page (`docs/screenshots/*.webp`), and the 11 older PNG screenshots are removed.

## 1.9.0 (2026-12-02)

### Upgrading

The first start updates the database (three new columns, one way: the chat message window per project and two spending limits per project). Stop AgentDesk, back up the `data` folder, then run `npm run setup`. A saved "Messages sent from a chat" of 16 in Settings is kept; change it to 10 once if you want the new default. In Scrum projects the product manager now shows a draft and waits for "Yes, create it" before it creates backlog items; the Settings switch "Ask me to confirm new backlog items" turns that off.

### Security

- Updated `glob` to 14.0.6, used by the server's static-file package, for a moderate security advisory (GHSA-qxr8-q827-836c).

### Added

- Each project can have its own daily and sprint spending limit (`budget_day_usd`, `budget_sprint_usd` on the project; empty = not set, 0 = no limit). The Settings values stay as the defaults and the daily one as a total cap over all projects. `GET /api/budget?project=ID` returns that project's bar. The project form has the two fields (the sprint one for Scrum projects); Settings labels say "All projects per day" and "Default per sprint". Spend & limits shows "This project today" (or "no limit set") before "All projects today" when a project is chosen, with a link "Change this project's limits" that opens the project's form (`#/projects/<id>`).
- Scrum chat: the draft shows as a card under the product manager's reply (title, story, acceptance list, and an "Assumed" box). "Yes, create it" creates the items; "Change it" puts "Change the draft: " in the message box and never sends. A confirmed draft says "Created" with links to the backlog, an older one says "Replaced by a newer draft". Settings has a switch "Ask me to confirm new backlog items".
- Scrum chat: the product manager no longer creates backlog items at once. With the new setting `confirm_new_items` (default `"true"`, read on every message) it posts its items as a draft (`draft_items` on the reply: title, story, acceptance, `assumed`) and `POST /api/chats/:id/confirm-items` `{ message_id }` creates them, with the assumptions added to each item's request. Only the newest unconfirmed draft of the chat can be confirmed (others and repeated confirms give 409); no model call. Each item has an `assumed` list: every choice the product manager made that the owner did not say. The next product manager call sees the draft as one line per item and each `Assumed:` line (at most 1200 characters per draft reply). With the setting `"false"` items are created at once as before. Prompt size: the product manager's instructions grow by about 190 characters (only while confirmation is on) and its tool description by about 135.
- Spend & limits: a "Project" filter next to "Kind of work" shows one project's spending (tiles, charts, tables, daily log and CSV). "Last 7 days" and the limits still count all projects.
- A "Latest status" box on a running task (under Stop / Open chat / Export): what the pipeline is doing and for how long, the agent, "Build, attempt 2" and its start time, its latest message, the last tool, and how long ago it last did something; durations refresh every 10 seconds. After 10 seconds with nothing running behind a building task it says to press Stop, then Retry. Cost and Tokens include the running build so far. Activity shows each run's start time, "attempt N" names, "running for ..." and the clock time of every message and tool step, and a new run appears open at once.
- Server data for a running task's status: `GET /api/tasks/:id` returns `phase` (what the pipeline is doing now, kept in memory) and `live` (tokens and cost of the steps so far), and the live events `run` and `phase` are published. The task export of a running task now has its steps so far, each with its time, the start time of every run, and "attempt N" when a round has several runs of one kind.
- Mission control replaces the start page: the office with the team at work, what needs you (commands to allow, stopped tasks, tasks ready to merge), today's spend, the active sprint and what just happened. Without a project it shows the first steps.
- The office has rooms: a room per team, lounge, kitchen, garden, spa with sauna, pool and gym, nine styles and a mascot.
- Office designer (sidebar, Settings group): pick one of nine styles from live pictures, switch the mascot, set the sign (company name, colour, logo shape, symbol or picture) and design the rooms: add, rename, reorder, remove, assign a team, choose size and items, with a live preview that zooms to the selected room. The Office, Office features and Company logo cards left the Settings page.

### Changed

- Scrum chat: the "Backlog & PIs" link is now a button in the top row next to Chat, Running tasks and Office, instead of at the end of the Scrum bar.
- Agents & teams: the agent cards fit as many per row as the free width allows (at least 15 rem each), so a large screen shows up to 5 or more at any display scaling. They used to change columns by the window's width in CSS pixels, so a scaled 4K screen stayed at 3.
- Token figures say what they count: a backlog item's Cost, Tokens and Calls are labelled "This item only:", and the line under the backlog reads "Outside sprints (all calls)". The "This chat" card shows the last call (agent, kind, tokens, cost or "no price"/"running", characters sent); `GET /api/chats/:id` `usage` returns `last_agent`, `last_kind`, `last_tokens`, `last_cost` and `last_status`.
- The "Agent for chat summaries" hint and the pitfalls and standards notes now describe the current chat memory (newest 10 messages, running summary of up to 8 lines).
- Data factory: the Models step shows how each model did on this project's own judged runs ("pass 84%" in the list, "Pass rate here" in the model), the Judge button says what judging will cost ("Judge run 3 · about $0.04"), a judge from the same family as a tested model gets a warning above the button, and the report has a quality-against-cost chart (inline SVG with a text table for screen readers) when two or more models were judged.
- Project wiki and Documents share one three-column layout: page list, the page (with its section and update time) and a context column (links to the sprint or task, pages that link here, who may change a General guide). The wiki header shows the page count, the last update and about how many tokens the wiki index sent to agents takes (`GET /api/projects/:id/wiki-index`).
- Spend & limits opens with the last 7 days against the daily limit and a Limits box (today and the active sprint, with where the sprint lands at this pace). By model is now a table with a "Used for" column and each model's share of the cost.
- Project chat: the planner's proposal is a numbered plan card (title, paths, who builds it, status) with a **Start N tasks** button, each message has a header with avatar, name, role and time, and a side column (under the chat on narrow screens) shows the project, base branch, remote, team and last call size, plus links to the project's wiki pages. "Run plan" is now "Start N tasks".
- Check & approve review: each kind of finding has its own colour and name, the before and after text marks exactly what changes, and a likely surname the check missed is offered with one click to add it to your people list.
- The Data factory is one loop: a stepper of seven numbered steps (Import, Check & approve, Models, Run, Judge, Your votes, Report) with a status line each, then Data rules. The Report step opens with a card that says which model to use and holds the export buttons; Your votes has large Good and Bad buttons; a running run shows one progress bar per model. The header shows the best pass rate, best value and this month's test spend.
- Running tasks is a board with six columns (Queued, Building, Checks, Review, Needs you, Ready to merge). A card shows the four steps, who works on it and what it cost so far; Merge, Run, Retry and Open log are on the card, and a click opens the task in a side panel. Done, released and archived tasks are under the board as History.
- Agents & teams is one page with two tabs. Agents are cards with the model, what each one is doing now, today's cost, the share of tasks approved in review round 1 (from this app's runs, shown from three tasks) and tasks done. The Teams link left the sidebar; `#/teams` opens the Teams tab. Specialties show after names.
- "Recommended for a …" says so when AgentDesk does not know the provider's models, and is hidden in the demo.
- New look: Night shift colours and type.
- New frame for every page: a sidebar in four groups (Today, Projects, Your AI team, Settings), a live status strip (who is working, on what, today's spend) and a page header with a title and one sentence on what the page is for. **Providers & keys** is now **Models & keys**, **Usage & billing** is **Spend & limits**, and **Agents** is **Agents & teams**; **Running tasks** shows how many tasks need you.
- Developers no longer ask before running a verify command of their project, written exactly as in the project settings (not when the project has an env file for checks). On the built-in engine this covers every such command; Claude Code agents get it for single plain commands, without quotes, `*`, `&&` or `;`.
- Mission control no longer repeats command approvals. The approval bar at the top of every page is the one place to allow once, always allow, or deny; the "Needs you" card on the start page says so and keeps the merge button. Reason: the bar carries the "always allow" rule and the pipe and redirect limit, which the card did not.

### Fixed

- The Latest status box no longer says "Waiting for the first answer" while the run is already working. It says Working, Thinking, Writing an answer, or "Starting, waiting for the model".
- The architect's technical notes are no longer cut silently at 8000 characters. Up to 40000 are stored whole; longer notes are cut with a visible "Cut off" line and a chat message, and saving longer notes by hand is refused with the length. The task export and run transcripts keep the longer text (60000 characters). Notes over 8000 characters add up to about 8000 tokens to the estimate, build and review prompts.
- Saving a task's wiki page no longer empties the task's spec, summary or review when they contain `## ` headings of their own (every Scrum task spec does). Only the page's own headings end a section.
- Stop works on every task that has not merged, also one that shows "building" with nothing running behind it, and a run that never returns after Stop no longer keeps the developer busy or blocks Retry (its slot is freed after 15 seconds). A stopped run cannot change its task afterwards, and a task whose run crashes while handling an error now ends as failed instead of staying stuck.
- Stopping the only task of a sprint no longer completes the sprint and offers Release. A sprint finishes by itself only when every task merged; a stopped task counts like a failed one, and the Scrum page says "has N stopped task(s). Retry them, or close the sprint." **Close sprint** works as before.
- Security: the development tool library `cross-spawn` is updated to 7.1.2 (a Windows command injection in older versions, GHSA-ghv9-86vm-4v8m). The app itself does not ship it.
- Chat memory: no message silently drops out of what the planner or product manager knows. Messages that leave the window are folded into one running summary per chat (8 lines at most) before they are dropped, about every half window; each message is clipped to its first 1000 and last 500 characters so a decision at the end is kept. A prompt names whose summary each one is (this chat or another chat's title), carries at most 3 other chats' summaries, and no longer sends the summaries of deleted chats. A failed or limit-refused summary no longer stops a chat for good. In Scrum projects the product manager can add journal notes, shown as "Noted for later chats".
- The message window is now 10 by default (Settings value already stored is kept) and each project can set its own under "Messages sent from a chat".
- Wording: the Settings checkbox names the **Start N tasks** button, Models & keys says once that keys are encrypted, and `CLAUDE.md` describes the current theme and fonts.
- Office: a logo picture uploaded in the Office designer shows on the lobby wall sign again (the sign only read the colour). The kitchen tables are a mid wood so they stand out from the light floor in every style.
- Office: the room buttons above the office (Office page, home page, chat) look and behave like those in the Office designer and follow the light and dark theme.
- Running tasks: History fills the rest of the window (at least 32rem) and its Done, Released and Archive tabs list the newest finished task first. A stopped task shows the same red step on the board card and in the side panel. The top strip says "needs your OK" (not "waiting for checks") when an agent waits for approval.
- Backlog & PIs, Releases: one list of released sprints of every PI, newest release first, each with its PI (a link to the PI, where release notes and "Reopen PI" are) and release date and time. Release times show in local time (they were UTC). Acceptance criteria written as `- [ ]` show a read-only checkbox instead of the brackets.
- Agents & teams starts at the left and its agent cards use the full width (up to 5 columns); "Approved in round 1" no longer leaves the "1" alone on a line. The chat header Team picker shows its whole text on desktop widths. In Scrum projects the chat page and empty state say requests go to the backlog. "Backlog page" is now "Backlog & PIs" in the chat message and the built-in pages (existing pages are not changed).
- The sidebar shows the 5 latest chats per project with a "View all" / "View less" button; the open chat always stays visible.
- Light theme with more contrast: a darker page background, borders, input edges and muted text, visible card outlines, task board columns and spend meters, and darker brand, error, success and warning text, and inactive tabs are darker in the light theme. Every destructive button now has the softer dark background the agent Delete button had; the rest of the dark theme is unchanged. The light accessibility scans now really run in the light theme.

## 1.8.0 (2026-11-29)

### Upgrading

The first start updates the database (two new columns, one way). Stop AgentDesk, back up the `data` folder, then run `npm run setup`.

### Security

- Claude Code agents can no longer read or write files outside their working folder with their file tools, and read-only agents can no longer write files through `git diff --output` or `git log --output`. Commands an agent is allowed to run are not sandboxed.

### Added

- Chat: the "ready to merge" message has a Merge button, so an approved task can be merged from the chat it was asked for.
- Agent pickers (project planner, team leads, chat planner, task developer, retry, roll-up and scan reader) show each agent's role and, when its instructions have a Specialty line, its specialty: "Frida (developer · frontend)". The team editor shows the specialty next to each developer.
- Chat: asked to run a task that is still proposed (from any chat of the project), the planner gives it a Run button instead of writing the task again, so no duplicate task and branch are made. New endpoint `POST /api/tasks/:id/start`.
- Chat: when the planner offers a next step ("I can plan the import next, say the word"), its answer ends with up to three suggested replies as buttons. A button puts the whole message into the box, where you can read and change it before you send it; the buttons show only until you write again.
- Task dependencies: the planner can say a task needs another task's code (`after`, a task of the same plan or one not merged yet). The task then stays queued until that task is merged, says once in the chat what it waits for (and again if that task stops), and starts from the merged code. The plan card shows "Starts after …". A plan in which tasks would wait for each other loses the link that closes the circle, and the chat says so.
- After a task is merged, the project's other approved tasks get the new base branch merged in and are checked against the merged code, one at a time. While a task is checked it shows as verifying: **Stop** ends it, and Merge and Discard wait. The verify commands pass: approved again (and pushed, when AgentDesk pushes approved branches). A check fails: Needs attention with the failure as feedback, so Retry fixes it. A conflict, checks that cannot run, or Stop: the branch is left as it was, and the chat says why after a conflict or a check that cannot run. Sprint tasks are not affected.
- Chat: when the last task of a plan is merged, the chat names the next step (the planner gives it with its tasks), links the Road map page, and offers a **Plan next step** button that puts the request into the message box; you send it. Until then, each merge lists the plan's tasks that are still open. With the project wiki off, the Road map page is not linked and the planner is not told to keep it.
- Projects: "After-build commands" run by AgentDesk after each build round, before the commit, and what they change is committed with the round (inside the task's paths). For work developers are not allowed to do, such as refreshing a lockfile (`npm install --package-lock-only`). The developer is told they run; a failing one stops the task with its output.
- Demo: the developers Orbit and Comet have a specialty (frontend, backend), so agent pickers and the team editor show it. A new or reset demo (`npm run demo:reset`) gets it.

### Fixed

- Local folder projects with a remote: new tasks and sprints no longer miss work you merged but have not pushed (#102).
- Tasks of one project that start at the same moment no longer fail with "could not lock config file .git/config": task branches are created with `--no-track`, so git writes nothing to the shared config (and a task branch no longer tracks the base branch) (#103).
- Chat: a long message no longer grows the input box past the window. The box stops at 40% of the window height and scrolls, so the conversation and the Send button stay on screen.
- A task branch with no commits of its own (a retry after an early failure, or a task started while another was merging) is moved to the newest base branch before the round starts, so the developer no longer works on code that misses merged tasks. A branch with its own commits or uncommitted changes is left as it is. The task log says when it happened.
- macOS and Linux: Stop and command timeouts now end everything a setup, verify or agent command started. Each command runs in its own process group; before, only the shell was ended (macOS bash 3.2 keeps the command as its child), so a stopped test run or build kept running and the task waited for it. Groups still running when AgentDesk exits are ended too. Closing the terminal window now stops AgentDesk the same way as Ctrl+C.

## 1.7.0 (2026-11-29)

### Added
- Data factory: the Review tab has a **See report** button that opens the open run's report, and Datasets shows "Showing X of N cases" with a **Show more cases** button (100 more each time) so every case of a version can be read.
- Data factory: a new **Data rules** tab shows what the sensitive-data check looks for, turns default rules on and off, adds own word lists and patterns, and tests them on a sample text. The rules are in a list on the left, each marked **Enabled** or **Disabled**; tick rows (or **All**) and press **Enable** or **Disable**. **Add rule** on top makes a word list or a pattern. On the right are **Input** and **Output** boxes, the selected rule and the matches. The test runs the selected rule alone, even when it is disabled, or all enabled rules. The check screen links to it.
- Data factory: a project owns its data rules on the server: built-in rules can be turned off, and any number of named word lists and own patterns (each with a label such as `CLIENT_1`) are used by the check and the approval. A pattern that takes too long stops the check or approval with a message instead of being skipped. A try-out route shows what the rules do to one text.
- Data factory: the sensitive-data check also finds card numbers (Luhn check), Finnish business IDs, GitHub `ghu_`/`ghs_`/`ghr_` tokens, AWS `ASIA` keys, Google API keys and passwords in escaped JSON. After `token`, `secret` or `api_key`, plain words such as `required` are no longer replaced. Each built-in rule has an id so it can be turned off.
- Usage: a "Kind of work" filter (all work, coding tasks, planning and chat, Data factory runs, judging, or both) applies to the totals, charts, daily log and CSV, so you can see what Data factory runs or coding tasks cost. The "Agent calls" tile is now "Calls".
- Data factory: an import now warns when cases contain characters that suggest a damaged file or a wrong encoding (replacement character, control characters, byte order mark bytes, double encoding). The import still succeeds and the text is unchanged.
- Data factory: on the Datasets tab, "Check for sensitive data" opens a review with the findings, a before and after preview, your own names and terms, and Approve (with an optional deletion of the original). Unapproved versions are marked "Not approved" and cannot be picked for a run.
- Data factory (server): a local scanner finds sensitive data in dataset cases (secrets, emails, IBANs, Finnish personal ids, IPs, hosts, phone numbers, and your own names and terms) and replaces it with consistent placeholders such as `Email_1`. No model, no network; values are never logged.
- Project wiki switch (server): a project has `project_wiki`, on by default. Off, agents get only General pages (no project index, no page writes, no prompt text about updating pages), which saves tokens; no page is deleted and task and release pages still sync.
- Data factory, Reports tab: "Compare with" puts the open run next to another finished run: figures side by side, the cases that broke or got fixed (click a row to read both answers and judge reasons), a choice of judging for each side, "Swap A and B", the same downloads and print.
- Data factory, Reports tab: shows the report of a finished run (models, problems, optionally every answer) with a choice of judging. Copy it as Markdown or a code block, download Markdown, CSV, Excel or JSON, or save it as PDF through the print dialog.
- Data factory (server): two finished runs of a project can be compared (`/api/eval-compare?a=&b=`, and `.md`, `.csv`, `.json`, `.xlsx`): cases that went from pass to fail or back, figures side by side, and warnings when the runs are not directly comparable. The demo has a second run, "Demo run, shorter prompt", to compare with.
- Data factory (server): the run report can also be downloaded as Excel (`/api/eval-runs/:id/report.xlsx`: Summary, Models and Cases sheets; text is always stored as text).
- Data factory (server): the report of a finished run, with one chosen judging and your votes, as data, Markdown, CSV and JSON (`/api/eval-runs/:id/report`, `.md`, `.csv`, `.json`).
- Office: a draft beer tap and a kombucha machine in the lounge that idle agents pour from. Turn them off with "Beer and kombucha" in Settings > Office.
- Data factory, Review tab: a "Your votes" table with the judge's verdict and an Agree / Disagree / No judge filter (click a row to read the answers), and a "Hide model names while voting" option, on by default.
- Data factory: Review tab to vote Good or Bad on answers before seeing the reference answer and the judge, with a per-model summary of good rate and agreement with the judge.
- Data factory: Runs tab to plan a run with a cost estimate, follow it live, stop it and read each model's answers.
- Data factory: Judge tab to edit the scoring guide, score a finished run's answers with a judge model (with a cost estimate) and read each model's average score, pass rate and reasons.
- Projects have a Data factory switch. When it is on, the project shows a Data factory page in the sidebar.
- Data factory: import a dataset (JSONL, JSON or CSV), see problems and warnings, and keep each import as an immutable version.
- Data factory files are read in their real encoding: UTF-8 (with or without BOM), UTF-16, or Windows ANSI, so Nordic letters survive. The page says which one was used.
- Each dataset version remembers the name of the file it was imported from.
- Data factory: each project keeps a list of the models it tests and judges with.
- Data factory: Models tab with capabilities and prices for each model.
- Data factory: start a run and see each model's answers, tokens, cost and time; every call counts in Usage with the kind eval and toward the daily limit.
- Data factory: plan a run (dataset version, models, system prompt, answer cap, cost cap) with a cost estimate before anything is sent.

### Changed
- Data factory: a dataset version must be approved before a run can use it, so existing datasets must be approved before their next run. Approval first checks the version locally for sensitive data (no model is called), replaces what it finds with placeholders in a new version and removes the original text. Own names and terms are kept per project.
- Project wiki page: a project's documents are now under the project in the sidebar (Project wiki), with a switch next to Data factory in the project form. Documents under Platform settings shows only the General pages; old links to project pages still open.
- Data factory: the sidebar lists a project's 5 newest runs under its Data factory entry, with a View all row. The open run is part of the address (`?tab=runs&run=ID`).
- The Data factory sections are tabs in the page header like Scrum, with a narrow list on the left and a wide view. Replaces the side menu.
- The Datasets page opens the first dataset by itself, clears the form and old messages after an import, and shows times in local time.
- Import is its own tab in the Data factory; after an import the page opens the dataset in the Datasets tab.
- Picking a second file after typing a dataset name renames the dataset from the new file name, unless the name was typed again since the last pick.
- Data factory run page: the run summary, New run and Estimate cards no longer shrink, an opened long answer scrolls inside its cell, and the free-model price hints are reworded.
- The demo project has the Data factory on and a small sample dataset.

### Fixed
- Claude Code agents no longer use a repository's own settings, hooks, skills or `.mcp.json`, and connect no MCP server, your own included; a repository's `CLAUDE.md` is passed as text (at most 20 000 characters).
- Tabs no longer point screen readers at panels that do not exist.
- Lint: the tab-order rule keeps its expression-value allowance, so `npm run lint` passes again on the Task panel.
- Data factory: the scrollable text boxes in reports and comparisons can be reached with the keyboard.
- Data factory: "Report made" shows a readable local time, and cases with a generated id read "Case 3" instead of "Case case-3".
- Changing your password signs out your other browsers.
- On the built-in engine, read-only agents can no longer write files through `git diff --output` or read outside the project with `--no-index`.
- Only AgentDesk's own page can change data; other apps on localhost are refused.
- Agent file tools no longer follow symlinks out of the working folder.
- Agent commands: a single `&` or a line break can no longer run a second command without asking.
- Data factory, Review tab: the cards in the right-hand column no longer shrink and get cut off; the column scrolls to show the whole page.
- A Claude CLI answer whose JSON block holds Markdown code fences inside a string (for example a task spec) is read correctly, so the planner run no longer fails with "did not end with the requested JSON block" (#57).
- A task that fails before its developer is called (for example when the worktree cannot be created) no longer leaves the developer busy, so a retry starts without restarting the server. A repo whose base branch has no commits now says so. A queued task says once "Waiting for <developer>" while its developer is busy (#55).

## 1.6.0 (2026-11-24)

### Added
- Attachment handling has a "Reading scans" card: the agent that should read scanned PDFs and photos, and a page cap per file.
- A scanned PDF (no text layer) is read once at upload by the chosen Reading scans agent, and the transcribed pages become its Markdown copy. Each read is one agent call, shown in Usage as kind `scan`. Off until an agent is chosen.
- The Version page lists the packages AgentDesk uses and their licences. `THIRD_PARTY_NOTICES.md` is generated from the lockfile, and CI fails when a licence is not on the allow-list or the file is stale.
- An agent that sees an image writes one short note about it in the same answer. The note is shown under the image and used in later messages instead of the image.
- Attachment limits are settings per file type (Markdown copy on or off, characters sent with the message, spreadsheet rows and columns, image size).
- Attachment handling page (sidebar group Platform settings): limits per file type.
- PDF pages can be rendered to PNG images (`@hyzyla/pdfium`, up to 50 pages, longest side 2000 px). Scan reading uses it.

### Changes
- CI runs `npm audit --omit=dev --audit-level=moderate`, so a production dependency with a moderate or worse finding fails the build. The four moderate findings in the dev-only `shadcn` tool stay accepted and are recorded in `docs/decisions.md`.
- The token efficiency rule is written down (`CLAUDE.md`, `docs/standards.md`), and the README has a Design choices section. No prompt or behaviour changed.
- Attachment handling: each box has its own Save button, and number fields can be cleared while typing.
- Attachment handling shows the boxes in two columns on wide screens.
- The sidebar group Team is now called Platform settings.
- Files you attach to a chat are copied to Markdown as you upload them. The original file is left as it is. CSV and TSV gain a short header that names the columns and counts the rows. Excel becomes one table per sheet (a sheet that is cut short says how many rows and columns were left out). Word keeps headings, paragraphs, lists and tables. A PDF with a text layer is copied page by page. A scanned PDF is marked as needing a text scan, and nothing is guessed. The planner and the product manager see the first part, about 20 000 characters, and can ask for the next part by the file's name. The message shows whether the copy was made. A file that cannot be read is marked failed, and the message still sends. Files on earlier messages stay as names, with the size and how many parts there are.
- **search_wiki** keeps words of two or more characters, so API, git, PI, SQL and CSS match, and it matches a whole word, so git does not match inside digit. Each result is a short snippet around the match. Pages are ranked by how many of the words match, a title or section match counts more than the body, and at most eight pages come back. A project page comes before a General page when the rank is the same.
- A chat summary that fails is not tried again on the next message. It waits until the window has moved on by half, and it stops after three failures. The chat still answers. Those automatic notes are marked in the project journal, and a prompt keeps at most ten of them, so they do not crowd out notes you or the planner wrote. Settings → **Agent for chat summaries** (next to **Messages sent from a chat**) can hand that three-line note to a smaller model. Leave it empty and the planner writes it. A small model is enough.
- A chat sends only the last few messages with each planner or product-manager reply. Settings → **Messages sent from a chat** sets how many (default 16, from 6 to 40). A smaller window costs fewer tokens. The wiki in each call is an index (title, section, first line, length). Agents open a page with **read_wiki** or **search_wiki**, including General pages, which stay read-only. Overview, Architecture and Setup stay written out for the architect and the developer. Claude CLI gets the index and Overview, because it has no custom tools. When a chat grows past the window, the planner writes a three-line note into the project journal once per window, not on every message. **New chat** says that the journal, the wiki index and the task list carry over, and that messages do not. The chat header shows the tokens used in that chat and a rough size of the last prompt.
- An unsent chat message stays in the box when you open another page, switch to Tasks or Office, or refresh the tab. Each chat keeps its own draft. Sending or clearing the box clears it. Coming back shows the messages straight away, and keeps your place in the list if you had scrolled up.
- In a Scrum chat the product manager receives the latest message's attachments the same way a planner does: images when the model can read them, and the first part of each file's Markdown copy. A file that cannot be sent (the model cannot read images, the copy failed, or the PDF has no text layer) is named with the reason, and that note is shown under the message. A backlog item created from the message records those file names on its request, so the architect knows they existed. The files themselves are not sent on.
- Each agent has a **Max answer tokens** setting next to Thinking (default 32 000, from 1024 to 128 000). Model calls use it instead of a fixed 8192. A model that rejects a higher limit is asked again with the limit it allows, and the task continues. When thinking uses the whole limit and there is no answer, the note names the agent's limit and suggests raising it or turning Thinking off. The hint under the field says the setting has no effect for Claude CLI agents. A value outside the range is explained under the field, including on a narrow window.
- Every agent working on a project can update that project's wiki pages (Overview, Architecture, Road map, Setup, Decisions, Release notes), including the planner, product manager, architect, reviewer and security reviewer, and including Scrum chat, refinement, notes and security review. A section written as "Road map" or "Overview.md" still lands on the right page, and a write that does not is told back to the agent. General pages stay unchanged. The Claude CLI returns the same wiki list in its result. In the demo, the live sprint task updates the project's Overview page.

### Fixed
- The approval banner clears right after you answer, and Cancel in the Always allow form works.
- Claude CLI agents are asked for `image_notes` when they are shown an image, as the API agents are, so a note is stored for later messages.
- The PDF card on Attachment handling no longer says scanned pages are not read.

### Maintenance
- `package-lock.json` is checked out with LF line endings, so a Windows checkout that converts text files to CRLF no longer shows the lockfile as modified after npm writes it.

## 1.5.0 (2026-11-14)

### Accessibility
- Found by a new scan of the approval banner: the Deny button was hard to read on the dark theme. It is now an outlined button with a red border. The scans also cover a form with a validation error and an open dropdown.
- An automated scan now checks every page in both themes. It found and fixed: the sidebar project list was not a valid list, links in text were told apart only by color (they are underlined now), the amber text and the green badge were too dim on the dark theme, the logo upload had no name, the model picker in the agent form had no name, links in dialogs were not underlined, the usage chart announced itself wrongly, and scrolling pages could not be reached by keyboard (they can now, with a focus ring).

### Documents
- Two new guides under General: **Engineering standards** (principles, ask-first list, stage gates, tests) and **UI guidelines**. They are written for any project, so agents can follow them everywhere. Your own edits to the other guides are left alone.

### Maintenance
- `shadcn` moved to development dependencies; a production dependency audit reports no issues.
- All lint warnings are fixed and the limit is now zero. Unused code is removed, provider, task export and Scrum code use real types instead of `any`, and effects that load data are written so their dependencies are checked.

### Demo
- The first demo start adds a fictional Mars-gadget startup (team, agents, a small git project with a backlog), so every page has something to show. Test connection and model info answer instantly in demo mode.
- `npm run demo:reset` stops a leftover demo server and clears the demo data (on Windows the old server could keep the database locked).
- Browser tests (`npm run e2e`) run the app in a real browser against the demo data, and CI runs them. Orbit, the demo developer, no longer asks before commands, so the active sprint runs without waiting for you. A browser test walks the full flow: a task merges, a retried task asks for approval, the sprint is released.

### Changes
- The app loads faster: pages (Office, Documents, Scrum, Chat and the rest) are fetched when you first open them, so the first download is about half the size (120 kB instead of 234 kB compressed).
- Cleaner effects in the web app: values that depend on a choice (theme, provider models, project folder checks, usage period, mobile layout) are now derived instead of reset in an effect. No change in what you see.
- Development tools: ESLint is now on version 10, and the audit warnings for the lint tools are cleared (6 remain, all in the build-time `shadcn` command-line tool).
- Keyboard and screen-reader fixes: backlog items in Scrum open from their title with the keyboard, the "Sprint" back link is a real button, a task's check rows open and close with Enter or Space, the days in the Usage chart can be reached with Tab, and the message box in Chat is labelled.
- Added the project's engineering standards, stage gates, decisions and pitfalls under `docs/`. No change to how the app behaves.
- The server now sends a Content-Security-Policy and related security headers. The UI loads only from its own origin; images in Markdown that point to other sites are not shown.
- Pressing Enter to send a chat message or add a project note no longer fires while you are composing text with an input method (Japanese, Chinese, Korean).
- With the system setting "reduce motion" on, the isometric office is a still picture and UI animations are switched off.
- Added ESLint and a GitHub Actions workflow that runs lint, tests and build on every push and pull request.

## 1.4.0 (2026-11-12)

### Changes
- The web UI now uses shadcn/ui and Tailwind. The theme is preset `b1a09SuFE`: stone surfaces, amber primary, blue charts, Roboto. Dark mode is the default. A theme control in the sidebar (and on the sign-in screen) switches to the light stone theme. The isometric office is unchanged.
- Long forms (agent, project, team, and the other app dialogs) are about 100px wider. Confirmations stay compact.
- The Checks box on a task no longer clips the command and its result. The card was shrinking inside the task pane and hiding that line.
- **Documents** replaces Guides. Pages are stored in the local database.
- Documents is a wiki. **General** holds Coding guidelines, Choosing AI models, and Development cycle. Each project has Overview, Architecture, Decisions, Road map, Release notes, Setup, and a page per task. A task page stays in step with the task's spec, summary, and review. Pages can link to each other. The planner and a developer read that project's pages and can update them. General pages stay free of project names. Upload is not in this version.
- Opening another page in Documents no longer jumps the list back to the top. A refresh of the page you are reading keeps your place.
- Vite is 8.3.8 and `@vitejs/plugin-react` is 6.3.0. React stays on 19.3.1, the latest stable.

### Fixes
- **Release notes now appear in Documents.** Each sprint's release notes are a page under the project's Release notes section, created when the notes are written and refreshed when they are written again. Sprints released before this version get their page the next time the server starts. Editing the page edits the sprint's release notes.

## 1.3.2 (2026-11-11)

### Changes
- **Planner picker in the chat.** The chat header has a Planner selector next to Team; the choice applies to the next message. A project can also have its own planner (Projects form). Order: chat, then project, then the team's planner. Before, changing the planner in a team or in Settings could leave a chat on the old one.
- Release notes now collect under **Unreleased** until a release is made, so the version number no longer goes up with every small fix.

## 1.3.1 (2026-11-08)

### Fixes
- A check that was cut off because you pressed **Stop** is now shown as **stopped** instead of "failed (exit 1)". It is not counted as a failure, and nothing is sent back to the developer.

## 1.3.0 (2026-11-08)

### Tasks
- **Export:** an **Export** button on every task downloads it as one Markdown file: the task, its problem, summary, review and spec, and every round with each tool call and its result. For bug reports and for handing a task to a reviewer. It can contain output from your project: read it before you share it.

### Fixes
- A task that is stopped and restarted after its work was already committed no longer fails with "The worker made no changes". Finding nothing left to do is fine when the work is on the branch, and the summary of what was done is kept.

## 1.2.3 (2026-11-08)

### Fixes
- A restarted task no longer starts beside a task that is already working on the same files: it waits for it. Before, only tasks higher in the backlog were waited for, so stopping one task and restarting it while the other had started could run both at once.

## 1.2.2 (2026-11-08)

### Scrum
- A queued task that waits for another one (same files) now says so in the task view: "Waiting for <task> (<developer>) to finish", and warns when that task has stopped and needs a retry.

## 1.2.1 (2026-11-08)

### Fixes
- A task that waits for another one (same files) now says so once in the sprint chat, instead of again every time the other task changes status.

## 1.2.0 (2026-11-08)

### Scrum
- **Tasks that change the same files now run one after the other.** Before, two items of a sprint that both touched the README started at the same time: the second could not see the first one's work and either did nothing or conflicted. Now the later task waits (and says so in the sprint chat), then starts from the sprint branch with the earlier work in it. Tasks on different files still run in parallel.

## 1.1.2 (2026-11-08)

### Fixes
- The task summary (shown on the task, in the merge commit and in the release notes) now keeps what the earlier rounds did. Before, a last round that changed no files replaced it with "no file changed in this round".

## 1.1.1 (2026-11-08)

### Fixes
- **Scrum:** a task that is retried after its sprint closed now marks its backlog item done and rewrites the sprint's release notes, instead of leaving "Nothing was merged" and the item back in the backlog.
- A task of a sprint that is already released can no longer be retried (its branch is gone); plan the item again from the backlog.

## 1.1.0 (2026-11-08)

### Checks
- New **Checks** section in the task view, by Merge and as a chip at the top of the task: every verify command with its result. Open a failed one to see its output.
- A check that cannot run (missing npm script, no package.json, command not found) says so, instead of looking like a code failure.
- The Checks section shows "waiting" until the build is done.

### Safer, less wasteful agents
- **Loop guard:** an agent that keeps repeating a failing edit or the same failing call is warned and then stopped, even when it reads files in between.
- A check that fails because of the project setup (missing environment variable, missing script, command not found) stops the task at once with the reason, instead of starting new fix rounds.

### Project setup
- **Verify suggestions:** buttons for commands that fit the folder (npm scripts that exist, pytest, go, cargo, dotnet, `git diff --check`), plus warnings for commands that cannot work there.
- **Setup suggestions:** install buttons (npm ci, pnpm, yarn, pip) and a warning when nothing installs the packages.
- **Env file for checks:** copy a file such as `.env.demo` into the worktree as `.env` (setting **Copy as**) only while the verify commands run, then remove it. Agents never see it.

### Other
- This **Version** page and the version in the sidebar.

## 1.0.0 (2026-11-07)
- First release.
