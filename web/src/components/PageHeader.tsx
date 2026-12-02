import type { ReactNode } from "react";
import { SidebarTrigger } from "@/components/ui/sidebar";

/** Title, one sentence on what the page is for, up to three facts and one primary action. */
export function PageHeader({ title, purpose, facts, actions }: {
  title: ReactNode;
  purpose?: string;
  facts?: { value: string; label: string }[];
  actions?: ReactNode;
}) {
  return (
    <header className="flex shrink-0 flex-wrap items-end gap-x-6 gap-y-3 border-b bg-card px-4 py-4">
      <SidebarTrigger className="self-start" />
      <div className="min-w-0 flex-1 basis-80">
        <h1 className="font-display text-[34px] leading-tight font-extrabold tracking-tight">{title}</h1>
        {purpose && <p className="mt-1 max-w-[62ch] text-sm text-muted-foreground">{purpose}</p>}
      </div>
      {facts && facts.length > 0 && (
        <dl className="flex shrink-0 gap-6">
          {facts.slice(0, 3).map((f) => (
            <div key={f.label}>
              <dt className="order-2 text-xs text-muted-foreground">{f.label}</dt>
              <dd className="text-lg leading-tight font-semibold">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {actions && <div className="flex max-w-full shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
