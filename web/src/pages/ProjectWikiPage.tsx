import { useLayoutEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useLiveEvents, useLoad, type Project } from "../api.ts";
import { go } from "../App.tsx";
import { Page } from "../components/page.tsx";
import { ago } from "../components/ui.tsx";
import { ContextColumn } from "../components/documents/ContextColumn.tsx";
import { DocRow } from "../components/documents/DocRow.tsx";
import { DocView } from "../components/documents/DocView.tsx";
import { NewDocument } from "../components/documents/NewDocument.tsx";
import { openWikiPage, projectPages, wikiGroups, type Doc, type DocList } from "../components/documents/model.ts";
import { Button } from "@/components/ui/button";

/** The wiki of one project: its sections as a list on the left, the open page on the right. */
export function ProjectWikiPage({ projectId, doc: docId }: { projectId: number; doc?: number }) {
  const { data: projects } = useLoad<Project[]>("/api/projects");
  const { data: docs, reload } = useLoad<DocList[]>("/api/documents");
  const { data: index, reload: reloadIndex } = useLoad<{ chars: number; pages: number; updated_at: string | null }>(`/api/projects/${projectId}/wiki-index`);
  const [creating, setCreating] = useState(false);
  const open = openWikiPage(docs, projectId, docId);
  const selected = open?.id;
  const { data: doc, reload: reloadDoc } = useLoad<Doc>(selected ? `/api/documents/${selected}` : null);
  useLiveEvents((ev) => { if (ev.type === "task" && doc?.task_id === ev.task.id) reloadDoc(); });
  const pageScroll = useRef<HTMLDivElement>(null);
  const shown = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (shown.current === selected) return;
    shown.current = selected;
    if (pageScroll.current) pageScroll.current.scrollTop = 0;
  }, [selected]);

  if (!projects) return null;
  const project = projects.find((p) => p.id === projectId);
  if (!project) return <Page title="Project wiki"><p className="text-sm text-muted-foreground">No such project.</p></Page>;
  if (project.project_wiki === 0) {
    return <Page title={project.name}><p className="text-sm text-muted-foreground">The Project wiki is off for this project. Turn it on under <a href="#/projects">Projects</a>.</p></Page>;
  }

  const { sections, other } = wikiGroups(projectPages(docs, projectId));
  const openRow = (d: DocList) => <DocRow key={d.id} doc={d} active={d.id === selected} nested onOpen={() => go(`wiki/${projectId}?doc=${d.id}`)} />;

  return (
    <Page
      title="Project wiki"
      purpose="What your agents know about this project. They read it with tools instead of getting it in every prompt, and update it when their work changes it."
      facts={[
        { value: String(projectPages(docs, projectId).length), label: "pages" },
        ...(index?.updated_at ? [{ value: ago(index.updated_at), label: "updated" }] : []),
        ...(index ? [{ value: `≈ ${Math.round(index.chars / 4).toLocaleString("en-US")}`, label: "tokens for the index agents see" }] : []),
      ]}
      actions={<Button onClick={() => setCreating(true)}><Plus data-icon="inline-start" /> New page</Button>}
      bleed
    >
      <div className="grid h-full min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] min-[1100px]:grid-cols-[280px_minmax(0,1fr)] min-[1100px]:grid-rows-1 min-[1300px]:grid-cols-[280px_minmax(0,1fr)_260px]">
        <div className="max-h-64 min-h-0 overflow-auto border-b min-[1100px]:max-h-none min-[1100px]:border-r min-[1100px]:border-b-0">
          {sections.map((s) => {
            if (!s.many && s.pages.length === 0) return null;
            return (
              <div key={s.id}>
                {s.many && <div className="px-4 pt-2 pb-1 text-xs text-muted-foreground">{s.label}</div>}
                {s.pages.map(openRow)}
                {s.many && s.pages.length === 0 && <p className="px-4 py-1 text-xs text-muted-foreground">None yet.</p>}
              </div>
            );
          })}
          {other.map(openRow)}
        </div>
        <div ref={pageScroll} className="min-h-0 overflow-auto p-6">
          {doc && doc.id === selected && (
            <DocView key={doc.id} doc={doc} onChanged={() => { reload(); reloadDoc(); reloadIndex(); }} onDeleted={() => go(`wiki/${projectId}`)} />
          )}
        </div>
        <ContextColumn doc={doc && doc.id === selected ? doc : null} decisionsEmpty={sections.find((s) => s.id === "decisions")?.pages.length === 0} />
      </div>
      {creating && <NewDocument projectId={projectId} onClose={() => setCreating(false)} onSaved={(created) => { setCreating(false); reload(); go(`wiki/${projectId}?doc=${created.id}`); }} />}
    </Page>
  );
}
