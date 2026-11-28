import type { FastifyInstance, FastifyReply } from "fastify";
import type { DB } from "../db.ts";
import { previewText } from "./anonymize.ts";
import {
  cleanOff, cleanRule, createRule, deleteRule, listRules, loadOnlyRule, loadRules, MAX_TEST_CHARS, PatternTimeError, readOff, ruleRow, updateRule,
  writeOff,
} from "./dataRules.ts";
import { readTerms } from "./pipeline.ts";
import { BUILTIN_RULES } from "./sensitive.ts";

const fail = (reply: FastifyReply, code: number, error: string) => reply.code(code).send({ error });

/** A project's data rules: built-in rules on or off, own word lists and patterns, and a try-out of the rules on one text. */
export function registerDataRuleRoutes(app: FastifyInstance, db: DB, projectOn: (reply: FastifyReply, projectId: number) => boolean) {
  const projectId = (req: { params: unknown }) => Number((req.params as { id: string }).id);

  app.get("/api/projects/:id/data-rules", async (req, reply) => {
    const id = projectId(req);
    if (!projectOn(reply, id)) return;
    const off = new Set(readOff(db, id));
    return {
      builtins: BUILTIN_RULES.map((r) => ({ ...r, enabled: !off.has(r.id) })),
      lists: { people: { enabled: !off.has("people") }, terms: { enabled: !off.has("terms") } },
      rules: listRules(db, id),
    };
  });

  app.put("/api/projects/:id/data-rules/off", async (req, reply) => {
    const id = projectId(req);
    if (!projectOn(reply, id)) return;
    const off = cleanOff(((req.body ?? {}) as { off?: unknown }).off);
    if (typeof off === "string") return fail(reply, 400, off);
    writeOff(db, id, off);
    return { off };
  });

  app.post("/api/projects/:id/data-rules", async (req, reply) => {
    const id = projectId(req);
    if (!projectOn(reply, id)) return;
    const rule = cleanRule((req.body ?? {}) as Record<string, unknown>);
    if (typeof rule === "string") return fail(reply, 400, rule);
    const created = createRule(db, id, rule);
    if (typeof created === "string") return fail(reply, 400, created);
    return reply.code(201).send(ruleRow(db, created));
  });

  /** The stored rule when it exists and its project has the Data factory on; otherwise the reply is already sent. */
  const ownRule = (req: { params: unknown }, reply: FastifyReply) => {
    const rule = ruleRow(db, Number((req.params as { ruleId: string }).ruleId));
    if (!rule) { fail(reply, 404, "No such rule"); return null; }
    return projectOn(reply, rule.project_id) ? rule : null;
  };

  app.put("/api/data-rules/:ruleId", async (req, reply) => {
    const current = ownRule(req, reply);
    if (!current) return;
    const rule = cleanRule((req.body ?? {}) as Record<string, unknown>, current);
    if (typeof rule === "string") return fail(reply, 400, rule);
    updateRule(db, current.id, rule);
    return ruleRow(db, current.id);
  });

  app.delete("/api/data-rules/:ruleId", async (req, reply) => {
    const current = ownRule(req, reply);
    if (!current) return;
    deleteRule(db, current.id);
    return { ok: true };
  });

  app.post("/api/projects/:id/data-rules/test", async (req, reply) => {
    const id = projectId(req);
    if (!projectOn(reply, id)) return;
    const text = ((req.body ?? {}) as { text?: unknown }).text;
    if (typeof text !== "string") return fail(reply, 400, "text must be text");
    if (text.length > MAX_TEST_CHARS) return fail(reply, 400, `The text can be up to ${MAX_TEST_CHARS} characters`);
    const only = (req.body as { only?: unknown }).only;
    if (only !== undefined && typeof only !== "string") return fail(reply, 400, "only must be text");
    const rules = only === undefined ? loadRules(db, id) : loadOnlyRule(db, id, only);
    if (typeof rules === "string") return fail(reply, 400, rules);
    const { off, custom } = rules;
    try {
      return previewText(text, readTerms(db, id), { off, custom });
    } catch (e) {
      if (e instanceof PatternTimeError) return fail(reply, 400, e.message);
      throw e;
    }
  });
}
