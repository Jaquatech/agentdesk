import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "../src/db.ts";
import { chooseModel, isAutoModel } from "../src/modelChoice.ts";
import type { Work } from "../src/modelGuide.ts";

const db = openDb(join(mkdtempSync(join(tmpdir(), "ad-choice-")), "t.db"));
const CLI = ["haiku", "sonnet", "opus"];
const pick = (work: Work, difficulty?: "easy" | "normal" | "hard", step = 0, models = CLI) =>
  chooseModel(db, { kind: "claude-cli", models, work, difficulty, step })?.model;

describe("automatic model choice", () => {
  it("recognises the auto value", () => {
    expect(isAutoModel("auto")).toBe(true);
    expect(isAutoModel(" Auto ")).toBe(true);
    expect(isAutoModel("")).toBe(false);
    expect(isAutoModel("sonnet")).toBe(false);
  });

  it("uses the cheap model for easy and normal code, one step up for hard", () => {
    expect(pick("backend", "easy")).toBe("haiku");
    expect(pick("backend", "normal")).toBe("haiku");
    expect(pick("backend", "hard")).toBe("sonnet");
    expect(pick("small", "easy")).toBe("haiku");
  });

  it("never gives UI work to a model the guide rates limited for it", () => {
    expect(pick("ui", "easy")).toBe("sonnet");
    expect(pick("ui", "normal")).toBe("sonnet");
    expect(pick("ui", "hard")).toBe("opus");
  });

  it("moves up a step after failed review rounds and stops at the strongest", () => {
    expect(pick("backend", "normal", 1)).toBe("sonnet");
    expect(pick("backend", "normal", 2)).toBe("opus");
    expect(pick("backend", "normal", 5)).toBe("opus");
    const r = chooseModel(db, { kind: "claude-cli", models: CLI, work: "backend", difficulty: "normal", step: 1 })!;
    expect(r.reason).toMatch(/moved up after 2 failed review rounds/);
  });

  it("plans on the strongest model and reviews on the guide's starter pick", () => {
    expect(pick("planning")).toBe("opus");
    expect(pick("review")).toBe("sonnet");
  });

  it("a proto project works one step cheaper, a serious one one step stronger; planning stays the strongest", () => {
    const lvl = (work: Work, difficulty: "easy" | "normal" | "hard", level: "proto" | "normal" | "serious") =>
      chooseModel(db, { kind: "claude-cli", models: CLI, work, difficulty, level })!.model;
    expect(lvl("backend", "hard", "proto")).toBe("haiku");
    expect(lvl("backend", "normal", "serious")).toBe("sonnet");
    expect(lvl("ui", "normal", "serious")).toBe("opus");
    expect(lvl("ui", "easy", "proto")).toBe("sonnet"); // never below what the guide rates good for UI
    expect(lvl("planning", "normal", "proto")).toBe("opus");
    expect(chooseModel(db, { kind: "claude-cli", models: CLI, work: "review", level: "serious" })!.reason).toBe("review, serious project");
  });

  it("a follow-up plan runs one step below the strongest", () => {
    const r = chooseModel(db, { kind: "claude-cli", models: CLI, work: "planning", level: "proto", followUp: true })!;
    expect(r).toEqual({ model: "sonnet", reason: "follow-up planning, proto project" });
    expect(chooseModel(db, { kind: "claude-cli", models: CLI, work: "backend", difficulty: "hard", followUp: true })!.model).toBe("sonnet"); // only planning
  });

  it("Antigravity: Gemini families like the Claude ones, and an effort level per task", () => {
    const AGY = ["gemini-4-neon-high", "gemini-4-neon-xhigh", "gemini-4-neon-medium", "gemini-4-neon-low",
      "gemini-4-carbon-medium", "gemini-4-carbon-high", "gemini-4-carbon-low",
      "gemini-helium-high", "gemini-helium-xhigh", "gemini-helium-medium", "gemini-helium-low",
      "gemini-4-hydrogen-high", "gemini-4-hydrogen-xhigh", "gemini-4-hydrogen-medium", "gemini-4-hydrogen-low",
      "gemini-pro-orchestrator-neon", "gemini-pro-orchestrator", "claude-sonnet-5-5-high", "claude-opus-5-5-high"];
    const g = (work: Work, difficulty?: "easy" | "normal" | "hard", step = 0) =>
      chooseModel(db, { kind: "antigravity-cli", models: AGY, work, difficulty, step })!.model;
    expect(g("planning")).toBe("gemini-4-carbon-high");
    expect(chooseModel(db, { kind: "antigravity-cli", models: AGY, work: "planning", followUp: true })!.model).toBe("gemini-4-neon-high");
    expect(g("small", "easy")).toBe("gemini-helium-medium");
    expect(g("backend", "normal")).toBe("gemini-4-hydrogen-high");
    expect(g("backend", "hard")).toBe("gemini-4-neon-high");
    expect(g("ui", "normal")).toBe("gemini-4-neon-high");
    expect(g("ui", "normal", 1)).toBe("gemini-4-carbon-high"); // carbon has no -xhigh
    expect(g("backend", "normal", 1)).toBe("gemini-4-neon-xhigh");
    expect(g("review")).toBe("gemini-4-neon-high");
  });

  it("chooses only among the provider's models", () => {
    expect(pick("backend", "hard", 0, ["haiku"])).toBe("haiku");
    expect(pick("ui", "easy", 0, ["claude-haiku-5-5", "claude-sonnet-5-5"])).toBe("claude-sonnet-5-5");
    expect(chooseModel(db, { kind: "ollama", models: ["bge-m3"], work: "backend" })).toBeNull();
  });

  it("prefers a free local model when it is as good", () => {
    expect(pick("small", "easy", 0, ["qwen3-coder:30b", "claude-sonnet-5-5"])).toBe("qwen3-coder:30b");
  });
});
