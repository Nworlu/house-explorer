import type { Floor } from "../types/property";

/**
 * Floor definitions for /models/courtyard-house-demo-v3.glb.
 * meshNames are prefixes, so "Living" claims LivingRug, LivingSofaBase and the rest.
 * The demo property and every studio-generated preview share this model, so they
 * share these definitions — a floor with no meshNames cannot be isolated.
 */
export const courtyardModelUrl = "/models/courtyard-house-demo-v3.glb";

export const courtyardFloors: Floor[] = [
  { id: "ground-floor", name: "Ground floor", order: 0, meshNames: ["GroundFloor", "BackWallGround", "Living", "Kitchen", "Dining", "GuestRoom", "GuestBedroom", "GroundBath", "Stair", "Courtyard"] },
  { id: "upper-floor", name: "Upper floor", order: 1, meshNames: ["UpperFloor", "BackWallUpper", "UpperLeftPartition", "UpperRightPartition", "UpperRearPartition", "UpperCourtyardRailing", "Primary", "BedroomTwo", "BedroomThree", "UpperBath"] },
];
