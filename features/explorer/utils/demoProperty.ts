import type { Property } from "../types/property";
import { courtyardModelUrl } from "./courtyardModel";
import { courtyardPlan } from "./courtyardPlan";
import { derivePlanProperty } from "./planDerive";

/**
 * The demo is built from its floor plan. Area, bedrooms, floors, rooms, room
 * cameras, hotspot positions and the opening view all come from courtyardPlan.
 * modelUrl still points at the pre-built GLB for anything that only loads files.
 */
export const demoHouse: Property = {
  id: "demo-house", slug: "demo-house", name: "Courtyard House", location: "Lekki, Lagos",
  description: "A fictional four-bedroom courtyard residence with a complete exterior and room-by-room cutaway views.",
  modelUrl: courtyardModelUrl,
  plan: courtyardPlan,
  ...derivePlanProperty(courtyardPlan),
};
