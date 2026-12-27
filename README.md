# AgentDesk

A local AI development team that runs on your own machine. You chat with a **planner**; it reads the code and
splits the work into tasks. **Developer** agents build each task in its own git branch and worktree, the project's
checks run, a **reviewer** (QA) approves or sends it back for a fix round, and you merge. An isometric **office**
shows who is working, reviewing or taking a break (coffee, sofa, arcade, slot machine, beer and kombucha).

- Runs locally: the server listens on `127.0.0.1` only. Only the server calls model APIs; API keys are encrypted on
  disk and never sent to the browser.
- Any model provider: Anthropic API, any OpenAI-compatible endpoint (OpenAI, Azure OpenAI, vLLM, LM Studio,
  llama.cpp, OpenLLM), Ollama, or the Claude Code CLI (`claude -p`).
- Projects: a local git folder, a GitHub repository (pull requests through `gh`) or an Azure DevOps repository
  (pull requests through `az repos`).

![The office: agents at their desks in team rooms, others on a break](docs/screenshots/office.webp)

## Screenshots

| | |
|---|---|
| ![Mission control](docs/screenshots/home.webp)<br>**Mission control.** The office, what needs you, today's spend and the sprint, on one screen. | ![The office](docs/screenshots/office.webp)<br>**The office.** Agents at desks are working; everyone else is on a break. Click anyone to see their task. |
| ![Running tasks](docs/screenshots/tasks.webp)<br>**Running tasks.** Every task is one branch: build, checks, review, merge. Cards move by themselves. | ![Plan in chat](docs/screenshots/chat.webp)<br>**Plan in chat.** The planner proposes tasks with owners and estimates. Nothing starts until you approve. |
| ![Data factory: check and approve](docs/screenshots/factory-datasets.webp)<br>**Data factory: check and approve.** Sensitive data is found and replaced on your computer before any case reaches a model. | ![Data factory: run](docs/screenshots/factory-runs.webp)<br>**Data factory: run.** Every model answers every case, live, with the cost against your cap. |
| ![Data factory: your votes](docs/screenshots/factory-review.webp)<br>**Data factory: your votes.** Vote with model names hidden, then see whether the judge agrees with you. | ![Data factory: report](docs/screenshots/factory-reports.webp)<br>**Data factory: report.** A recommendation with the numbers behind it, quality against cost, and what changed between runs. |
| ![Project wiki](docs/screenshots/wiki.webp)<br>**Project wiki.** What the agents know about a project, read with tools instead of pasted into every prompt. | ![Agents and teams](docs/screenshots/agents.webp)<br>**Agents and teams.** Who runs which model, what each costs today and how often they pass review. |
| ![Spend and limits](docs/screenshots/usage.webp)<br>**Spend and limits.** Per day, per sprint and per model. Limits stop new calls before they are crossed. | ![Office designer](docs/screenshots/office-settings.webp)<br>**Office designer.** Pick a style, add rooms and choose what goes in them, with a live preview. |

## Design choices

Each choice below has a reason; the file or doc with the detail is linked.

- **Local only.** The server listens on 127.0.0.1, refuses other host names and cross-site writes, and the page loads only from this server (a strict Content-Security-Policy). Why: nothing else on the network can reach your projects or keys ([index.ts](server/src/index.ts), [securityHeaders.ts](server/src/securityHeaders.ts)).
- **Keys in an encrypted vault.** API keys are stored encrypted (AES-256-GCM) and are never sent to the browser or written to logs ([crypto.ts](server/src/crypto.ts)).
- **One branch and worktree per task.** Agents work in their own git worktree, never in your checkout. Outside a sprint, a person presses Merge; sprint work reaches the base branch only when the sprint is released ([CLAUDE.md](CLAUDE.md)).
- **Split roles and a gate.** A planner splits the work, developers build, and a reviewer approves or sends fix rounds (their number is a setting). A commit is made only if the changes stay inside the task's allowed paths, and the project's verify commands must pass. Why: no single agent both writes and judges its own work.
- **Allowed paths and a command allow-list.** A task may change only its own paths. Commands outside the agent's allow-list need your approval; an agent set not to ask has them refused ([tools.ts](server/src/engines/tools.ts)).
- **Spending limits.** A daily limit and a per-sprint limit stop new calls once reached. Only finished calls count, so one call in progress can go a little over ([budget.ts](server/src/budget.ts)).
- **Lean context.** A chat reply sends only the newest 10 messages (6 to 40, in Settings or per project); older ones live on as a short running summary of the chat. In a project, the project journal and an index of wiki pages go in each call; pages are read on demand with `read_wiki` and `search_wiki` ([chatHistory.ts](server/src/chatHistory.ts), [documents.ts](server/src/documents.ts)).
- **Attachments read once and in parts.** An uploaded file is converted once to a Markdown copy, the first part goes into the prompt, and `read_attachment` reads the rest on request. An image is described once in a note, and later messages use the note instead of the image ([attachmentMarkdown.ts](server/src/attachmentMarkdown.ts)).
- **A draft before the backlog changes.** In a Scrum chat the product manager's new items wait as a draft with their assumptions until you press "Yes, create it" (setting `confirm_new_items`). Why: a wrong guess costs a click instead of a refined, estimated item ([scrum.ts](server/src/scrum.ts)).
- **Max answer tokens per agent.** Each agent has its own limit on how long one reply may be (default 32 000) ([apiLoop.ts](server/src/engines/apiLoop.ts)).
- **Costs shown.** Each task shows its cost, the chat header shows tokens used and a rough size of the last prompt, Usage breaks cost down by day, agent, model and project (a "Kind of work" filter limits it to coding tasks, planning and chat, or Data factory runs and judging), and each sprint shows its spend. Why: you can see what a choice costs before you change it ([usage.ts](server/src/usage.ts)).
- **A loop guard.** An agent that repeats the same failing call, or fails file edits again and again, is warned and then stopped, so it cannot quietly spend tokens on a loop ([loopGuard.ts](server/src/engines/loopGuard.ts)).
- **A model guide with honest ratings.** A rating says "seen" only when it was observed in real runs here; otherwise it is an expectation ([modelGuide.ts](server/src/modelGuide.ts)).
- **Automatic models start cheap.** An agent on Automatic gets the cheapest model the guide rates good for the task's work and difficulty, and a stronger one only after two failed review rounds. Why: most tasks do not need the strongest model, and a failed round shows which ones do ([modelChoice.ts](server/src/modelChoice.ts)).
- **Demo mode.** `npm run demo` runs scripted agents with no key and no cost, in its own data folder, so you can learn the flow first ([demoSeed.ts](server/src/demoSeed.ts)).
- **Plain, inspectable data.** One SQLite file (`data/agentdesk.db`), attachment copies as Markdown files in `data/attachments/`, and each task exports as Markdown from the Export button. Wiki pages are rows in the same database. Why: you can back up, read and move your work without the app ([db.ts](server/src/db.ts)).

The token efficiency rule for contributors is in [docs/standards.md](docs/standards.md).

## Installation

You need **Node.js 22.13 or newer** (the current LTS is fine) and **git**. Nothing is compiled during install:
the database is Node's built-in SQLite, so no C++ build tools are needed on any system. Everything else is optional and only
needed for the matching feature:

| Optional tool | Needed for |
|---|---|
| GitHub CLI (`gh`) | opening and merging pull requests for GitHub projects |
| Azure CLI (`az`) with the DevOps extension | opening pull requests for Azure DevOps projects |
| Claude Code CLI (`claude`) | agents on the *Claude Code CLI* provider type |
| Ollama | local models, or Ollama Cloud (Base URL `https://ollama.com` + API key) |

An API key (Anthropic or OpenAI-compatible) is only needed for real work; `npm run demo` runs without one.

### Windows 10 / 11

Open **PowerShell** (not as administrator) and install the tools with winget:

```powershell
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Git.Git -e
# optional
winget install --id GitHub.cli -e
winget install --id Microsoft.AzureCLI -e
winget install --id Ollama.Ollama -e
```

Close PowerShell and open a new window, so the new programs are on the PATH. Check:

```powershell
node --version     # v22.13 or newer
git --version
```

If PowerShell says *"npm.ps1 cannot be loaded because running scripts is disabled"*, allow scripts for your user
once and open a new window:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

### macOS

Install the Xcode command line tools (they include git), then Node.js. With [Homebrew](https://brew.sh):

```bash
xcode-select --install
brew install node git
# optional
brew install gh azure-cli ollama
```

Without Homebrew, use the LTS installer from [nodejs.org](https://nodejs.org); git comes with the command line tools.

### Linux

Debian / Ubuntu (Node.js from NodeSource; the distribution's own package is often too old):

```bash
sudo apt-get update
sudo apt-get install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
```

Fedora: `sudo dnf install -y git nodejs` (check that `node --version` is 22.13 or newer).
Any distribution: [nvm](https://github.com/nvm-sh/nvm) works too (`nvm install --lts`).
Optional: `gh` from [cli.github.com](https://cli.github.com), Ollama with `curl -fsSL https://ollama.com/install.sh | sh`.

### Get AgentDesk and start it (all systems)

```bash
git clone https://github.com/Jaquatech/agentdesk.git agentdesk
cd agentdesk
npm run setup      # installs packages and builds the UI (a few minutes the first time)
npm run demo       # try it with scripted agents: no key, no cost
```

Open **http://localhost:4317** and create your local account. When you are ready for real work, stop the demo
(Ctrl+C) and run `npm start` instead. Demo mode keeps its data in `data-demo/`, real mode in `data/`; to keep
the agents and providers you set up in the demo, copy `data-demo` to `data` once before the first `npm start`.
To start the demo over from the seed, run `npm run demo:reset` (it also stops a demo server left running).

### Optional tools: sign in once

```bash
gh auth login                                   # GitHub projects: push, pull requests, merge
az login                                        # Azure DevOps projects
az extension add --name azure-devops
npm install -g @anthropic-ai/claude-code        # Claude Code CLI agents; then run `claude` once to sign in
```

Git itself uses your normal sign-in (Git Credential Manager on Windows, Keychain on macOS) for cloning and
pushing; a repository you can clone by hand works here too.

**Ollama:** raise the context length (Ollama app → Settings → Context length 16k–32k, or the
`OLLAMA_CONTEXT_LENGTH` environment variable) and restart Ollama. The default 4096 tokens is too small for agents:
the instructions and tools get cut off.

### Update

```bash
git pull
npm run setup
```

Then restart the server (Ctrl+C, `npm start`). The database updates itself on start.

### Troubleshooting

- **Port 4317 is in use**: start on another port. PowerShell: `$env:PORT=4400; npm start`. macOS/Linux:
  `PORT=4400 npm start`.
- **"AgentDesk needs Node.js 22.13 or newer"**: your Node.js is too old for the built-in SQLite. Install the
  current LTS (see above for your system) and open a new terminal.
- **The page is blank after an update**: hard-refresh the browser (Ctrl+F5 / Cmd+Shift+R).
- **Forgot your password**: stop the server and delete `data/agentdesk.db` (this removes all chats, agents and
  settings), or ask another local user to set up a new account for you under Settings.

## First start

1. Create your local account (first user). You land on **Mission control**, the start page: the office with your team at
   work, **Needs you** (commands to allow, stopped tasks, approved tasks to merge), **Spend today**, the active sprint,
   what just happened and **Start a chat**. Before the first project it lists these first steps as links.
2. **Models & keys** (Your AI team): add a provider and paste its key. Press **Test connection**: the model list loads into the dropdown.
3. **Agents**: create a planner, one or more developers and a reviewer, or press **Add from gallery** for ready-made
   ones (frontend, test writer, security reviewer, product manager, docs writer, Frends and Efecte developers, …).
   Each agent has a provider, a model, its starting context (standing instructions), turn and time limits, a
   **Max answer tokens** limit (how long one reply may be), allowed tools, its teams and a look. One developer works on one task at a time; for three in parallel, create three
   (the form has **Duplicate**).
4. **Teams** (optional; the Teams tab of Agents & teams): group agents, e.g. "Web" and "Integration", and pick each team's planner and reviewer.
   An agent can be in several teams. Without teams, every enabled agent works on every project.
5. **Projects**: pick a local git folder (Browse) or enter a GitHub / Azure DevOps URL, and the project's team. Add the
   verify commands (e.g. `npm test`) and setup commands (e.g. `npm ci`) that run in every task's worktree. Under the
   verify box, AgentDesk offers commands that fit the folder (npm scripts that exist, `pytest`, `go test ./...`,
   `cargo test`, `dotnet test`, and `git diff --check` for any repository) as buttons: nothing is added until you click.
   It also warns about a command that cannot work there, such as `npm run lint` in a folder without `package.json`, or npm scripts
   with nothing that installs the packages. The setup box gets install buttons the same way (`npm ci` for a
   `package-lock.json`, `pnpm` and `yarn` equivalents, `pip install -r requirements.txt`). An empty setup box runs nothing.
   **After-build commands** run after each build round, before the commit, and what they change is committed with the
   round, for example `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` to refresh a lockfile the
   developer cannot write. The changed files must be inside the task's paths or the project's allowed paths (add the
   lockfile there). A failing command stops the task. They run without asking, on files an agent has just written: keep
   `--ignore-scripts` on installs and avoid commands that run the project's own scripts.
   If your tests need settings from a `.env` file (many variables), set **Env file for checks** to a file in the project
   folder, for example `.env.demo` or `.env.test` (buttons offer the ones that exist). It is copied into the task's
   worktree as `.env` (change the name with **Copy as**, since apps read `.env`, not `.env.test`) only while the verify
   commands run, and removed right after, so agents never see it. A `.env` the repository already has is put back as it
   was. Prefer a file with test values (and a separate test database): when a check fails, its output goes back to the
   developer. It applies to verify commands, not to setup commands.
   A check that fails because of the setup (a missing variable, a missing script, a command not found) cannot be fixed
   by the developer, so the task stops at once as *needs attention* with the reason, instead of starting new rounds.
   Fix the project setting and press Retry.
6. Start a chat in the project. The planner answers and proposes tasks; press **Start N tasks** (or turn on "Run plans
   right away" in Settings).
   Each reply sends the newest **10** messages of that chat (a few more just before older ones are folded into the summary). Change it under Settings → **Messages sent from a chat**
   (from 6 to 40), or per project with the same field in the project form. A smaller number costs fewer tokens. The project journal, the wiki index and the task list are included
   every time, so a new chat starts without old messages and still knows the project. The New chat dialog says what carries
   over before the chat is created. Messages that leave the window are folded into one short running summary of that chat (8 lines at most),
   about every half window of new messages, so nothing said in a chat silently drops out. Other chats of the project see the newest summaries of up to three chats, named by chat; deleting a chat deletes its summary. Settings → **Agent for chat summaries**, next to that window, can hand the summary to a smaller model. Leave it empty and the planner writes it. A small model is enough.
   The chat header shows the tokens used in that chat and a rough size of the last prompt.

For a quick look without any keys, use `npm run demo`: no calls are made. The first demo start adds a fictional startup, Red Dust Gadgets (gadgets for a Mars mission): a team called Mission Control (Nova plans, Orbit and Comet build, Sentinel reviews), a small git project in `data-demo/` with a Scrum backlog, one released sprint and one active sprint (so every task tab, Releases, Documents and Usage have content), and a demo provider whose Test button always answers OK.

Development: `npm run dev` (server with reload on 4317, Vite on 5173 with `/api` proxied). Tests: `npm test`.

The interface is a Vite + React app styled with [shadcn/ui](https://ui.shadcn.com) and Tailwind (stone surfaces, amber accents). Dark mode is the default; switch to the light theme from the sidebar. The office view is drawn on a canvas and is separate from that component system.

The wiki lives in the local database. **Documents** (under Settings) shows only the **General** pages: the shared guides (coding guidelines, engineering standards, UI guidelines, the model guide, the development cycle), free of any one project's name. A project's own pages are under that project in the sidebar, **Project wiki**. The project form has a Project wiki switch next to Data factory: when off, the menu entry is hidden, agents neither read nor write the project's pages, and General pages stay readable. Old `#/documents/N` links to a project page move to the wiki. Each project has Overview, Architecture, Decisions, a Road map, Release notes, Setup, and a page for every task. The task page and the task stay linked: the spec, the developer's summary, and the review match on both. Agents see an index of those pages (title, section, first line, length) and open one with read_wiki or search_wiki. A search matches whole words, including short ones such as API or git, and shows a snippet around the first match. Overview, Architecture and Setup are also written out for the architect and the developer. Every agent working on that project can update the project pages (in chat, while planning a sprint, and during build, review, notes and security review) when its work changes them. General pages can be read and stay read-only. **New page** on Documents adds a General page; on the Project wiki it adds a page to that project (section Other, Decisions or Release notes). Old `#/guides` and `#/models` addresses still open the matching guide.


## How a task runs

```
chat message → planner (read-only) → tasks (proposed) → Start tasks
  → worktree + branch task/<slug>  → setup commands (first round)
  → developer edits files          → after-build commands → commit, only if every changed file is inside the task's paths
  → verify commands (all must pass; a failure goes back to the developer as a fix round)
  → reviewer (read-only): approve, or changes with fix instructions → next round
  → approved: push + PR (projects with a remote) → you press Merge
```

- Who works on a chat: the chat's team (switch it in the chat header), else the project's team. The team's planner
  answers, tasks go only to the team's developers (the planner picks by each developer's first context line, e.g.
  "Specialty: frontend"; otherwise the one with the fewest open tasks), and the team's reviewer reviews.
- Under its answers the planner can offer buttons: **Merge** for approved tasks, **Run** for proposed ones, retry for
  stopped ones, and up to three suggested replies. A suggested reply only puts its text into the message box; you send it.
- When a plan's last task is merged, the chat names the next step and links the project's Road map page (not when the
  project wiki is off). **Plan next step** puts that request into the message box; you send it.
- Who plans: the **Planner** selector in the chat header picks a planner for that chat (it applies to the next message).
  Without a pick, the project's planner (Projects form) answers, else the team's planner.
- An unsent message stays in the box when you open another page, switch to Tasks or Office, or refresh the tab. Each chat keeps its own.
- One task = one branch + one worktree under `data/worktrees/`; your own checkout is not touched while agents work.
- When a task needs another task's code, it stays queued until that one is merged (the plan card says **Starts after …**,
  and the chat says what it waits for). If a plan would make tasks wait for each other, the link closing the circle is
  left out and the chat says so.
- One developer works on one task at a time; at most "Tasks running at the same time" run in parallel.
- After the last fix round (Settings) a task stops as **needs attention**. **Retry**, **Stop** and **Discard
  branch** are on the task. **Stop** and command timeouts end everything a running command started. A task branch with
  no commits of its own is moved to the newest base branch before a round starts.
- **Export** on a task downloads it as one Markdown file: the task, its problem, summary, review and spec, and every round with each tool call and result. Use it for a bug report or to hand the task to someone; it can contain output from your project, so read it before sharing.
- Merge: GitHub = squash-merge of the PR; local projects = squash merge into the base branch (the folder must be
  clean and on the base branch); Azure DevOps = complete the PR there.
  A local project with a remote starts new tasks and sprints from your local base branch when it has commits origin
  lacks, from `origin/<base>` when yours is only behind, and from yours with a note in the task log when both moved. If
  "Push approved branches" is on, a pull request from such a task can also show local commits that are not pushed yet.
- After a merge, the project's other approved tasks get the new base merged in and their checks run again, one at a
  time (shown as *verifying*; **Stop** ends it). A task whose checks now fail needs attention; **Retry** fixes it. On a
  conflict, or when the checks cannot run, the branch is left as it was and the chat says why. Not for sprint tasks.
- Every agent call is recorded (model, turns, tokens, cost, log). Settings shows usage per agent.

## Attachments

Paste, drop or attach files on a chat message. The original file is kept as you uploaded it, and a Markdown copy is made beside it.

- Text (plain text, Markdown, JSON, XML, CSV, TSV, logs and source files) is copied. CSV and TSV get a short header with the column names and the row count.
- Excel (`.xlsx`) becomes one table per sheet. A sheet longer than 200 rows or wider than 20 columns is cut, the copy says how much was left out, and the message says it was cut short. Older `.xls` files are named only.
- Word (`.docx`) keeps headings, paragraphs, lists and tables. Older `.doc` files are named only.
- A PDF with a text layer is copied page by page, with a heading for each page. A scanned or image-only PDF is marked as needing a text scan. The app does not guess what the picture says.
- Scan reading is opt-in: with an agent chosen under **Reading scans**, a scanned PDF is read once at upload and its transcribed pages become the file's copy. Only the first pages up to the page limit are read, and the rest are noted as left out. The call uses the chosen agent, so it costs tokens and shows in Usage as kind `scan`. A Claude CLI agent cannot be used for this, and a model that cannot see images is refused. With no agent chosen, nothing is sent.
- The first time an agent sees an image it writes a one-line note about it. The note is kept with the file and shown under the image, and later messages use the note instead of sending the image again.

The planner, and in a Scrum project the product manager, reads images when its model can read images, and the first part of that Markdown copy (about 20 000 characters). To hear the rest, ask for the next part by the file's name, for example "read the rest of budget.csv". The message shows whether the copy was made. A file that cannot be read is marked failed, and the message still sends. Files on earlier messages stay as names, with the size and how many parts the agent can ask for.

The limits above are the defaults. **Attachment handling** (sidebar, group **Settings**) sets them per file type: Markdown copy on or off, characters sent with the message, spreadsheet rows and columns, and image size. A change applies to files attached afterwards.

Scanned PDFs and photos of documents have no text to copy. The **Reading scans** card on the same page stores which agent should read them and the page cap per file; see the bullet on scanned PDFs above for what it does and what it costs.

## Scrum: backlog, sprints, release

Set a project's **How work is run** to *Scrum* (Projects). The chat then talks to a product manager instead of a planner, and the
sidebar gets **Backlog & PIs**.

New items start as a **draft**: under the product manager's reply you see each item's title, story and acceptance list, and an
**Assumed** box with every choice it made that you did not state. **Yes, create it** puts the items in the backlog (the
assumptions go into each item's request); **Change it** puts "Change the draft: " in the message box for you to finish and send.
Turn this off with *Ask me to confirm new backlog items* in Settings to create items at once.

```
business owner asks in the chat ("we need …", "review the backlog") – at any step
  → product manager: backlog item with user story + acceptance criteria
  → architect: technical notes, files it may change, a suggested developer
  → developer: size in story points                                    (automatic, until the item is READY)
you set the priority (▲▼)
  → Scrum master: ready items by priority up to the capacity (developers in the team × points per developer)
  → Start sprint: branch sprint/<n>-<name>; every item becomes a task: build → checks → QA review (as in free chat)
  → approved tasks merge into the sprint branch (no PR per task); the base branch is not touched
  → all merged: sprint complete, release notes written
  → optional security review of everything the sprint changes
  → Release to production: sprint branch merged into the base branch (merge commit) and pushed when there is a remote
```

- **Roles.** Product manager = the team's planner. Architect and security reviewer are picked per team (Teams); empty means the
  team's planner and reviewer. Gallery has a *Scrum product manager* and an *Architect* template.
- **Capacity.** The Scrum master keeps priority: it takes items in order and stops at the first one that does not fit. An item bigger
  than a whole sprint (13 points) is skipped and flagged. You can tick other items by hand before pressing Start.
- **Items that touch the same files.** Tasks of a sprint with overlapping paths (the same file, or a file inside a folder another task may change) run one after the other, in backlog priority order. The later one waits, says so in the sprint chat and at the top of its own task view, and starts from the sprint branch after the earlier one has merged, so it sees that work. Tasks on different files still run side by side. If the earlier task stops (needs attention, failed), the later one keeps waiting: retry or cancel the earlier one.
- **PIs** are optional: a goal that groups sprints. Release notes and token use add up under the PI.
- **The page** works like Running tasks: a list on the left, the selected thing on the right. Four tabs follow the life of the work:
  **Backlog** (items by priority; edit one on the right), **Coming PI** (planned PIs and sprints, nothing started), **Current PI**
  (the PI being delivered: its sprints and their tasks; a task opens with the same merge, retry, review and activity as Running
  tasks), **Releases** (released sprints with release notes and security review). A PI counts as current once one of its sprints
  has started; sprints without a PI are listed under *Without a PI*. Plan and start a sprint from its detail.
- **Running tasks board.** Working tasks sit in six columns (Queued, Building, Checks, Review, Needs you, Ready to merge); the tabs below it are History. *Done* = merged into a sprint branch, waiting for the sprint's release. *Released* = merged into the main
  branch (tasks outside a sprint, and tasks of a released sprint). *Archive* = cancelled with nothing left to retry.
- **Token use per sprint** (sprint detail, PI detail): tokens and cost by kind of work (product manager, refinement, development, QA,
  security, release notes). Refinement of an item counts for the sprint it went into; work before that shows as "not in any sprint yet".
- **Stopped tasks.** If a task stops (failed, needs attention, stopped by you with **Stop**, a conflict with other work in the sprint
  branch), retry it from Running tasks, or **Close sprint** to send unfinished items back to the backlog. A sprint completes by itself
  only when every task has merged; with stopped tasks it stays active and says "has N stopped tasks". **Stop** works on any task that
  has not merged, even one that shows *building* with nothing running, and frees the developer after 15 seconds at most.
- Release needs the project folder on the base branch and clean (like a local merge). If pushing is refused (protected branch), the merge
  stays local and the message says so.

## The office

The Office page is an isometric building drawn in code, made of rooms with glass walls and open doors: a lobby with the
company sign, a room per team, a chill-out lounge, a kitchen, and optionally a garden, a spa with jacuzzi and sauna, a pool
and a gym. Every agent has a desk (at most four per table); working agents sit at it, the monitor lights up and a bubble
says what they do. Idle agents roam: coffee and lunch are fetched at the machine or fridge and carried to a seat, and they
play the arcade, pour a kombucha, do yoga, swim, soak, or just wander. A small mascot walks around too. Click an agent to
see its state and task; **Open task** jumps to the task it works on.

The buttons above the picture are the rooms: **Whole office** shows everything, a room button zooms to that room and dims
the rest. Screen readers get a hidden list of every agent with role and state. With "reduce motion" set in your system,
people jump to where they are going instead of walking.

The **Office designer** (sidebar, Settings group) controls the **style**, the **mascot**, the **sign** (company name,
colour, and the logo shape, symbol and picture used in the sidebar) and the **rooms**. The office has nine styles:
Nordic studio, Space station, Bali tropical, Modern glass, Startup garage, Rocket lab, Robotics factory, Model agency
and Movie studio, each with its own colours, window view, lobby centrepiece and mascot; each style card is a small
picture drawn by the office itself. Rooms: the lobby is always first and cannot be removed or moved; add a room by type,
rename it (the name on the door), move it up or down, remove it, give a team room its team (desks are added by
themselves, tables of four), and choose size and items for the others. Spa, pool and gym keep food out. The preview on
the right is the real office with your draft; selecting a room zooms to it. "Save office" stores everything at once;
"What gets saved" shows the JSON.

The rooms come from the setting `office_layout` (JSON `{ rooms: [{ id, type, name, team?, size?, items? }] }`, at most 24
rooms and 20 KB; the server refuses anything else with "Office layout is not valid", `server/src/officeLayout.ts`; the
mascot is `office_mascot`). Without it the layout is built from the older switches: a room per team
that has members (**Team rooms** off: none, everyone sits in an automatic "Hot desks" room), a lounge with the items you
left on (plants, coffee corner, sofa and TV, coffee table, arcade and slot machine, beer and kombucha, decorations) and a
kitchen. The slot machine and the arcade share one cabinet: turning either off removes it. Agents whose team has no room
sit in "Hot desks".

## Spending limits

Settings has two caps in USD: per day (all agent calls since local midnight) and per sprint (refinement of its items included).
New installs start with $10 per day and $20 per sprint; set a field to 0 for no limit. From 80% a banner warns; at the limit queued tasks wait, new agent calls are refused ("Budget reached"), and work resumes when
the limit is raised. Only finished calls count, so one running call can overshoot; unpriced and local models count as $0
(add prices on the Usage page). The Settings daily cap counts all projects and the sprint value is the default. A project can set its own daily limit (empty = none for that project) and, for Scrum projects, its own sprint limit (empty = the Settings default, 0 = none) in its form; Spend & limits shows a chosen project's bars first. Code: `server/src/budget.ts`, checked in `Orchestrator.callAgent` and `tick`.

## Data factory

The Data factory tests models on your own cases: you import a file of questions, run several models on them, have a judge model score the answers, vote by hand, and read a report. Switch it on in the project form (**Data factory**); the project then gets a Data factory page that shows the work as one loop: a row of seven numbered steps (Import, Check & approve, Models, Run, Judge, Your votes, Report) and, after them, the unnumbered link Data rules. Each step has a status line (for example "1 waits for you", "Run 4 running", "38 of 120"; a dot and the words say whether it needs you or is live) and the current step's one-line purpose sits under the row. The header shows the best pass rate, the best value (the model with the most passes per dollar, or a free model that passes at least 80%) and what tests cost this month, once a run is judged. Its 5 newest runs are listed under its sidebar entry (a dot marks a running one; View all opens the Run step).

- **Import:** a JSON Lines file, a JSON array of objects, or a CSV. Each case needs `input`; `id`, `expected` (the reference answer) and `tags` are optional, and other columns are kept as extra details. Files are up to 10 MB, and a case input over 20 000 characters gets a note. Cases with characters that suggest a damaged file or a wrong encoding (the replacement character, control characters, byte order mark bytes, typical double encoding) get one note that names them; the import still succeeds and the text is not changed. Problems are listed with line numbers. Every import is an immutable version: a changed file is a new version.
- **Check & approve** (`?tab=datasets`): the datasets, their versions and cases. A version must be approved before a run can use it. An unapproved version says "Not approved" and has **Check for sensitive data**, which opens the review in place of the cases: the findings per kind (your own rules show under their placeholder word), a table where you untick a kind or a single value to keep it, your own names and terms (one per line, `Matt*` also matches word endings; saved for the project on this computer; the link **All data rules** opens the Data rules tab), and a before and after of the cases that change, 50 at a time. This check runs on your computer and sends nothing to a model. Automatic detection is not perfect: names and details in free text are found only when you list them, and rare combinations of facts are not detected, so read the preview before approving. **Approve** makes a new, cleaned version (shown as "Anonymized from vN") and, with "Delete the original after approval" ticked, permanently deletes the original; the original is kept when runs use it, and the reason is shown. A version with nothing to replace is approved as it is. New run lists unapproved versions as disabled. The cases table starts with 20 cases and says "Showing X of N cases"; **Show more cases** adds 100 each time.
- **Data rules:** what the sensitive-data check looks for in this project. The tab is laid out like the Models tab: a list of rules on the left with one **Add rule** button on top (the dialog asks for the kind, Word list or Pattern), full-width boxes on the right (on a narrow screen the list sits above). Every row has a checkbox, the name, the placeholder (and the entry count of a word list) and the word **Enabled** (green) or **Disabled** (red). Under **Add rule** a bar that stays in view has an **All** checkbox and the buttons **Enable** and **Disable**, which change every ticked rule at once (ticks stay; disabling enabled Secrets rules asks first and names them). The boxes are, first row, **Input** and **Output** (side by side), then the selected rule (its state, one **Enable** or **Disable** button, Edit and Delete), then **Matches**. **Default rules** are grouped (Secrets, People and contact, Network, Money and ids); the selected one shows what it finds, its placeholder and an example (turning off a Secrets rule asks first). **Your word lists** are the two lists of names and terms plus any number of own lists (each with a name, a placeholder word such as `Customer`, entries one per line, optionally filled from a `.txt` file; `Matt*` also matches word endings). **Your patterns** are own regular expressions with a placeholder word and an ignore-case option. When two rules match the same text, the first one wins, in this order: your patterns, then the default rules with the two lists of names and terms, then your own word lists. A pattern that takes too long (250 ms on one text, 3 s in one check) stops the check with a message instead of being skipped. **Run** (in the Input box) runs the selected rule alone on the text in **Input**, even when it is disabled, or every enabled rule when "All enabled rules" is checked, and shows the replaced text in **Output** and the matches in **Matches**. Everything runs on this computer: nothing is saved by the test and nothing is sent to a model. A new check uses changed rules at once.
- **Models:** the models to test, taken from this project's providers, with their prices per million tokens. A model counts as free when its price is set to 0 and 0, or when it is a local Ollama model without a key. A paid model without a price cannot be estimated: set its price here first. The Claude CLI cannot be tested; use an API provider.
- **Judge:** a model scores each answer from 1 to 5 and says pass or fail (4 or 5 passes), with a short reason. It sees the question, the reference answer when there is one, and the model's answer. The scoring guide is yours to edit; a changed guide applies to new judgings only. Use a judge from another model family than the tested models. A run can be judged again, with the same or another judge; earlier judgings are kept.
- **Run:** pick a dataset version, the models, a system prompt and a cost cap. Before starting you see an estimate (a low and a high figure). A run with a paid model needs a cost cap. If the estimate is above the cap you can still start it on purpose. The run stops by itself when the actual cost reaches the cap, and **Stop** ends it at any time. Results fill in while it runs, with one progress bar per model.
- **Your votes** (`?tab=review`): vote good or bad on answers by hand, with large Good and Bad buttons. The vote is blind: the reference answer and the judge's score show only after you have voted, and the page shows where you and the judge agree. The list on the left shows each run's progress and agreement with the judge. **See report** (top right) opens that run's report.
- **Report** (`?tab=reports`): a report for one run, or a comparison of two runs. With two or more judged models a card on top says which model to use ("Use Haiku: 84% pass at $0.31, Sonnet 91% at $1.92"): the cheapest model within 10 points of the best pass rate, and another model when one tag differs by 20 points or more between the two best. Copy the report as Markdown, print or save as PDF, or download Markdown, CSV, Excel or JSON (those buttons sit in that card when it shows).

**Cost and data.** Run and judge calls go to the providers you configured, so with paid models they cost money. They are recorded on the Usage page and counted in the daily spending limit: a call is refused with "Budget reached" once today's spend is at the limit. The per-sprint limit does not apply to them (they belong to no sprint). What is sent to a model: to a tested model, the run's system prompt and each case's input; to the judge, the question, the reference answer and the model's answer. Only an approved version can be used, so run the sensitive-data check first.

## Engines

| Provider type | How the agent works |
|---|---|
| Claude Code CLI | `claude -p --output-format stream-json` in the worktree, with the agent's allowed commands (`Bash(npm test:*)`, …). Uses the provider's key if set, else your Claude Code sign-in. Cost comes from the CLI. The wiki in the prompt is the index plus the Overview page, because this engine has no read_wiki tool. |
| Anthropic / OpenAI-compatible / Ollama | Built-in tool loop: `list_files`, `read_file`, `search`, `read_wiki`, `search_wiki`, `write_file`, `edit_file`, `write_wiki`, `run_command`, then a final tool. See **Permissions** below. Cost = tokens × the model's price (Spend & limits → Model prices). |

Those API agents send **Max answer tokens** with each model call (the agent form, beside Thinking; default 32 000).
That is the longest reply the model may write. A reasoning model spends it on thinking first. If thinking uses it all
and there is no answer, the run log names the limit and suggests raising it or turning Thinking off. A model that
refuses a limit above its own is called again with the lower limit it allows, and the task continues. Claude Code CLI
agents keep the CLI's own reply length.

Planners and reviewers are always read-only. Plans and verdicts are structured output (`submit_plan`,
`submit_review`).

## Choosing models

The **Model guide** page (sidebar) says which model suits which job and where to start. New to this? Use the models
marked *start here*: Sonnet for the planner and reviewer, Haiku for developers on code and small edits, Sonnet for UI work.
Opus costs about twice as much per token; keep it for the hardest tasks.

In the agent form, a **Recommended** box lists the models your chosen provider offers for that agent's job, best fit first, with
prices; click one to select it. A developer's job (code, UI, small edits, documents) is read from the `Specialty:` line of its
instructions and can be changed in the box. Ratings marked *seen* come from real runs on this platform; the rest are expectations
from the model's family or size. Edit `server/src/modelGuide.ts` when your own runs say otherwise. The page also shows what
each model has cost per run in your history.

**Automatic** in an agent's Model list lets AgentDesk choose the model per call, from the models that agent's provider offers
(Claude CLI: haiku, sonnet, opus; other providers: their model list, asked once an hour). The planner marks each task with a
kind of work (code, UI, small edit, documents) and a difficulty (easy, normal, hard). A developer then builds on the cheapest
model the guide rates good for that work when the task is easy, on the guide's *start here* pick when it is normal, and one
step stronger when it is hard. After two failed review rounds the task moves one step up again, never past the strongest.
Planning (the architect) on Automatic uses the provider's strongest model; in a proto or normal project, once a task is merged,
follow-up plans run one step lower (Sonnet, Neon): the first plan sets the shape, later ones add to it. Reviewers use the guide's pick for review.
A project's level (see God mode) moves builds and reviews one step cheaper (proto) or stronger (serious). The chat says
which model each build round runs on and why, the task shows it next to the developer, and Usage counts every call under the
model it really used. With the Claude CLI: planning runs on Opus; easy or normal code on Haiku, hard code on Sonnet; UI work
starts on Sonnet and hard UI on Opus. With the Antigravity CLI the Gemini 4 families take the same places: Carbon is the
strongest (planning), Neon the balanced one (UI, review, hard code), Hydrogen the everyday coder and Helium the cheapest
(small edits); an Antigravity agent stays on Gemini even though agy also lists Claude models. Where a model is listed in effort levels (`-low` … `-xhigh`), easy work runs on `-medium`, a task moved up
after failed rounds on `-xhigh`, everything else on `-high`. The Gemini ratings follow Google's own positioning and are not
yet measured here.

### God mode

Turn on **God mode** in a project's form when you want to answer only questions about goals and scope. It asks what kind of
project this is and, when you save, sets up a team for it (named after the project) on the provider you pick. Every level has
an architect who plans on the strongest model (follow-up plans one step lower, except in serious projects):

| Level | Team | Models |
|---|---|---|
| Proto / easy | architect, one developer, pragmatic reviewer | builds and reviews one step cheaper |
| Fun / normal | architect, backend and frontend developers, pragmatic reviewer | as the guide says |
| Serious / hard | architect, backend, frontend and test developers, strict reviewer, security reviewer | builds and reviews one step stronger |

The provider list starts on the one most of your agents use. An existing agent with the template's name and role on that
provider is reused as it is; new ones run on Automatic and do not ask before a command outside their list (it is refused
instead, so nothing waits for you); new developers may also run the common test runners (`node --test`, `npx jest`,
`go test`, `cargo test`, `deno test`). In a God mode project the planner decides technical and detail questions itself and
writes each choice down in the journal as "Assumed: …", its tasks start without a Run click, approved tasks merge by
themselves (one at a time, so a task that waits for another starts as soon as that one is in), and a Scrum product
manager's backlog items are created without the confirm step. Release in Scrum stays your click. When the project has no
verify commands, the planner proposes them with its first plan; only a plain call of a known test, build or lint runner is
saved (no `&&`, pipes, redirects or variables, at most four), and the chat says which were saved and how many were not.
The project list marks God mode projects.

## Permissions

Agents never get a free hand. Every rule below is enforced by the server, not by asking the model to behave.

### What each kind of agent may do

| | Planner | Developer | Reviewer |
|---|---|---|---|
| Read files | project folder | its task's worktree | its task's worktree |
| Change files | no | its task's worktree | no |
| Run commands | read-only git (`git diff/log/show/status`, `ls`) | its **allowed list** and the project's verify commands, others need your OK | read-only git, as planner |
| Commit, push, merge | no | no | no |

### Rules and where they are enforced

1. **Files stay inside the working folder.** Every path the built-in tools get is resolved and refused if it points
   outside the worktree (or the project folder for the planner). Planners and reviewers have no write tools at all.
   (`server/src/engines/tools.ts`)
2. **Commands must be on the agent's allowed list** (Agents → *Allowed tools and commands*, Claude Code syntax:
   `Bash(npm test:*)` = every command starting with `npm test`, `Bash(npm test)` = exactly that command). Every part
   of a `&&` or `;` chain must match. Pipes (`|`), redirects (`>` `<`), backticks and `$( )` never match a rule.
   A developer may also run each of the project's **verify commands** without asking, written exactly as in the
   project: AgentDesk runs them itself after every build. Anything added to the line goes through the list. Not when
   the project has an *Env file for checks*, because the developer is told not to run the checks then.
3. **Anything else asks you first** (when the agent's *Ask me* switch is on, the default). The run pauses and a bar
   at the top of every page shows the agent, the task, the folder and the exact command:
   - **Allow once**: this command runs, this time only.
   - **Always allow…**: adds a rule to *this agent's* list. You choose the prefix (e.g. all `npm install` commands)
     or keep the exact command. Commands with pipes or redirects can only be allowed once.
   - **Deny**: the agent is told no and carries on without it.

   The request and your answer (who, when, the rule added) are kept in the task's Activity and under
   `/api/approvals`. Stopping the task, or restarting the server while a request is open, counts as *expired*.
   With *Ask me* off, such commands are refused automatically. (`server/src/orchestrator/orchestrator.ts`, `askUser`/`decide`)
4. **Only the task's paths are committed.** After a developer finishes, AgentDesk commits the changes only if every
   changed file is inside the task's paths (set by the planner, editable before *Start N tasks*) plus the project's
   *always-allowed paths*. Otherwise nothing is committed and the task fails with the list of files.
   (`server/src/orchestrator/git.ts`, `commitChanges`)
5. **Checks gate the review.** The project's verify commands run in the worktree after each round; all must pass
   before the reviewer sees the work. These are your commands, so they run without asking. The task view shows a
   **Checks** section next to the Merge button: one row per command with its result and duration, so you can see
   whether a branch passed the tests or only the lint. A failed row opens its output on click; a command that did
   not run (an earlier one failed) shows as *not run*, never as passed. The same summary sits in the line at the top
   of the task. If a check fails because the command itself cannot run (a missing script, a program that is not
   installed), the row says so and points to the project settings, because the developer cannot fix that.
   **A stuck developer is stopped.** If the built-in agent keeps failing its file edits (typically an edit whose
   text never matches, even when it reads the file again in between), it is told at the 3rd failure to change
   approach, for example to write the whole file, and stopped at the 6th. The same failing call repeated 5 times
   also stops it. Retry the task with another developer or model.
6. **Agents never touch git.** AgentDesk commits; it pushes approved branches only when *Settings → Push approved
   branches* is on (never in demo mode); merging needs your **Merge** button (or the Merge button the planner offers
   in chat). **Discard branch** deletes only branches named `task/…`.
7. **Claude Code CLI agents** get the same allowed list via `--allowedTools`, without the file tools and without the
   plain `git diff/log/show/status` and `ls` rules. Claude Code's own checks then keep file tools inside the working
   folder (and the chat's attachment folder for the planner) and run those commands only in their read-only form;
   planners and reviewers get nothing pre-approved. Commands the agent is allowed to run (such as `npm` or `python`)
   are not sandboxed and can reach other files. Headless Claude Code cannot stop to
   ask, so anything outside the list is refused, and each refused call is shown in red in the task's Activity.
   A verify command is pre-approved here only when it is one plain command (letters, digits, spaces and
   `. _ / \ : = @ + -`): one with quotes, `*`, `&&` or `;` is not.
   They read your own user settings only (`--setting-sources user`, so your user-level allow rules and hooks still
   apply). A repository's settings, hooks, skills and `.mcp.json` are ignored, and no MCP server is connected, your own included (`--strict-mcp-config`). Its `CLAUDE.md`
   and `.claude/CLAUDE.md` are passed as text, at most 20 000 characters, with a note that they grant no permissions.

### What the rules do not cover

- **A developer can run a verify command during its build,** on files it has just changed and before the allowed-path
  check, even when its list has no commands. Such a command runs with your user's rights.
- **An allowed command can still do anything your user account can.** `Bash(python:*)`, `Bash(node:*)` or
  `Bash(npm run:*)` start programs that can read or write any file, including outside the worktree, and reach the
  network. Keep lists narrow (`npm test`, `dotnet test`) and prefer *Allow once* for anything unusual. Running agents
  in a container or a separate Windows user is the way to a hard boundary.
- **Setup and after-build commands** (project settings) run without asking, like verify commands: they are yours. They
  run outside any sandbox with your user's rights and the server's environment, and verify and after-build commands act
  on files an agent has written (a changed config or script can be executed), before the reviewer has seen them.
- **Env file for checks** is read from the project folder and copied into the worktree only while verify commands run (never while an agent works), then deleted. It is never sent to a model by AgentDesk; check output can contain its values if a test prints them.
- **Model output is not trusted**, but the code an agent writes is only as safe as your review: read the diff before
  you press **Merge**.

## Data and security

- Everything lives in `data/` (git-ignored): `agentdesk.db` (SQLite) and `master.key`. Set
  `AGENTDESK_MASTER_KEY` (base64, 32 bytes) to keep the key elsewhere; set `AGENTDESK_DATA` to move the folder.
- **Backup, or moving to a new computer:** stop AgentDesk and copy the whole `data/` folder (to a backup location, or into
  the new installation's folder). It holds everything about your setup: accounts, settings, providers and their
  encrypted keys, agents, teams, projects, chats, tasks, usage, and the key that opens the vault. Install AgentDesk
  on the new computer, put the copied `data/` next to `server/` and `web/`, and start it. If you keep the key
  elsewhere with `AGENTDESK_MASTER_KEY`, back that up too. Your project code is not in `data/`: it lives in its own git
  repositories (use their remotes).
- Secrets: AES-256-GCM with the master key; the UI shows only a hint (`sk-…a1b2`).
- Sign-in: scrypt password hashes, an HttpOnly SameSite=Strict session cookie; five wrong passwords in ten minutes pause sign-in for five minutes. Requests from other hosts or other
  sites' pages are refused.
- Other settings: `PORT` (default 4317), `AGENTDESK_CLAUDE_BIN` (path to `claude`), `LOG=1` (request log).

## Privacy

AgentDesk has no account with us, no telemetry and no analytics. Everything stays on your computer in `data/` and in
your own git repositories. The only network traffic is what you configure: calls to the model providers you add
(prompts and the code the agents read are sent to them), and git/GitHub for projects with a remote.

## Upgrading and rolling back

1. Stop AgentDesk and copy the `data/` folder somewhere safe. The database only moves forward (new versions append
   migrations), so this copy is the way back.
2. `git pull`, then `npm run setup`, then start it.
3. To go back: stop it, check out the earlier tag (`git checkout <earlier tag>`), run `npm run setup`, and put the saved
   `data/` back.

Releases are tagged (`git tag`); see the repository's Releases page.
The **Version** menu item shows which version and commit you are running, with the release notes (`CHANGELOG.md`) for every version. Changes made since the last release are listed under **Unreleased**. The version is also shown at the bottom of the sidebar. The Version page also lists the packages AgentDesk uses and their licences. `THIRD_PARTY_NOTICES.md` is generated with `npm run licenses --workspace server` after any dependency change, and CI fails when it is stale or a licence is not on the allow-list.

## Help and feedback

Bugs and ideas: open an issue at https://github.com/Jaquatech/agentdesk/issues.

## Code map

| Part | Where |
|---|---|
| Server entry, security hooks | `server/src/index.ts` |
| Database schema and settings | `server/src/db.ts` |
| Sign-in and users | `server/src/auth.ts` |
| API routes, live events (SSE) | `server/src/routes.ts`, `server/src/bus.ts` |
| Secrets and passwords | `server/src/crypto.ts` |
| Providers (Anthropic, OpenAI-compatible) | `server/src/providers/` |
| Engines (Claude CLI, built-in loop, demo) and tools | `server/src/engines/` |
| Planner, task pipeline, git, shell | `server/src/orchestrator/` |
| Teams (who plans, builds, reviews) | `server/src/teams.ts` |
| Scrum: backlog, refinement, sprints, release, usage | `server/src/scrum.ts`, `web/src/pages/ScrumPage.tsx`; sprint branches in `server/src/orchestrator/git.ts` |
| Agent gallery (ready-made agents) | `server/src/gallery.ts` |
| Model guide and per-job recommendations | `server/src/modelGuide.ts`, `web/src/pages/ModelGuidePage.tsx`, `web/src/components/ModelAdvice.tsx` |
| Automatic models (choice per task, step up after failed rounds) | `server/src/modelChoice.ts` |
| God mode team presets | `server/src/teamPresets.ts`, `web/src/pages/projects/GodMode.tsx` |
| Documents (shared guides and project pages, in the database) | `server/src/documents.ts`, `web/src/pages/DocumentsPage.tsx`, `web/src/pages/ProjectWikiPage.tsx`, `web/src/components/documents/` |
| Data factory (datasets, runs, judge, review, reports) | `server/src/dataFactory/`, `web/src/pages/dataFactory/` |
| UI pages | `web/src/pages/` (shadcn/ui + Tailwind; theme in `web/src/styles.css`) |
| Office scene (drawn in code, no image assets) | `web/src/office/` |

The office engine: `themes.ts` (the nine styles, data only), `catalog.ts` (items, room types, activities), `layout.ts` and `path.ts` (pure: rooms packed into rows, walls, doors, desks, spots, path finding), `settings.ts` (settings to config), `view.ts` (simulation, camera, input) and `draw/` (rooms, furniture, people, mascots). `palette.ts` still feeds the Settings style list and the agent avatars; `logo.ts` and `LogoMark.tsx` draw the sidebar mark.

## License

MIT, see [LICENSE](LICENSE).
