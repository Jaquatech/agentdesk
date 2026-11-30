import type { SectionId } from "./sections.ts";

export type Tone = "neutral" | "attention" | "live";
export type StepStatus = { text: string; tone: Tone };

/** What the page already loads: the latest version of each dataset, models, runs, and the newest ended run's judging and votes. */
export interface FlowData {
  datasets: { approved_at: string | null }[];
  models: number;
  runs: { id: number; status: string }[];
  /** The newest ended run has a judging. */
  judged: boolean;
  votes: { voted: number; total: number } | null;
}

const ENDED = new Set(["done", "stopped", "failed", "interrupted"]);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One line per section for the stepper; the tone is also said in words, never colour alone. */
export function stepStatus(data: FlowData): Record<SectionId, StepStatus> {
  const waiting = data.datasets.filter((d) => d.approved_at === null).length;
  const running = data.runs.find((r) => r.status === "running");
  const ended = data.runs.filter((r) => ENDED.has(r.status)).length;
  const neutral = (text: string): StepStatus => ({ text, tone: "neutral" });
  return {
    import: data.datasets.length === 0 ? { text: "Start here", tone: "attention" } : neutral(plural(data.datasets.length, "dataset", "datasets")),
    datasets: data.datasets.length === 0 ? neutral("Nothing yet")
      : waiting > 0 ? { text: `${waiting} ${waiting === 1 ? "waits" : "wait"} for you`, tone: "attention" } : neutral("All approved"),
    models: data.models === 0 ? neutral("None yet") : neutral(plural(data.models, "model", "models")),
    runs: running ? { text: `Run ${running.id} running`, tone: "live" } : data.runs.length === 0 ? neutral("No runs yet") : neutral(plural(data.runs.length, "run", "runs")),
    judge: ended === 0 ? neutral("Needs a run") : data.judged ? neutral("Judged") : { text: "Not judged yet", tone: "attention" },
    review: data.votes === null ? neutral("Needs a run") : neutral(`${data.votes.voted} of ${data.votes.total}`),
    reports: ended === 0 ? neutral("Needs a run") : neutral("Ready"),
    rules: neutral(""),
  };
}
