import { describe, expect, it } from "vitest";
import { ROOM_TYPES } from "./catalog.ts";
import { layoutFromSettings, logoFromSettings } from "./settings.ts";
import type { RoomConfig } from "./types.ts";

const teams = [
  { id: 1, name: "Product", members: [1, 2] },
  { id: 2, name: "Empty", members: [] },
  { id: 3, name: "Platform", members: [3] },
];

const types = (rooms: RoomConfig[]) => rooms.map((r) => r.type);

describe("logoFromSettings", () => {
  const png = "data:image/png;base64,AAAA";
  it("carries the colour and an uploaded picture to the wall sign", () => {
    expect(logoFromSettings({ logo_color: "#3f7fd0", logo_image: png })).toEqual({ color: "#3f7fd0", image: png });
    expect(layoutFromSettings({ logo_image: png }, []).logo).toEqual({ image: png });
  });
  it("ignores an empty value or anything that is not an image data URL", () => {
    expect(logoFromSettings({ logo_image: "" })).toEqual({});
    expect(logoFromSettings({ logo_image: "https://example.com/x.png" })).toEqual({});
    expect(logoFromSettings({ logo_image: "data:text/html,<b>x</b>" })).toEqual({});
  });
});

describe("layoutFromSettings", () => {
  it("empty settings: lobby, one room per team with members, lounge with every item, kitchen", () => {
    const c = layoutFromSettings({}, teams);
    expect(types(c.rooms)).toEqual(["lobby", "team", "team", "lounge", "kitchen"]);
    expect(c.rooms.filter((r) => r.type === "team").map((r) => r.team)).toEqual([1, 3]);
    expect(c.rooms.find((r) => r.type === "lounge")?.items).toEqual([...ROOM_TYPES.lounge.items]);
    expect(c.theme).toBe("nordic");
    expect(c.company).toBe("AgentDesk");
    expect(c.mascot).toBe(true);
  });

  it("without teams the office has no team rooms", () => {
    expect(types(layoutFromSettings({}, []).rooms)).toEqual(["lobby", "lounge", "kitchen"]);
  });

  it("office_rooms false drops the team rooms", () => {
    expect(types(layoutFromSettings({ office_rooms: "false" }, teams).rooms)).toEqual(["lobby", "lounge", "kitchen"]);
  });

  it("office_arcade false removes the arcade from the lounge", () => {
    const lounge = layoutFromSettings({ office_arcade: "false" }, teams).rooms.find((r) => r.type === "lounge");
    expect(lounge?.items).not.toContain("arcade");
    expect(lounge?.items).toContain("sofa");
  });

  it("each old switch removes its own lounge items", () => {
    const items = (key: string) => layoutFromSettings({ [key]: "false" }, []).rooms.find((r) => r.type === "lounge")?.items ?? [];
    expect(items("office_slots")).not.toContain("arcade");
    expect(items("office_sofa")).not.toContain("sofa");
    expect(items("office_table")).not.toContain("table");
    expect(items("office_taps")).not.toContain("taps");
    expect(items("office_coffee")).not.toContain("coffee");
    expect(items("office_plants")).not.toContain("bigplant");
    expect(items("office_decor")).not.toContain("rug");
  });

  it("takes theme, company, logo colour and mascot from the settings", () => {
    const c = layoutFromSettings({ office_style: "rocket", company_name: "Acme", logo_color: "#112233", office_mascot: "false" }, []);
    expect(c).toMatchObject({ theme: "rocket", company: "Acme", logo: { color: "#112233" }, mascot: false });
  });

  it("an unknown style is nordic", () => {
    expect(layoutFromSettings({ office_style: "cozy" }, []).theme).toBe("nordic");
  });

  it("a valid office_layout is used as is", () => {
    const rooms: RoomConfig[] = [
      { id: "lobby", type: "lobby", name: "Front" },
      { id: "t1", type: "team", name: "Builders", team: 7 },
      { id: "sp", type: "spa", name: "Sauna", size: "large", items: ["jacuzzi", "sauna"] },
    ];
    const c = layoutFromSettings({ office_layout: JSON.stringify({ rooms }), office_arcade: "false" }, teams);
    expect(c.rooms).toEqual(rooms);
  });

  it("drops a room with an unknown type", () => {
    const layout = { rooms: [{ id: "lobby", type: "lobby" }, { id: "c", type: "castle" }, { id: "k", type: "kitchen" }] };
    expect(types(layoutFromSettings({ office_layout: JSON.stringify(layout) }, []).rooms)).toEqual(["lobby", "kitchen"]);
  });

  it("keeps at most 24 rooms", () => {
    const rooms = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, type: "lounge" }));
    const c = layoutFromSettings({ office_layout: JSON.stringify({ rooms }) }, []);
    expect(c.rooms).toHaveLength(24);
    expect(c.rooms[23].id).toBe("r23");
  });

  it("ignores unknown items and falls back to the old keys when nothing usable is saved", () => {
    const withItems = layoutFromSettings({ office_layout: JSON.stringify({ rooms: [{ type: "lounge", items: ["sofa", "dragon"] }] }) }, []);
    expect(withItems.rooms[0].items).toEqual(["sofa"]);
    for (const bad of ["not json", "{}", '{"rooms":[]}', '{"rooms":[{"type":"castle"}]}', "[]"]) {
      expect(types(layoutFromSettings({ office_layout: bad }, []).rooms)).toEqual(["lobby", "lounge", "kitchen"]);
    }
  });
});
