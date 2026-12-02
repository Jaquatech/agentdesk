import type { FastifyInstance } from "fastify";
import type { DB } from "./db.ts";
import { getSettings } from "./db.ts";

/**
 * Spending limits (0 = no limit). Set in Settings, and per project:
 *  - per day, all projects: what all agent calls cost since midnight (local time), Settings only
 *  - per day, one project: that project's calls since midnight; only when the project has its own value
 *  - per sprint: what one sprint cost, refinement of its items included; the project's value, else the Settings value
 * A project value of NULL means not set, 0 means no limit for that project.
 * Only calls that have finished are counted, so a call in progress can take a day or sprint a little past its limit.
 * Calls whose cost is unknown (a model with no price, a local model) count as $0.
 */
type Bar = { spent: number; limit: number; over: boolean; warn: boolean };

const limitOf = (v: string | number | null | undefined) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const bar = (spent: number, limit: number): Bar => ({ spent, limit, over: limit > 0 && spent >= limit, warn: limit > 0 && spent >= limit * 0.8 });

/** The project of a run, the same expression Usage uses. */
const RUN_PROJECT = `COALESCE(r.project_id, (SELECT c.project_id FROM chats c WHERE c.id = r.chat_id))`;

/** A limit from a request: empty or null = not set (null), else a number >= 0. */
export function parseLimit(v: unknown, label: string): { ok: true; value: number | null } | { ok: false; error: string } {
  if (v === null || v === undefined) return { ok: true, value: null };
  const raw = String(v).trim();
  if (raw === "") return { ok: true, value: null };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${label} must be a number of dollars, 0 or more (or empty to use the Settings value)` };
  return { ok: true, value: n };
}

export function daySpend(db: DB, projectId?: number | null) {
  if (!projectId) return (db.prepare(`SELECT COALESCE(SUM(cost_usd), 0) AS n FROM runs WHERE engine != 'shell' AND date(started_at, 'localtime') = date('now', 'localtime')`).get() as { n: number }).n;
  return (db.prepare(`SELECT COALESCE(SUM(r.cost_usd), 0) AS n FROM runs r WHERE r.engine != 'shell' AND date(r.started_at, 'localtime') = date('now', 'localtime') AND ${RUN_PROJECT} = ?`).get(projectId) as { n: number }).n;
}

export function sprintSpend(db: DB, sprintId: number) {
  return (db.prepare(`SELECT COALESCE(SUM(r.cost_usd), 0) AS n FROM runs r LEFT JOIN backlog_items b ON b.id = r.item_id
    WHERE r.engine != 'shell' AND COALESCE(r.sprint_id, b.sprint_id) = ?`).get(sprintId) as { n: number }).n;
}

type ProjectLimits = { budget_day_usd: number | null; budget_sprint_usd: number | null };
const projectLimits = (db: DB, projectId?: number | null) =>
  projectId ? db.prepare("SELECT budget_day_usd, budget_sprint_usd FROM projects WHERE id = ?").get(projectId) as ProjectLimits | undefined : undefined;

export function budgetStatus(db: DB, sprintId?: number | null, projectId?: number | null) {
  const s = getSettings(db);
  const p = projectLimits(db, projectId);
  const projectSprint = p?.budget_sprint_usd ?? null;
  return {
    day: bar(daySpend(db), limitOf(s.budget_day_usd)),
    project_day: p && p.budget_day_usd !== null ? bar(daySpend(db, projectId), limitOf(p.budget_day_usd)) : null,
    sprint: sprintId ? bar(sprintSpend(db, sprintId), projectSprint !== null ? limitOf(projectSprint) : limitOf(s.budget_sprint_usd)) : null,
    /** Where the sprint limit comes from. */
    sprint_limit_from: projectSprint !== null ? "project" as const : "settings" as const,
  };
}

/** Why no more work may start now, or null. The message is shown to the user as is. */
export function overBudget(db: DB, sprintId?: number | null, projectId?: number | null): string | null {
  const b = budgetStatus(db, sprintId, projectId);
  if (b.project_day?.over) return `Budget reached: this project has spent $${b.project_day.spent.toFixed(2)} today, at its daily limit of $${b.project_day.limit}. Raise it in the project's settings to carry on.`;
  if (b.day.over) return `Budget reached: today's spend $${b.day.spent.toFixed(2)} is at the daily limit of $${b.day.limit}. Raise the limit in Settings to carry on.`;
  if (b.sprint?.over) {
    const where = b.sprint_limit_from === "project" ? "the project's settings" : "Settings";
    return `Budget reached: this sprint has used $${b.sprint.spent.toFixed(2)} of its $${b.sprint.limit} limit. Raise the limit in ${where} to carry on.`;
  }
  return null;
}

export function registerBudget(app: FastifyInstance, db: DB) {
  app.get("/api/budget", async (req, reply) => {
    const raw = (req.query as Record<string, unknown>).project;
    let projectId: number | null = null;
    if (raw !== undefined) {
      const n = Number(raw);
      if (typeof raw !== "string" || !/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < 1) return reply.code(400).send({ error: "project must be a positive whole number" });
      projectId = n;
    }
    const sprint = (projectId
      ? db.prepare("SELECT id, number, name FROM sprints WHERE project_id = ? AND status IN ('active','done') ORDER BY id DESC LIMIT 1").get(projectId)
      : db.prepare("SELECT id, number, name FROM sprints WHERE status IN ('active','done') ORDER BY id DESC LIMIT 1").get()) as { id: number; number: number; name: string } | undefined;
    return { ...budgetStatus(db, sprint?.id, projectId), sprint_info: sprint ?? null };
  });
}
