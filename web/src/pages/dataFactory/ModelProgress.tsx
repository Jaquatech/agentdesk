import { progressPercent } from "./runs.ts";

export type ModelDone = { run_model_id: number; model: string; provider_name: string; answers: number };

/** One progress bar per model of a running run: `done of total` answers each. Names are shown as text. */
export function ModelProgress({ models, total }: { models: ModelDone[]; total: number }) {
  return (
    <ul className="flex flex-col gap-2">
      {models.map((m) => (
        <li key={m.run_model_id} className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">{m.model} ({m.provider_name}): {m.answers} of {total}</span>
          <progress className="h-2 w-full accent-primary" aria-label={`Progress of ${m.model}`} value={progressPercent(m.answers, total)} max={100} />
        </li>
      ))}
    </ul>
  );
}
