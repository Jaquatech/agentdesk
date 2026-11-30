import type { AgentState } from "../api.ts";
import { avatarLook } from "@/lib/avatar";

/** The same little person as in the office. Decorative: the name is always written next to it. */
export function AgentAvatar({ agent, size = 28, state = "idle" }: {
  agent: { id: number; name: string; appearance?: string };
  size?: number;
  state?: AgentState;
}) {
  const { shirt, hair, skin } = avatarLook(agent.name, agent.id, agent.appearance);
  const ring = state === "error" ? "#ff6b5e" : state !== "idle" ? "#34d3b4" : "transparent";
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="shrink-0">
      <circle cx="20" cy="20" r="19" fill="#262d45" stroke={ring} strokeWidth="2" />
      <rect x="9" y="27" width="22" height="16" rx="7" fill={shirt} />
      <circle cx="20" cy="18" r="9" fill={skin} />
      <path d="M10.5 17 a9.5 9.5 0 0 1 19 0 z" fill={hair} />
      <rect x="15.5" y="18" width="2" height="2.4" fill="#1a1a1a" />
      <rect x="22.5" y="18" width="2" height="2.4" fill="#1a1a1a" />
    </svg>
  );
}
