import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { get, put, type Agent } from "../api.ts";
import { Field } from "../components/ui.tsx";
import { Choice } from "../components/inputs.tsx";
import { Page, Section } from "../components/page.tsx";
import { ITEMS, ROOM_TYPES } from "../office/catalog.ts";
import { LOGO_COLORS, LOGO_GLYPHS, LOGO_SHAPES, shrinkImage } from "../office/logo.ts";
import { LogoMark } from "../office/LogoMark.tsx";
import { THEMES, THEME_IDS } from "../office/themes.ts";
import type { Config, OfficeAgent, TeamInfo } from "../office/types.ts";
import { OfficeView } from "../office/view.ts";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  ADDABLE, MAX_ROOMS, NO_FOOD, SIZES, addRoom, initialRooms, itemChoices, layoutJson, moveDown, moveUp, removeRoom,
  roomItems, roomSummary, toggleItem, updateRoom, type DesignRoom,
} from "./officeDesigner/model.ts";

type OfficeData = {
  settings: Record<string, string>;
  agents: Pick<Agent, "id" | "name" | "role" | "enabled">[];
  teams?: TeamInfo[];
};

/** The settings keys this page edits. Everything else on the settings row is left alone. */
const KEYS = ["office_style", "office_mascot", "company_name", "logo_color", "logo_shape", "logo_glyph", "logo_image"] as const;

function configFor(s: Record<string, string>, rooms: DesignRoom[]): Config {
  return {
    theme: s.office_style, company: s.company_name || "AgentDesk", logo: s.logo_color ? { color: s.logo_color } : {},
    mascot: s.office_mascot !== "false", rooms: rooms.map((r) => ({ ...r })),
  };
}

/** One theme drawn once as a small picture: a view is made, it paints a frame, then it is destroyed. */
function ThemeMiniature({ theme }: { theme: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const view = new OfficeView(canvas, {
      config: { theme, mascot: false, rooms: [{ id: "lobby", type: "lobby", name: "Lobby" }, { id: "lounge", type: "lounge", name: "Lounge" }] },
      labels: false, tags: false, reduceMotion: true,
    });
    view.start();
    // the view's first frame is already queued; this runs after it in the same frame
    const frame = requestAnimationFrame(() => view.destroy());
    return () => { cancelAnimationFrame(frame); view.destroy(); };
  }, [theme]);
  return <canvas ref={ref} aria-hidden="true" className="aspect-[16/10] w-full rounded-md" />;
}

/** The live preview: the same engine as the Office page, rebuilt with the draft, zoomed to the selected room. */
function Preview({ config, agents, focus }: { config: Config; agents: OfficeAgent[]; focus: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<OfficeView | null>(null);
  // one view per set of agents; the effect below gives it the draft (it runs after this one, also on a new view)
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const view = new OfficeView(canvas, { agents, demo: true, tags: false });
    viewRef.current = view;
    view.start();
    return () => { view.destroy(); viewRef.current = null; };
  }, [agents]);
  useEffect(() => {
    viewRef.current?.setConfig(config);
    viewRef.current?.focus(focus);
  }, [config, focus, agents]);
  return <canvas ref={ref} aria-label="Preview of the office" className="block aspect-[4/3] w-full rounded-lg border bg-black/20" />;
}

export function OfficeDesignerPage({ onChanged }: { onChanged: () => void }) {
  const [data, setData] = useState<OfficeData | null>(null);
  const [s, setS] = useState<Record<string, string>>({});
  const [rooms, setRooms] = useState<DesignRoom[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    get<OfficeData>("/api/office").then((d) => {
      setData(d);
      setS(Object.fromEntries(KEYS.map((k) => [k, d.settings[k] ?? ""])));
      setRooms(initialRooms(d.settings, d.teams ?? []));
    });
  }, []);

  const teams = useMemo(() => data?.teams ?? [], [data]);
  const agents = useMemo<OfficeAgent[]>(() => (data?.agents ?? []).filter((a) => a.enabled).map((a) => ({
    id: a.id, name: a.name, role: a.role, team: teams.find((t) => t.members.includes(a.id))?.id ?? null, state: "idle" as const, task: "",
  })), [data, teams]);
  const config = useMemo(() => configFor(s, rooms), [s, rooms]);
  const json = useMemo(() => layoutJson(rooms), [rooms]);

  if (!data) return <Page title="Office designer" purpose="Pick a style, then add rooms and choose what goes in them. Each team gets its own room."><Skeleton className="h-40 w-full" /></Page>;

  const set = (k: string, v: string) => { setS((o) => ({ ...o, [k]: v })); setSaved(""); };
  const edit = (next: DesignRoom[]) => { setRooms(next); setSaved(""); };
  const current = rooms.find((r) => r.id === selected) ?? null;

  const add = (type: DesignRoom["type"]) => {
    let next = addRoom(rooms, type);
    if (next === rooms) return;
    const room = next[next.length - 1];
    if (type === "team") {
      const free = teams.find((t) => !rooms.some((r) => r.team === t.id)) ?? teams[0];
      if (free) next = updateRoom(next, room.id, { team: free.id, name: free.name.slice(0, 40) });
    }
    edit(next);
    setSelected(room.id);
  };

  const save = async () => {
    setError(""); setSaved("");
    try {
      await put("/api/settings", { ...s, office_layout: json });
      setSaved("Office saved");
      onChanged();
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <Page
      title="Office designer" width="wide"
      purpose="Pick a style, then add rooms and choose what goes in them. Each team gets its own room."
      actions={<><span role="status" className="text-xs text-muted-foreground">{saved}</span><Button onClick={save}>Save office</Button></>}
    >
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Section title="Style" hint="Each picture is the style's own lobby and lounge.">
            <div role="group" aria-label="Style" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {THEME_IDS.map((id) => (
                <button key={id} type="button" aria-pressed={s.office_style === id} onClick={() => set("office_style", id)}
                  className={cn("flex flex-col gap-1.5 rounded-lg border p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", s.office_style === id ? "border-primary ring-2 ring-primary" : "hover:bg-muted/50")}>
                  <ThemeMiniature theme={id} />
                  <span className="text-sm font-medium">{THEMES[id].label}</span>
                  <span className="text-xs text-muted-foreground">{THEMES[id].blurb}</span>
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={s.office_mascot !== "false"} onCheckedChange={(v) => set("office_mascot", v === true ? "true" : "false")} />
              Show the mascot
            </label>
          </Section>

          <Section title="Sign" hint="Shown on the lobby wall and in the sidebar.">
            <Card>
              <CardContent className="flex flex-col gap-4">
                <div className="flex flex-col gap-4 sm:flex-row">
                  <div className="grid size-28 shrink-0 place-items-center rounded-xl border bg-background"><LogoMark settings={s} size={84} /></div>
                  <div className="flex min-w-0 flex-1 flex-col gap-3">
                    <Field label="Company name"><Input autoComplete="off" maxLength={60} value={s.company_name} onChange={(e) => set("company_name", e.target.value)} /></Field>
                    <Field label="Colour">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button type="button" size="sm" aria-pressed={s.logo_color === "auto"} variant={s.logo_color === "auto" ? "default" : "outline"} onClick={() => set("logo_color", "auto")}>Match the style</Button>
                        {LOGO_COLORS.map((c) => (
                          <button key={c} type="button" title={c} aria-label={c} aria-pressed={s.logo_color === c} onClick={() => set("logo_color", c)}
                            className="size-6 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ background: c, boxShadow: s.logo_color === c ? "0 0 0 2px var(--foreground)" : "0 0 0 2px transparent" }} />
                        ))}
                      </div>
                    </Field>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Shape">
                    <Choice value={s.logo_shape} onValueChange={(v) => set("logo_shape", v)} options={LOGO_SHAPES.map((o) => ({ value: o.key, label: o.label }))} />
                  </Field>
                  <Field label="Symbol">
                    <Choice value={s.logo_glyph} onValueChange={(v) => set("logo_glyph", v)} options={LOGO_GLYPHS.map((o) => ({ value: o.key, label: o.label }))} />
                  </Field>
                </div>
                <Field label="Or use your own image" hint="PNG, JPG or SVG. It replaces the generated mark (shrunk to 256 px and stored in your local settings).">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input type="file" aria-label="Upload a logo image" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try { set("logo_image", await shrinkImage(f)); setError(""); } catch (err) { setError((err as Error).message); }
                      e.target.value = "";
                    }} />
                    {s.logo_image && <Button type="button" variant="outline" size="sm" onClick={() => set("logo_image", "")}>Remove image</Button>}
                  </div>
                </Field>
              </CardContent>
            </Card>
          </Section>

          <Section title="Rooms" hint="The lobby comes first and stays. Other rooms can move and be removed.">
            <ul aria-label="Rooms in the office" className="flex flex-col gap-1.5">
              {rooms.map((r, i) => {
                const lobby = r.type === "lobby";
                const team = teams.find((t) => t.id === r.team);
                return (
                  <li key={r.id} className={cn("flex items-center gap-1 rounded-lg border p-1", selected === r.id && "border-primary ring-1 ring-primary")}>
                    <button type="button" aria-pressed={selected === r.id} aria-labelledby={`room-${r.id}-name`} aria-describedby={`room-${r.id}-sum`}
                      onClick={() => setSelected(selected === r.id ? null : r.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span aria-hidden="true" className="text-lg">{ROOM_TYPES[r.type].icon}</span>
                      <span className="min-w-0">
                        <span id={`room-${r.id}-name`} className="block truncate text-sm font-medium">{r.name}</span>
                        <span id={`room-${r.id}-sum`} className="block truncate text-xs text-muted-foreground">{roomSummary(r, team?.name)}</span>
                      </span>
                    </button>
                    {!lobby && <>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${r.name} up`} disabled={i <= 1} onClick={() => edit(moveUp(rooms, i))}><ChevronUp /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${r.name} down`} disabled={i === rooms.length - 1} onClick={() => edit(moveDown(rooms, i))}><ChevronDown /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${r.name}`} onClick={() => { edit(removeRoom(rooms, r.id)); if (selected === r.id) setSelected(null); }}><Trash2 /></Button>
                    </>}
                  </li>
                );
              })}
            </ul>

            <div role="group" aria-label="Add a room" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ADDABLE.map((t) => (
                <Button key={t} type="button" variant="outline" size="sm" disabled={rooms.length >= MAX_ROOMS} onClick={() => add(t)}>
                  <span aria-hidden="true">{ROOM_TYPES[t].icon}</span> {ROOM_TYPES[t].label}
                </Button>
              ))}
            </div>

            {current && (
              <Card>
                <CardContent className="flex flex-col gap-4">
                  <Field label="Name on the door"><Input autoComplete="off" maxLength={40} value={current.name} onChange={(e) => edit(updateRoom(rooms, current.id, { name: e.target.value }))} /></Field>
                  {current.type === "team" ? (
                    <>
                      <Field label="Team">
                        <Choice value={String(current.team ?? "")} onValueChange={(v) => edit(updateRoom(rooms, current.id, { team: v ? Number(v) : undefined }))}
                          options={[{ value: "", label: "Any agent without a team room" }, ...teams.map((t) => ({ value: String(t.id), label: t.name }))]} />
                      </Field>
                      <p className="text-xs text-muted-foreground">Desks are added by themselves: tables of four.</p>
                    </>
                  ) : (
                    <>
                      <Field label="Size">
                        <Choice value={current.size ?? "normal"} onValueChange={(v) => edit(updateRoom(rooms, current.id, { size: v as DesignRoom["size"] }))} options={SIZES.map((o) => ({ value: o.key, label: o.label }))} />
                      </Field>
                      <fieldset className="flex flex-col gap-2">
                        <legend className="mb-1 text-sm font-medium">Items</legend>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {itemChoices(current.type).map((id) => (
                            <label key={id} className="flex items-center gap-2 text-sm">
                              <Checkbox checked={roomItems(current).includes(id)} onCheckedChange={() => edit(rooms.map((r) => (r.id === current.id ? toggleItem(r, id) : r)))} />
                              {ITEMS[id].label}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      {NO_FOOD.includes(current.type) && <p className="text-xs text-muted-foreground">No food or drinks here: agents take lunch and coffee in the kitchen or the lounge.</p>}
                    </>
                  )}
                </CardContent>
              </Card>
            )}
          </Section>
        </div>

        <div className="flex min-w-0 flex-col gap-3 self-start lg:sticky lg:top-0">
          <div role="group" aria-label="Preview rooms" className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant={selected === null ? "default" : "outline"} aria-pressed={selected === null} onClick={() => setSelected(null)}>Whole office</Button>
            {rooms.map((r) => (
              <Button key={r.id} type="button" size="sm" variant={selected === r.id ? "default" : "outline"} aria-pressed={selected === r.id} onClick={() => setSelected(r.id)}>
                <span aria-hidden="true">{ROOM_TYPES[r.type].icon}</span> {r.name}
              </Button>
            ))}
          </div>
          <Preview config={config} agents={agents} focus={selected} />
          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">What gets saved</summary>
            <p className="mt-2 text-xs text-muted-foreground">Saved as the setting <code>office_layout</code> when you press Save office.</p>
            <div role="group" aria-label="Saved office layout (JSON)" tabIndex={0} className="mt-2 max-h-64 overflow-auto rounded-md bg-muted p-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <pre className="text-xs">{json}</pre>
            </div>
          </details>
        </div>
      </div>
    </Page>
  );
}
