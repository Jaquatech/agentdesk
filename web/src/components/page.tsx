import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { PageHeader } from "./PageHeader.tsx";

/** Page frame: header with the sidebar trigger, then a scrolling body. */
export function Page({ title, purpose, facts, actions, children, width = "narrow", bleed }: {
  title: ReactNode;
  /** One sentence: what the page is for. */
  purpose?: string;
  facts?: { value: string; label: string }[];
  actions?: ReactNode;
  children: ReactNode;
  /** `start`: full width, content begins at the left (Agents & teams). */
  width?: "narrow" | "wide" | "full" | "start";
  /** Fill the body edge to edge (split views). */
  bleed?: boolean;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={title} purpose={purpose} facts={facts} actions={actions} />
      <div tabIndex={bleed ? undefined : 0} className={cn("min-h-0 flex-1", bleed ? "flex flex-col overflow-hidden" : "overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset")}>
        <div className={cn(
          "flex flex-col gap-4",
          bleed ? "h-full min-h-0" : "p-6",
          !bleed && width === "narrow" && "mx-auto w-full max-w-4xl",
          !bleed && width === "wide" && "mx-auto w-full max-w-6xl",
          !bleed && width === "full" && "min-h-full",
        )}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Section({ title, hint, action, children }: {
  title: string; hint?: ReactNode; action?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">{title}</h2>
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        </div>
        {action && <div className="ml-auto flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {children}
    </section>
  );
}
