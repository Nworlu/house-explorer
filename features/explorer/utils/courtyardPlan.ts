import type { HousePlan, PlanWall } from "../types/housePlan";

/**
 * The demo Courtyard House as a floor plan: 12 m × 8 m, two storeys around a
 * courtyard open to the sky. The explorer builds the model, rooms, cameras and
 * hotspot positions from this, so moving a wall or a bed here moves it everywhere.
 *
 * Walls are drawn on their centrelines. Exterior walls sit 0.1 m inside the
 * footprint; doors and windows are placed by their distance along the wall.
 */

const PARTITION = .12;
const GLAZING = .06;

/** Back and side walls. Back windows are placed by distance from the left corner. */
const outerWalls = (backOpenings: PlanWall["openings"]): PlanWall[] => [
  { from: [-5.9, -3.9], to: [5.9, -3.9], openings: backOpenings },
  { from: [-5.9, -3.9], to: [-5.9, 3.9] },
  { from: [5.9, -3.9], to: [5.9, 3.9] },
];

/** The street façade, which lifts away so rooms can be seen from the front. */
const facade = (openings: PlanWall["openings"]): PlanWall => ({ from: [-5.9, 3.9], to: [5.9, 3.9], thickness: .24, finish: "concrete", cutaway: true, openings });

export const courtyardPlan: HousePlan = {
  footprint: [-6, -4, 6, 4],
  // Stops at the inside face of the façade, so the façade keeps its floor band.
  courtyards: [[-1.6, -1.8, 1.6, 3.78]],
  roof: { thickness: .26, overhang: .15 },
  storeys: [
    {
      id: "ground-floor", name: "Ground floor", level: .28, height: 2.78, slab: .28,
      rooms: [
        { id: "living-room", name: "Living room", type: "living", floor: "oak", rects: [[-5.9, -1.6, -1.6, 3.9]] },
        { id: "kitchen", name: "Kitchen & dining", type: "kitchen", floor: "stone", rects: [[1.6, -2, 5.9, 3.9], [3.7, -3.9, 5.9, -2]] },
        { id: "guest-bedroom", name: "Guest bedroom", type: "bedroom", floor: "oak", rects: [[-5.9, -3.9, -1.6, -1.6]] },
        { id: "ground-bathroom", name: "Ground bathroom", type: "bathroom", floor: "stone", rects: [[1.6, -3.9, 3.7, -2]] },
        { id: "entry", name: "Entry", type: "circulation", floor: "stone", rects: [[-1.6, 1.8, 1.6, 3.9]] },
        { id: "back-hall", name: "Back hall", type: "circulation", floor: "stone", rects: [[-1.6, -3.9, 1.6, -1.3]] },
        { id: "courtyard", name: "Courtyard", type: "outdoor", rects: [[-1.6, -1.3, 1.6, 1.8]] },
      ],
      walls: [
        // A high window over the guest bed.
        ...outerWalls([{ kind: "window", at: 1.9, width: 1.6, sill: 1.35, height: 2.25 }]),
        facade([
          { kind: "window", at: 2.5, width: 3.15, sill: .215, height: 2.665 },
          { kind: "window", at: 5.9, width: 2.55, sill: 0, height: 2.665 },
          { kind: "window", at: 9.3, width: 3.15, sill: .215, height: 2.665 },
        ]),
        // Guest bedroom, entered from the living room.
        { from: [-5.9, -1.6], to: [-1.6, -1.6], thickness: PARTITION, openings: [{ kind: "door", at: 3.35, width: .82 }] },
        { from: [-1.6, -3.9], to: [-1.6, -1.6], thickness: PARTITION },
        // Ground bathroom, entered from the kitchen. Small bathroom doors open outward.
        { from: [1.6, -2], to: [3.7, -2], thickness: PARTITION, openings: [{ kind: "door", at: .6, width: .75, opensTo: "right" }] },
        { from: [1.6, -3.9], to: [1.6, -2], thickness: PARTITION },
        { from: [3.7, -3.9], to: [3.7, -2], thickness: PARTITION },
        // Courtyard glazing.
        { from: [-1.6, -1.3], to: [1.6, -1.3], thickness: GLAZING, finish: "glass" },
        { from: [-1.6, -1.3], to: [-1.6, 1.8], thickness: GLAZING, finish: "glass" },
        { from: [1.6, -1.3], to: [1.6, 1.8], thickness: GLAZING, finish: "glass" },
      ],
      items: [
        // Living room: the sofa faces the media wall across a low table.
        { kind: "rug", at: [-3.75, .4], size: [3.2, 2.4] },
        { kind: "sofa", at: [-3.75, 1.5], rotate: 180, width: 2.6 },
        { kind: "table", at: [-3.75, .3], size: [1.3, .7], height: .38 },
        { kind: "table", at: [-5.35, 1.5], size: [.5, .5], height: .5, finish: "timber" },
        { kind: "lamp", at: [-5.35, 1.5], elevation: .5 },
        { id: "living-media", kind: "mediaWall", at: [-3.75, -1.34], width: 2.2 },

        // Kitchen and dining.
        { kind: "kitchenRun", at: [4.8, -3.49], width: 2 },
        { id: "kitchen-island", kind: "island", at: [3.95, -.8], size: [2.4, 1.15], sink: true, stools: 3 },
        { id: "dining-table", kind: "dining", at: [3.95, 1.9], size: [2, 1], chairs: 6 },
        { kind: "pendants", at: [3.95, 1.9], count: 3 },
        { id: "stair", kind: "stair", at: [2.2, 1.1], width: .95, run: 3.5, steps: 12, rail: "right" },

        // Guest bedroom: the wardrobe stands by the door, clear of the bed.
        { kind: "rug", at: [-4, -2.2], size: [2, 1] },
        { kind: "bed", at: [-4, -2.775], width: 1.8 },
        { kind: "bedside", at: [-5.2, -3.55] },
        { kind: "wardrobe", at: [-1.96, -2.85], rotate: -90, width: 1 },

        // Ground bathroom.
        { kind: "vanity", at: [2.15, -3.56], width: .9 },
        { kind: "toilet", at: [3.25, -3.46] },
        { kind: "towelRail", at: [1.7, -2.75], rotate: 90, width: .5, elevation: 1.1 },

        // Courtyard: paving, a planted tree, a rill and stepping stones.
        { kind: "box", at: [0, .25], size: [3.08, .04, 3], finish: "stone" },
        { kind: "planter", at: [-.45, .1], size: [1.5, .34, 1.6] },
        { id: "courtyard-tree", kind: "tree", at: [-.45, .1], elevation: .34, height: 2, canopy: .75 },
        { kind: "box", at: [.95, .25], size: [.8, .06, 2.4], finish: "water", elevation: .04 },
        { kind: "box", at: [-1, 1.4], size: [.46, .05, .34], finish: "stone", elevation: .04 },
        { kind: "box", at: [-.35, 1.45], size: [.46, .05, .34], finish: "stone", elevation: .04 },
        { kind: "box", at: [.25, 1.35], size: [.46, .05, .34], finish: "stone", elevation: .04 },
        { kind: "shrub", at: [-1.2, -.95], radius: .22, height: .42, elevation: .04 },
        { kind: "shrub", at: [.2, -.95], radius: .22, height: .42, elevation: .04 },
      ],
    },
    {
      id: "upper-floor", name: "Upper floor", level: 3.3, height: 2.85, slab: .24,
      rooms: [
        { id: "primary-suite", name: "Primary suite", type: "bedroom", floor: "oak", rects: [[-5.9, -3.9, -1.6, 3.9]] },
        { id: "bedroom-two", name: "Bedroom two", type: "bedroom", floor: "oak", rects: [[-1.6, -3.9, 1.6, -1.8]] },
        { id: "bedroom-three", name: "Bedroom three", type: "bedroom", floor: "oak", rects: [[1.6, -1.65, 5.9, 3.9]] },
        { id: "upper-bathroom", name: "Upper bathroom", type: "bathroom", floor: "stone", rects: [[1.6, -3.9, 5.9, -1.65]] },
      ],
      walls: [
        // The rear window over the bath.
        ...outerWalls([{ kind: "window", at: 10.5, width: 1.6, sill: 1.1, height: 2.2 }]),
        facade([
          { kind: "window", at: 3.25, width: 4.15, sill: .225, height: 2.575 },
          { kind: "window", at: 8.55, width: 4.15, sill: .225, height: 2.575 },
        ]),
        // Walls around the courtyard void, each with a window onto it.
        { from: [-1.6, -3.9], to: [-1.6, 3.9], thickness: PARTITION, openings: [{ kind: "window", at: 4.5, width: 2.4, height: 2.3 }] },
        { from: [1.6, -3.9], to: [1.6, 3.9], thickness: PARTITION, openings: [{ kind: "window", at: 4.8, width: 2.4, height: 2.3 }] },
        { from: [-1.6, -1.8], to: [1.6, -1.8], thickness: PARTITION, openings: [{ kind: "window", at: 1.6, width: 2, height: 2.3 }] },
        // Upper bathroom, entered from the stair landing.
        { from: [1.6, -1.65], to: [5.9, -1.65], thickness: PARTITION, openings: [{ kind: "door", at: .9, width: .8, opensTo: "right" }] },
      ],
      items: [
        // Primary suite: the bed stands free, with a dressing wall behind it.
        { kind: "rug", at: [-3.75, .2], size: [3.2, 2.4] },
        { id: "primary-bed", kind: "bed", at: [-3.75, -.3], width: 2.2 },
        { kind: "bedside", at: [-5.1, -1] },
        { kind: "bedside", at: [-2.4, -1] },
        { kind: "bench", at: [-3.75, 1.05], width: 1.5 },
        { kind: "wardrobe", at: [-4.6, -3.5], width: 1.6 },

        // Bedroom two, over the back of the courtyard.
        { kind: "bed", at: [-.515, -2.83], rotate: 90, width: 1.6 },
        { kind: "wardrobe", at: [1, -3.5], width: .8 },
        { kind: "rug", at: [1, -2.45], size: [.9, 1] },

        // Bedroom three.
        { kind: "rug", at: [3.9, 1], size: [1.6, 2.2] },
        { kind: "bed", at: [4.775, 1], rotate: -90, width: 1.8 },
        { kind: "bedside", at: [5.55, -.15], rotate: -90 },
        { kind: "bedside", at: [5.55, 2.15], rotate: -90 },
        { kind: "wardrobe", at: [4.9, -1.29], width: 1.4 },
        { kind: "desk", at: [3.6, 3.48], rotate: 180, width: 1.25 },

        // Upper bathroom.
        { kind: "vanity", at: [2.4, -3.56], width: 1.35 },
        { id: "upper-tub", kind: "tub", at: [4.6, -3.4], length: 1.75 },
        { kind: "showerScreen", at: [3.62, -3.3], rotate: 90, length: 1 },
        { kind: "towelRail", at: [5.2, -1.76], rotate: 180, width: .6, elevation: 1.1 },
      ],
    },
  ],
  site: [
    { kind: "box", at: [0, 4.45], size: [12, .12, .8], finish: "stone" },
    { kind: "pool", at: [-3.3, 5.95], size: [4.2, 1.9] },
    { kind: "box", at: [0, 6.05], size: [1.8, .1, 2.4], finish: "stone" },
    // Lifted with the façade so they never stand between a room camera and its room.
    { kind: "box", at: [0, 4.45], size: [4.2, .18, .85], finish: "stone", cutaway: true },
    { id: "entrance-canopy", kind: "canopy", at: [0, 4.5], size: [3.15, 1.4], elevation: 2.91, cutaway: true },
    { kind: "fins", at: [2.375, 4.18], count: 8, spacing: .35, height: 2.5, elevation: 3.43, cutaway: true },
    { kind: "tree", at: [-5.4, 4.45], height: 1.6, canopy: .34, cutaway: true },
    { kind: "tree", at: [-4.7, 4.45], height: 1.6, canopy: .34, cutaway: true },
    { kind: "tree", at: [4.7, 4.45], height: 1.6, canopy: .34, cutaway: true },
    { kind: "tree", at: [5.4, 4.45], height: 1.6, canopy: .34, cutaway: true },
  ],
  hotspots: [
    { id: "kitchen-island", label: "Kitchen island", type: "feature", on: "kitchen-island", description: "Two-and-a-half metre stone island with seating on the courtyard side." },
    { id: "dining-table", label: "Dining table", type: "feature", on: "dining-table", description: "Seats six, set against the full-height glazing." },
    { id: "living-media", label: "Media wall", type: "feature", on: "living-media", lift: -.45, description: "Recessed unit facing the sofa, wired for a wall-mounted screen." },
    { id: "courtyard-tree", label: "Courtyard", type: "information", on: "courtyard-tree", description: "Open to the sky, drawing daylight into both floors." },
    { id: "entrance-canopy", label: "Entrance", type: "information", on: "entrance-canopy", description: "Sheltered approach off the front step." },
    { id: "primary-bed", label: "Primary suite", type: "feature", on: "primary-bed", description: "Double aspect, opening toward the courtyard void." },
    { id: "upper-tub", label: "Freestanding tub", type: "material", on: "upper-tub", description: "Stone-topped vanity and a freestanding tub under the rear window." },
  ],
};
