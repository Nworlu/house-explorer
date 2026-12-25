import type { CameraConfig, Hotspot } from "./property";

/**
 * A house described as a floor plan rather than a mesh. The explorer builds the
 * 3D model from this at runtime, and derives floors, rooms, cameras and hotspot
 * positions from the same data, so editing the plan edits everything at once.
 *
 * Units are metres. Plans are drawn looking down: x runs left to right, z runs
 * from the back of the house (−z) to the street (+z), and y is height.
 */

/** An axis-aligned rectangle on the plan: [x1, z1, x2, z2] with x1 < x2 and z1 < z2. */
export type PlanRect = [number, number, number, number];
/** A point on the plan: [x, z]. */
export type PlanPoint = [number, number];

/**
 * `facade`, `roofing`, `frame`, `screen` and `accent` are the outside of the
 * house: exterior walls, the roof, window frames, façade screens and details such
 * as shutters. A plan drawn from a photograph overrides them with the colours in
 * the photo; everything else stays the shared palette. `lawn` and `gravel` are ground.
 */
export type PlanFinish =
  | "concrete" | "plaster" | "charcoal" | "timber" | "oak" | "fabric" | "cream" | "stone"
  | "green" | "water" | "glass" | "brass" | "matteBlack" | "linen" | "slate"
  | "facade" | "roofing" | "frame" | "screen" | "accent" | "lawn" | "gravel" | "foliage" | "bark";

/** A pattern painted in code and projected onto a finish in world space; see planTextures.ts. */
export type TexturePattern =
  | "render" | "concrete" | "stoneCladding" | "brick" | "boards" | "panels"
  | "planks" | "grain" | "tiles" | "grass" | "gravel" | "foliage";

export type SurfaceTexture = {
  pattern: TexturePattern;
  /** Metres covered by one repeat of the pattern. */
  scale: number;
  /** How far the pattern moves the colour, 0–1. */
  strength?: number;
  /** Relief from the height channel. 0 is flat. */
  bump?: number;
  /** Adds slow variation at a much larger scale, so open ground does not visibly repeat. */
  macro?: boolean;
};

export type FinishSpec = { color: string; roughness: number; metalness?: number; opacity?: number; texture?: SurfaceTexture };

/** Circulation and outdoor rooms shape the plan but are not offered as views. */
export type PlanRoomType = "living" | "kitchen" | "bedroom" | "bathroom" | "circulation" | "outdoor";

export type PlanRoom = {
  id: string;
  name: string;
  type: PlanRoomType;
  /** One or more rectangles; an L-shaped room is two. Area and camera come from these. */
  rects: PlanRect[];
  description?: string;
  /** A floor finish laid over the slab across the room's rectangles. */
  floor?: PlanFinish;
  /** Overrides the derived camera when the automatic framing is not right. */
  camera?: CameraConfig;
};

export type PlanOpening = {
  kind: "window" | "door" | "gap";
  /** Distance along the wall, from its `from` point to the centre of the opening. */
  at: number;
  width: number;
  /** Head height above the floor. A gap without one runs to the ceiling. */
  height?: number;
  /** Windows only: height of the sill above the floor. */
  sill?: number;
  /** Doors only: the side the leaf opens to, walking from `from` to `to`. Defaults to left. */
  opensTo?: "left" | "right";
};

export type PlanWall = {
  from: PlanPoint;
  to: PlanPoint;
  /** Defaults to 0.2 m. */
  thickness?: number;
  /** Defaults to the storey's clear height. */
  height?: number;
  /** Defaults to plaster. A glass wall is glazed along its whole length. */
  finish?: PlanFinish;
  /** Lifted away in room and floor views, so the camera can see in. Used for the street façade. */
  cutaway?: boolean;
  openings?: PlanOpening[];
};

type ItemBase = {
  /** Needed only when a hotspot points at the item. */
  id?: string;
  /** Centre of the item on the plan. */
  at: PlanPoint;
  /** Degrees about the vertical axis. At 0 an item faces the street (+z); 90 faces +x. */
  rotate?: number;
  /** Height of the item's base above the floor, for things that sit on other things. */
  elevation?: number;
  /** Lifted away in room and floor views along with the façade. */
  cutaway?: boolean;
};

/** Furniture and fittings, each a small assembly of boxes and cylinders. */
export type PlanItem = ItemBase & (
  | { kind: "box"; size: [number, number, number]; finish: PlanFinish }
  | { kind: "cylinder"; radius: number; height: number; finish: PlanFinish }
  | { kind: "rug"; size: [number, number]; finish?: PlanFinish }
  | { kind: "sofa"; width: number }
  | { kind: "table"; size: [number, number]; height: number; finish?: PlanFinish }
  | { kind: "lamp" }
  | { kind: "mediaWall"; width: number }
  /** `upper: false` leaves out the wall cabinets and splashback, for a run under a window. */
  | { kind: "kitchenRun"; width: number; upper?: boolean }
  | { kind: "island"; size: [number, number]; sink?: boolean; stools?: number }
  | { kind: "dining"; size: [number, number]; chairs?: number }
  /** Hang from the ceiling in a row along x. */
  | { kind: "pendants"; count: number; spacing?: number }
  | { kind: "bed"; width: number }
  | { kind: "bedside" }
  | { kind: "wardrobe"; width: number }
  | { kind: "bench"; width: number }
  | { kind: "desk"; width: number }
  | { kind: "vanity"; width: number }
  | { kind: "toilet" }
  | { kind: "tub"; length: number }
  | { kind: "showerScreen"; length: number }
  | { kind: "towelRail"; width: number }
  /** Rises toward −z at rotate 0, from this storey to the next, and cuts its own hole in the slab above. */
  | { kind: "stair"; width: number; run: number; steps: number; rail?: "left" | "right" | "both" }
  /** Clipped discs by default, like topiary; `round` is a loose, rounded canopy. */
  | { kind: "tree"; height: number; canopy: number; form?: "clipped" | "round" }
  /** A palm: a gently leaning trunk and a crown of drooping fronds. */
  | { kind: "palm"; height: number }
  /**
   * A façade screen standing in front of a wall, facing +z at rotate 0: a lattice
   * of blocks (breeze block) or a row of vertical fins.
   */
  | { kind: "screen"; width: number; height: number; pattern: "breeze" | "fins"; finish?: PlanFinish }
  | { kind: "shrub"; radius: number; height: number }
  | { kind: "planter"; size: [number, number, number] }
  | { kind: "pool"; size: [number, number] }
  | { kind: "canopy"; size: [number, number] }
  | { kind: "fins"; count: number; spacing: number; height: number }
);

export type PlanStorey = {
  /** Becomes the Floor id, so it must be stable once rooms or saved views refer to it. */
  id: string;
  name: string;
  /** Height of the finished floor surface. */
  level: number;
  /** Clear height from the floor to the underside of the slab or roof above. */
  height: number;
  /** Thickness of this storey's floor slab, which sits just below `level`. */
  slab: number;
  rooms: PlanRoom[];
  walls: PlanWall[];
  items: PlanItem[];
};

export type PlanHotspot = Omit<Hotspot, "position" | "roomId"> & {
  /** The id of the item the marker floats above. Its room is worked out from where the item stands. */
  on: string;
  /** Height above the top of the item. Defaults to 0.22 m. */
  lift?: number;
};

/**
 * One box, cylinder, sphere, prism or slab of the built model, in world space. The layout
 * produces these from a plan without touching three.js; the geometry step turns
 * each into a mesh. A cylinder's size is [diameter, height, diameter], and a
 * sphere's is its three diameters, so it can be squashed. A prism is
 * a triangle across x (base at the bottom, apex at the top) run along z: the
 * shape of a gable roof whose ridge runs along z. A slab is `outline` (with any
 * `holes`) on the plan, extruded through the part's height: a floor or a roof
 * with curved edges. Its size is [1, thickness, 1] and its position is [0, centre, 0].
 */
export type PlanPart = {
  name: string;
  shape: "box" | "cylinder" | "sphere" | "prism" | "slab";
  size: [number, number, number];
  position: [number, number, number];
  /** Radians, applied in YXZ order so that turning a whole item only adds to y. */
  rotation?: [number, number, number];
  finish: PlanFinish;
  outline?: PlanPoint[];
  holes?: PlanPoint[][];
};

/** The radius of each corner of the footprint, in metres, seen from the street. 0 is a square corner. */
export type CornerRadii = { backLeft: number; backRight: number; frontRight: number; frontLeft: number };

export type HousePlan = {
  /** The outline of the building. Exterior walls sit just inside it. */
  footprint: PlanRect;
  /**
   * Rounds the footprint's corners. Slabs, floors and a flat roof follow the
   * curve; the plan's walls must already (planLayout does not draw them).
   * Courtyards are not cut through a rounded house's slabs or roof.
   */
  corners?: CornerRadii;
  /** Open to the sky: no upper slab and no roof over these. */
  courtyards?: PlanRect[];
  /** Ordered from the ground up. */
  storeys: PlanStorey[];
  /**
   * Flat by default. A gable roof rises from the top storey's ceiling at `pitch`
   * degrees (default 30) to a ridge running along `ridge` (default x, parallel to
   * the street). Courtyards cut through flat roofs only.
   */
  roof: { thickness: number; overhang: number; finish?: PlanFinish; shape?: "flat" | "gable"; ridge?: "x" | "z"; pitch?: number };
  /** Things outside the building, standing on the ground (y = 0). */
  site?: PlanItem[];
  finishes?: Partial<Record<PlanFinish, FinishSpec>>;
  hotspots?: PlanHotspot[];
};
