import type { Theme, ThemeId } from "./types.ts";

/** Each theme: colours, window view, signature lobby prop, mascot. All original artwork drawn in code. */
export const THEMES: Record<ThemeId, Theme> = {
  nordic: {
    label: "Nordic studio", blurb: "Birch, wool and a sauna. Aurora in the windows.",
    bg: ["#1d2a3a", "#0f1620"], wall: "#e9e4da", wallSide: "#d8d1c3", trim: "#b9ad97",
    floor: "#d9c7a6", floorB: "#cfbb98", corridor: "#c8c2b8", glass: "#bfe3ff", accent: "#2f7d74",
    desk: "#f3efe7", deskLeg: "#8a7a63", chair: "#3d4b57", sofa: "#5f7f8f", rug: "#a8b9a4", plant: "#4f8a55",
    view: "aurora", signature: "sauna-sign", mascot: "reindeer", lights: "#ffd9a0",
  },
  space: {
    label: "Space station", blurb: "Portholes, hull plating and a very small alien.",
    bg: ["#120a2a", "#05030d"], wall: "#c9d3e2", wallSide: "#a9b6c9", trim: "#6b7a94",
    floor: "#7d8aa3", floorB: "#728099", corridor: "#5d6a84", glass: "#9be7ff", accent: "#7c5cff",
    desk: "#e6ecf5", deskLeg: "#4b5670", chair: "#2b3350", sofa: "#5145a8", rug: "#3d3a7a", plant: "#5cc98a",
    view: "space", signature: "satellite", mascot: "alien", lights: "#9be7ff",
  },
  bali: {
    label: "Bali tropical", blurb: "Bamboo, teak, ocean breeze. Shoes optional.",
    bg: ["#2a5a6a", "#123038"], wall: "#e8d2a6", wallSide: "#d6bb88", trim: "#9a6b3a",
    floor: "#b98552", floorB: "#ad7a48", corridor: "#cdb48a", glass: "#c9f2ee", accent: "#1fa39a",
    desk: "#c08a55", deskLeg: "#7a4f2a", chair: "#e7d9bd", sofa: "#e98a5d", rug: "#e7c97a", plant: "#2f9a52",
    view: "ocean", signature: "surfboards", mascot: "gecko", lights: "#ffe2a8",
  },
  glass: {
    label: "Modern glass", blurb: "Floor-to-ceiling glass, concrete, a robot vacuum with a cat on it.",
    bg: ["#23272e", "#0d0f12"], wall: "#f2f4f7", wallSide: "#dfe3e9", trim: "#9aa3ae",
    floor: "#e3e6ea", floorB: "#d9dde2", corridor: "#cfd4da", glass: "#d6f1ff", accent: "#2563eb",
    desk: "#ffffff", deskLeg: "#3b4250", chair: "#1f2430", sofa: "#3b4250", rug: "#c7ccd4", plant: "#3f8f5a",
    view: "city", signature: "plant-wall", mascot: "vacuum-cat", lights: "#ffffff",
  },
  garage: {
    label: "Startup garage", blurb: "Brick, pizza boxes and a whiteboard full of dreams.",
    bg: ["#2a2320", "#120e0c"], wall: "#b4553c", wallSide: "#9b4631", trim: "#5b3a2e",
    floor: "#9a9a94", floorB: "#8f8f89", corridor: "#a6a39b", glass: "#cfe8ff", accent: "#f59e0b",
    desk: "#c9a46a", deskLeg: "#3a3a3a", chair: "#2d2d2d", sofa: "#7a5a3a", rug: "#5a6b7a", plant: "#5a8a3a",
    view: "street", signature: "garage-door", mascot: "dog", lights: "#ffcf8a",
  },
  rocket: {
    label: "Rocket lab", blurb: "Clean room, mission clock and a rocket in the lobby. Go for launch.",
    bg: ["#0b1d33", "#04080f"], wall: "#f1f3f6", wallSide: "#d9dee6", trim: "#1f2937",
    floor: "#f5f6f8", floorB: "#1f2937", corridor: "#e3e6eb", glass: "#bfe0ff", accent: "#ef4444",
    desk: "#ffffff", deskLeg: "#111827", chair: "#111827", sofa: "#1f2937", rug: "#ef4444", plant: "#3f8f5a",
    view: "launchpad", signature: "rocket", mascot: "astro-pup", lights: "#ffffff", checker: true,
  },
  robotics: {
    label: "Robotics factory", blurb: "Hazard stripes, a robot arm that waves back.",
    bg: ["#2b2b2b", "#121212"], wall: "#9aa1a8", wallSide: "#868d95", trim: "#facc15",
    floor: "#6b7178", floorB: "#62686f", corridor: "#575c62", glass: "#d0e7ff", accent: "#facc15",
    desk: "#d1d5db", deskLeg: "#1f2937", chair: "#facc15", sofa: "#374151", rug: "#facc15", plant: "#4d8a4d",
    view: "factory", signature: "robot-arm", mascot: "bot", lights: "#fff1a8", hazard: true,
  },
  model: {
    label: "Model agency", blurb: "Pink marble, ring lights and a runway through the lobby.",
    bg: ["#3a1f33", "#160a14"], wall: "#fbe3ec", wallSide: "#f3cddb", trim: "#c08aa0",
    floor: "#f7f1f3", floorB: "#efe4e8", corridor: "#f1dfe6", glass: "#ffe4f1", accent: "#ec4899",
    desk: "#ffffff", deskLeg: "#c9a227", chair: "#f9a8d4", sofa: "#f472b6", rug: "#fde68a", plant: "#4f9a6a",
    view: "boulevard", signature: "runway", mascot: "flamingo", lights: "#ffd1e6",
  },
  movie: {
    label: "Movie studio", blurb: "Spotlights, a clapperboard and a walking popcorn bucket.",
    bg: ["#2a1010", "#0c0505"], wall: "#2b2b33", wallSide: "#22222a", trim: "#d4a017",
    floor: "#3a3a44", floorB: "#33333c", corridor: "#45454f", glass: "#ffe9b0", accent: "#dc2626",
    desk: "#4a4a55", deskLeg: "#111111", chair: "#8b1e1e", sofa: "#8b1e1e", rug: "#b91c1c", plant: "#3f7f4a",
    view: "hills", signature: "camera", mascot: "popcorn", lights: "#ffd27a",
  },
};

export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

export function isThemeId(id: string): id is ThemeId {
  return Object.prototype.hasOwnProperty.call(THEMES, id);
}
