import { describe, it, expect } from "vitest";
import { PLAN_TOOL, SCRUM_TOOL, REPLY_STYLE } from "../src/orchestrator/prompts.ts";

type Props = Record<string, { description?: string }>;
const reply = (t: typeof PLAN_TOOL) => (t.input_schema.properties as Props).reply.description ?? "";

describe("chat reply style", () => {
  it("both chat tools ask for a readable answer", () => {
    expect(reply(PLAN_TOOL)).toContain(REPLY_STYLE);
    expect(reply(SCRUM_TOOL)).toContain(REPLY_STYLE);
  });

  it("stays small: it is sent on every planner and product-manager call", () => {
    expect(REPLY_STYLE.length).toBeLessThanOrEqual(240);
  });
});
