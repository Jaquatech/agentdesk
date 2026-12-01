# Pitfalls

Things that cost real debugging time. Read the ones that touch your change before you start, and add one when something bites: a line with the cause and the rule, not the story.

## Database

- **Never edit an applied migration.** Append a new string to `MIGRATIONS` in `server/src/db.ts`.

## Agents and tasks

- **Every agent call goes through `Orchestrator.callAgent`.** It records the run, enforces spending limits and publishes activity. A direct engine call bypasses all three.
- **A round that changes nothing must not replace `tasks.summary`.** That text ends up in the merge commit and the release notes.
- **A restarted round-0 task whose branch already holds the work is not an error.** `runTask` checks `diffAgainstBase` first.
- **New agent tool: extend the demo engine** (`engines/demo.ts`) in the same change, or the demo breaks.
- **Loop guard counts failed edits per tool,** and only a working call of the same tool resets the count. Reads do not.

## Scrum

- **Every call that takes a chat message must pass its attachments.** Use `Orchestrator.promptAttachments` (latest message, the model's vision, `loadForPrompt`). A second copy that only names the files drops their contents: the product manager used to see names and nothing else.
- **Sprint tasks with overlapping `paths` run in order.** Anything that ticks the queue must respect `blockingTask` in `orchestrator/overlap.ts`.
- **A retry after release is refused.** A retry after the sprint closed but before release merges into the sprint branch and rewrites the notes.

## Documents

- **Anything that must be remembered later belongs in the wiki, the journal, or a note on an attachment, not in message history.** The planner and the product manager see only the newest `chat_history_messages` messages (10 by default; a project can set its own, 6–40). Older messages are folded into one running summary per chat (`chats.history_rolled_to`) about every half window of new messages; until then up to twice the window is sent. An older file is a name, a size and a part count. The bytes live in the Markdown copy; the agent asks for them with `read_attachment`. Do not paste a file back into the chat to make it stick.
- **A PDF with no text layer is `needs_ocr`.** Do not invent words for a scan. Excel keeps 200 rows and 20 columns per sheet; the copy must say what was cut, or a later reader will think the sheet ended there. `unpdf` stays on 1.9.1 until the app moves to Node 24.
- **A failed history roll-up must not run again on the next message.** Record it (`chats.history_rollup_failures`, `history_rollup_anchor`) and wait for half a window of new messages (a whole window after three failures, never "give up for good"). A call refused by a spending limit is not made and is not a failure. The chat still answers. Roll-up rows are `project_journal.kind = 'rollup'`, one per chat, labelled with their chat in the prompt, so they do not push out the newest 40 deliberate notes or read as another chat's own.
- **Anything dropped from a window must be covered before it is dropped.** The old window summarized only once a whole window had left, so up to 14 messages were neither sent nor summarized. A message leaves the prompt only when it is already in the chat's summary (`history_rolled_to`); `leanContext.test.ts` checks this after every reply of a long chat.
- **Saving a task page copies its sections back onto the task without calling `updateTask`.** Calling it would sync the page again and loop.
- **`applyWikiWrites` never updates a General page.** Every project agent writes through it. A section is normalized (`Road map`, `Overview.md`); a write that does not match is reported back instead of dropped.
- **Read-only agents also need wiki access.** Planner, reviewer, architect and security run in read mode, and wiki writes do not touch the worktree. `callAgent` passes `writeWiki` whenever a project is known.

## Secrets and local access

- **Secret values never leave the server.** Not in logs, errors, the UI, exports or commits. Log outcomes.
- **Task export can contain output from the user's project.** It is a plain download link and is never sent anywhere.
- **The env file for checks exists only while no agent runs.** `runChecks` places it and removes it in `finally`; keep it that way.

## Forms

- **A validation message at the bottom of a tall dialog is off screen.** Put it on the field. Focusing the input does not scroll a message at the end of the form into view.
- **State that must survive navigation does not belong in component state of a page that `App.tsx` unmounts.** The shell renders a page only for the current route (`ChatPage` only while the route is a chat), so leaving the page drops `useState`. Keep that state in a module, and in `sessionStorage` when a refresh should keep it.

## Tests

- **API tests need a `host: localhost` header and a session cookie** from `POST /api/auth/setup` (username of 3 or more characters).
- **UI changes need a real browser.** Type checks do not show layout problems.

## Versions

- **The version in the root, `server/` and `web/` `package.json` must match,** and the top `CHANGELOG.md` section must match it. A test fails otherwise.

## The office route test is slow
`walking routes` in `web/src/office/scene.test.ts` walks every desk to every spot and takes about 5 s on a busy machine, so the default 5 s test timeout failed it now and then (looked like a flaky test, was a timeout). It has an explicit 30 s limit; keep it when you add furniture, which makes it slower.

## Brand color as text
`--primary` is a dark amber made for button backgrounds. As text on the dark theme it measures about 2.5:1, below the 4.5:1 minimum, and the accessibility scan fails on it. Text, links and badge labels use `text-primary-text` (a lighter amber in dark, the same color in light). Do not use `text-primary` outside `components/ui/`.

## Browser tests run the built UI
The demo server serves `web/dist`, not the source. After a change in `web/src`, run `npm run build` before `npm run e2e`, or the test checks the old UI (a contrast fix looked like it did nothing). CI builds first, so only local runs are caught by this.
