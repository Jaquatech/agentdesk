import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../src/index.ts";
import { projectWikiContext } from "../src/documents.ts";

describe("GET /api/projects/:id/wiki-index", () => {
  let data: string, ctx: Awaited<ReturnType<typeof buildApp>>, cookie: string;

  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-wikiindex-"));
    ctx = await buildApp({ dataDir: data });
    const setup = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    cookie = String(setup.headers["set-cookie"]).split(";")[0];
  });
  afterEach(async () => {
    await ctx.app.close();
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  const get = (url: string) => ctx.app.inject({ method: "GET", url, headers: { cookie, host: "localhost" } });

  it("reports the size of the index agents get, the page count and the newest change", async () => {
    const created = await ctx.app.inject({ method: "POST", url: "/api/projects", headers: { cookie, host: "localhost" }, payload: { name: "demo", source: "local", path: data } });
    const id = (created.json() as { id: number }).id;
    const r = await get(`/api/projects/${id}/wiki-index`);
    expect(r.statusCode).toBe(200);
    const body = r.json() as { chars: number; pages: number; updated_at: string | null };
    const rows = (ctx.db.prepare("SELECT COUNT(*) AS n FROM documents WHERE project_id = ?").get(id) as { n: number }).n;
    expect(body.chars).toBeGreaterThan(0);
    expect(body.chars).toBe(projectWikiContext(ctx.db, id).length);
    expect(body.pages).toBe(rows);
    expect(body.pages).toBeGreaterThan(0);
    expect(body.updated_at).toBeTruthy();
  });

  it("answers 404 for an unknown project", async () => {
    expect((await get("/api/projects/9999/wiki-index")).statusCode).toBe(404);
  });
});
