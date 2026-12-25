import type { CameraConfig, Floor, GalleryPhoto, Property, Room } from "@/features/explorer/types/property";
import type { PropertyDraft } from "../types/propertyCreation";

export function createAuthoredProperty(input: {
  id: string;
  draft: PropertyDraft;
  modelUrl: string;
  floors: Floor[];
  rooms: Room[];
  camera: CameraConfig;
  area: number;
  gallery: GalleryPhoto[];
  splatUrl?: string;
}): Property {
  return {
    id: input.id,
    slug: input.id,
    name: input.draft.title,
    location: input.draft.location,
    description: input.draft.description || "Property prepared in the studio.",
    modelUrl: input.modelUrl,
    thumbnailUrl: input.gallery[0]?.url,
    area: input.area,
    bedrooms: input.draft.bedrooms,
    floors: input.floors,
    rooms: input.rooms,
    hotspots: [],
    cameraPresets: [{ id: "exterior-front", name: "Exterior overview", camera: input.camera }],
    gallery: input.gallery,
    splatUrl: input.splatUrl,
  };
}
