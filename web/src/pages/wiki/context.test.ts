import { describe, expect, it } from "vitest";
import type { Doc } from "../../components/documents/model.ts";
import { contextFor, DECISIONS_EMPTY, GENERAL_NOTE } from "./context.ts";

const base: Doc = {
  id: 1, title: "Page", kind: "project", project_id: 3, project_name: "P", builtin: null, section: "", slot: "",
  task_id: null, sprint_id: null, updated_at: "2026-01-01 10:00:00", created_at: "2026-01-01 10:00:00", body: "",
};

describe("contextFor", () => {
  it("links release notes to their sprint", () => {
    const lines = contextFor({ ...base, section: "releases", title: "Sprint 2: Landing", sprint_id: 9 });
    expect(lines).toEqual([{ text: "Linked:", links: [{ label: "Sprint 2 on the board", href: "#/scrum/3?tab=releases&sprint=9" }] }]);
  });
  it("links a task page to the task", () => {
    const lines = contextFor({ ...base, section: "tasks", task_id: 7 });
    expect(lines).toEqual([{ text: "Linked:", links: [{ label: "the task in Running tasks", href: "#/tasks?task=7" }] }]);
  });
  it("names the pages that link here, and skips it when there are none", () => {
    const lines = contextFor({ ...base, backlinks: [{ id: 5, title: "Setup" }, { id: 6, title: "Roadmap" }] });
    expect(lines[0].text).toBe("Linked from:");
    expect(lines[0].links?.map((l) => l.label)).toEqual(["Setup", "Roadmap"]);
    expect(contextFor({ ...base, backlinks: [] })).toEqual([]);
  });
  it("explains an empty Decisions section", () => {
    expect(contextFor(base, { decisionsEmpty: true }).map((l) => l.text)).toEqual([DECISIONS_EMPTY]);
    expect(contextFor(base)).toEqual([]);
  });
  it("says a General guide is read-only for agents and points to the projects", () => {
    const lines = contextFor({ ...base, kind: "generic", project_id: null, builtin: "guidelines" });
    expect(lines[0].text).toBe(GENERAL_NOTE);
    expect(lines[1].links?.[0].label).toBe("Project pages are under each project");
  });
});
