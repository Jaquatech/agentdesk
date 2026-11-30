import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../src/index.ts";
import { validOfficeLayout } from "../src/officeLayout.ts";

const room = (over: Record<string, unknown> = {}) => ({ id: "lobby", type: "lobby", name: "Lobby", ...over });
const layout = (rooms: unknown[]) => JSON.stringify({ rooms });

describe("validOfficeLayout", () => {
  it("accepts rooms with optional team, size and items", () => {
    expect(validOfficeLayout(layout([room(), room({ id: "t1", type: "team", name: "Alpha", team: 3, size: "large", items: ["plant"] })]))).toBe(true);
  });
  it("rejects junk", () => {
    expect(validOfficeLayout("nope")).toBe(false);
    expect(validOfficeLayout("[]")).toBe(false);
    expect(validOfficeLayout(layout([room({ type: "castle" })]))).toBe(false);
    expect(validOfficeLayout(layout([room({ name: "x".repeat(41) })]))).toBe(false);
    expect(validOfficeLayout(layout([room({ size: "huge" })]))).toBe(false);
    expect(validOfficeLayout(layout([room({ team: "3" })]))).toBe(false);
    expect(validOfficeLayout(layout([room({ items: Array(21).fill("plant") })]))).toBe(false);
    expect(validOfficeLayout(layout([room({ items: ["x".repeat(21)] })]))).toBe(false);
  });
});

describe("PUT /api/settings office_layout", () => {
  let data: string, ctx: Awaited<ReturnType<typeof buildApp>>, cookie: string;
  beforeEach(async () => {
    data = mkdtempSync(join(tmpdir(), "ad-office-"));
    ctx = await buildApp({ dataDir: data });
    const setup = await ctx.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: "localhost" }, payload: { username: "jan", password: "password123" } });
    cookie = String(setup.headers["set-cookie"]).split(";")[0];
  });
  afterEach(async () => {
    await ctx.app.close();
    rmSync(data, { recursive: true, force: true });
  });
  const put = (payload: Record<string, string>) => ctx.app.inject({ method: "PUT", url: "/api/settings", payload, headers: { cookie, host: "localhost" } });
  const read = async () => (await ctx.app.inject({ method: "GET", url: "/api/settings", headers: { cookie, host: "localhost" } })).json() as Record<string, string>;

  it("stores a valid layout and returns it", async () => {
    const text = layout([room(), room({ id: "spa", type: "spa", name: "Spa" })]);
    const res = await put({ office_layout: text });
    expect(res.statusCode).toBe(200);
    expect((await read()).office_layout).toBe(text);
  });

  it("refuses 25 rooms, an unknown type and a long text, and stores nothing", async () => {
    const rooms = Array.from({ length: 25 }, (_, i) => room({ id: `r${i}`, type: "lounge", name: `R${i}` }));
    for (const bad of [layout(rooms), layout([room({ type: "castle" })]), "x".repeat(20_001)]) {
      const res = await put({ office_layout: bad, company_name: "Changed" });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: "Office layout is not valid" });
    }
    const s = await read();
    expect(s.office_layout).toBe("");
    expect(s.company_name).not.toBe("Changed");
  });

  it("stores the mascot switch", async () => {
    expect((await read()).office_mascot).toBe("true");
    await put({ office_mascot: "false" });
    expect((await read()).office_mascot).toBe("false");
  });
});
