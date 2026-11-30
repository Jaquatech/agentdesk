import { useEffect, useState } from "react";
import { get, type Agent } from "../api.ts";
import { Page } from "../components/page.tsx";
import { TaskPanel } from "./TaskPanel.tsx";

export function TasksBoard({ group, task }: { group?: string; task?: number }) {
  const [agents, setAgents] = useState<Agent[]>([]);
  useEffect(() => { get<Agent[]>("/api/agents").then(setAgents); }, []);
  return (
    <Page title="Running tasks" purpose="Every task is one branch: a developer builds it, your checks run, a reviewer approves it, then you merge. Cards move by themselves." bleed>
      <TaskPanel agents={agents} initialGroup={group} initialTask={task} />
    </Page>
  );
}
