import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { BarChart3, BookOpen, Bot, Database, Kanban, Building2, FolderGit2, KeyRound, ListChecks, LogOut, MessageSquarePlus, Paperclip, Plus, Settings, ChevronDown, Info, LayoutDashboard, Palette } from "lucide-react";
import { get, post, closeLiveEvents, useLiveEvents, type Chat, type Project } from "./api.ts";
import { LoginPage } from "./pages/LoginPage.tsx";
import { HomePage } from "./pages/HomePage.tsx";
import { ApprovalsBar } from "./components/Approvals.tsx";
import { BudgetBar } from "./components/BudgetBar.tsx";
import { StatusStrip } from "./components/StatusStrip.tsx";
import { PageHeader } from "./components/PageHeader.tsx";
import { Modal } from "./components/ui.tsx";
import { ThemeToggle } from "./components/theme.tsx";
import { visibleChats } from "./lib/sidebarChats.ts";
import { SidebarRuns } from "./pages/dataFactory/SidebarRuns.tsx";
import { LogoMark } from "./office/LogoMark.tsx";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupAction, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem,
  SidebarProvider, SidebarRail,
} from "@/components/ui/sidebar";

const ChatPage = lazy(() => import("./pages/ChatPage.tsx").then((m) => ({ default: m.ChatPage })));
const AgentsPage = lazy(() => import("./pages/AgentsPage.tsx").then((m) => ({ default: m.AgentsPage })));
const DocumentsPage = lazy(() => import("./pages/DocumentsPage.tsx").then((m) => ({ default: m.DocumentsPage })));
const ProjectWikiPage = lazy(() => import("./pages/ProjectWikiPage.tsx").then((m) => ({ default: m.ProjectWikiPage })));
const ProvidersPage = lazy(() => import("./pages/ProvidersPage.tsx").then((m) => ({ default: m.ProvidersPage })));
const ProjectsPage = lazy(() => import("./pages/ProjectsPage.tsx").then((m) => ({ default: m.ProjectsPage })));
const AttachmentsPage = lazy(() => import("./pages/AttachmentsPage.tsx").then((m) => ({ default: m.AttachmentsPage })));
const OfficeDesignerPage = lazy(() => import("./pages/OfficeDesignerPage.tsx").then((m) => ({ default: m.OfficeDesignerPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage.tsx").then((m) => ({ default: m.SettingsPage })));
const TasksBoard = lazy(() => import("./pages/TasksBoard.tsx").then((m) => ({ default: m.TasksBoard })));
const UsagePage = lazy(() => import("./pages/UsagePage.tsx").then((m) => ({ default: m.UsagePage })));
const ScrumPage = lazy(() => import("./pages/ScrumPage.tsx").then((m) => ({ default: m.ScrumPage })));
const DataFactoryPage = lazy(() => import("./pages/DataFactoryPage.tsx").then((m) => ({ default: m.DataFactoryPage })));
const VersionPage = lazy(() => import("./pages/VersionPage.tsx").then((m) => ({ default: m.VersionPage })));
const Office = lazy(() => import("./office/Office.tsx").then((m) => ({ default: m.Office })));

export type Route = { page: string; id?: number; tab?: string; sprint?: number; task?: number; group?: string; doc?: number; run?: number };

function parseHash(): Route {
  const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
  const [page, rawId] = path.split("/");
  const q = new URLSearchParams(query ?? "");
  const num = (k: string) => (q.get(k) ? Number(q.get(k)) : undefined);
  const idNum = rawId ? Number(rawId) : NaN;
  // "projects/new" is not an id; only numeric path segments are.
  return { page: page || "home", id: Number.isFinite(idNum) ? idNum : undefined, tab: q.get("tab") ?? undefined, sprint: num("sprint"), task: num("task"), group: q.get("group") ?? undefined, doc: num("doc"), run: num("run") };
}

/** The Data factory switch (projects.data_factory). Typed here because Project in api.ts does not list it yet. */
const dataFactoryOn = (p: Project) => (p as Project & { data_factory?: number }).data_factory === 1;

export function go(route: string) {
  location.hash = `#/${route}`;
}

type AuthState = { needsSetup: boolean; demo?: boolean; user: { username: string } | null };

export function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [route, setRoute] = useState<Route>(parseHash());

  const loadAuth = useCallback(() => { get<AuthState>("/api/auth/status").then(setAuth); }, []);
  useEffect(() => {
    loadAuth();
    const onHash = () => setRoute(parseHash());
    const onOut = () => { closeLiveEvents(); loadAuth(); };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("agentdesk:signed-out", onOut);
    return () => { window.removeEventListener("hashchange", onHash); window.removeEventListener("agentdesk:signed-out", onOut); };
  }, [loadAuth]);

  if (!auth) return null;
  if (!auth.user) return <LoginPage setup={auth.needsSetup} onDone={loadAuth} />;
  return <Shell route={route} demo={!!auth.demo} username={auth.user.username} onSignOut={async () => { await post("/api/auth/logout"); closeLiveEvents(); loadAuth(); }} />;
}

function Shell({ route, username, demo, onSignOut }: { route: Route; username: string; demo: boolean; onSignOut: () => void }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [expandedChats, setExpandedChats] = useState<Set<number>>(new Set());
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [ver, setVer] = useState<{ version: string; commit: string } | null>(null);
  const [newChatFor, setNewChatFor] = useState<number | null>(null);
  useEffect(() => { get<{ version: string; commit: string }>("/api/version").then(setVer).catch(() => {}); }, []);

  const reload = useCallback(() => {
    get<Project[]>("/api/projects").then(setProjects);
    get<Chat[]>("/api/chats").then(setChats);
    get<Record<string, string>>("/api/settings").then(setSettings);
  }, []);
  useEffect(() => { reload(); }, [reload, route.page]);
  const [attention, setAttention] = useState(0);
  const loadAttention = useCallback(() => { get<unknown[]>("/api/tasks?group=attention").then((t) => setAttention(t.length)).catch(() => {}); }, []);
  useEffect(() => { loadAttention(); }, [loadAttention, route.page]);
  useLiveEvents((ev) => {
    if (ev.type === "message" || ev.type === "task") get<Chat[]>("/api/chats").then(setChats);
    if (ev.type === "task") loadAttention();
  });

  const newChat = (projectId: number) => setNewChatFor(projectId);
  const startChat = async () => {
    if (newChatFor == null) return;
    const projectId = newChatFor;
    setNewChatFor(null);
    const chat = await post<Chat>("/api/chats", { project_id: projectId });
    await reload();
    go(`chat/${chat.id}`);
  };

  const nav = (page: string, label: string, Icon: typeof Bot, opts: { href?: string; active?: boolean; badge?: number } = {}) => (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={opts.active ?? route.page === page} tooltip={label}>
        <a href={opts.href ?? `#/${page}`}><Icon /> <span>{label}</span></a>
      </SidebarMenuButton>
      {!!opts.badge && <SidebarMenuBadge className="bg-destructive text-white">{opts.badge}<span className="sr-only"> need attention</span></SidebarMenuBadge>}
    </SidebarMenuItem>
  );

  const openTasks = (projectId: number) => chats.filter((c) => c.project_id === projectId).reduce((n, c) => n + (c.active_tasks ?? 0), 0);
  const activeChat = route.page === "chat" ? chats.find((c) => c.id === route.id) : undefined;

  return (
    <SidebarProvider>
      <Sidebar variant="inset" collapsible="icon">
        <SidebarHeader>
          <div className="flex items-center gap-2 px-1 py-1">
            <LogoMark settings={settings} size={28} />
            <div className="min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
              <div className="truncate text-sm font-semibold">AgentDesk</div>
              {settings.company_name && <div className="truncate text-xs text-muted-foreground">{settings.company_name}</div>}
            </div>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Today</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {nav("home", "Mission control", LayoutDashboard, { active: route.page === "home" })}
                {nav("office", "Office", Building2)}
                {nav("tasks", "Running tasks", ListChecks, { badge: attention })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>Projects</SidebarGroupLabel>
            <SidebarGroupAction title="New project" onClick={() => go("projects/new")}>
              <Plus /> <span className="sr-only">New project</span>
            </SidebarGroupAction>
            <SidebarGroupContent>
              {projects.length === 0 && <p className="px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">Add a project to start chatting.</p>}
              <SidebarMenu>
                {projects.map((p) => {
                  const open = !collapsed.has(p.id);
                  const expanded = expandedChats.has(p.id);
                  const { shown, hasMore } = visibleChats(chats.filter((c) => c.project_id === p.id), activeChat?.id, expanded);
                  return (
                    <Collapsible asChild key={p.id} open={open} onOpenChange={(next) => setCollapsed((s) => { const n = new Set(s); if (next) n.delete(p.id); else n.add(p.id); return n; })}>
                      <SidebarMenuItem>
                        <div className="flex items-center">
                          <CollapsibleTrigger asChild>
                            <SidebarMenuButton className="min-w-0 flex-1" tooltip={p.name}>
                              <ChevronDown className={`transition-transform ${open ? "" : "-rotate-90"}`} />
                              <span className="truncate">{p.name}</span>
                              <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">
                                {p.base_branch}{openTasks(p.id) ? ` · ${openTasks(p.id)} open` : ""}
                              </span>
                            </SidebarMenuButton>
                          </CollapsibleTrigger>
                          <Button variant="ghost" size="icon-sm" className="shrink-0 group-data-[collapsible=icon]:hidden" title="New chat" onClick={() => setNewChatFor(p.id)}>
                            <MessageSquarePlus />
                            <span className="sr-only">New chat</span>
                          </Button>
                        </div>
                        <CollapsibleContent>
                          <SidebarMenuSub>
                            {p.process === "scrum" && (
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton asChild isActive={route.page === "scrum" && route.id === p.id}>
                                  <a href={`#/scrum/${p.id}`}><Kanban /> <span>Backlog & PIs</span></a>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            )}
                            {p.project_wiki !== 0 && (
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton asChild isActive={route.page === "wiki" && route.id === p.id}>
                                  <a href={`#/wiki/${p.id}`}><BookOpen /> <span>Project wiki</span></a>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            )}
                            {dataFactoryOn(p) && (
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton asChild isActive={route.page === "data-factory" && route.id === p.id}>
                                  <a href={`#/data-factory/${p.id}`}><Database /> <span>Data factory</span></a>
                                </SidebarMenuSubButton>
                                <SidebarRuns projectId={p.id} activeRun={route.page === "data-factory" && route.id === p.id && route.tab === "runs" ? route.run : undefined} />
                              </SidebarMenuSubItem>
                            )}
                            {shown.map((c) => (
                              <SidebarMenuSubItem key={c.id}>
                                <SidebarMenuSubButton asChild isActive={activeChat?.id === c.id} title={c.title}>
                                  <a href={`#/chat/${c.id}`}>
                                    <span className="truncate">{c.title}</span>
                                    {!!c.active_tasks && <span className="ml-auto size-1.5 shrink-0 rounded-full bg-warm" />}
                                  </a>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            ))}
                            {hasMore && (
                              <SidebarMenuSubItem>
                                <button type="button" aria-expanded={expanded}
                                  className="w-full rounded-md px-2 py-1 text-left text-xs text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
                                  onClick={() => setExpandedChats((s) => { const n = new Set(s); if (expanded) n.delete(p.id); else n.add(p.id); return n; })}>
                                  {expanded ? "View less" : "View all"}
                                </button>
                              </SidebarMenuSubItem>
                            )}
                          </SidebarMenuSub>
                        </CollapsibleContent>
                      </SidebarMenuItem>
                    </Collapsible>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>Your AI team</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={route.page === "agents" || route.page === "teams"} tooltip="Agents & teams">
                    <a href="#/agents"><Bot /> <span>Agents & teams</span></a>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                {nav("providers", "Models & keys", KeyRound)}
                {nav("usage", "Spend & limits", BarChart3)}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>Settings</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {nav("documents", "Documents", BookOpen)}
                {nav("office-settings", "Office designer", Palette)}
                {nav("attachments", "Attachment handling", Paperclip)}
                {nav("projects", "Projects", FolderGit2)}
                {nav("settings", "Settings", Settings)}
                {nav("version", "Version", Info)}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <div className="flex items-center gap-1 px-1">
            <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
              <div className="truncate text-xs text-muted-foreground">{username}</div>
              {ver?.version && (
                <a className="block truncate text-[11px] text-muted-foreground no-underline hover:text-foreground" href="#/version" title={ver.commit ? `Version ${ver.version}, commit ${ver.commit}` : `Version ${ver.version}`}>
                  v{ver.version}{ver.commit ? ` · ${ver.commit}` : ""}
                </a>
              )}
            </div>
            <ThemeToggle />
            <Button variant="ghost" size="icon-sm" title="Sign out" onClick={onSignOut}>
              <LogOut />
              <span className="sr-only">Sign out</span>
            </Button>
          </div>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="h-svh overflow-hidden md:h-[calc(100svh-1rem)]">
        <div className="flex h-full min-h-0 flex-col">
          <ApprovalsBar />
          <BudgetBar />
          <StatusStrip />
          {demo && (
            <div className="flex shrink-0 items-center gap-2 border-b bg-warning/15 px-4 py-1.5 text-xs text-foreground">
              <b>Demo mode</b>
              <span>Scripted agents: no model calls, no real code changes, nothing is pushed. Start with <code className="font-mono">npm start</code> for real work.</span>
            </div>
          )}
          <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Spinner /></div>}>
          {route.page === "chat" && route.id ? <ChatPage key={route.id} chatId={route.id} tab={route.tab} projects={projects} onChanged={reload} />
            : route.page === "scrum" && route.id ? <ScrumPage key={`${route.id}-${route.tab}-${route.sprint}-${route.task}`} projectId={route.id} initial={{ tab: route.tab, sprint: route.sprint, task: route.task }} />
            : route.page === "data-factory" && route.id ? <DataFactoryPage projectId={route.id} tab={route.tab} run={route.run} />
            : route.page === "wiki" && route.id ? <ProjectWikiPage projectId={route.id} doc={route.doc} />
            : route.page === "tasks" ? <TasksBoard key={`${route.group}-${route.task}`} group={route.group} task={route.task} />
            : route.page === "office" ? <OfficePage />
            : route.page === "office-settings" ? <OfficeDesignerPage onChanged={reload} />
            : route.page === "documents" ? <DocumentsPage id={route.id} builtin={route.tab} />
            : route.page === "guides" || route.page === "models" ? <DocumentsPage builtin={route.page === "models" || route.tab === "models" ? "models" : "cycle"} />
            : route.page === "agents" || route.page === "teams" ? <AgentsPage key={route.page} tab={route.page === "teams" ? "teams" : "agents"} />
            : route.page === "providers" ? <ProvidersPage />
            : route.page === "projects" ? <ProjectsPage editId={route.id} openNew={route.id === undefined && location.hash.includes("new")} onChanged={reload} />
            : route.page === "usage" ? <UsagePage />
            : route.page === "attachments" ? <AttachmentsPage />
            : route.page === "settings" ? <SettingsPage onChanged={reload} />
            : route.page === "version" ? <VersionPage />
            : <HomePage projects={projects} username={username} onNewChat={newChat} />}
          </Suspense>
        </div>
      </SidebarInset>
      {newChatFor != null && (
        <Modal title="New chat" onClose={() => setNewChatFor(null)} footer={
          <>
            <Button variant="outline" onClick={() => setNewChatFor(null)}>Cancel</Button>
            <Button onClick={startChat}>Start chat</Button>
          </>
        }>
          <p className="text-sm">This chat starts without earlier messages. It still has this project's journal, the wiki index, and the task list. Messages stay in the chat they were written in.</p>
        </Modal>
      )}
    </SidebarProvider>
  );
}

function OfficePage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Office" purpose="Agents at desks are working on a task; everyone else is on a break somewhere. Click a person to see what they are doing." />
      <div className="min-h-0 flex-1"><Office /></div>
    </div>
  );
}
