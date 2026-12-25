export type SimpleRoom = { name: string; story: number; width: number; depth: number; height: number; x: number; z: number };
export type Surface = { width: number; height: number; depth: number; transform: number[]; story: number };
export type ScanSection = { name: string; story: number; center: [number, number, number] };

export type ScanModel =
  | { kind: "rooms"; rooms: SimpleRoom[] }
  | { kind: "roomplan"; walls: Surface[]; floors: Surface[]; doors: Surface[]; windows: Surface[]; sections: ScanSection[] };

const MAX_STORY = 9;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown, label: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be a number.`);
  return value;
}

function asVec3(value: unknown, label: string): [number, number, number] {
  if (Array.isArray(value) && value.length >= 3) return [asNumber(value[0], label), asNumber(value[1], label), asNumber(value[2], label)];
  if (isRecord(value) && "x" in value && "y" in value && "z" in value) return [asNumber(value.x, label), asNumber(value.y, label), asNumber(value.z, label)];
  throw new Error(`${label} is missing a 3D value.`);
}

function asMat4(value: unknown, label: string) {
  if (!Array.isArray(value) || value.length !== 16) throw new Error(`${label} is missing its 16-number transform.`);
  return value.map((item) => asNumber(item, `${label} transform`));
}

function storyOf(value: unknown, fallback: number) {
  const story = typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback;
  if (story > MAX_STORY) throw new Error("A scan can include up to 10 floors.");
  return story;
}

function humanize(value: string) {
  const spaced = value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : "Room";
}

function sectionLabel(value: unknown) {
  if (typeof value === "string") return humanize(value);
  if (isRecord(value)) {
    const key = Object.keys(value)[0];
    if (key) return humanize(key);
  }
  return "Room";
}

function readSurfaces(value: unknown, fallbackStory: number, label: string): Surface[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error(`${label} must be a list.`);
  return value.map((item, index) => {
    if (!isRecord(item)) throw new Error(`${label} ${index + 1} is not an object.`);
    const [width, height, depth] = asVec3(item.dimensions, `${label} ${index + 1}`);
    if (width <= 0 || height <= 0) throw new Error(`${label} ${index + 1} has no size.`);
    return {
      width,
      height,
      depth: depth > 0.02 ? depth : 0.08,
      transform: asMat4(item.transform, `${label} ${index + 1}`),
      story: storyOf(item.story, fallbackStory),
    };
  });
}

function readSections(value: unknown, fallbackStory: number): ScanSection[] {
  if (!Array.isArray(value)) return [];
  const sections: ScanSection[] = [];
  for (const item of value) {
    if (!isRecord(item) || item.center == null) continue;
    sections.push({ name: sectionLabel(item.label), story: storyOf(item.story, fallbackStory), center: asVec3(item.center, "Room center") });
  }
  return sections;
}

function readSimple(rooms: unknown[]): SimpleRoom[] {
  if (!rooms.length) throw new Error("The room list is empty.");
  return rooms.map((item, index) => {
    if (!isRecord(item)) throw new Error(`Room ${index + 1} is not an object.`);
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : `Room ${index + 1}`;
    const width = asNumber(item.width, `${name} width`);
    const depth = asNumber(item.depth, `${name} depth`);
    if (width <= 0 || depth <= 0) throw new Error(`${name} needs a width and a depth greater than zero.`);
    const height = typeof item.height === "number" && item.height > 0 ? item.height : 2.8;
    return {
      name,
      story: storyOf(item.story, 0),
      width,
      depth,
      height,
      x: typeof item.x === "number" ? item.x : 0,
      z: typeof item.z === "number" ? item.z : 0,
    };
  });
}

function readRoomPlan(data: Record<string, unknown>, fallbackStory: number): ScanModel {
  const story = storyOf(data.story, fallbackStory);
  const walls = readSurfaces(data.walls, story, "Wall");
  if (!walls.length) throw new Error("The RoomPlan capture has no walls.");
  return {
    kind: "roomplan",
    walls,
    floors: readSurfaces(data.floors, story, "Floor"),
    doors: readSurfaces(data.doors, story, "Door"),
    windows: readSurfaces(data.windows, story, "Window"),
    sections: readSections(data.sections, story),
  };
}

function mergeRoomPlans(rooms: unknown[]): ScanModel {
  const merged: ScanModel = { kind: "roomplan", walls: [], floors: [], doors: [], windows: [], sections: [] };
  rooms.forEach((room, index) => {
    if (!isRecord(room) || !Array.isArray(room.walls)) return;
    const parsed = readRoomPlan(room, index);
    if (parsed.kind !== "roomplan") return;
    merged.walls.push(...parsed.walls);
    merged.floors.push(...parsed.floors);
    merged.doors.push(...parsed.doors);
    merged.windows.push(...parsed.windows);
    merged.sections.push(...parsed.sections);
  });
  if (!merged.walls.length) throw new Error("The RoomPlan capture has no walls.");
  return merged;
}

/**
 * Accepts either a HomeView room list (`rooms` with width and depth, in metres)
 * or an Apple RoomPlan `CapturedRoom` / `CapturedStructure` JSON export.
 */
export function parseScan(data: unknown): ScanModel {
  if (!isRecord(data)) throw new Error("The scan file must be a JSON object.");
  if (Array.isArray(data.rooms) && data.rooms.length > 0 && isRecord(data.rooms[0]) && ("width" in data.rooms[0] || "depth" in data.rooms[0])) {
    return { kind: "rooms", rooms: readSimple(data.rooms) };
  }
  if (Array.isArray(data.walls)) return readRoomPlan(data, 0);
  if (Array.isArray(data.rooms)) return mergeRoomPlans(data.rooms);
  throw new Error("This JSON is not a RoomPlan capture or a HomeView room list. A room list needs rooms with a name, width, and depth, in metres.");
}
