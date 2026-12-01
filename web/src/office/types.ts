/** Shared types of the office engine. The engine is canvas drawing plus pure layout; nothing here touches React. */

export type AgentRole = "planner" | "worker" | "reviewer";
export type PersonState = "idle" | "thinking" | "reading" | "typing" | "running" | "reviewing" | "waiting" | "error";

export type ThemeId = "nordic" | "space" | "bali" | "glass" | "garage" | "rocket" | "robotics" | "model" | "movie";
export type WindowView = "aurora" | "space" | "ocean" | "city" | "street" | "launchpad" | "factory" | "boulevard" | "hills";
export type Signature = "sauna-sign" | "satellite" | "surfboards" | "plant-wall" | "garage-door" | "rocket" | "robot-arm" | "runway" | "camera";
export type MascotKind = "reindeer" | "alien" | "gecko" | "vacuum-cat" | "dog" | "astro-pup" | "bot" | "flamingo" | "popcorn";

export interface Theme {
  label: string;
  blurb: string;
  bg: [string, string];
  wall: string;
  wallSide: string;
  trim: string;
  floor: string;
  floorB: string;
  corridor: string;
  glass: string;
  accent: string;
  desk: string;
  deskLeg: string;
  chair: string;
  sofa: string;
  rug: string;
  plant: string;
  view: WindowView;
  signature: Signature;
  mascot: MascotKind;
  lights: string;
  checker?: boolean;
  hazard?: boolean;
}

export type RoomType = "lobby" | "team" | "lounge" | "kitchen" | "garden" | "spa" | "pool" | "gym";
export type FloorKind = "lobby" | "office" | "lounge" | "kitchen" | "grass" | "spa" | "pooldeck" | "gym";
export type RoomSize = "small" | "normal" | "large";

export type ItemId =
  | "plant" | "bigplant" | "sofa" | "ballchair" | "beanbag" | "coffee" | "arcade" | "taps" | "tv" | "table" | "shelf" | "rug"
  | "reception" | "dining" | "fridge" | "tree" | "yoga" | "bench" | "picnic" | "flowers" | "pond" | "hammock" | "jacuzzi"
  | "sauna" | "lounger" | "towels" | "pool" | "flamingo" | "umbrella" | "treadmill" | "benchpress" | "bike" | "punchbag"
  | "weights" | "whiteboard" | "signature";

/** What an agent can do somewhere; also the tags on seats and use spots. */
export type Tag = "get-coffee" | "get-food" | "get-drink" | "coffee" | "lunch" | "chill" | "play" | "exercise" | "spa" | "swim";

export type Pose = "stand" | "walk" | "sit" | "sit-low" | "desk" | "yoga" | "lie" | "soak" | "hidden" | "swim" | "run" | "lift" | "cycle" | "box";
export type Facing = "N" | "S" | "E" | "W";

/** A seat or use spot relative to the item: dx, dy, pose, tags and an optional facing. */
export type SpotDef = readonly [number, number, Pose, readonly Tag[], ("N" | "S")?];

export interface ItemDef {
  label: string;
  w: number;
  d: number;
  block: boolean;
  wall?: "corner" | "back" | "any";
  flat?: boolean;
  decorOnly?: boolean;
  seats?: readonly SpotDef[];
  use?: readonly SpotDef[];
}

export interface RoomTypeDef {
  label: string;
  icon: string;
  w: number;
  d: number;
  floor: FloorKind;
  items: readonly ItemId[];
  optional: readonly ItemId[];
}

export interface ActivityDef {
  emoji: string;
  say: readonly string[];
  dur: readonly [number, number];
  next?: Tag;
  carry?: string;
}

// ---------------------------------------------------------------- config

export interface RoomConfig {
  id?: string;
  type: RoomType;
  name?: string;
  team?: number | string;
  size?: RoomSize;
  items?: ItemId[];
}

export interface LogoConfig {
  color?: string;
  glyph?: string;
  /** An uploaded picture as a `data:image/` URL; drawn instead of the generated emblem. */
  image?: string;
}

export interface Config {
  theme: string;
  company?: string;
  logo?: LogoConfig;
  mascot?: boolean;
  hotDeskName?: string;
  rooms: RoomConfig[];
}

export interface TeamInfo {
  id: number;
  name: string;
  members: number[];
}

// ---------------------------------------------------------------- layout

export interface PersonLook {
  shirt: string;
  hair: string;
  skin: string;
  style: number;
}

/** What the view needs to know about an agent. */
export interface OfficeAgent {
  id: number;
  name: string;
  role: string;
  team: number | string | null;
  state: PersonState;
  task: string;
  look?: Partial<PersonLook>;
}

export interface Desk {
  x: number;
  y: number;
  face: "N" | "S";
  agentId: number | null;
  room: string;
  monitor: [number, number];
}

/** A place to be: a seat, a use tile, a desk or just a spot on the floor. */
export interface Target {
  key: string | null;
  x: number;
  y: number;
  pose: Pose;
  face: Facing;
  tags: readonly Tag[];
  room?: string;
  onItem?: boolean;
  itemKey?: number;
}

export interface Spot extends Target {
  key: string;
  room: string;
  item: ItemId;
  onItem: boolean;
  itemKey: number;
}

export interface Item {
  id: ItemId | "chair";
  x: number;
  y: number;
  w: number;
  d: number;
  room: string;
  flat?: boolean;
  flatTiles?: Set<number>;
  face?: "N" | "S";
  desk?: Desk;
  decor?: boolean;
}

export interface PlacedRoom {
  id: string;
  type: RoomType;
  name: string;
  team?: number | string;
  size?: RoomSize;
  items?: ItemId[];
  x: number;
  y: number;
  w: number;
  d: number;
  row: number;
  col: number;
  podsX: number;
  podsY: number;
  /** Tiles in front of doors: nothing is placed on them. */
  keep: Set<string>;
}

export interface Corridor {
  id: string;
  type: "corridor";
  x: number;
  y: number;
  w: number;
  d: number;
  row: number;
}

export interface Door {
  kind: "h" | "v";
  line: number;
  from: number;
  to: number;
  room: string;
  other: string;
}

export interface Layout {
  W: number;
  H: number;
  theme: Theme;
  rooms: PlacedRoom[];
  corridors: Corridor[];
  walls: Set<string>;
  doors: Door[];
  tileRoom: (PlacedRoom | Corridor | null)[];
  items: Item[];
  blocked: Uint8Array;
  seatOnly: Uint8Array;
  spots: Spot[];
  desks: Desk[];
  company: string;
  logo: LogoConfig;
  config: Config;
}

export type Pt = [number, number];

// ---------------------------------------------------------------- people

export interface PlanStep {
  spot: Target;
  act: Tag;
}

export interface Bubble {
  text: string;
  emoji: string;
  until: number;
}

export interface Person {
  id: number;
  name: string;
  role: string;
  state: PersonState;
  task: string;
  x: number;
  y: number;
  path: Pt[] | null;
  plan: PlanStep[];
  spot: Target | null;
  target: Target | null;
  act: Tag | null;
  stay: number | undefined;
  until: number;
  dir: Facing;
  pose: Pose;
  bubble: Bubble | null;
  carry: string | null;
  look: PersonLook;
  desk: Desk | null;
}

export interface Mascot {
  kind: MascotKind;
  x: number;
  y: number;
  path: Pt[] | null;
  until: number;
  dir: Facing;
}

export interface RoomTab {
  id: string;
  name: string;
  type: RoomType;
  icon: string;
}

export interface SelectedPerson {
  id: number;
  name: string;
  state: PersonState;
  task: string;
}
