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

  it("plans and reviews on the guide's starter pick", () => {
    expect(pick("planning")).toBe("sonnet");
    expect(pick("review")).toBe("sonnet");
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
