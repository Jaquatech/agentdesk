import { describe, expect, it } from "vitest";
import { ROOM_TYPES } from "./catalog.ts";
import { buildLayout, edgeBetween } from "./layout.ts";
import type { LayoutAgent } from "./layout.ts";
import { findPath } from "./path.ts";
import { THEME_IDS } from "./themes.ts";
import type { Config, Layout, RoomConfig, RoomType } from "./types.ts";

const ALL_TYPES: RoomType[] = ["lounge", "kitchen", "garden", "spa", "pool", "gym"];

/** Every room type once, plus one team room per team, so every default item list is exercised. */
function configFor(theme: string, teams: number): Config {
  const rooms: RoomConfig[] = [{ id: "lobby", type: "lobby", name: "Lobby" }];
  for (let t = 1; t <= teams; t++) rooms.push({ id: `t${t}`, type: "team", name: `Team ${t}`, team: t });
  for (const type of ALL_TYPES) rooms.push({ id: type, type, name: ROOM_TYPES[type].label });
  return { theme, company: "AgentDesk", logo: { glyph: "bolt" }, mascot: true, rooms };
}

/** Roughly a third of the agents have a team without a room: they land in the hot desks. */
function agentsFor(n: number, teams: number): LayoutAgent[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    role: i % 5 === 0 ? "planner" : i % 5 === 4 ? "reviewer" : "worker",
    team: i % 3 === 2 ? 99 : (i % teams) + 1,
  }));
}

function lobbyStart(L: Layout): [number, number] {
  const lobby = L.rooms[0];
  return [lobby.x + 1 + 0.5, lobby.y + lobby.d - 1 + 0.5];
}

describe("buildLayout", () => {
  for (const theme of THEME_IDS) for (const teams of [1, 4]) for (const n of [1, 3, 11, 30]) {
    it(`${theme}, ${teams} team(s), ${n} agent(s): everything is reachable and placed`, () => {
      const agents = agentsFor(n, teams);
      const L = buildLayout(configFor(theme, teams), agents);
      expect(L.rooms[0].type).toBe("lobby");
      const [sx, sy] = lobbyStart(L);

      // every desk and every spot can be reached from the lobby
      const unreachableDesks = L.desks.filter((d) => !findPath(L, sx, sy, d.x, d.y));
      expect(unreachableDesks).toEqual([]);
      const unreachableSpots = L.spots.filter((s) => !findPath(L, sx, sy, s.x, s.y)).map((s) => s.key);
      expect(unreachableSpots).toEqual([]);

      // every agent has a desk
      for (const a of agents) expect(L.desks.some((d) => d.agentId === a.id)).toBe(true);

      // no table has more than 4 desks
      for (const table of L.items.filter((i) => i.id === "table")) {
        const around = L.desks.filter((d) => d.room === table.room && d.x >= table.x && d.x < table.x + 2 && Math.abs(d.y - table.y) === 1);
        expect(around.length).toBeLessThanOrEqual(4);
      }

      // every default item of every room type is placed
      const missing: string[] = [];
      for (const r of L.rooms) {
        const want = ROOM_TYPES[r.type].items;
        const got = L.items.filter((i) => i.room === r.id).map((i) => i.id);
        for (const id of new Set(want)) {
          const need = want.filter((x) => x === id).length, have = got.filter((x) => x === id).length;
          if (have < need) missing.push(`${r.type}:${id} ${have}/${need}`);
        }
      }
      expect(missing).toEqual([]);
    });
  }

  it("a lobby is added when the config has none, and it comes first", () => {
    const L = buildLayout({ theme: "nordic", rooms: [{ type: "kitchen" }, { type: "lounge" }] });
    expect(L.rooms[0].type).toBe("lobby");
    expect(L.rooms.map((r) => r.type).sort()).toEqual(["kitchen", "lobby", "lounge"]);
  });

  it("agents without a team room get a hot desk room", () => {
    const L = buildLayout(configFor("nordic", 1), agentsFor(6, 1));
    expect(L.rooms.some((r) => r.id === "hot" && r.name === "Hot desks")).toBe(true);
  });

  it("walks never cross walls or furniture", () => {
    const L = buildLayout(configFor("nordic", 2), agentsFor(11, 2));
    const [sx, sy] = lobbyStart(L);
    for (const s of L.spots.slice(0, 40)) {
      const path = findPath(L, sx, sy, s.x, s.y);
      expect(path).not.toBeNull();
      let px = Math.floor(sx), py = Math.floor(sy);
      for (const [cx, cy] of path ?? []) {
        const x = Math.floor(cx), y = Math.floor(cy);
        expect(edgeBetween(L, px, py, x, y)).toBe(false);
        if (x !== s.x || y !== s.y) {
          expect(L.blocked[y * L.W + x]).toBe(0);
          expect(L.seatOnly[y * L.W + x]).toBe(0);
        }
        px = x; py = y;
      }
    }
  });
});
