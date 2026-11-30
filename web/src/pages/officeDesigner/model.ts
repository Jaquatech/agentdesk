import { ITEMS, ROOM_TYPES, isItemId } from "../../office/catalog.ts";
import { layoutFromSettings } from "../../office/settings.ts";
import type { ItemId, RoomSize, RoomType, TeamInfo } from "../../office/types.ts";

/** A room as the designer edits it: id and name always set. This is the shape stored in `office_layout`. */
export interface DesignRoom {
  id: string;
  type: RoomType;
  name: string;
  team?: number;
  size?: RoomSize;
  items?: ItemId[];
}

export const ROOM_ORDER = Object.keys(ROOM_TYPES) as RoomType[];
/** The lobby is the entrance: one, first, never removed. */
export const ADDABLE: RoomType[] = ROOM_ORDER.filter((t) => t !== "lobby");
export const SIZES: { key: RoomSize; label: string }[] = [{ key: "small", label: "Small" }, { key: "normal", label: "Normal" }, { key: "large", label: "Large" }];
export const NO_FOOD: RoomType[] = ["spa", "pool", "gym"];
export const MAX_ROOMS = 24;

/** Rooms for the designer: the saved layout, or what the old switches and the teams give. */
export function initialRooms(settings: Record<string, string>, teams: TeamInfo[]): DesignRoom[] {
  const seen = new Set<string>();
  const rooms = layoutFromSettings(settings, teams).rooms.map((r, i): DesignRoom => {
    let id = r.id || `${r.type}-${i + 1}`;
    while (seen.has(id)) id += "-x";
    seen.add(id);
    const room: DesignRoom = { id, type: r.type, name: (r.name || ROOM_TYPES[r.type].label).slice(0, 40) };
    const team = Number(r.team);
    if (r.team !== undefined && Number.isFinite(team)) room.team = team;
    if (r.size) room.size = r.size;
    if (r.items) room.items = r.items;
    return room;
  });
  // the lobby comes first, and there is one
  const lobby = rooms.find((r) => r.type === "lobby") ?? { id: "lobby", type: "lobby" as const, name: "Lobby" };
  return [lobby, ...rooms.filter((r) => r !== lobby)];
}

/** Appends a room of the type, named after it ("Spa", then "Spa 2") with an id nothing else has. */
export function addRoom(rooms: DesignRoom[], type: RoomType): DesignRoom[] {
  if (rooms.length >= MAX_ROOMS || type === "lobby") return rooms;
  const base = ROOM_TYPES[type].label;
  const names = new Set(rooms.map((r) => r.name));
  let n = 1;
  while (names.has(n === 1 ? base : `${base} ${n}`)) n++;
  const ids = new Set(rooms.map((r) => r.id));
  let k = 1;
  while (ids.has(k === 1 ? type : `${type}-${k}`)) k++;
  return [...rooms, { id: k === 1 ? type : `${type}-${k}`, type, name: n === 1 ? base : `${base} ${n}` }];
}

export function removeRoom(rooms: DesignRoom[], id: string): DesignRoom[] {
  return rooms.filter((r) => r.id !== id || r.type === "lobby");
}

export function updateRoom(rooms: DesignRoom[], id: string, patch: Partial<Omit<DesignRoom, "id" | "type">>): DesignRoom[] {
  return rooms.map((r) => (r.id === id ? { ...r, ...patch } : r));
}

function swap(rooms: DesignRoom[], a: number, b: number): DesignRoom[] {
  if (a < 0 || b < 0 || a >= rooms.length || b >= rooms.length) return rooms;
  if (rooms[a].type === "lobby" || rooms[b].type === "lobby") return rooms;
  const next = [...rooms];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

/** Moves the room at `index` one place up. The lobby neither moves nor gets passed. */
export function moveUp(rooms: DesignRoom[], index: number): DesignRoom[] {
  return swap(rooms, index, index - 1);
}

export function moveDown(rooms: DesignRoom[], index: number): DesignRoom[] {
  return swap(rooms, index, index + 1);
}

/** The items a room has now: its own list, or the defaults of its type. */
export function roomItems(room: Pick<DesignRoom, "type" | "items">): ItemId[] {
  return room.items ?? [...ROOM_TYPES[room.type].items];
}

/** Every item the checklist offers for the type, once each. */
export function itemChoices(type: RoomType): ItemId[] {
  return [...new Set([...ROOM_TYPES[type].items, ...ROOM_TYPES[type].optional])].filter((i) => !ITEMS[i].decorOnly);
}

/** Adds or removes one item. An unset list starts from the type's defaults. */
export function toggleItem(room: DesignRoom, item: string): DesignRoom {
  if (!isItemId(item)) return room;
  const items = roomItems(room);
  return { ...room, items: items.includes(item) ? items.filter((i) => i !== item) : [...items, item] };
}

/** One line under the room name in the list. */
export function roomSummary(room: DesignRoom, teamName?: string): string {
  if (room.type === "team") return teamName ? `Desks for ${teamName}` : "Desks for any agent without a team room";
  if (room.type === "lobby") return "Entrance and reception";
  const n = roomItems(room).length;
  return `${room.size ?? "normal"} · ${n} ${n === 1 ? "item" : "items"}`;
}

/** The JSON stored in `office_layout`: only what differs from the defaults is kept. */
export function layoutJson(rooms: DesignRoom[]): string {
  return JSON.stringify({ rooms: rooms.map((r) => {
    const out: DesignRoom = { id: r.id, type: r.type, name: r.name.trim() || ROOM_TYPES[r.type].label };
    if (r.type === "team" && r.team !== undefined) out.team = r.team;
    if (r.type !== "team") {
      if (r.size && r.size !== "normal") out.size = r.size;
      if (r.items) out.items = r.items;
    }
    return out;
  }) }, null, 2);
}
