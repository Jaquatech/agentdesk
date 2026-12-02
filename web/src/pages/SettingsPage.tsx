import { agentLabel } from "../lib/agentLabel.ts";
import { useEffect, useState } from "react";
import { get, post, put, del, type Agent } from "../api.ts";
import { Field } from "../components/ui.tsx";
import { Page, Section } from "../components/page.tsx";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Choice } from "../components/inputs.tsx";

export function SettingsPage({ onChanged }: { onChanged: () => void }) {
  const [s, setS] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState("");
  const [user, setUser] = useState({ username: "", password: "" });
  const [pw, setPw] = useState({ current: "", password: "" });
  const [msg, setMsg] = useState("");
  const [cache, setCache] = useState<{ folder: string; files: number; bytes: number } | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const loadCache = () => get<{ folder: string; files: number; bytes: number }>("/api/attachments-cache").then(setCache);
  useEffect(() => { loadCache(); }, []);
  const clearCache = async () => {
    if (!confirm(`Delete ${cache?.files} cached file(s)? Chats keep their text; their images show as removed.`)) return;
    await del("/api/attachments-cache");
    loadCache();
  };
  const size = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;

  useEffect(() => { get<Record<string, string>>("/api/settings").then(setS); }, []);
  useEffect(() => { get<Agent[]>("/api/agents").then(setAgents); }, []);
  if (!s) return <Page title="Settings"><Skeleton className="h-40 w-full" /></Page>;
  const set = (k: string, v: string) => setS({ ...s, [k]: v });
  const save = async () => { setS(await put("/api/settings", s)); setSaved("Saved"); onChanged(); setTimeout(() => setSaved(""), 2000); };
  const act = async (fn: () => Promise<unknown>, ok: string) => { setMsg(""); try { await fn(); setMsg(ok); } catch (e) { setMsg((e as Error).message); } };

  return (
    <Page title="Settings" purpose="How the pipeline behaves: parallel tasks, review rounds, pushing and pull requests." actions={<><span className="text-xs text-muted-foreground">{saved}</span><Button onClick={save}>Save</Button></>}>
      <p className="text-sm text-muted-foreground">The office now has its own page: <a href="#/office-settings">Office designer</a>.</p>

      <Section title="Work">
        <Card>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">Who plans, builds and reviews is set per team on the <a href="#/teams">Teams</a> page; each project picks its team.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tasks running at the same time" hint="Each developer works on one task at a time."><Input type="number" min={1} max={8} value={s.max_parallel} onChange={(e) => set("max_parallel", e.target.value)} /></Field>
              <Field label="Fix rounds after a failed check or review" hint="Then the task waits for you."><Input type="number" min={0} max={5} value={s.max_review_rounds} onChange={(e) => set("max_review_rounds", e.target.value)} /></Field>
              <Field label="Messages sent from a chat" hint="The newest this many messages go with each planner or product-manager reply (6–40); a project can set its own. A smaller window costs fewer tokens. Older messages are folded into a short running summary of the chat, about every half window. Anything that must last belongs in the wiki, the journal, or a note on an attachment.">
                <Input type="number" min={6} max={40} value={s.chat_history_messages ?? "10"} onChange={(e) => set("chat_history_messages", e.target.value)} />
              </Field>
              <Field label="Agent for chat summaries" hint="A small model is enough for a summary of up to 8 lines. Leave this empty to use the planner.">
                <Choice
                  value={s.rollup_agent_id ?? ""}
                  onValueChange={(v) => set("rollup_agent_id", v)}
                  options={[
                    { value: "", label: "The planner" },
                    ...agents.filter((a) => a.enabled !== 0 || String(a.id) === (s.rollup_agent_id ?? "")).map((a) => ({ value: String(a.id), label: agentLabel(a) })),
                  ]}
                />
              </Field>
              <Field label="Ask me to confirm new backlog items" hint="The product manager shows a draft with its assumptions first. Turn off to create items at once.">
                <Switch checked={s.confirm_new_items !== "false"} onCheckedChange={(v) => set("confirm_new_items", String(v))} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={s.auto_run_plans === "true"} onCheckedChange={(v) => set("auto_run_plans", String(v === true))} /> Run plans right away (otherwise you press "Start N tasks")</label>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={s.push_and_pr === "true"} onCheckedChange={(v) => set("push_and_pr", String(v === true))} /> Push approved branches and open a pull request (projects with a remote)</label>
          </CardContent>
        </Card>
      </Section>

      <Section title="Spending limits">
        <Card>
          <CardContent className="flex flex-col gap-3">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="All projects per day (USD, 0 = no limit)" hint="All agent calls since midnight. Queued tasks wait; a call that would start is refused.">
                <Input type="number" min={0} step={1} value={s.budget_day_usd ?? "0"} onChange={(e) => set("budget_day_usd", e.target.value)} />
              </Field>
              <Field label="Default per sprint (USD, 0 = no limit)" hint="One sprint including refinement of its items. Applies to Scrum projects.">
                <Input type="number" min={0} step={1} value={s.budget_sprint_usd ?? "0"} onChange={(e) => set("budget_sprint_usd", e.target.value)} />
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">Only finished calls are counted, so a running call can go a little over. Local models and models with no price in <a href="#/usage">Usage</a> count as $0. A warning shows from 80%. A project can set its own limits in its form.</p>
          </CardContent>
        </Card>
      </Section>

      <Section title="Attachment cache">
        <Card>
          <CardContent>
            {cache ? (
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-xs break-all">{cache.folder}</div>
                  <div className="text-xs text-muted-foreground">{cache.files} file{cache.files === 1 ? "" : "s"} · {size(cache.bytes)} · screenshots and files pasted into chats</div>
                </div>
                <Button variant="destructive" disabled={!cache.files} onClick={clearCache}>Clear cache</Button>
              </div>
            ) : <Skeleton className="h-10 w-full" />}
          </CardContent>
        </Card>
      </Section>

      <Section title="Accounts on this machine">
        <Card>
          <CardContent>
            <FieldGroup className="grid gap-4 sm:grid-cols-3">
              <Field label="New user"><Input autoComplete="off" value={user.username} onChange={(e) => setUser({ ...user, username: e.target.value })} /></Field>
              <Field label="Password"><Input type="password" autoComplete="new-password" value={user.password} onChange={(e) => setUser({ ...user, password: e.target.value })} /></Field>
              <Field label=" "><Button variant="outline" onClick={() => act(() => post("/api/users", user), "User added")}>Add user</Button></Field>
              <Field label="Your current password"><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
              <Field label="New password"><Input type="password" autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></Field>
              <Field label=" "><Button variant="outline" onClick={() => act(() => post("/api/users/me/password", pw), "Password changed")}>Change password</Button></Field>
            </FieldGroup>
            {msg && <p className="mt-2 text-sm text-muted-foreground">{msg}</p>}
          </CardContent>
        </Card>
      </Section>
    </Page>
  );
}
