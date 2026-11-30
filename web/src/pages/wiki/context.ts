import type { Doc } from "../../components/documents/model.ts";

/** One line of the context column; `links` are shown after `text`. */
export type ContextLine = { text: string; links?: { label: string; href: string }[] };

export const DECISIONS_EMPTY = "Agents add a decision when they choose between options. You can too.";
export const GENERAL_NOTE = "Read by every developer and reviewer in every project. Agents cannot change it.";

/** What the context column says about the open page. `decisionsEmpty`: the project's Decisions section has no page yet. */
export function contextFor(page: Doc | null | undefined, opts: { decisionsEmpty?: boolean } = {}): ContextLine[] {
  const lines: ContextLine[] = [];
  if (page) {
    if (page.sprint_id && page.project_id) {
      const n = /^Sprint (\d+)/.exec(page.title)?.[1];
      lines.push({ text: "Linked:", links: [{ label: `${n ? `Sprint ${n}` : "The sprint"} on the board`, href: `#/scrum/${page.project_id}?tab=releases&sprint=${page.sprint_id}` }] });
    }
    if (page.task_id) lines.push({ text: "Linked:", links: [{ label: "the task in Running tasks", href: `#/tasks?task=${page.task_id}` }] });
    if (page.backlinks?.length) {
      lines.push({ text: "Linked from:", links: page.backlinks.map((l) => ({ label: l.title, href: `#/documents/${l.id}` })) });
    }
    if (page.kind === "generic") {
      lines.push({ text: GENERAL_NOTE });
      lines.push({ text: "", links: [{ label: "Project pages are under each project", href: "#/projects" }] });
    }
  }
  if (opts.decisionsEmpty) lines.push({ text: DECISIONS_EMPTY });
  return lines;
}
