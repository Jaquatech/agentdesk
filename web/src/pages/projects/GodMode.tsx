import { useEffect, useState } from "react";
import { get, post, type Agent, type Provider } from "../../api.ts";
import { Field } from "../../components/ui.tsx";
import { Choice } from "../../components/inputs.tsx";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export type Level = "proto" | "normal" | "serious";
type Preset = { id: Level; label: string; summary: string };
type Member = { title: string; name: string; role: string; slot: string; existing: number | null; model: string };
export type GodModeState = { autonomy: "normal" | "god"; level: Level | ""; providerId: number | null; setupTeam: boolean };

/** The provider most enabled agents run on (the first listed when none), so new agents join what is already set up. */
export function mostUsedProvider(providers: Provider[], agents: Pick<Agent, "provider_id" | "enabled">[]): number | undefined {
  const uses = (id: number) => agents.filter((a) => a.enabled && a.provider_id === id).length;
  return [...providers].sort((a, b) => uses(b.id) - uses(a.id))[0]?.id;
}

const SLOT = { planner: "plans (architect)", worker: "builds", reviewer: "reviews", security: "security review" } as const;

/**
 * God mode in the project form: the switch, the kind of project, and the team it sets up on save (a preview of who joins).
 * The form posts `autonomy` and `level` with the project and calls `/api/projects/:id/team-preset` after saving.
 */
export function GodModeSection({ value, onChange, isNew, agents }: { value: GodModeState; onChange: (v: GodModeState) => void; isNew: boolean; agents: Agent[] }) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [preview, setPreview] = useState<{ key: string; members: Member[] } | null>(null);
  useEffect(() => {
    get<Preset[]>("/api/team-presets").then(setPresets).catch(() => {});
    get<{ providers: Provider[] }>("/api/providers").then((r) => setProviders(r.providers)).catch(() => {});
  }, []);
  const providerId = value.providerId ?? mostUsedProvider(providers, agents) ?? null;
  const key = `${value.level}:${providerId}`;
  useEffect(() => {
    if (value.autonomy !== "god" || !value.level || !providerId) return;
    let live = true;
    post<Member[]>("/api/team-presets/preview", { level: value.level, provider_id: providerId })
      .then((members) => live && setPreview({ key: `${value.level}:${providerId}`, members })).catch(() => {});
    return () => { live = false; };
  }, [value.autonomy, value.level, providerId]);
  const set = (v: Partial<GodModeState>) => onChange({ ...value, providerId, ...v });
  const god = value.autonomy === "god";
  const chosen = presets.find((p) => p.id === value.level);
  const members = preview?.key === key ? preview.members : [];

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <Field label="God mode" hint={god
        ? "You answer only questions about goals and scope. The planner decides the rest, notes its assumptions in the journal, and tasks start without a Run click and merge by themselves once approved."
        : "Off: you approve each plan and answer the planner's detail questions."}>
        <Switch checked={god} onCheckedChange={(on) => set({ autonomy: on ? "god" : "normal", setupTeam: on && (isNew || value.setupTeam) })} />
      </Field>
      {god && (
        <>
          <Field label="What kind of project is this?" hint={chosen?.summary ?? "Pick one: it decides the team and how strong its models are."}>
            <ToggleGroup type="single" variant="outline" value={value.level} onValueChange={(v) => v && set({ level: v as Level })} className="flex-wrap justify-start">
              {presets.map((p) => <ToggleGroupItem key={p.id} value={p.id} aria-label={p.label} className="data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">{p.label}</ToggleGroupItem>)}
            </ToggleGroup>
          </Field>
          {value.level && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={value.setupTeam} onCheckedChange={(c) => set({ setupTeam: c === true })} />
                Set up the recommended team when I save
              </label>
              {value.setupTeam && (
                <>
                  <Field label="Provider for new agents" hint="Every new agent runs on Automatic: the architect plans on this provider's strongest model (follow-up plans one step lower, except in serious projects), the others pick per task.">
                    <Choice value={providerId ? String(providerId) : ""} onValueChange={(v) => set({ providerId: Number(v) })}
                      options={providers.map((p) => ({ value: String(p.id), label: p.name }))} />
                  </Field>
                  {members.length > 0 && (
                    <ul className="flex flex-col gap-1 text-sm" aria-label="Team">
                      {members.map((m) => (
                        <li key={m.slot + m.name} className="flex flex-wrap gap-x-2">
                          <b className="font-medium">{m.name}</b>
                          <span className="text-muted-foreground">{m.title}, {SLOT[m.slot as keyof typeof SLOT] ?? m.slot}</span>
                          <span className="ml-auto text-xs text-muted-foreground">
                            {m.existing ? `existing agent, keeps ${m.model === "auto" ? "Automatic" : m.model || "the provider default"}` : "new, Automatic"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
