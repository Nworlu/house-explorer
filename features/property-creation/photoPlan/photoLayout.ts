/**
 * What Claude reads out of a photograph of a house: a compact room layout and
 * the look of the outside. layoutToPlan turns this into a full HousePlan, so the
 * model never has to place walls, doors, stairs or furniture itself.
 *
 * Coordinates are metres as seen standing in the street facing the house:
 * `left` runs from the left end of the front façade, `fromFront` from the front
 * façade into the house.
 */

export const LAYOUT_ROOM_TYPES = ["living", "kitchen", "bedroom", "bathroom", "circulation"] as const;
export type LayoutRoomType = (typeof LAYOUT_ROOM_TYPES)[number];

export type LayoutRoom = { name: string; type: LayoutRoomType; left: number; fromFront: number; width: number; depth: number };
export type LayoutStorey = { name: string; height: number; rooms: LayoutRoom[] };

/** A window or glazed door seen on the front, by storey, measured from the left end of the façade. */
export type FrontOpening = { storey: number; left: number; width: number; sill: number; head: number; shutters: boolean };
/** A breeze-block or fin screen standing in front of the façade. `bottom` is above that storey's floor. */
export type FacadeScreen = { storey: number; left: number; width: number; bottom: number; height: number; pattern: "breeze" | "fins" };
/** A plant seen around the house: `left` along the façade (beyond 0 or the width for beside it), `out` in front of it. */
export type SitePlant = { kind: "palm" | "tree" | "shrub"; left: number; out: number; height: number };

export type PhotoLayout = {
  observations: string;
  width: number;
  depth: number;
  facade: { color: string; material: "render" | "brick" | "stone" | "timber" | "concrete" | "cladding" };
  /** Radius of each corner of the building's outline, as seen from the street; 0 for a square corner. */
  corners: { frontLeft: number; frontRight: number; backLeft: number; backRight: number };
  roof: { shape: "flat" | "gable" | "hip"; ridge: "along-street" | "front-to-back"; pitch: number; overhang: number; edge: number; color: string };
  frameColor: string;
  accentColor: string;
  screenColor: string;
  glazing: "small" | "standard" | "large";
  frontDoorOffset: number;
  frontDoorWidth: number;
  groundRaise: number;
  frontOpenings: FrontOpening[];
  screens: FacadeScreen[];
  columns: number[];
  site: { ground: "lawn" | "gravel" | "paving"; drivewayCentre: number; drivewayWidth: number; drivewaySurface: "gravel" | "paving"; plants: SitePlant[] };
  storeys: LayoutStorey[];
  notes: string[];
};

const FACADE_MATERIALS = ["render", "brick", "stone", "timber", "concrete", "cladding"] as const;

/**
 * Sent to the API as `output_config.format`. A raw schema goes out unchanged,
 * so it keeps to what structured outputs accept: every object closed and fully
 * required, no numeric bounds (readPhotoLayout clamps instead).
 */
export const photoLayoutSchema = {
  type: "object",
  additionalProperties: false,
  required: ["observations", "width", "depth", "facade", "corners", "roof", "frameColor", "accentColor", "screenColor", "glazing", "frontDoorOffset", "frontDoorWidth", "groundRaise", "frontOpenings", "screens", "columns", "site", "storeys", "notes"],
  properties: {
    observations: { type: "string", description: "One or two sentences describing the house as the photograph shows it." },
    width: { type: "number", description: "Width of the building along the street, left to right, in metres." },
    depth: { type: "number", description: "Depth of the building from the front façade to the back wall, in metres." },
    facade: {
      type: "object",
      additionalProperties: false,
      required: ["color", "material"],
      properties: {
        color: { type: "string", description: "Main exterior wall colour from the photo, as #rrggbb." },
        material: { type: "string", enum: [...FACADE_MATERIALS] },
      },
    },
    corners: {
      type: "object",
      additionalProperties: false,
      required: ["frontLeft", "frontRight", "backLeft", "backRight"],
      description: "Radius of each corner of the building's outline in metres, seen from the street: 0 for a square corner, larger for a curved end. A fully rounded end has radius half the depth.",
      properties: {
        frontLeft: { type: "number" },
        frontRight: { type: "number" },
        backLeft: { type: "number" },
        backRight: { type: "number" },
      },
    },
    roof: {
      type: "object",
      additionalProperties: false,
      required: ["shape", "ridge", "pitch", "overhang", "edge", "color"],
      properties: {
        shape: { type: "string", enum: ["flat", "gable", "hip"], description: "flat includes parapet roofs; gable has triangular ends; hip slopes on all four sides." },
        ridge: { type: "string", enum: ["along-street", "front-to-back"], description: "Which way the ridge runs. For a flat roof, along-street." },
        pitch: { type: "number", description: "Roof slope in degrees. 0 for a flat roof." },
        overhang: { type: "number", description: "How far the roof projects past the front wall, in metres." },
        edge: { type: "number", description: "Visible thickness of the roof edge or fascia, in metres: about 0.2 for a thin edge, 0.5 or more for a deep slab." },
        color: { type: "string", description: "Roof colour from the photo, as #rrggbb." },
      },
    },
    frameColor: { type: "string", description: "Window frame colour from the photo, as #rrggbb." },
    accentColor: { type: "string", description: "Colour of shutters or other painted details, as #rrggbb. The frame colour if there are none." },
    screenColor: { type: "string", description: "Colour of breeze-block or fin screens, as #rrggbb. The wall colour if there are none." },
    frontDoorWidth: { type: "number", description: "Width of the front door opening in metres: about 1 for a single door, 1.6 to 2 for double or pivot doors." },
    groundRaise: { type: "number", description: "Height of the ground floor above the ground outside, in metres: count the front steps at about 0.17 each." },
    frontOpenings: {
      type: "array",
      description: "Every window and glazed door on the front façade, except the front door, as the photo shows them.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["storey", "left", "width", "sill", "head", "shutters"],
        properties: {
          storey: { type: "integer", description: "0 for the ground floor." },
          left: { type: "number", description: "Distance from the left end of the front façade to the opening's left edge, in metres." },
          width: { type: "number" },
          sill: { type: "number", description: "Height of the bottom of the glass above that storey's floor; 0 for glazing down to the floor." },
          head: { type: "number", description: "Height of the top of the opening above that storey's floor." },
          shutters: { type: "boolean", description: "Whether the opening has shutters beside it." },
        },
      },
    },
    screens: {
      type: "array",
      description: "Breeze-block walls or vertical fin screens on the front façade.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["storey", "left", "width", "bottom", "height", "pattern"],
        properties: {
          storey: { type: "integer" },
          left: { type: "number", description: "Distance from the left end of the front façade to the screen's left edge, in metres." },
          width: { type: "number" },
          bottom: { type: "number", description: "Height of its bottom above that storey's floor." },
          height: { type: "number" },
          pattern: { type: "string", enum: ["breeze", "fins"], description: "breeze for a perforated block wall, fins for vertical slats." },
        },
      },
    },
    columns: { type: "array", items: { type: "number" }, description: "Posts or columns holding up the roof in front of the façade: each one's distance from the left end of the façade, in metres." },
    site: {
      type: "object",
      additionalProperties: false,
      required: ["ground", "drivewayCentre", "drivewayWidth", "drivewaySurface", "plants"],
      properties: {
        ground: { type: "string", enum: ["lawn", "gravel", "paving"], description: "The main ground surface around the house." },
        drivewayCentre: { type: "number", description: "Distance from the left end of the façade to the centre line of the driveway or front path, in metres." },
        drivewayWidth: { type: "number", description: "Width of the driveway or path in metres; 0 if there is none." },
        drivewaySurface: { type: "string", enum: ["gravel", "paving"] },
        plants: {
          type: "array",
          description: "Palms, trees and large shrubs around the house, up to about twelve.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["kind", "left", "out", "height"],
            properties: {
              kind: { type: "string", enum: ["palm", "tree", "shrub"] },
              left: { type: "number", description: "Distance along the façade from its left end, in metres; below 0 or beyond the width for plants beside the house." },
              out: { type: "number", description: "Distance in front of the front façade, in metres; negative for plants beside or behind the house." },
              height: { type: "number", description: "In metres." },
            },
          },
        },
      },
    },
    glazing: { type: "string", enum: ["small", "standard", "large"], description: "large for floor-to-ceiling or very wide glazing." },
    frontDoorOffset: { type: "number", description: "Distance from the left end of the front façade to the centre of the front door, in metres." },
    storeys: {
      type: "array",
      description: "Ordered from the ground floor up.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "height", "rooms"],
        properties: {
          name: { type: "string", description: "e.g. Ground floor, First floor." },
          height: { type: "number", description: "Clear floor-to-ceiling height in metres." },
          rooms: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "type", "left", "fromFront", "width", "depth"],
              properties: {
                name: { type: "string" },
                type: { type: "string", enum: [...LAYOUT_ROOM_TYPES], description: "circulation is a hall, landing or corridor." },
                left: { type: "number", description: "Distance from the left end of the front façade to the room's left wall, in metres." },
                fromFront: { type: "number", description: "Distance from the front façade to the room's front wall, in metres." },
                width: { type: "number", description: "Left to right, in metres." },
                depth: { type: "number", description: "Front to back, in metres." },
              },
            },
          },
        },
      },
    },
    notes: { type: "array", items: { type: "string" }, description: "Short sentences for the agent about anything guessed or uncertain." },
  },
} as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const num = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const text = (value: unknown, fallback: string, max = 80) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback);
const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback);
const hex = (value: unknown, fallback: string) => (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toLowerCase() : fallback);
const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/**
 * Reads a layout from untrusted JSON. Numbers are clamped to what a house can be,
 * and anything unusable falls back rather than throwing, except a layout with no
 * rooms at all, which has nothing to build.
 */
export function readPhotoLayout(value: unknown): PhotoLayout {
  const data = record(value);
  const width = clamp(num(data.width, 10), 4, 40);
  const depth = clamp(num(data.depth, 9), 4, 40);
  const facade = record(data.facade);
  const roof = record(data.roof);
  const site = record(data.site);
  const list = (value: unknown, max: number) => (Array.isArray(value) ? value : []).slice(0, max).map(record);
  const storeys = (Array.isArray(data.storeys) ? data.storeys : []).slice(0, 4).map((entry, index): LayoutStorey => {
    const storey = record(entry);
    const rooms = (Array.isArray(storey.rooms) ? storey.rooms : []).slice(0, 24).map((item, roomIndex): LayoutRoom => {
      const room = record(item);
      return {
        name: text(room.name, `Room ${roomIndex + 1}`, 40),
        type: oneOf(room.type, LAYOUT_ROOM_TYPES, "living"),
        left: num(room.left, 0),
        fromFront: num(room.fromFront, 0),
        width: num(room.width, 0),
        depth: num(room.depth, 0),
      };
    });
    return { name: text(storey.name, index === 0 ? "Ground floor" : `Floor ${index + 1}`, 40), height: clamp(num(storey.height, 2.8), 2.4, 4.2), rooms };
  });
  if (!storeys.some((storey) => storey.rooms.length)) throw new Error("No rooms could be read from this photo. Try a clearer photo of the front of the house, or add a floor plan.");
  return {
    observations: text(data.observations, "", 400),
    width,
    depth,
    facade: { color: hex(facade.color, "#ece6da"), material: oneOf(facade.material, FACADE_MATERIALS, "render") },
    // A radius under 0.4 m reads as a square corner; layoutToPlan fits the rest to the footprint.
    corners: (({ frontLeft, frontRight, backLeft, backRight }) => {
      const radius = (value: unknown) => { const r = num(value, 0); return r < .4 ? 0 : Math.min(r, 20); };
      return { frontLeft: radius(frontLeft), frontRight: radius(frontRight), backLeft: radius(backLeft), backRight: radius(backRight) };
    })(record(data.corners)),
    roof: {
      shape: oneOf(roof.shape, ["flat", "gable", "hip"] as const, "flat"),
      ridge: oneOf(roof.ridge, ["along-street", "front-to-back"] as const, "along-street"),
      pitch: clamp(num(roof.pitch, 30), 0, 50),
      overhang: clamp(num(roof.overhang, .3), 0, 1.8),
      edge: clamp(num(roof.edge, .25), .15, 1),
      color: hex(roof.color, "#3a3d3c"),
    },
    frameColor: hex(data.frameColor, "#2a2d2c"),
    accentColor: hex(data.accentColor, hex(data.frameColor, "#2a2d2c")),
    screenColor: hex(data.screenColor, hex(facade.color, "#ece6da")),
    glazing: oneOf(data.glazing, ["small", "standard", "large"] as const, "standard"),
    frontDoorOffset: clamp(num(data.frontDoorOffset, width / 2), 0, width),
    frontDoorWidth: clamp(num(data.frontDoorWidth, 1), .8, 2.6),
    groundRaise: clamp(num(data.groundRaise, .2), .1, 1.5),
    frontOpenings: list(data.frontOpenings, 40).map((item) => ({
      storey: Math.max(0, Math.round(num(item.storey, 0))),
      left: num(item.left, 0),
      width: num(item.width, 0),
      sill: num(item.sill, .9),
      head: num(item.head, 2.1),
      shutters: item.shutters === true,
    })).filter((opening) => opening.width >= .3),
    screens: list(data.screens, 12).map((item) => ({
      storey: Math.max(0, Math.round(num(item.storey, 0))),
      left: num(item.left, 0),
      width: num(item.width, 0),
      bottom: num(item.bottom, 0),
      height: num(item.height, 0),
      pattern: oneOf(item.pattern, ["breeze", "fins"] as const, "fins"),
    })).filter((screen) => screen.width >= .4 && screen.height >= .4),
    columns: (Array.isArray(data.columns) ? data.columns : []).filter((value): value is number => typeof value === "number" && Number.isFinite(value)).slice(0, 12),
    site: {
      ground: oneOf(site.ground, ["lawn", "gravel", "paving"] as const, "lawn"),
      drivewayCentre: num(site.drivewayCentre, num(data.frontDoorOffset, width / 2)),
      drivewayWidth: clamp(num(site.drivewayWidth, 1.4), 0, 8),
      drivewaySurface: oneOf(site.drivewaySurface, ["gravel", "paving"] as const, "paving"),
      plants: list(site.plants, 16).map((item) => ({
        kind: oneOf(item.kind, ["palm", "tree", "shrub"] as const, "shrub"),
        left: num(item.left, 0),
        out: num(item.out, 2),
        height: clamp(num(item.height, 2), .4, 18),
      })),
    },
    storeys,
    notes: (Array.isArray(data.notes) ? data.notes : []).filter((note): note is string => typeof note === "string" && note.trim().length > 0).slice(0, 6).map((note) => note.trim().slice(0, 240)),
  };
}
