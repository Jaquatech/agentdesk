import { ROOM_TYPES, isItemId, isRoomType } from "./catalog.ts";
import { isThemeId } from "./themes.ts";
import type { Config, ItemId, LogoConfig, RoomConfig, RoomSize, TeamInfo } from "./types.ts";

export const MAX_ROOMS = 24;
const MAX_LAYOUT_CHARS = 20_000;

type FeatureKey = "rooms" | "plants" | "coffee" | "sofa" | "table" | "arcade" | "slots" | "taps" | "decor";

/** The switches of the old office settings (keys `office_<key>`). They still feed the layout until a layout is saved. */
export const FEATURE_LABELS: { key: FeatureKey; label: string; hint: string }[] = [
  { key: "rooms", label: "Team rooms", hint: "Each team gets its own glass room" },
  { key: "plants", label: "Plants", hint: "Plants in the corners and in the lounge" },
  { key: "coffee", label: "Coffee corner", hint: "A counter with a coffee machine on the back wall" },
  { key: "sofa", label: "Sofa and TV", hint: "Sofa, ball chair, beanbags and a TV in the lounge" },
  { key: "table", label: "Coffee table", hint: "A low table in the lounge" },
  { key: "arcade", label: "Arcade cabinet", hint: "A game cabinet that idle agents play" },
  { key: "slots", label: "Slot machine", hint: "Part of the arcade corner: with it off, the lounge has no cabinet" },
  { key: "taps", label: "Beer and kombucha", hint: "A tap that idle agents pour from" },
  { key: "decor", label: "Decorations", hint: "A rug in the lounge" },
];

/** Lounge item -> the old switch that owns it. Items without an entry are always there. */
const LOUNGE_SWITCH: Partial<Record<ItemId, FeatureKey[]>> = {
  rug: ["decor"], sofa: ["sofa"], ballchair: ["sofa"], beanbag: ["sofa"], tv: ["sofa"], table: ["table"],
  coffee: ["coffee"], taps: ["taps"], bigplant: ["plants"],
  // the arcade cabinet is the one item for both switches: turning either off removes it
  arcade: ["arcade", "slots"],
};

const SIZES: readonly RoomSize[] = ["small", "normal", "large"];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** One room from saved JSON, or null when its type is unknown. Unknown items and sizes are dropped. */
function cleanRoom(raw: unknown): RoomConfig | null {
  if (!isRecord(raw) || !isRoomType(raw.type)) return null;
  const room: RoomConfig = { type: raw.type };
  if (typeof raw.id === "string" && raw.id) room.id = raw.id;
  if (typeof raw.name === "string" && raw.name) room.name = raw.name;
  if (typeof raw.team === "number" || (typeof raw.team === "string" && raw.team)) room.team = raw.team;
  if (typeof raw.size === "string" && (SIZES as readonly string[]).includes(raw.size)) room.size = raw.size as RoomSize;
  if (Array.isArray(raw.items)) room.items = raw.items.filter(isItemId);
  return room;
}

function savedRooms(text: string | undefined): RoomConfig[] | null {
  if (!text || text.length > MAX_LAYOUT_CHARS) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return null; }
  if (!isRecord(parsed) || !Array.isArray(parsed.rooms)) return null;
  const rooms = parsed.rooms.map(cleanRoom).filter((r): r is RoomConfig => r !== null).slice(0, MAX_ROOMS);
  return rooms.length ? rooms : null;
}

function legacyRooms(settings: Record<string, string>, teams: TeamInfo[]): RoomConfig[] {
  const on = (k: FeatureKey) => settings[`office_${k}`] !== "false";
  const rooms: RoomConfig[] = [{ id: "lobby", type: "lobby", name: "Lobby" }];
  if (on("rooms")) {
    for (const t of teams) if (t.members.length > 0) rooms.push({ id: `team-${t.id}`, type: "team", name: t.name, team: t.id });
  }
  const items = ROOM_TYPES.lounge.items.filter((id) => (LOUNGE_SWITCH[id] ?? []).every(on));
  rooms.push({ id: "lounge", type: "lounge", name: "Lounge", items: [...items] });
  rooms.push({ id: "kitchen", type: "kitchen", name: "Kitchen" });
  return rooms;
}

/** The wall sign's logo from the settings: the colour, and the uploaded picture when it is a `data:image/` URL. */
export function logoFromSettings(settings: Record<string, string>): LogoConfig {
  const logo: LogoConfig = {};
  if (settings.logo_color) logo.color = settings.logo_color;
  if (/^data:image\/(png|jpeg|webp|svg\+xml)[;,]/.test(settings.logo_image ?? "")) logo.image = settings.logo_image;
  return logo;
}

/** The office config: the saved layout when there is a valid one, otherwise built from the old switches. */
export function layoutFromSettings(settings: Record<string, string>, teams: TeamInfo[]): Config {
  const style = settings.office_style ?? "";
  return {
    theme: isThemeId(style) ? style : "nordic",
    company: settings.company_name || "AgentDesk",
    logo: logoFromSettings(settings),
    mascot: settings.office_mascot !== "false",
    rooms: savedRooms(settings.office_layout) ?? legacyRooms(settings, teams),
  };
}
