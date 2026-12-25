import type { HousePlan } from "./housePlan";

export type Vector3Tuple = [number, number, number];
/** `fov` is the vertical field of view in degrees for this view; leave it out to keep the scene's own lens. */
export type CameraConfig = { position: Vector3Tuple; target: Vector3Tuple; fov?: number };
/** `meshNames` are matched as name prefixes, so "Living" claims LivingRug, LivingSofaBase and so on. */
export type Floor = { id: string; name: string; order: number; meshNames: string[] };
export type Room = { id: string; name: string; floorId: string; description?: string; area?: number; camera: CameraConfig };
export type Hotspot = { id: string; label: string; description?: string; roomId?: string; type: "feature" | "room" | "material" | "information"; position: Vector3Tuple };
export type CameraPreset = { id: string; name: string; camera: CameraConfig };
/** Listing photographs. They illustrate the property; they are not the geometry. */
export type GalleryPhoto = { id: string; url: string; caption?: string; roomId?: string };
export type Property = {
  id: string; slug: string; name: string; location: string; description?: string;
  modelUrl: string; thumbnailUrl?: string; area: number; bedrooms: number;
  floors: Floor[]; rooms: Room[]; hotspots: Hotspot[]; cameraPresets: CameraPreset[];
  /** Photoreal walk capture (.splat). A separate view from the architectural model. */
  splatUrl?: string;
  gallery?: GalleryPhoto[];
  /** A floor plan the explorer builds the model from. When present it is drawn in place of modelUrl. */
  plan?: HousePlan;
};
