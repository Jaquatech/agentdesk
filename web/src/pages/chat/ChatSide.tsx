import { useLoad, type Project, type Team } from "../../api.ts";
import { projectPages, type DocList } from "../../components/documents/model.ts";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

import { money } from "../../components/ui.tsx";
import { kindWords } from "../usage/model.ts";

type Usage = { last_prompt_chars: number; last_agent: string; last_kind: string; last_tokens: number; last_cost: number | null; last_status: string } | undefined;

/** Side column of a project chat: which project, branch and team you are talking to, and the project's wiki pages. */
export function ChatSide({ project, team, usage }: { project?: Project; team?: Team; usage: Usage }) {
  const { data: docs } = useLoad<DocList[]>(project && project.project_wiki !== 0 ? "/api/documents" : null);
  if (!project) return null;
  const pages = projectPages(docs, project.id).filter((d) => d.slot);
  const remote = project.source !== "local" || !!project.repo_url;
  const chars = usage?.last_prompt_chars ?? 0;
  return (
    <aside aria-label="About this chat" className="flex w-full shrink-0 flex-col gap-3 border-t p-4 min-[1100px]:w-72 min-[1100px]:overflow-auto min-[1100px]:border-t-0 min-[1100px]:border-l">
      <Card size="sm">
        <CardHeader><h2 className="font-heading text-sm font-medium">This chat</h2></CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Project</dt><dd className="min-w-0 break-words">{project.name}</dd>
            <dt className="text-muted-foreground">Base branch</dt><dd className="min-w-0 break-words font-mono text-xs">{project.base_branch || "–"}</dd>
            <dt className="text-muted-foreground">Remote</dt><dd>{remote ? "yes" : "no"}</dd>
            <dt className="text-muted-foreground">Team</dt>
            <dd className="min-w-0 break-words">{team ? `${team.name} · ${team.member_ids.length} member${team.member_ids.length === 1 ? "" : "s"}` : "every enabled agent"}</dd>
          </dl>
          {usage && usage.last_kind !== "" && (
            <div className="mt-2 text-xs text-muted-foreground tabular-nums">
              <p>Last call: {usage.last_agent || "unknown agent"} · {kindWords(usage.last_kind)}</p>
              <p>{usage.last_tokens.toLocaleString("en-US")} tokens · {usage.last_status === "running" ? "running" : usage.last_cost === null ? "no price" : money(usage.last_cost)}</p>
              {chars > 0 && <p>≈ {chars.toLocaleString("en-US")} characters sent</p>}
            </div>
          )}
        </CardContent>
      </Card>
      {project.project_wiki !== 0 && (
        <Card size="sm">
          <CardHeader><h2 className="font-heading text-sm font-medium">Wiki pages</h2></CardHeader>
          <CardContent>
            {pages.length === 0 ? <p className="text-sm text-muted-foreground">No pages yet.</p> : (
              <ul className="flex flex-col gap-1 text-sm">
                {pages.map((d) => <li key={d.id}><a href={`#/wiki/${project.id}?doc=${d.id}`}>{d.title}</a></li>)}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </aside>
  );
}
