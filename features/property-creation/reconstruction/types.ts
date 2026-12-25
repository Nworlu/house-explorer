import type { CameraPreset, Floor, Hotspot, Room } from "@/features/explorer/types/property";
import type { CaptureCategory, CaptureFile, PropertyDraft } from "../types/propertyCreation";

export type ReconstructionInput = { draft: PropertyDraft; files: CaptureFile[] };

export type ReconstructionJobStatus = "queued" | "reconstructing" | "optimizing" | "succeeded" | "failed";
export type ReconstructionJob = { id: string; status: ReconstructionJobStatus; progress: number; error?: string };

/**
 * How the geometry was produced. The UI reads this so it never implies more
 * happened than actually did.
 *
 * - `proxy`         stand-in asset; nothing was reconstructed from the captures
 * - `authored`      a GLB supplied by the agent; structure is filled in by hand
 * - `photo`         a floor plan Claude inferred from one photograph; a schematic, not a survey
 * - `photogrammetry` mesh from overlapping photos (COLMAP/RealityCapture class)
 * - `lidar`          structured scan; rooms and floors come from the scan, not from photos
 * - `splat`          gaussian splat; renders well but has no nameable meshes,
 *                    so floor isolation and cutaway do not apply
 */
export type ReconstructionSource = "proxy" | "authored" | "photo" | "photogrammetry" | "lidar" | "splat";

/**
 * What a provider actually established. Everything structural is allowed to come
 * back empty: photogrammetry returns one undifferentiated mesh, so floors, rooms
 * and hotspots are usually the editor's job, not the pipeline's. `needsReview`
 * names what a person still has to supply.
 */
export type ReconstructionResult = {
  modelUrl: string;
  source: ReconstructionSource;
  floors: Floor[];
  rooms: Room[];
  hotspots: Hotspot[];
  cameraPresets: CameraPreset[];
  needsReview: string[];
};

/**
 * What the pipeline needs before it can run. The provider that consumes the captures
 * sets this, so preflight never blocks on counts nothing downstream reads.
 */
export type CapturePolicy = {
  /** False when the provider ignores the uploads entirely, as a stand-in asset does. */
  consumesCaptures: boolean;
  /** Categories that must reach their minimum before the provider can run. */
  requiredCategories: CaptureCategory[];
  /** A floor on the total file count, independent of category mix — KIRI's API rejects a job under 20 photos regardless of what they show. */
  minimumTotalCaptures?: number;
  /** Replaces the proxy warning when captures are intentionally not the geometry. */
  standInNote?: { title: string; detail: string };
};

export interface ReconstructionProvider {
  capturePolicy: CapturePolicy;
  id: string;
  label: string;
  start(input: ReconstructionInput): Promise<ReconstructionJob>;
  poll(jobId: string): Promise<ReconstructionJob>;
  collect(jobId: string): Promise<ReconstructionResult>;
}
