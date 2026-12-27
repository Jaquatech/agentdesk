import type { FastifyInstance } from "fastify";
import type { DB } from "./db.ts";
import { GALLERY } from "./gallery.ts";
import { DEFAULT_WORKER_TOOLS, type AgentRow } from "./engines/types.ts";
import { AUTO_MODEL, LEVELS, type Level } from "./modelChoice.ts";
import { bus } from "./bus.ts";
import { GOD_WORKER_EXTRA } from "./godMode.ts";

/**
 * Recommended teams for God mode. Every level has an architect (it plans, and is the Scrum architect) on an automatic
 * model, which always plans on the provider's strongest model. Levels add developers and stricter review; the project's
 * level also moves the automatic models of builds and reviews one step cheaper (proto) or stronger (serious).
 */
type Slot = { gallery: string; as: "planner" | "worker" | "reviewer" | "security" };
const PRESETS: Record<Level, { label: string; summary: string; slots: Slot[] }> = {
  proto: {
    label: "Proto / easy",
    summary: "Try an idea fast and cheap: an architect, one developer and a pragmatic reviewer. Builds and reviews run one model step cheaper.",
    slots: [{ gallery: "architect", as: "planner" }, { gallery: "backend-dev", as: "worker" }, { gallery: "pragmatic-reviewer", as: "reviewer" }],
  },
  normal: {
    label: "Fun / normal",
    summary: "A real side project: an architect, a backend and a frontend developer, and a pragmatic reviewer.",
    slots: [
      { gallery: "architect", as: "planner" }, { gallery: "backend-dev", as: "worker" }, { gallery: "frontend-dev", as: "worker" },
      { gallery: "pragmatic-reviewer", as: "reviewer" },
    ],
  },
  serious: {
    label: "Serious / hard",
    summary: "Work that must hold up: an architect, backend, frontend and test developers, a strict reviewer and a security reviewer. Builds and reviews run one model step stronger.",
    slots: [
      { gallery: "architect", as: "planner" }, { gallery: "backend-dev", as: "worker" }, { gallery: "frontend-dev", as: "worker" },
      { gallery: "test-writer", as: "worker" }, { gallery: "strict-reviewer", as: "reviewer" }, { gallery: "security-reviewer", as: "security" },
    ],
  },
};

export type PresetMember = { gallery: string; title: string; name: string; role: AgentRow["role"]; slot: Slot["as"]; existing: number | null; model: string };

/**
 * Who the preset would put in the team. An agent with the template's name and role on the chosen provider is reused as it
 * is (its model is not changed); otherwise a new agent on Automatic is made, with a number added when the name is taken.
 */
export function presetMembers(db: DB, level: Level, providerId: number): PresetMember[] {
  const taken = new Set((db.prepare("SELECT name FROM agents").all() as { name: string }[]).map((a) => a.name.toLowerCase()));
  return PRESETS[level].slots.map((s) => {
    const g = GALLERY.find((x) => x.id === s.gallery)!;
    const same = db.prepare("SELECT id, model FROM agents WHERE lower(name) = lower(?) AND role = ? AND provider_id = ? AND enabled = 1")
      .get(g.name, g.role, providerId) as { id: number; model: string } | undefined;
    if (same) return { gallery: g.id, title: g.title, name: g.name, role: g.role, slot: s.as, existing: same.id, model: same.model };
    let name = g.name;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${g.name} ${n}`;
    taken.add(name.toLowerCase());
    return { gallery: g.id, title: g.title, name, role: g.role, slot: s.as, existing: null, model: AUTO_MODEL };
  });
}

/**
 * Makes (or refills) the project's team "<project> team" from the preset and points the project at it. New agents do not
 * ask before a command outside their list: in God mode such a command is refused instead, so nothing waits for you.
 */
export function applyPreset(db: DB, projectId: number, level: Level, providerId: number) {
  const project = db.prepare("SELECT id, name FROM projects WHERE id = ?").get(projectId) as { id: number; name: string } | undefined;
  if (!project) throw Object.assign(new Error("Not found"), { status: 404 });
  if (!db.prepare("SELECT 1 FROM providers WHERE id = ?").get(providerId)) throw Object.assign(new Error("Pick a provider"), { status: 400 });
  const members = presetMembers(db, level, providerId);
  const created: number[] = [];
  const teamId = db.transaction(() => {
    const ids = members.map((m) => {
      if (m.existing) return m.existing;
      const g = GALLERY.find((x) => x.id === m.gallery)!;
      const id = Number(db.prepare(`INSERT INTO agents (name, role, provider_id, model, context, max_turns, timeout_min, allowed_tools, ask_approval)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`).run(m.name, m.role, providerId, AUTO_MODEL, g.context, g.max_turns, g.timeout_min,
        JSON.stringify(g.role === "worker" ? [...(g.allowed_tools ?? DEFAULT_WORKER_TOOLS), ...GOD_WORKER_EXTRA] : [])).lastInsertRowid);
      created.push(id);
      return id;
    });
    const name = `${project.name} team`.slice(0, 60);
    const found = db.prepare("SELECT id FROM teams WHERE name = ?").get(name) as { id: number } | undefined;
    const teamId = found?.id ?? Number(db.prepare("INSERT INTO teams (name, description) VALUES (?, ?)").run(name, `${PRESETS[level].label} team made by God mode.`).lastInsertRowid);
    db.prepare("DELETE FROM team_members WHERE team_id = ?").run(teamId);
    for (const id of ids) db.prepare("INSERT OR IGNORE INTO team_members (team_id, agent_id) VALUES (?, ?)").run(teamId, id);
    const at = (slot: Slot["as"]) => ids[members.findIndex((m) => m.slot === slot)] ?? null;
    db.prepare("UPDATE teams SET planner_id = ?, architect_id = ?, reviewer_id = ?, security_id = ? WHERE id = ?")
      .run(at("planner"), at("planner"), at("reviewer"), at("security"), teamId);
    db.prepare("UPDATE projects SET team_id = ?, planner_id = NULL, level = ? WHERE id = ?").run(teamId, level, projectId);
    return teamId;
  })();
  for (const agentId of created) bus.publish({ type: "agent", agentId, state: "idle" });
  return { team_id: teamId, created: created.length, members: members.length };
}

const levelOf = (v: unknown): Level | null => (LEVELS.includes(v as Level) ? v as Level : null);

export function registerTeamPresets(app: FastifyInstance, db: DB) {
  app.get("/api/team-presets", async () => LEVELS.map((id) => ({ id, label: PRESETS[id].label, summary: PRESETS[id].summary })));
  app.post("/api/team-presets/preview", async (req, reply) => {
    const b = req.body as { level?: string; provider_id?: number };
    const level = levelOf(b.level);
    if (!level || !b.provider_id) return reply.code(400).send({ error: "Pick a level and a provider" });
    return presetMembers(db, level, Number(b.provider_id));
  });
  app.post("/api/projects/:id/team-preset", async (req, reply) => {
    const b = req.body as { level?: string; provider_id?: number };
    const level = levelOf(b.level);
    if (!level || !b.provider_id) return reply.code(400).send({ error: "Pick a level and a provider" });
    try { return applyPreset(db, Number((req.params as { id: string }).id), level, Number(b.provider_id)); } catch (err) {
      const e = err as Error & { status?: number };
      return reply.code(e.status ?? 500).send({ error: e.message });
    }
  });
}
