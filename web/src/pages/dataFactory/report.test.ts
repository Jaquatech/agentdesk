import { describe, expect, it } from "vitest";
import { fenced, headlineFacts, percent, problems, recommend, reportUrl, seconds, unvoted, type ReportCase, type RunReport } from "./report.ts";

const base: ReportCase = {
  run_model_id: 1, provider_name: "p", model: "m", case_key: "a", tags: [], input: "", expected: null, answer: "",
  status: "ok", error: "", tokens_in: 0, tokens_out: 0, cost_usd: null, ms: null, judge: null, vote: null, agrees: null,
};
const judged = (pass: boolean) => ({ status: "ok" as const, score: pass ? 1 : 0, pass, reason: "", error: "" });

describe("report helpers", () => {
  it("fences with a longer run of backticks", () => {
    expect(fenced("a")).toBe("```markdown\na\n```");
    expect(fenced("x ```` y").startsWith("`````")).toBe(true);
    expect(fenced("x ```` y").endsWith("\n`````")).toBe(true);
  });
  it("formats percent and seconds", () => {
    expect(percent(0.5)).toBe("50%");
    expect(percent(null)).toBe("-");
    expect(seconds(1234)).toBe("1.2 s");
    expect(seconds(null)).toBe("-");
  });
  it("sorts problems", () => {
    const failed = { ...base, case_key: "f", judge: judged(false) };
    const error = { ...base, case_key: "e", status: "error" as const };
    const disagree = { ...base, case_key: "d", judge: judged(true), vote: { verdict: "bad" as const, note: "" }, agrees: false };
    const both = { ...base, case_key: "b", judge: judged(false), vote: { verdict: "good" as const, note: "" }, agrees: false };
    const p = problems([failed, error, disagree, both]);
    expect(p.failed.map((c) => c.case_key)).toEqual(["f", "b"]);
    expect(p.errors.map((c) => c.case_key)).toEqual(["e"]);
    expect(p.disagreements.map((c) => c.case_key)).toEqual(["d", "b"]);
  });
  it("counts unvoted ok answers", () => {
    const report = { cases: [base, { ...base, vote: { verdict: "good", note: "" } }, { ...base, status: "error" }] } as unknown as RunReport;
    expect(unvoted(report)).toBe(1);
  });
  describe("recommend", () => {
    const model = (id: number, name: string, pass_rate: number, cost_usd: number) =>
      ({ run_model_id: id, model: name, judged: 10, pass_rate, cost_usd }) as unknown as RunReport["models"][number];
    // `n` cases tagged "billing" for each model; model 1 passes `a` of them, model 2 passes `b`.
    const tagged = (n: number, a: number, b: number): ReportCase[] => [1, 2].flatMap((id) =>
      Array.from({ length: n }, (_, i) => ({ ...base, run_model_id: id, tags: ["billing"], judge: judged(i < (id === 1 ? a : b)) })));
    const report = (models: RunReport["models"], cases: ReportCase[] = []) => ({ models, cases }) as unknown as RunReport;
    const pair = [model(1, "Sonnet", 0.91, 1.92), model(2, "Haiku", 0.84, 0.31)];

    it("names the cheaper model within ten points and shows the others", () => {
      const r = recommend(report(pair));
      expect(r?.sentence).toBe("Use Haiku: 84% pass at $0.31, Sonnet 91% at $1.92");
      expect(r?.numbers.map((n) => n.model)).toEqual(["Sonnet", "Haiku"]);
    });
    it("adds the tag where the two best differ by 20 points", () => {
      expect(recommend(report(pair, tagged(100, 100, 80)))?.sentence).toBe("Use Haiku: 84% pass at $0.31, Sonnet 91% at $1.92, Sonnet when a case is tagged billing");
    });
    it("does not add it at 19 points", () => {
      expect(recommend(report(pair, tagged(100, 100, 81)))?.sentence).toBe("Use Haiku: 84% pass at $0.31, Sonnet 91% at $1.92");
    });
    it("is null with one model or none judged", () => {
      expect(recommend(report([pair[0]]))).toBeNull();
      expect(recommend(report([pair[0], { ...pair[1], pass_rate: null, judged: 0 }]))).toBeNull();
    });
  });
  it("finds the header figures", () => {
    const models = [
      { model: "A", judged: 5, pass_rate: 0.9, cost_usd: 2 }, { model: "B", judged: 5, pass_rate: 0.8, cost_usd: 0.5 },
    ] as unknown as RunReport["models"];
    expect(headlineFacts({ models } as unknown as RunReport)).toEqual({ bestPass: "90%", bestValue: "B" });
    expect(headlineFacts({ models: [{ ...models[1], cost_usd: 0 }, models[0]] } as unknown as RunReport)?.bestValue).toBe("B");
    expect(headlineFacts(null)).toBeNull();
  });
  it("builds report urls", () => {
    expect(reportUrl(3, "csv", null, false)).toBe("/api/eval-runs/3/report.csv?all=0");
    expect(reportUrl(3, "csv", 7, false)).toBe("/api/eval-runs/3/report.csv?judge=7&all=0");
    expect(reportUrl(3, "md", 7, true)).toBe("/api/eval-runs/3/report.md?judge=7&all=1");
  });
});
