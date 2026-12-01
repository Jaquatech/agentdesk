import type { Activity, AgentState } from "../api.ts";

const STATE_LABEL: Record<AgentState, string> = {
  idle: "on a break", thinking: "thinking", reading: "reading code", typing: "writing code",
  running: "running a command", reviewing: "reviewing", waiting: "waiting for checks", error: "hit a problem",
};

/** What an agent is doing, in words. An agent that waits for the user's approval says so instead of "waiting for checks". */
export function stateText(act: Pick<Activity, "state" | "detail"> | undefined): string {
  const state = act?.state ?? "idle";
  return state === "waiting" && act?.detail === "needs your OK" ? "needs your OK" : STATE_LABEL[state];
}

/** Same words plus the detail ("writing code: server/x.ts"); no repeat when the text already is the detail. */
export function stateLine(act: Pick<Activity, "state" | "detail">): string {
  const text = stateText(act);
  return act.detail && act.detail !== text ? `${text}: ${act.detail}` : text;
}
