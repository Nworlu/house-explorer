import type { Property } from "../types/property";
import { loadGeneratedProperty } from "@/features/property-creation/utils/localCreationRepository";
import { demoHouse } from "./demoProperty";

const properties: Record<string, Property> = { [demoHouse.id]: demoHouse, [demoHouse.slug]: demoHouse };
export const propertyIds = [...new Set(Object.values(properties).map((property) => property.id))];

/**
 * The single property-source seam. Swapping the built-in map for Firestore happens
 * here and nowhere else; explorer components stay untouched.
 */
export async function getProperty(propertyId: string): Promise<Property | null> {
  const known = properties[propertyId];
  if (known) return known;
  // Studio previews live in this browser only, and a corrupt entry must not strand the route.
  if (typeof window === "undefined") return null;
  try {
    return loadGeneratedProperty(propertyId);
  } catch {
    return null;
  }
}
