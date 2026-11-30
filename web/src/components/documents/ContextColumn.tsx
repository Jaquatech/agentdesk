import { contextFor } from "../../pages/wiki/context.ts";
import type { Doc } from "./model.ts";

/** Right column of the wiki and Documents pages: where the open page is linked and who may change it. Hidden below 1300px. */
export function ContextColumn({ doc, decisionsEmpty }: { doc?: Doc | null; decisionsEmpty?: boolean }) {
  const lines = contextFor(doc, { decisionsEmpty });
  return (
    <aside aria-label="Context" className="hidden min-h-0 overflow-auto border-l p-4 text-sm min-[1300px]:block">
      <h2 className="mb-2 text-xs font-medium text-muted-foreground">Context</h2>
      {lines.length === 0 && <p className="text-xs text-muted-foreground">Nothing links to this page yet.</p>}
      <ul className="flex flex-col gap-2">
        {lines.map((l, i) => (
          <li key={i}>
            {l.text && <span>{l.text} </span>}
            {l.links?.map((k) => <a key={k.href + k.label} className="mr-2" href={k.href}>{k.label}</a>)}
          </li>
        ))}
      </ul>
    </aside>
  );
}
