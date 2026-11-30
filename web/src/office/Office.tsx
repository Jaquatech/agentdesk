import { useEffect, useRef, useState } from "react";
import { get, parseJson, useLiveEvents, type Activity, type Agent, type AgentState } from "../api.ts";
import { lookFor, type Look } from "./palette.ts";
import { layoutFromSettings } from "./settings.ts";
import type { OfficeAgent, RoomTab, TeamInfo } from "./types.ts";
import { OfficeView } from "./view.ts";

type OfficeData = {
  settings: Record<string, string>;
  agents: Pick<Agent, "id" | "name" | "role" | "appearance" | "enabled">[];
  teams?: TeamInfo[];
  activity: Activity[];
};

const STATE_LABEL: Record<AgentState, string> = {
  idle: "on a break", thinking: "thinking", reading: "reading code", typing: "writing code",
  running: "running a command", reviewing: "reviewing", waiting: "waiting for checks", error: "hit a problem",
};

const ROLE_COLOR: Record<string, string> = { planner: "#f2c66d", reviewer: "#9fd3ff", worker: "#9ee6b0" };

function stateText(act: Activity | undefined): string {
  const state = act?.state ?? "idle";
  return state === "waiting" && act?.detail === "needs your OK" ? "needs your OK" : STATE_LABEL[state];
}

function toOfficeAgents(data: OfficeData): OfficeAgent[] {
  const acts = new Map(data.activity.map((a) => [a.agentId, a]));
  return data.agents.filter((a) => a.enabled).map((a) => {
    const act = acts.get(a.id);
    const look = lookFor(a.name, parseJson<Partial<Look>>(a.appearance, {}));
    return {
      id: a.id, name: a.name, role: a.role,
      team: data.teams?.find((t) => t.members.includes(a.id))?.id ?? null,
      state: act?.state ?? "idle", task: act?.detail ?? "",
      look: { shirt: look.shirt, hair: look.hair, skin: look.skin, style: look.hairStyle },
    };
  });
}

/** The office: rooms with doors, a desk per agent, idle agents roam. Room tabs zoom to a room. */
export function Office({ chatId }: { chatId?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<OfficeView | null>(null);
  const [data, setData] = useState<OfficeData | null>(null);
  const [activity, setActivity] = useState<Map<number, Activity>>(new Map());
  const [rooms, setRooms] = useState<RoomTab[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [reduceMotion, setReduceMotion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduceMotion(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    get<OfficeData>("/api/office").then((d) => {
      setData(d);
      setActivity(new Map(d.activity.map((a) => [a.agentId, a])));
    });
  }, []);

  useLiveEvents((ev) => {
    if (ev.type === "agent") {
      setActivity((m) => new Map(m).set(ev.agentId, ev));
      viewRef.current?.setState(ev.agentId, ev.state, ev.detail ?? "");
    }
    if (ev.type === "hello") {
      setActivity(new Map(ev.activity.map((a) => [a.agentId, a])));
      for (const a of ev.activity) viewRef.current?.setState(a.agentId, a.state, a.detail ?? "");
    }
  });

  // one view per loaded office; the canvas stays and the view is rebuilt when the settings or agents are fetched again
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!data || !canvas) return;
    const view = new OfficeView(canvas, {
      config: layoutFromSettings(data.settings, data.teams ?? []),
      agents: toOfficeAgents(data),
      reduceMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      onSelect: (p) => setSelected(p ? p.id : null),
      onRooms: (list) => {
        setRooms(list);
        setFocus((f) => (f !== null && list.some((r) => r.id === f) ? f : null));
      },
    });
    viewRef.current = view;
    view.start();
    return () => { view.destroy(); viewRef.current = null; };
  }, [data]);

  useEffect(() => { viewRef.current?.setReduceMotion(reduceMotion); }, [reduceMotion, data]);

  const agents = data?.agents.filter((a) => a.enabled) ?? [];
  const sel = agents.find((a) => a.id === selected);
  const selAct = sel ? activity.get(sel.id) : undefined;

  const showRoom = (id: string | null) => {
    setFocus(id);
    viewRef.current?.focus(id);
  };
  const close = () => {
    setSelected(null);
    viewRef.current?.select(null);
  };

  return (
    <div className="office-wrap">
      <div className="office-tabs" role="group" aria-label="Rooms">
        <button type="button" className="btn small" aria-pressed={focus === null} onClick={() => showRoom(null)}>Whole office</button>
        {rooms.map((r) => (
          <button key={r.id} type="button" className="btn small" aria-pressed={focus === r.id} onClick={() => showRoom(r.id)}>
            <span aria-hidden="true">{r.icon}</span> {r.name}
          </button>
        ))}
      </div>
      <div className="office-stage">
        <canvas ref={canvasRef} className="office-canvas" aria-label="Office view of the agents" />
        {agents.length === 0 && data && (
          <div className="office-empty">The office is empty. Create agents under <b>Agents</b> and they get a desk here.</div>
        )}
        {sel && (
          <div className="card card-pad office-card" role="group" aria-label={`${sel.name}, selected`}>
            <div className="row">
              <b>{sel.name}</b>
              <span className="badge" style={{ color: "#1f2421", background: ROLE_COLOR[sel.role] ?? ROLE_COLOR.worker }}>{sel.role}</span>
              <span className="spacer" />
              <button type="button" className="btn small" onClick={close}>Close</button>
            </div>
            <div className="hint" style={{ marginTop: 6 }}>
              {stateText(selAct)}{selAct?.detail ? `: ${selAct.detail}` : ""}
              {selAct?.chatId && chatId && selAct.chatId !== chatId ? " (in another chat)" : ""}
            </div>
            {selAct?.taskId && <div style={{ marginTop: 6 }}><a href={`#/tasks?task=${selAct.taskId}`}>Open task</a></div>}
          </div>
        )}
      </div>
      <ul className="sr-only" aria-label="Agents in the office">
        {agents.map((a) => (
          <li key={a.id}>{a.name}, {a.role}, {stateText(activity.get(a.id))}</li>
        ))}
      </ul>
    </div>
  );
}
