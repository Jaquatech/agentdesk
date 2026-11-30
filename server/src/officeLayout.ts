/** Checks the `office_layout` setting before it is stored. The office engine drops what it does not know; this keeps junk out of the database. */

const ROOM_TYPES = ["lobby", "team", "lounge", "kitchen", "garden", "spa", "pool", "gym"];
const SIZES = ["small", "normal", "large"];
export const MAX_LAYOUT_CHARS = 20_000;
export const MAX_LAYOUT_ROOMS = 24;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function shortText(v: unknown): v is string {
  return typeof v === "string" && v.length <= 40;
}

function validRoom(room: unknown): boolean {
  if (!isRecord(room)) return false;
  if (!shortText(room.id) || !shortText(room.name)) return false;
  if (typeof room.type !== "string" || !ROOM_TYPES.includes(room.type)) return false;
  if (room.team !== undefined && (typeof room.team !== "number" || !Number.isFinite(room.team))) return false;
  if (room.size !== undefined && (typeof room.size !== "string" || !SIZES.includes(room.size))) return false;
  if (room.items !== undefined) {
    if (!Array.isArray(room.items) || room.items.length > 20) return false;
    if (!room.items.every((i) => typeof i === "string" && i.length <= 20)) return false;
  }
  return true;
}

/** True when the text is JSON of the form `{ rooms: [...] }` with at most 24 valid rooms. */
export function validOfficeLayout(text: string): boolean {
  if (text.length > MAX_LAYOUT_CHARS) return false;
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return false; }
  if (!isRecord(parsed) || !Array.isArray(parsed.rooms)) return false;
  return parsed.rooms.length <= MAX_LAYOUT_ROOMS && parsed.rooms.every(validRoom);
}
