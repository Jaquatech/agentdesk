import type { ActivityDef, ItemDef, ItemId, PersonState, RoomType, RoomTypeDef, Tag } from "./types.ts";

const CSC = ["chill", "coffee", "lunch"] as const;
const LC = ["lunch", "coffee"] as const;

/** Footprint w×d in tiles; block = cannot walk through; seats = tiles (relative) an agent can use, with pose and tags. */
export const ITEMS: Record<ItemId, ItemDef> = {
  plant:      { label: "Plant", w: 1, d: 1, block: true, wall: "corner" },
  bigplant:   { label: "Big plant", w: 1, d: 1, block: true, wall: "corner" },
  sofa:       { label: "Sofa", w: 2, d: 1, block: true, wall: "back", seats: [[0, 0, "sit", CSC], [1, 0, "sit", CSC]] },
  ballchair:  { label: "Ball chair", w: 1, d: 1, block: true, wall: "back", seats: [[0, 0, "sit", ["chill", "coffee"]]] },
  beanbag:    { label: "Beanbags", w: 1, d: 1, block: true, seats: [[0, 0, "sit-low", ["chill", "coffee"]]] },
  coffee:     { label: "Coffee machine", w: 2, d: 1, block: true, wall: "back", use: [[0, 1, "stand", ["get-coffee"]], [1, 1, "stand", ["get-coffee"]]] },
  arcade:     { label: "Arcade cabinet", w: 1, d: 1, block: true, wall: "back", use: [[0, 1, "stand", ["play"]]] },
  taps:       { label: "Beer & kombucha", w: 2, d: 1, block: true, wall: "back", use: [[0, 1, "stand", ["get-drink"]]] },
  tv:         { label: "TV wall", w: 2, d: 1, block: true, wall: "back" },
  table:      { label: "Coffee table", w: 1, d: 1, block: true },
  shelf:      { label: "Bookshelf", w: 2, d: 1, block: true, wall: "back" },
  rug:        { label: "Rug", w: 3, d: 2, block: false, flat: true },
  reception:  { label: "Reception desk", w: 2, d: 1, block: true },
  dining:     { label: "Dining table", w: 3, d: 1, block: true, seats: [[0, -1, "sit", LC, "S"], [1, -1, "sit", LC, "S"], [2, -1, "sit", LC, "S"], [0, 1, "sit", LC, "N"], [1, 1, "sit", LC, "N"], [2, 1, "sit", LC, "N"]] },
  fridge:     { label: "Fridge & counter", w: 2, d: 1, block: true, wall: "back", use: [[0, 1, "stand", ["get-food"]], [1, 1, "stand", ["get-food"]]] },
  tree:       { label: "Tree", w: 1, d: 1, block: true, wall: "corner" },
  yoga:       { label: "Yoga mats", w: 1, d: 2, block: false, flat: true, seats: [[0, 0, "yoga", ["exercise"]]] },
  bench:      { label: "Garden bench", w: 2, d: 1, block: true, seats: [[0, 0, "sit", CSC], [1, 0, "sit", CSC]] },
  picnic:     { label: "Picnic table", w: 2, d: 1, block: true, seats: [[0, -1, "sit", LC, "S"], [1, 1, "sit", LC, "N"]] },
  flowers:    { label: "Flower bed", w: 2, d: 1, block: true, wall: "any" },
  pond:       { label: "Koi pond", w: 2, d: 2, block: true },
  hammock:    { label: "Hammock", w: 2, d: 1, block: true, seats: [[0, 0, "lie", ["chill"]]] },
  jacuzzi:    { label: "Jacuzzi", w: 3, d: 3, block: true, seats: [[0, 0, "soak", ["spa"]], [2, 0, "soak", ["spa"]], [0, 2, "soak", ["spa"]], [2, 2, "soak", ["spa"]]] },
  sauna:      { label: "Sauna", w: 3, d: 2, block: true, wall: "back", seats: [[1, 1, "hidden", ["spa"]]] },
  lounger:    { label: "Sun lounger", w: 1, d: 2, block: true, seats: [[0, 0, "lie", ["spa", "chill"]]] },
  towels:     { label: "Towel shelf", w: 1, d: 1, block: true, wall: "back" },
  pool:       { label: "Pool", w: 5, d: 3, block: true, flat: true, seats: [[1, 0, "swim", ["swim"]], [3, 0, "swim", ["swim"]], [2, 2, "swim", ["swim"]], [4, 1, "swim", ["swim"]]] },
  flamingo:   { label: "Pool float", w: 0, d: 0, block: false, decorOnly: true },
  umbrella:   { label: "Parasol", w: 1, d: 1, block: true },
  treadmill:  { label: "Treadmill", w: 1, d: 2, block: true, wall: "back", seats: [[0, 0, "run", ["exercise"]]] },
  benchpress: { label: "Bench press", w: 1, d: 2, block: true, seats: [[0, 0, "lift", ["exercise"]]] },
  bike:       { label: "Spin bike", w: 1, d: 1, block: true, seats: [[0, 0, "cycle", ["exercise"]]] },
  punchbag:   { label: "Punching bag", w: 1, d: 1, block: true, use: [[0, 1, "box", ["exercise"]]] },
  weights:    { label: "Dumbbell rack", w: 2, d: 1, block: true, wall: "back" },
  whiteboard: { label: "Whiteboard", w: 2, d: 1, block: true, wall: "back" },
  signature:  { label: "Theme centrepiece", w: 2, d: 2, block: true },
};

export const ROOM_TYPES: Record<RoomType, RoomTypeDef> = {
  lobby:   { label: "Lobby", icon: "🏢", w: 10, d: 7, floor: "lobby", items: ["reception", "signature", "sofa", "bigplant", "plant", "rug"], optional: ["ballchair", "shelf"] },
  team:    { label: "Team room", icon: "💻", w: 7, d: 6, floor: "office", items: ["whiteboard", "plant"], optional: ["bigplant", "shelf", "beanbag"] },
  lounge:  { label: "Chill-out lounge", icon: "🛋️", w: 10, d: 7, floor: "lounge", items: ["rug", "sofa", "ballchair", "coffee", "arcade", "taps", "tv", "table", "bigplant", "beanbag"], optional: ["shelf", "plant"] },
  kitchen: { label: "Kitchen", icon: "🍝", w: 9, d: 6, floor: "kitchen", items: ["fridge", "coffee", "dining", "dining", "plant"], optional: ["bigplant"] },
  garden:  { label: "Garden", icon: "🌿", w: 10, d: 8, floor: "grass", items: ["tree", "tree", "yoga", "yoga", "yoga", "bench", "picnic", "flowers", "pond"], optional: ["hammock", "bigplant"] },
  spa:     { label: "Spa", icon: "🫧", w: 10, d: 7, floor: "spa", items: ["jacuzzi", "sauna", "lounger", "lounger", "towels", "bigplant"], optional: ["plant"] },
  pool:    { label: "Pool", icon: "🏊", w: 10, d: 7, floor: "pooldeck", items: ["pool", "lounger", "lounger", "lounger", "umbrella", "flamingo", "plant"], optional: [] },
  gym:     { label: "Gym", icon: "🏋️", w: 9, d: 6, floor: "gym", items: ["treadmill", "treadmill", "benchpress", "bike", "bike", "punchbag", "weights", "yoga"], optional: ["plant"] },
};

export function isRoomType(type: unknown): type is RoomType {
  return typeof type === "string" && Object.prototype.hasOwnProperty.call(ROOM_TYPES, type);
}

export function isItemId(id: unknown): id is ItemId {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(ITEMS, id);
}

/** Where each kind of activity may happen. Food and drinks stay out of the spa, pool and gym. */
export const ACTIVITY: Record<Tag, ActivityDef> = {
  "get-coffee": { emoji: "☕", say: ["refill", "oat flat white", "coffee o'clock", "espresso pls"], dur: [2.5, 4], next: "coffee", carry: "☕" },
  "get-food":   { emoji: "🍱", say: ["lunch!", "leftovers", "salad day", "pasta again"], dur: [3, 4], next: "lunch", carry: "🍱" },
  "get-drink":  { emoji: "🍺", say: ["kombucha", "friday tap", "cheers"], dur: [2.5, 4], next: "chill", carry: "🥤" },
  coffee:   { emoji: "☕", say: ["best part of the day", "*sip*", "ahh", "decaf? never"], dur: [8, 16] },
  lunch:    { emoji: "🍝", say: ["nom", "so good", "who made this", "😋"], dur: [10, 18] },
  chill:    { emoji: "😎", say: ["brb", "just vibing", "nice work", "refactoring my soul"], dur: [8, 18] },
  play:     { emoji: "🕹️", say: ["high score!", "one more round", "pew pew"], dur: [8, 15] },
  exercise: { emoji: "💪", say: ["leg day", "10 more", "feel the burn", "ommm"], dur: [10, 18] },
  spa:      { emoji: "🫧", say: ["löyly!", "so warm", "bubbles", "ahhh"], dur: [10, 20] },
  swim:     { emoji: "🏊", say: ["splash", "cannonball!", "lap 3"], dur: [8, 16] },
};

export const STATE_EMOJI: Record<PersonState, string> = { thinking: "🤔", reading: "📖", typing: "⌨️", running: "▶️", reviewing: "🔍", waiting: "⏳", error: "🔥", idle: "" };
export const STATE_WORDS: Record<PersonState, string> = { thinking: "thinking", reading: "reading code", typing: "writing code", running: "running checks", reviewing: "reviewing", waiting: "waiting", error: "needs help", idle: "on a break" };
