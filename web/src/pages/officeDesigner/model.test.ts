import { describe, expect, it } from "vitest";
import { ROOM_TYPES } from "../../office/catalog.ts";
import { addRoom, initialRooms, layoutJson, moveDown, moveUp, removeRoom, toggleItem, type DesignRoom } from "./model.ts";

const lobby: DesignRoom = { id: "lobby", type: "lobby", name: "Lobby" };
const kitchen: DesignRoom = { id: "kitchen", type: "kitchen", name: "Kitchen" };

describe("addRoom", () => {
  it("appends a room named after its type with its own id", () => {
    const rooms = addRoom([lobby], "spa");
    expect(rooms).toHaveLength(2);
    expect(rooms[1]).toMatchObject({ type: "spa", name: "Spa" });
    expect(rooms[1].id).not.toBe("lobby");
  });
  it("numbers a second one and keeps ids unique", () => {
    const rooms = addRoom(addRoom([lobby], "spa"), "spa");
    expect(rooms[2].name).toBe("Spa 2");
    expect(new Set(rooms.map((r) => r.id)).size).toBe(3);
  });
  it("adds no lobby and no room past 24", () => {
    expect(addRoom([lobby], "lobby")).toHaveLength(1);
    let rooms = [lobby];
    for (let i = 0; i < 30; i++) rooms = addRoom(rooms, "garden");
    expect(rooms).toHaveLength(24);
  });
});

describe("order", () => {
  const rooms = [lobby, kitchen, { id: "spa", type: "spa" as const, name: "Spa" }];
  it("never moves past the lobby", () => {
    expect(moveUp(rooms, 1)).toBe(rooms);
    expect(moveUp(rooms, 0)).toBe(rooms);
    expect(moveDown(rooms, 0)).toBe(rooms);
  });
  it("swaps other rooms", () => {
    expect(moveUp(rooms, 2).map((r) => r.id)).toEqual(["lobby", "spa", "kitchen"]);
    expect(moveDown(rooms, 1).map((r) => r.id)).toEqual(["lobby", "spa", "kitchen"]);
    expect(moveDown(rooms, 2)).toBe(rooms);
  });
  it("the lobby cannot be removed", () => {
    expect(removeRoom(rooms, "lobby")).toHaveLength(3);
    expect(removeRoom(rooms, "spa").map((r) => r.id)).toEqual(["lobby", "kitchen"]);
  });
});

describe("toggleItem", () => {
  const spa: DesignRoom = { id: "spa", type: "spa", name: "Spa" };
  it("starts from the defaults of the type when items is unset", () => {
    const off = toggleItem(spa, "sauna");
    expect(off.items).toEqual(ROOM_TYPES.spa.items.filter((i) => i !== "sauna"));
    const on = toggleItem(off, "sauna");
    expect(on.items).toContain("sauna");
    expect(toggleItem(spa, "plant").items).toEqual([...ROOM_TYPES.spa.items, "plant"]);
  });
  it("ignores an unknown item", () => {
    expect(toggleItem(spa, "castle")).toBe(spa);
  });
});

describe("initialRooms and layoutJson", () => {
  it("builds from the old switches and keeps the lobby first", () => {
    const rooms = initialRooms({}, [{ id: 2, name: "Alpha", members: [1] }]);
    expect(rooms[0].type).toBe("lobby");
    expect(rooms.find((r) => r.type === "team")).toMatchObject({ name: "Alpha", team: 2 });
  });
  it("writes a layout the server accepts in shape", () => {
    const parsed = JSON.parse(layoutJson([lobby, { ...kitchen, size: "large", items: ["fridge"] }]));
    expect(parsed.rooms[1]).toEqual({ id: "kitchen", type: "kitchen", name: "Kitchen", size: "large", items: ["fridge"] });
  });
});
